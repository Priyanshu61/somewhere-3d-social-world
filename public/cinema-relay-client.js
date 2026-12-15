import {newRoomKey} from './room-crypto.js';
import {blockBytes,movieCipher} from './cinema-packets.js';

const routeType='cinema-route';
const canceled=()=>new DOMException('Movie request canceled.','AbortError');
const interrupted=()=>Error('Movie relay interrupted.');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function openSocket(room,movie,signal) {
  return new Promise((resolve,reject)=>{
    if (signal.aborted) return reject(canceled());
    const url=new URL('/api/cinema',location.href);
    url.protocol=location.protocol==='https:'?'wss:':'ws:';
    url.searchParams.set('room',room);
    url.searchParams.set('movie',movie);
    const ws=new WebSocket(url);
    ws.binaryType='arraybuffer';
    const stop=()=>{ws.close();reject(interrupted());};
    const timer=setTimeout(stop,15_000);
    signal.addEventListener('abort',stop,{once:true});
    ws.onopen=()=>{
      clearTimeout(timer);
      resolve(ws);
    };
    ws.addEventListener('close',()=>{
      clearTimeout(timer);
      signal.removeEventListener('abort',stop);
      reject(interrupted());
    },{once:true});
  });
}

// One bounded upload queue for the room. The server coalesces overlapping reads
// from multiple guests. A seek cancels unsent blocks before reading the new ones.
function publish(ws,cipher,getFile) {
  const queue=new Set();
  let sending=false;
  async function pump() {
    if (sending) return;
    sending=true;
    try {
      while (ws.readyState===1 && queue.size) {
        if (ws.bufferedAmount>2*blockBytes) {
          await sleep(12);
          continue;
        }
        const index=queue.values().next().value;
        const start=index*blockBytes, file=getFile();
        if (!file) return ws.close();
        try {
          const bytes=await file.slice(start,start+blockBytes).arrayBuffer();
          if (!queue.has(index)) continue;
          const packet=await cipher.seal(index,bytes);
          if (ws.readyState!==1 || getFile()!==file) return ws.close();
          if (queue.delete(index)) ws.send(packet);
        } catch {
          if (queue.delete(index) && ws.readyState===1) ws.send(JSON.stringify({op:'error',index}));
        }
      }
    } finally { sending=false; }
  }
  ws.onmessage=({data})=>{
    if (typeof data!=='string' || data.length>128) return;
    let msg;
    try { msg=JSON.parse(data); } catch { return; }
    const index=msg?.index;
    if (!Number.isSafeInteger(index) || index<0) return;
    if (msg.op==='cancel') queue.delete(index);
    if (msg.op==='read') {
      if (queue.size>=80) return ws.close();
      queue.add(index);
      pump().catch(()=>ws.close());
    }
  };
}

function subscribe(ws,cipher,movie) {
  const reads=new Map();
  let idle;
  const send=(op,index)=>ws.send(JSON.stringify({op,index}));
  const close=()=>{
    clearTimeout(idle);
    for (const job of reads.values()) job.finish(interrupted());
    ws.close();
  };
  function watchProgress() {
    clearTimeout(idle);
    // The last block in a full queue can take much longer than the first.
    // Time out the connection only when it stops delivering requested data.
    if (reads.size) idle=setTimeout(close,12_000);
  }
  ws.onclose=close;
  ws.onmessage=async ({data})=>{
    try {
      if (typeof data==='string') {
        const {op,index}=JSON.parse(data);
        if (op==='error') reads.get(index)?.finish(interrupted());
        return;
      }
      const index=new DataView(data).getUint32(0);
      const job=reads.get(index);
      if (job) {
        job.finish(null,await cipher.open(data));
        watchProgress();
      }
    } catch { close(); }
  };
  return {
    close,
    read(start,end,signal) {
      const index=start/blockBytes;
      if (signal.aborted) return Promise.reject(canceled());
      if (ws.readyState!==1 || !Number.isInteger(index) || reads.has(index) ||
          end!==Math.min(start+blockBytes,movie.size)) return Promise.reject(interrupted());
      return new Promise((resolve,reject)=>{
        const job={finish};
        function finish(error,bytes) {
          if (reads.get(index)!==job) return;
          reads.delete(index);
          if (!reads.size) clearTimeout(idle);
          signal.removeEventListener('abort',abort);
          if (error) reject(error);
          else resolve(bytes);
        }
        function abort() {
          finish(canceled());
          if (ws.readyState===1) send('cancel',index);
        }
        reads.set(index,job);
        if (reads.size===1) watchProgress();
        signal.addEventListener('abort',abort,{once:true});
        send('read',index);
      });
    }
  };
}

