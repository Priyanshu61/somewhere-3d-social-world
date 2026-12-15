const workerURL = new URL('./cinema-range-worker.js',import.meta.url);
const blockSize = 256 * 1024;
const cacheLimit = 128;
const aheadBlocks = 96;
// A service worker from the previous version can still ask for a one-MiB piece.
const maxWorkerRead = 1024 * 1024;
const sources = new Map();
let prepared;

export function prepareMovieRangeWorker() {
  if (!isSecureContext || !('serviceWorker' in navigator)) {
    return Promise.reject(Error('Original-quality playback requires a browser with service worker support.'));
  }
  const workers = navigator.serviceWorker;
  if (!prepared) {
    prepared = new Promise((resolve,reject) => {
      // Registration itself can hang on a slow network, before a controller
      // exists. Bound both phases, and reuse a working controller immediately.
      const timer = setTimeout(() => finish(Error('The cinema player took too long to load.')), 22_000);
      function finish(error) {
        clearTimeout(timer);
        workers.removeEventListener('controllerchange',check);
        if (error) reject(error);
        else resolve();
      }
      function check() {
        if (workers.controller?.scriptURL===workerURL.href) finish();
      }
      workers.addEventListener('controllerchange',check);
      check();
      workers.register(workerURL,{scope:'/',updateViaCache:'none'}).then(check,finish);
    }).catch(error => {
      prepared = null;
      throw error;
    });
  }
  return prepared;
}

export async function openMovieRangeSource({size,mime,read,concurrency=4}) {
  if (!Number.isSafeInteger(size) || size<=0 || typeof mime!=='string' ||
      !/^video\/[\w.+-]+$/i.test(mime) || typeof read!=='function' ||
      !Number.isInteger(concurrency) || concurrency<1) {
    throw Error('Invalid original movie source.');
  }
  await prepareMovieRangeWorker();
  const token = crypto.randomUUID().replaceAll('-','');
  const source = createSource(size,mime,read,Math.min(concurrency,8));
  sources.set(token,source);
  return {
    url:new URL('/__cinema_original/'+token,location.origin).href,
    close() {
      sources.delete(token);
      source.close();
    }
  };
}

