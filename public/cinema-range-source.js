const workerURL = new URL('./cinema-range-worker.js',import.meta.url);
const blockSize = 1024 * 1024;
const cacheLimit = 32;
const aheadBlocks = 16;
const activeLimit = 4;
const activePrefetchLimit = 3;
const sources = new Map();
let prepared;

export function prepareMovieRangeWorker() {
  if (!isSecureContext || !('serviceWorker' in navigator)) {
    return Promise.reject(Error('Original-quality playback requires a browser with service worker support.'));
  }
  const workers = navigator.serviceWorker;
  if (!prepared) {
    prepared = workers.register(workerURL,{scope:'/',updateViaCache:'none'})
      .then(() => new Promise((resolve,reject) => {
        const timer = setTimeout(() => {
          workers.removeEventListener('controllerchange',check);
          reject(Error('Reload Somewhere to enable original-quality playback.'));
        }, 10_000);
        function check() {
          if (workers.controller?.scriptURL!==workerURL.href) return;
          clearTimeout(timer);
          workers.removeEventListener('controllerchange',check);
          resolve();
        }
        workers.addEventListener('controllerchange',check);
        check();
      }))
      .catch(error => {
        prepared = null;
        throw error;
      });
  }
  return prepared;
}

export async function openMovieRangeSource({size,mime,read}) {
  if (!Number.isSafeInteger(size) || size<=0 || typeof mime!=='string' ||
      !/^video\/[\w.+-]+$/i.test(mime) || typeof read!=='function') {
    throw Error('Invalid original movie source.');
  }
  await prepareMovieRangeWorker();
  const token = crypto.randomUUID().replaceAll('-','');
  const source = createSource(size,mime,read);
  sources.set(token,source);
  return {
    url:new URL('/__cinema_original/'+token,location.origin).href,
    close() {
      sources.delete(token);
      source.close();
    }
  };
}

function createSource(size,mime,read) {
  const cache = new Map();
  const pending = new Map();
  const active = new Set();
  const ports = new Set();
  let anchor = -1;
  let closed = false;
  const lastBlock = Math.ceil(size/blockSize)-1;

  function hit(index) {
    const bytes = cache.get(index);
    if (!bytes) return;
    cache.delete(index);
    cache.set(index,bytes);
    return bytes;
  }

  function block(index, signal, lookAhead) {
    if (closed || signal.aborted) return Promise.reject(Error('Movie request closed.'));
    if (lookAhead) {
      anchor = index;
      for (const job of active) {
        if (!job.readers.size && (job.index<anchor || job.index>anchor+aheadBlocks)) {
          if (pending.get(job.index)===job) pending.delete(job.index);
          job.controller.abort();
        }
      }
    }
    const cached = hit(index);
    if (cached) {
      pump();
      return Promise.resolve(cached);
    }
    return new Promise((resolve,reject) => {
      let job = pending.get(index);
      if (!job) {
        job = {index,controller:new AbortController(),readers:new Set()};
        pending.set(index,job);
      }
      const reader = {finish};
      const abort = () => finish(Error('Movie request closed.'));
      function finish(error,bytes) {
        signal.removeEventListener('abort',abort);
        job.readers.delete(reader);
        if (error) reject(error);
        else resolve(bytes);
      }
      job.readers.add(reader);
      signal.addEventListener('abort',abort,{once:true});
      pump();
    });
  }

  function pump() {
    if (closed || !ports.size) return;
    // Reserve one request slot for a browser read or seek. Prioritize all reads
    // from the browser before making more speculative requests.
    for (const job of pending.values()) {
      if (active.size>=activeLimit) return;
      if (active.has(job)) continue;
      if (job.readers.size) start(job);
      else pending.delete(job.index);
    }
    for (let index = anchor+1; anchor>=0 && index<=Math.min(lastBlock,anchor+aheadBlocks); index++) {
      if (active.size>=activePrefetchLimit) return;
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
    Promise.resolve().then(() => read(startByte,endByte,job.controller.signal)).then(bytes => {
      if (closed || job.controller.signal.aborted) return;
      if (!(bytes instanceof Uint8Array) || bytes.length!==endByte-startByte) throw Error('The host returned an incomplete movie range.');
      cache.set(job.index,bytes);
      while (cache.size>cacheLimit) cache.delete(cache.keys().next().value);
      for (const reader of job.readers) reader.finish(null,bytes);
    }).catch(error => {
      // A failed speculative read can be retried by the next browser request.
      // Pause lookahead to avoid retrying unavailable data in a tight loop.
      if (!job.controller.signal.aborted) anchor = -1;
      for (const reader of job.readers) reader.finish(error);
    }).finally(() => {
      if (pending.get(job.index)===job) pending.delete(job.index);
      active.delete(job);
      pump();
    });
  }

  function attach(port) {
    const controller = new AbortController();
    let reading = false;
    function detach(notifyWorker = false) {
      if (!ports.delete(detach)) return;
      controller.abort();
      if (notifyWorker) port.postMessage({type:'closed'});
      port.close();
      if (!ports.size) {
        anchor = -1;
        pending.clear();
        for (const job of active) job.controller.abort();
      }
    }
    ports.add(detach);
    port.onmessageerror = () => detach();
    port.onmessage = async ({data}) => {
      if (data?.type==='close') return detach();
      if (data?.type!=='read' || reading) return;
      const {start,end,lookAhead} = data;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start<0 ||
          end>size || end<=start || Math.floor(start/blockSize)!==Math.floor((end-1)/blockSize)) {
        port.postMessage({type:'error',message:'Invalid movie byte range.'});
        return;
      }
      const index = Math.floor(start/blockSize);
      reading = true;
      try {
        const bytes = await block(index,controller.signal,lookAhead);
        if (controller.signal.aborted) return;
        const position = index*blockSize;
        const slice = bytes.slice(start-position,end-position);
        port.postMessage({type:'bytes',bytes:slice},[slice.buffer]);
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