export function createMovieRelay({client,inCinema,getSource}) {
  let host=null;
  function closeHost() {
    host?.stop.abort();
    host=null;
  }
  function currentFile(state) {
    if (host===state && client.connected && inCinema() && client.room?.id===state.room &&
        client.user?.id===client.room.hostId) return getSource(state.movie.id)?.blob;
  }
  async function serve(state) {
    const {room,movie,secret,stop}=state;
    const [ws,cipher]=await Promise.all([
      openSocket(room,movie.id,stop.signal),movieCipher(secret,room,movie)
    ]);
    if (!currentFile(state) || ws.readyState!==1) throw interrupted();
    ws.onclose=()=>{if (host===state) closeHost();};
    publish(ws,cipher,()=>currentFile(state));
  }
  function prepareHost(movieId) {
    const movie=client.connected && inCinema() && getSource(movieId);
    if (!movie || client.room?.hostId!==client.user?.id) return null;
    if (host?.movie!==movie) {
      closeHost();
      const state=host={movie,room:client.room.id,secret:newRoomKey(),stop:new AbortController()};
      state.ready=serve(state).catch(()=>{if (host===state) closeHost();});
    }
    return host;
  }
  async function handleRequest({detail:{data,from}}) {
    if (data?.type!==routeType || data.action!=='request' || !client.connected ||
        data.to!==client.user?.id || data.to!==client.room?.hostId ||
        !client.room.members.some(m=>m.id===from && m.state==='approved') ||
        typeof data.link!=='string' || !/^[a-f0-9-]{36}$/.test(data.link)) return;
    const state=prepareHost(data.movie);
    let secret=null;
    if (state) {
      await state.ready;
      if (currentFile(state)) secret=state.secret;
    }
    if (client.room?.hostId===data.to) {
      await client.send({type:routeType,action:'ready',to:from,link:data.link,movie:data.movie,secret}).catch(()=>{});
    }
  }
  window.addEventListener('room-data',handleRequest);
  for (const event of ['room-left','room-ready','room-disconnected','pagehide']) window.addEventListener(event,closeHost);

  async function connect(movie,signal) {
    if (signal.aborted || !client.connected || !inCinema()) throw canceled();
    const {id:room,hostId}=client.room;
    const link=crypto.randomUUID();
    // Request the ephemeral movie key via the existing encrypted room, keeping
    // it out of the WebSocket URL, the relay packets and server storage.
    const secret=await new Promise((resolve,reject)=>{
      const expired=()=>finish(null);
      const timer=setTimeout(expired,20_000);
      function finish(value) {
        clearTimeout(timer);
        signal.removeEventListener('abort',expired);
        window.removeEventListener('room-data',answer);
        if (value) resolve(value);
        else reject(interrupted());
      }
      function answer({detail:{data,from}}) {
        if (from===hostId && data?.type===routeType && data.link===link && data.action==='ready' &&
            data.movie===movie.id && data.to===client.user?.id) finish(data.secret);
      }
      signal.addEventListener('abort',expired,{once:true});
      window.addEventListener('room-data',answer);
      client.send({type:routeType,action:'request',to:hostId,movie:movie.id,link})
        .then(sent=>{if (!sent) expired();}).catch(expired);
    });
    const cipher=await movieCipher(secret,room,movie);
    const ws=await openSocket(room,movie.id,signal);
    return subscribe(ws,cipher,movie);
  }
  return {connect,prepareHost,closeHost};
}