function createSource(size,mime,read,concurrency) {
  const cache = new Map();
  const pending = new Map();
  const active = new Set();
  const ports = new Set();
  let focus = null;
  let previousBlock = -1;
  let previousEnd = -1;
  let sequentialBytes = 0;
  let anchor = -1;
  let horizon = aheadBlocks;
  let closed = false;
  const lastBlock = Math.ceil(size/blockSize)-1;

  function hit(index) {
    const bytes = cache.get(index);
    if (!bytes) return;
    cache.delete(index);
    cache.set(index,bytes);
    return bytes;
  }

  function planned(index) {
    return anchor>=0 && index>anchor && index<=anchor+horizon;
  }

  function discard(job) {
    if (pending.get(job.index)===job) pending.delete(job.index);
    job.controller.abort();
  }

  function block(index, signal) {
    if (closed || signal.aborted) return Promise.reject(Error('Movie request closed.'));
    const cached = hit(index);
    if (cached) return Promise.resolve(cached);
    return new Promise((resolve,reject) => {
      let job = pending.get(index);
      if (!job) {
        job = {index,controller:new AbortController(),readers:new Set()};
        pending.set(index,job);
      }
      const reader = {finish};
      const abort = () => {
        finish(Error('Movie request closed.'));
        if (!job.readers.size && !planned(job.index)) discard(job);
      };
      function finish(error,bytes) {
        signal.removeEventListener('abort',abort);
        job.readers.delete(reader);
        if (error) reject(error);
        else resolve(bytes);
      }
      job.readers.add(reader);
      signal.addEventListener('abort',abort,{once:true});
    });
  }

  async function readRange(port,start,end,lookAhead) {
    const first = Math.floor(start/blockSize);
    const last = Math.floor((end-1)/blockSize);
    // A new browser range takes over the read-ahead position. In-flight reads
    // for older responses can finish without restarting speculation behind it.
    if (!port.started || !focus || focus===port) {
      focus = port;
      port.started = true;
      sequentialBytes = start===previousEnd ? sequentialBytes+end-start : end-start;
      if (sequentialBytes>blockSize && (first<last || first===previousBlock+1)) {
        anchor = last;
        horizon = aheadBlocks;
      } else if (lookAhead && start===0 && end===blockSize) {
        // The browser asked for a long response. Keep the first MiB in
        // flight immediately, without speculating on short header probes.
        anchor = 0;
        horizon = 3;
      } else if (last!==previousBlock) {
        anchor = -1;
      }
      previousBlock = last;
      previousEnd = end;
    }
    const reads = [];
    for (let index=first;index<=last;index++) reads.push(block(index,port.controller.signal));
    pump();
    const blocks = await Promise.all(reads);
    if (first===last) {
      const position = first*blockSize;
      return blocks[0].slice(start-position,end-position);
    }
    const result = new Uint8Array(end-start);
    for (let index=first;index<=last;index++) {
      const position = index*blockSize;
      const from = Math.max(start,position);
      const to = Math.min(end,position+blockSize);
      result.set(blocks[index-first].subarray(from-position,to-position),from-start);
    }
    return result;
  }

  function pump() {
    if (closed) return;
    for (const job of pending.values()) {
      if (!job.readers.size && !planned(job.index)) discard(job);
    }
    if (!ports.size) return;
    // Reserve one request slot for a browser read or seek. Prioritize all reads
    // from the browser before making more speculative requests.
    for (const job of pending.values()) {
      if (active.size>=concurrency) return;
      if (active.has(job)) continue;
      if (job.readers.size) start(job);
    }
    for (let index = anchor+1; anchor>=0 && index<=Math.min(lastBlock,anchor+horizon); index++) {
      if (active.size>=concurrency-1) return;
      if (cache.has(index) || pending.has(index)) continue;
      const job = {index,controller:new AbortController(),readers:new Set()};
      pending.set(index,job);
      start(job);
    }
  }

  function start(job) {
    active.add(job);
    const startByte = job.index*blockSize;
    const endByte = Math.min(size,startByte+blockSize);
    const signal = job.controller.signal;
    Promise.resolve().then(() => {
      if (!signal.aborted) return read(startByte,endByte,signal);
    }).then(bytes => {
      if (closed || job.controller.signal.aborted) return;
      if (!(bytes instanceof Uint8Array) || bytes.length!==endByte-startByte) throw Error('The host returned an incomplete movie range.');
      cache.set(job.index,bytes);
      while (cache.size>cacheLimit) cache.delete(cache.keys().next().value);
      for (const reader of job.readers) reader.finish(null,bytes);
    }).catch(error => {
      // A failed speculative read can be retried by the next browser request.
      // Pause lookahead to avoid retrying unavailable data in a tight loop.
      if (!signal.aborted && planned(job.index)) anchor = -1;
      for (const reader of job.readers) reader.finish(error);
    }).finally(() => {
      if (pending.get(job.index)===job) pending.delete(job.index);
      active.delete(job);
      pump();
    });
  }

  function attach(port) {
    const controller = new AbortController();
    const response = {controller,started:false};
    let reading = false;
    function detach(notifyWorker = false) {
      if (!ports.delete(detach)) return;
      if (focus===response) focus = null;
      controller.abort();
      if (notifyWorker) port.postMessage({type:'closed'});
      port.close();
    }
    ports.add(detach);
    port.onmessageerror = () => detach();
    port.onmessage = async ({data}) => {
      if (data?.type==='close') return detach();
      if (data?.type!=='read' || reading) return;
      const {start,end} = data;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start<0 ||
          end>size || end<=start || end-start>maxWorkerRead) {
        port.postMessage({type:'error',message:'Invalid movie byte range.'});
        return;
      }
      reading = true;
      try {
        const bytes = await readRange(response,start,end,data.lookAhead===true);
        if (controller.signal.aborted) return;
        port.postMessage({type:'bytes',bytes},[bytes.buffer]);
      } catch (error) {
        if (!controller.signal.aborted) port.postMessage({type:'error',message:error.message});
      } finally {
        reading = false;
      }
    };
    port.postMessage({type:'info',size,mime});
  }

  return {
    attach,
    close() {
      if (closed) return;
      closed = true;
      for (const detach of ports) detach(true);
      for (const job of active) job.controller.abort();
      active.clear();
      pending.clear();
      cache.clear();
    }
  };
}

if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message',event => {
  if (event.source?.scriptURL!==workerURL.href || event.data?.type!=='cinema-original-open') return;
  const [port] = event.ports;
  if (!port) return;
  const source = sources.get(event.data.token);
  if (source) source.attach(port);
  else {
    port.postMessage({type:'missing'});
    port.close();
  }
});
