const signalType = 'cinema-original';
const channelLabel = 'somewhere-original-v1';
const iceServers = [{urls:['stun:stun.cloudflare.com:3478','stun:stun.l.google.com:19302']}];
const blockLimit = 1024*1024;
const chunkLimit = 60*1024;
const bufferedLimit = 384*1024;
const maxPending = 8; // also supports an in-progress handoff from the relay
const timeout = 18000;
const headerSize = 8;

const validMovieId = value => typeof value==='string' &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const validRequestId = value => Number.isInteger(value) && value>0 && value<=0xffffffff;
const abortError = () => new DOMException('Movie request canceled.','AbortError');
const unavailable = () => new Error('The host’s movie is no longer available.');

function validRange(start,end) {
  return Number.isSafeInteger(start) && start>=0 && Number.isSafeInteger(end) &&
    end>start && end-start<=blockLimit;
}

function waitForCapacity(channel,signal) {
  if (channel.readyState!=='open' || signal.aborted) return Promise.reject(abortError());
  if (channel.bufferedAmount<=bufferedLimit) return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const release=()=>{
      clearTimeout(timer);
      channel.removeEventListener('bufferedamountlow',ready);
      signal.removeEventListener('abort',canceled);
    };
    const ready=()=>{release();resolve();};
    const canceled=()=>{release();reject(abortError());};
    const timer=setTimeout(()=>{
      release();
      reject(new Error('The movie connection stopped responding.'));
    },timeout);
    channel.addEventListener('bufferedamountlow',ready,{once:true});
    signal.addEventListener('abort',canceled,{once:true});
  });
}

