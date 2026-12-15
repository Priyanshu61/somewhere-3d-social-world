const originalPath = /^\/__cinema_original\/([a-f0-9]{32})$/;
const blockSize = 256 * 1024;
const replyTimeout = 40_000;

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  const match = url.origin === self.location.origin && !url.search && originalPath.exec(url.pathname);
  if (match) event.respondWith(serveMovie(event, match[1]));
});

function parseRange(value, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  if (!match || (!match[1] && !match[2])) return null;
  if (!match[1]) {
    const suffix = Number(match[2]);
    return suffix > 0 ? {start:Math.max(0,size-suffix), end:size} : null;
  }
  const start = Number(match[1]);
  const last = match[2] ? Number(match[2]) : size-1;
  if (!Number.isSafeInteger(start) || start>=size || last<start) return null;
  return {start,end:Math.min(size,last+1)};
}

function connect(client, token, signal) {
  const {port1,port2} = new MessageChannel();
  let waiting, closed = false;

  function close(error = Error('Movie request closed.')) {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort', abort);
    port1.postMessage({type:'close'});
    port1.close();
    if (waiting) {
      clearTimeout(waiting.timer);
      waiting.reject(error);
      waiting = null;
    }
  }
  const abort = () => close(signal.reason);
  signal.addEventListener('abort', abort, {once:true});

  port1.onmessage = ({data}) => {
    if (data?.type==='closed') return close();
    if (!waiting) return;
    const {resolve,reject,timer} = waiting;
    waiting = null;
    clearTimeout(timer);
    if (data?.type==='error') reject(Error(data.message || 'Could not read movie data.'));
    else resolve(data);
  };
  port1.onmessageerror = () => close(Error('The movie range response could not be read.'));

  function exchange(send) {
    return new Promise((resolve,reject) => {
      if (closed || signal.aborted) return reject(Error('Movie request closed.'));
      const timer = setTimeout(() => close(Error('Movie range timed out.')), replyTimeout);
      waiting = {resolve,reject,timer};
      try { send(); } catch (error) { close(error); }
    });
  }

  return {
    info:() => exchange(() => client.postMessage({type:'cinema-original-open',token},[port2])),
    read:(start,end,lookAhead) => exchange(() => port1.postMessage({type:'read',start,end,lookAhead})),
    close
  };
}

async function serveMovie(event, token) {
  const {request,clientId} = event;
  const headers = new Headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  if (request.method!=='GET' && request.method!=='HEAD') {
    headers.set('Allow','GET, HEAD');
    return new Response(null,{status:405,headers});
  }
  // Only the document that owns the file may answer requests for its URL.
  const client = clientId ? await self.clients.get(clientId) : null;
  if (!client || client.type!=='window') return new Response(null,{status:404,headers});
  const channel = connect(client,token,request.signal);
  try {
    const info = await channel.info();
    if (info?.type!=='info' || !Number.isSafeInteger(info.size) || info.size<=0 ||
        !/^video\/[\w.+-]+$/i.test(info.mime)) {
      channel.close();
      return new Response(null,{status:404,headers});
    }
    const {size,mime} = info;
    headers.set('Accept-Ranges','bytes');
    headers.set('Content-Type',mime);
    const range = request.method==='GET' && request.headers.get('Range');
    const selected = range ? parseRange(range,size) : {start:0,end:size};
    if (!selected) {
      channel.close();
      headers.set('Content-Range','bytes */'+size);
      return new Response(null,{status:416,headers});
    }
    const {start,end} = selected;
    headers.set('Content-Length',String(end-start));
    if (range) headers.set('Content-Range','bytes '+start+'-'+(end-1)+'/'+size);
    if (request.method==='HEAD') {
      channel.close();
      return new Response(null,{status:200,headers});
    }
    let offset = start;
    const lookAhead = end-start>2*blockSize;
    const stream = new ReadableStream({
      async pull(controller) {
        // Stop at every aligned block boundary, including the partial first or last block.
        const next = Math.min(end,(Math.floor(offset/blockSize)+1)*blockSize);
        try {
          const data = await channel.read(offset,next,lookAhead);
          if (data?.type!=='bytes' || !(data.bytes instanceof Uint8Array) || data.bytes.length!==next-offset) {
            throw Error('Incomplete movie range.');
          }
          controller.enqueue(data.bytes);
          offset = next;
          if (offset===end) {
            controller.close();
            channel.close();
          }
        } catch (error) {
          channel.close();
          controller.error(error);
        }
      },
      cancel:() => channel.close()
    });
    return new Response(stream,{status:range ? 206 : 200,headers});
  } catch {
    channel.close();
    return new Response(null,{status:503,headers});
  }
}