export function createOriginalMoviePeer({client,inCinema,getSource,onDisconnect=()=>{},onPlayback=()=>{}}) {
  let viewer=null;
  const hosting=new Map();
  const isHost=()=>!!client.user && client.room?.hostId===client.user.id;
  const isApproved=id=>client.room?.members.some(member=>member.id===id && member.state==='approved');
  const sameRoom=peer=>client.connected && client.room?.id===peer.room && isApproved(peer.id);

  function sourceFor(movieId) {
    const source=getSource(movieId);
    return source?.id===movieId && Number.isSafeInteger(source.size) &&
      source.size>0 && source.blob?.size===source.size ? source : null;
  }

  function send(peer,action,extra={}) {
    if (!sameRoom(peer)) return Promise.resolve(false);
    const data={type:signalType,to:peer.id,movie:peer.movie,link:peer.link,action,...extra};
    const sent=peer.sending.then(()=>sameRoom(peer) && client.send(data));
    peer.sending=sent.catch(()=>false);
    return peer.sending;
  }

  function finishRead(peer,id,failure) {
    const request=peer.requests.get(id);
    if (!request) return;
    peer.requests.delete(id);
    clearTimeout(request.timer);
    request.signal?.removeEventListener('abort',request.abort);
    if (failure) request.reject(failure);
    else request.resolve(request.bytes);
  }

  function end(peer,reason,notify=false) {
    if (!peer || peer.closed) return;
    peer.closed=true;
    const viewerEnded=viewer===peer;
    if (viewerEnded) viewer=null;
    if (hosting.get(peer.id)===peer) hosting.delete(peer.id);
    clearTimeout(peer.timer);
    clearTimeout(peer.networkTimer);
    peer.connectSignal?.removeEventListener('abort',peer.abortConnect);
    peer.stop.abort();
    for (const request of peer.requests.values()) request.cancel?.abort();
    if (viewerEnded) {
      for (const id of peer.requests.keys()) finishRead(peer,id,reason || abortError());
      if (!peer.open) peer.reject(reason || abortError());
    }
    peer.requests.clear();
    peer.channel?.close();
    peer.pc.close();
    if (viewerEnded && peer.open && notify) onDisconnect(reason);
  }

  function closePeer(peer,reason) {
    if (!peer || peer.closed) return;
    send(peer,'end');
    end(peer,reason);
  }

  function makePeer({id,movie,link}) {
    const peer={id,movie,link,room:client.room.id,pc:new RTCPeerConnection({iceServers}),
      sending:Promise.resolve(),receiving:Promise.resolve(),pendingIce:[],requests:new Map(),
      stop:new AbortController(),nextRead:0,open:false,closed:false};
    const fail=()=>end(peer,new Error('The direct movie connection was lost.'),true);
    peer.pc.onicecandidate=event=>{
      if (event.candidate && !peer.closed) send(peer,'ice',{candidate:event.candidate.toJSON()});
    };
    peer.pc.onconnectionstatechange=()=>{
      if (peer.closed) return;
      clearTimeout(peer.networkTimer);
      if (peer.pc.connectionState==='failed') fail();
      else if (peer.pc.connectionState==='disconnected') peer.networkTimer=setTimeout(fail,6500);
    };
    peer.timer=setTimeout(()=>end(peer,new Error('Couldn’t connect to the host for original-quality playback.')),timeout);
    return peer;
  }

  function sendControl(peer,message) {
    try {
      peer.channel.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  function touchRead(peer,id,request) {
    clearTimeout(request.timer);
    request.timer=setTimeout(()=>{
      sendControl(peer,{op:'cancel',id});
      finishRead(peer,id,new Error('The host’s movie data is arriving too slowly.'));
    },timeout);
  }

  function read(peer,start,endOffset,signal) {
    if (signal?.aborted) return Promise.reject(abortError());
    if (!peer.open || peer.closed || !sameRoom(peer) || !inCinema()) return Promise.reject(unavailable());
    if (!validRange(start,endOffset) || peer.requests.size>=maxPending) {
      return Promise.reject(new RangeError('Movie read exceeds the available range or request limit.'));
    }
    const id=++peer.nextRead;
    return new Promise((resolve,reject)=>{
      const request={bytes:new Uint8Array(endOffset-start),offset:0,signal,resolve,reject};
      request.abort=()=>{
        sendControl(peer,{op:'cancel',id});
        finishRead(peer,id,abortError());
      };
      peer.requests.set(id,request);
      signal?.addEventListener('abort',request.abort,{once:true});
      touchRead(peer,id,request);
      if (!sendControl(peer,{op:'read',id,start,end:endOffset})) finishRead(peer,id,unavailable());
    });
  }

  // When a direct route is in use, deliver controls on that route too. A
  // delayed room snapshot cannot override a more recent play/pause or seek.
  function sendPlayback(movie,data) {
    if (!hosting.size || !movie || !isHost() || !inCinema()) return;
    const {session,revision,seek,time,loop,paused,playback}=data;
    for (const peer of hosting.values()) {
      if (peer.open && peer.movie===movie && sameRoom(peer)) {
        sendControl(peer,{op:'playback',session,revision,seek,time,loop,paused,playback,sentAt:Date.now()});
      }
    }
  }

  function receiveBytes(peer,message) {
    if (typeof message==='string') {
      if (message.length>320) return;
      try {
        const {op,id,session,revision,seek,time,loop,paused,playback,sentAt}=JSON.parse(message);
        if (op==='error' && validRequestId(id)) finishRead(peer,id,unavailable());
        if (op==='playback' && validMovieId(session) && Number.isSafeInteger(revision) &&
            Number.isSafeInteger(seek) && Number.isFinite(time) && time>=0 &&
            typeof loop==='boolean' && typeof paused==='boolean' && Number.isSafeInteger(sentAt) &&
            ['playing','paused','ended','buffering','seeking'].includes(playback)) {
          onPlayback(peer.movie,{session,revision,seek,time,loop,paused,playback,sentAt});
        }
      } catch {}
      return;
    }
    if (!(message instanceof ArrayBuffer) || message.byteLength<=headerSize ||
        message.byteLength>headerSize+chunkLimit) return;
    const header=new DataView(message);
    const id=header.getUint32(0), offset=header.getUint32(4);
    const request=peer.requests.get(id);
    if (!request) return;
    const chunk=new Uint8Array(message,headerSize);
    if (offset!==request.offset || offset+chunk.length>request.bytes.length) {
      sendControl(peer,{op:'cancel',id});
      finishRead(peer,id,new Error('The host sent an inconsistent movie byte range.'));
      return;
    }
    request.bytes.set(chunk,offset);
    request.offset+=chunk.length;
    if (request.offset===request.bytes.length) finishRead(peer,id);
    else touchRead(peer,id,request);
  }

  async function pumpHost(peer) {
    if (peer.pumping || peer.closed) return;
    peer.pumping=true;
    try {
      for (const [id,request] of peer.requests) {
        const source=sourceFor(peer.movie);
        if (peer.closed) break;
        if (!sameRoom(peer) || !isHost() || !inCinema() || !source) {
          end(peer,unavailable());
          break;
        }
        try {
          const signal=request.cancel.signal;
          const file=source.blob;
          const negotiatedSize=peer.pc.sctp?.maxMessageSize || chunkLimit+headerSize;
          const chunkSize=Math.min(chunkLimit,negotiatedSize-headerSize);
          if (chunkSize<=0) throw unavailable();
          const bytes=new Uint8Array(await file.slice(request.start,request.end).arrayBuffer());
          for (let offset=0;offset<bytes.length;offset+=chunkSize) {
            await waitForCapacity(peer.channel,signal);
            if (signal.aborted || peer.closed) break;
            if (!sameRoom(peer) || !isHost() || !inCinema() || sourceFor(peer.movie)?.blob!==file) throw unavailable();
            const chunk=bytes.subarray(offset,offset+chunkSize);
            const data=new Uint8Array(headerSize+chunk.byteLength);
            const header=new DataView(data.buffer);
            header.setUint32(0,id);
            header.setUint32(4,offset);
            data.set(chunk,headerSize);
            peer.channel.send(data);
          }
        } catch (error) {
          if (!peer.closed && error?.name!=='AbortError') sendControl(peer,{op:'error',id});
        } finally {
          if (peer.requests.get(id)===request) peer.requests.delete(id);
        }
      }
    } finally {
      peer.pumping=false;
    }
  }

  function receiveRequest(peer,message) {
    if (typeof message!=='string' || message.length>160 || !sameRoom(peer) || !isHost()) return;
    let control;
    try { control=JSON.parse(message); } catch { return; }
    if (!validRequestId(control?.id)) return;
    const {op,id,start,end:stop}=control;
    if (op==='cancel') {
      peer.requests.get(id)?.cancel.abort();
      peer.requests.delete(id);
      return;
    }
    if (op!=='read' || peer.requests.has(id)) return;
    const source=sourceFor(peer.movie);
    if (!source || !inCinema() || !validRange(start,stop) || stop>source.size || peer.requests.size>=maxPending) {
      sendControl(peer,{op:'error',id});
      return;
    }
    peer.requests.set(id,{start,end:stop,cancel:new AbortController()});
    pumpHost(peer);
  }

  function attachChannel(peer,channel,host) {
    if (peer.closed || peer.channel || channel.label!==channelLabel) {
      channel.close();
      return;
    }
    peer.channel=channel;
    channel.binaryType='arraybuffer';
    channel.bufferedAmountLowThreshold=bufferedLimit;
    const fail=()=>end(peer,new Error('The direct movie connection was closed.'),true);
    channel.onclose=fail;
    channel.onerror=fail;
    channel.onmessage=event=>{
      if (!peer.closed && sameRoom(peer)) {
        if (host) receiveRequest(peer,event.data);
        else receiveBytes(peer,event.data);
      }
    };
    const ready=()=>{
      if (peer.closed || !sameRoom(peer) || !inCinema()) return end(peer,unavailable());
      peer.open=true;
      clearTimeout(peer.timer);
      if (!host) peer.resolve({
        read:(start,endOffset,signal)=>read(peer,start,endOffset,signal),
        close:()=>closePeer(peer)
      });
    };
    if (channel.readyState==='open') ready();
    else channel.onopen=ready;
  }

  let latestConnect=0;
  async function connect(movieId,signal) {
    if (signal?.aborted) throw abortError();
    const id=client.room?.hostId;
    if (!client.connected || isHost() || !isApproved(id) || !inCinema() || !validMovieId(movieId)) throw unavailable();
    closePeer(viewer);
    const peer=viewer=makePeer({id,movie:movieId,link:crypto.randomUUID()});
    peer.connectSignal=signal;
    peer.abortConnect=()=>closePeer(peer,abortError());
    signal?.addEventListener('abort',peer.abortConnect,{once:true});
    peer.pc.ondatachannel=event=>attachChannel(peer,event.channel,false);
    return new Promise((resolve,reject)=>{
      Object.assign(peer,{resolve,reject});
      const attempt=latestConnect=Math.max(latestConnect+1,Date.now());
      send(peer,'request',{attempt}).then(ok=>{
        if (!ok) end(peer,unavailable());
      });
    });
  }

  async function accept(data,from) {
    const last=hosting.get(from);
    if (last && (last.link===data.link || last.attempt>=data.attempt)) return;
    const source=sourceFor(data.movie);
    if (!source || !inCinema()) {
      await send({id:from,room:client.room.id,movie:data.movie,link:data.link,sending:Promise.resolve()},'end');
      return;
    }
    end(last);
    let peer;
    try {
      peer=makePeer({id:from,movie:data.movie,link:data.link});
      peer.attempt=data.attempt;
      hosting.set(from,peer);
      attachChannel(peer,peer.pc.createDataChannel(channelLabel),true);
      await peer.pc.setLocalDescription(await peer.pc.createOffer());
      if (!peer.closed && !await send(peer,'offer',{description:peer.pc.localDescription.toJSON()})) end(peer,unavailable());
    } catch {
      end(peer,unavailable());
    }
  }

  async function negotiate(peer,data,host) {
    if (peer.closed || !sameRoom(peer)) return;
    if (data.action==='ice') {
      const candidate=data.candidate;
      if (typeof candidate?.candidate!=='string' || candidate.candidate.length>2048) return;
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(candidate).catch(()=>{});
      else if (peer.pendingIce.length<64) peer.pendingIce.push(candidate);
      return;
    }
    const expected=host?'answer':'offer';
    if (data.action!==expected || data.description?.type!==expected ||
        typeof data.description.sdp!=='string' || data.description.sdp.length>12000 ||
        peer.pc.remoteDescription) return;
    await peer.pc.setRemoteDescription(data.description);
    for (const candidate of peer.pendingIce.splice(0)) await peer.pc.addIceCandidate(candidate).catch(()=>{});
    if (!host && !peer.closed) {
      await peer.pc.setLocalDescription(await peer.pc.createAnswer());
      if (!peer.closed && !await send(peer,'answer',{description:peer.pc.localDescription.toJSON()})) end(peer,unavailable());
    }
  }

  window.addEventListener('room-data',event=>{
    const {from,data}=event.detail;
    if (data?.type!==signalType || data.to!==client.user?.id || !isApproved(from) ||
        !validMovieId(data.movie) || !validMovieId(data.link)) return;
    const host=isHost();
    if (host && data.action==='request' && Number.isSafeInteger(data.attempt)) {
      accept(data,from).catch(()=>{});
      return;
    }
    const peer=host?hosting.get(from):viewer;
    if (!peer || peer.id!==from || peer.link!==data.link || peer.movie!==data.movie) return;
    if (data.action==='end') {
      end(peer,unavailable(),true);
      return;
    }
    peer.receiving=peer.receiving.then(()=>negotiate(peer,data,host)).catch(()=>end(peer,unavailable(),true));
  });

  function close() {
    closePeer(viewer);
  }
  function closeHost() {
    for (const peer of hosting.values()) closePeer(peer,unavailable());
  }
  for (const event of ['pagehide','room-left','room-ready','room-disconnected']) {
    window.addEventListener(event,()=>{
      end(viewer,unavailable(),event==='room-disconnected');
      closeHost();
    });
  }
  window.addEventListener('room-roster',()=>{
    if (viewer && !sameRoom(viewer)) end(viewer,unavailable(),true);
    for (const peer of hosting.values()) if (!sameRoom(peer)) end(peer,unavailable());
  });

  return {connect,close,closeHost,sendPlayback};
}
