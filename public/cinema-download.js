const signalType = 'cinema-download';
const ice = {iceServers:[{urls:['stun:stun.cloudflare.com:3478','stun:stun.l.google.com:19302']}]};
const label = 'somewhere-movie-file-v1';
const maxMovieSize = 10_000_000_000;
const legacyChunk = 32 * 1024;
const legacyWindow = 1024 * 1024;
const maxChunk = 64 * 1024;
const windowSize = 8 * 1024 * 1024;
const readSize = 1024 * 1024;
const writeSize = 512 * 1024;
const lowBuffer = 1024 * 1024;
const highBuffer = 2 * 1024 * 1024;
const connectTimeout = 25_000;
const idleTimeout = 45_000;
const saveTimeout = 120_000;
const validId = value => typeof value==='string' && /^[0-9a-f-]{36}$/.test(value);

function validMovie(movie) {
  return validId(movie?.id) && Number.isSafeInteger(movie.size) && movie.size>0 && movie.size<=maxMovieSize &&
    typeof movie.mime==='string' && movie.mime.startsWith('video/');
}

function readControl(value) {
  if (typeof value!=='string' || value.length>256) throw new Error('Unexpected movie transfer message.');
  const control = JSON.parse(value);
  if (!control || typeof control!=='object') throw new Error('Unexpected movie transfer message.');
  return control;
}

export function createCinemaDownload({client,inCinema,onProgress,openDestination,onComplete,onError,onTransferChange=()=>{}}) {
  let source = null;
  let outgoing = null;
  let incoming = null;

  const isHost = () => !!client.user && client.room?.hostId===client.user.id;
  const activeRoom = peer => client.connected && client.room?.id===peer.room;
  const updateTransfer = () => onTransferChange(!!(incoming || outgoing));

  function signal(peer,action,extra={}) {
    if (!activeRoom(peer)) return Promise.resolve(false);
    return client.send({type:signalType,action,to:peer.id,movie:peer.movie,link:peer.link,...extra}).catch(()=>false);
  }

  function makePeer(details,fail) {
    const pc = new RTCPeerConnection(ice);
    const peer = {...details,pc,pendingIce:[],signals:Promise.resolve(),fail};
    pc.onicecandidate = event=>{
      if (!peer.closed && event.candidate) signal(peer,'ice',{candidate:event.candidate.toJSON()});
    };
    pc.onconnectionstatechange = ()=>{
      if (!peer.closed && pc.connectionState==='failed') peer.fail('The direct connection was interrupted. Try the movie download again.');
    };
    return peer;
  }

  function closePeer(peer) {
    peer.closed = true;
    clearTimeout(peer.timer);
    peer.channel?.close();
    peer.pc?.close();
  }

  function arm(peer,timeout,message) {
    clearTimeout(peer.timer);
    peer.timer = setTimeout(()=>peer.fail(message),timeout);
  }

  function abortDestination(peer) {
    if (peer.destination && !peer.aborting) {
      peer.aborting = Promise.resolve().then(()=>peer.destination.abort()).catch(()=>{});
    }
  }

  function endIncoming(message,announce=true) {
    const peer = incoming;
    if (!peer) return;
    incoming = null;
    updateTransfer();
    if (announce && peer.requested) signal(peer,'cancel');
    peer.controller.abort();
    closePeer(peer);
    abortDestination(peer);
    if (message) onError(message);
  }

  function endOutgoing(reason) {
    const peer = outgoing;
    if (!peer) return;
    outgoing = null;
    updateTransfer();
    if (reason) signal(peer,'end',{reason});
    closePeer(peer);
  }

  function setSource(next) {
    if (source===next) return;
    if (source && next?.id===source.id && next.blob===source.blob) return;
    endOutgoing('changed');
    source = validMovie(next) && next.blob instanceof Blob && next.blob.size===next.size ? next : null;
  }

  function watchChannel(peer,channel) {
    peer.channel = channel;
    channel.binaryType = 'arraybuffer';
    channel.onclose = ()=>{
      if (peer.closed || peer.ended) return;
      // A room signal may be traveling separately with a more specific reason.
      arm(peer,1500,'The direct connection closed before the movie was saved. Try again.');
    };
    channel.onerror = ()=>{
      if (!peer.closed && !peer.ended) peer.fail('The direct connection was interrupted. Try the movie download again.');
    };
  }

  function sendControl(peer,control) {
    peer.channel.send(JSON.stringify(control));
  }

  function offerToViewer(peer) {
    const channel = peer.pc.createDataChannel(label,{ordered:true});
    watchChannel(peer,channel);
    channel.bufferedAmountLowThreshold = lowBuffer;
    channel.onopen = ()=>{
      if (peer.closed) return;
      arm(peer,idleTimeout,'The viewer did not start receiving the movie.');
      try {
        sendControl(peer,{type:'file',id:peer.movie,size:peer.source.size});
      } catch {
        peer.fail('The direct connection closed before the movie was sent.');
      }
    };
    channel.onmessage = event=>{
      if (peer.closed) return;
      try {
        const ack = readControl(event.data);
        if (ack.type!=='ack' || !Number.isSafeInteger(ack.bytes) ||
            ack.bytes<peer.acked || ack.bytes>peer.sent) throw new Error();
        if (peer.ready && ack.bytes===peer.acked) return;
        if (!peer.ready) {
          // Older viewers omit these fields and still use the original limits.
          peer.window = ack.window===windowSize ? windowSize : legacyWindow;
          peer.maxChunk = ack.chunk===maxChunk ? maxChunk : legacyChunk;
        }
        peer.ready = true;
        peer.acked = ack.bytes;
        if (peer.acked===peer.source.size) {
          arm(peer,saveTimeout,'The viewer did not finish saving the movie.');
        } else arm(peer,idleTimeout,'The viewer stopped receiving the movie.');
        pump(peer);
      } catch {
        peer.fail('The viewer could not receive this movie.');
      }
    };
    channel.onbufferedamountlow = ()=>pump(peer);
  }

  async function pump(peer) {
    if (peer.running || peer.closed || !peer.ready || peer.done || peer.channel.readyState!=='open') return;
    peer.running = true;
    const {channel,source:file} = peer;
    const limit = peer.pc.sctp?.maxMessageSize;
    const chunkSize = limit>0 ? Math.min(peer.maxChunk,limit) : peer.maxChunk;
    try {
      while (!peer.closed && peer.sent<file.size && channel.bufferedAmount<highBuffer) {
        const credit = peer.acked+peer.window-peer.sent;
        if (credit<Math.min(chunkSize,file.size-peer.sent)) break;
        if (!peer.readBuffer || peer.readOffset===peer.readBuffer.byteLength) {
          const end = Math.min(file.size,peer.sent+readSize);
          const bytes = await file.blob.slice(peer.sent,end).arrayBuffer();
          if (peer.closed) return;
          if (bytes.byteLength!==end-peer.sent) throw new Error('The movie file changed while it was being read.');
          peer.readBuffer = new Uint8Array(bytes);
          peer.readOffset = 0;
        }
        const length = Math.min(chunkSize,peer.readBuffer.byteLength-peer.readOffset);
        channel.send(peer.readBuffer.subarray(peer.readOffset,peer.readOffset+length));
        peer.readOffset += length;
        peer.sent += length;
      }
      if (!peer.closed && peer.sent===file.size) {
        peer.done = true;
        peer.readBuffer = null;
        sendControl(peer,{type:'end'});
      }
    } catch {
      if (!peer.closed) peer.fail('The movie could not be read or sent. Ask the host to choose it again.');
    } finally {
      peer.running = false;
    }
  }

  function reportProgress(peer,force=false) {
    const now = performance.now();
    if (force || now-peer.reportedAt>=150) {
      peer.reportedAt = now;
      onProgress(peer.written,peer.offer.size);
    }
  }

  async function saveIncoming(peer) {
    if (peer.closed || peer.finishing) return;
    if (peer.written!==peer.offer.size || peer.received!==peer.offer.size) {
      peer.fail('The transfer ended before the entire movie arrived. Try again.');
      return;
    }
    peer.finishing = true;
    arm(peer,saveTimeout,'Saving the completed movie timed out. Free up disk space and try again.');
    reportProgress(peer,true);
    try {
      const blob = await peer.destination.finish();
      if (peer.closed) return;
      if (!(blob instanceof Blob) || blob.size!==peer.offer.size) {
        throw new Error('The saved movie has the wrong size. Try the download again.');
      }
      await onComplete(peer.offer,blob,peer.destination,peer.controller.signal);
      if (peer.closed) return;
      signal(peer,'saved');
      incoming = null;
      updateTransfer();
      closePeer(peer);
    } catch (error) {
      if (!peer.closed) peer.fail(error?.message || 'Could not finish saving the movie.');
    }
  }

  function flushBatch(peer) {
    if (!peer.batchBytes) return;
    const batch = peer.batch.subarray(0,peer.batchBytes);
    peer.batch = null;
    peer.batchBytes = 0;
    peer.writes = peer.writes.then(async()=>{
      if (peer.closed) return;
      await peer.destination.write(batch);
      if (peer.closed) return;
      peer.written += batch.byteLength;
      arm(peer,idleTimeout,'The host stopped sending the movie. Try again.');
      reportProgress(peer);
      if (peer.channel.readyState==='open') sendControl(peer,{type:'ack',bytes:peer.written});
    }).catch(error=>{
      if (!peer.closed) peer.fail(error?.name==='QuotaExceededError' ? error :
        'Could not write the movie to your device. Check the available disk space.');
    });
  }

  function receiveChannel(peer,channel) {
    watchChannel(peer,channel);
    channel.onopen = ()=>{
      if (!peer.closed) arm(peer,idleTimeout,'The host did not start sending the movie. Try again.');
    };
    channel.onmessage = event=>{
      if (peer.closed) return;
      try {
        if (typeof event.data==='string') {
          const control = readControl(event.data);
          if (control.type==='file' && !peer.begun && control.id===peer.movie && control.size===peer.offer.size) {
            peer.begun = true;
            sendControl(peer,{type:'ack',bytes:0,window:windowSize,chunk:maxChunk});
            arm(peer,idleTimeout,'No movie data arrived from the host. Try again.');
          } else if (control.type==='end' && peer.begun && !peer.ended) {
            peer.ended = true;
            flushBatch(peer);
            peer.writes = peer.writes.then(()=>saveIncoming(peer));
          } else throw new Error();
          return;
        }
        if (!peer.begun || peer.ended || !(event.data instanceof ArrayBuffer)) throw new Error();
        const size = event.data.byteLength;
        if (!size || size>maxChunk || peer.received+size>peer.offer.size ||
            peer.received-peer.written+size>windowSize) throw new Error();
        peer.received += size;
        peer.batch ??= new Uint8Array(Math.min(writeSize+maxChunk,peer.offer.size-peer.received+size));
        peer.batch.set(new Uint8Array(event.data),peer.batchBytes);
        peer.batchBytes += size;
        if (peer.batchBytes>=writeSize || peer.received===peer.offer.size) flushBatch(peer);
      } catch {
        peer.fail('The movie transfer sent unexpected data. Try again.');
      }
    };
  }

  async function start(offer) {
    if (incoming) return false;
    if (!validMovie(offer) || isHost() || !inCinema() || !client.connected) {
      onError('Join the cinema with your host before downloading the movie.');
      return false;
    }
    if (typeof RTCPeerConnection!=='function') {
      onError('This browser cannot connect directly to download the movie.');
      return false;
    }
    const details = {
      id:client.room.hostId,movie:offer.id,link:crypto.randomUUID(),room:client.room.id,
      offer,controller:new AbortController(),writes:Promise.resolve(),
      written:0,received:0,batchBytes:0,reportedAt:0
    };
    let peer;
    try {
      peer = incoming = makePeer(details,message=>{if (incoming===peer) endIncoming(message);});
      updateTransfer();
      peer.destination = await openDestination(offer,peer.link);
      if (peer.closed) {
        abortDestination(peer);
        return false;
      }
      if (!activeRoom(peer) || !inCinema()) {
        endIncoming('Download canceled because you left the cinema.');
        return false;
      }
      peer.pc.ondatachannel = event=>{
        if (peer.closed || peer.channel || event.channel.label!==label) {
          event.channel.close();
          return;
        }
        receiveChannel(peer,event.channel);
      };
      reportProgress(peer,true);
      if (peer.closed) return false;
      arm(peer,connectTimeout,'Couldn’t connect directly to the host. Try the download again.');
      peer.requested = true;
      if (!await signal(peer,'request') && !peer.closed) {
        endIncoming('Could not request the movie. Reconnect to your room and try again.');
        return false;
      }
      return !peer.closed;
    } catch (error) {
      if (!peer) onError(error?.message || 'Could not start the movie download.');
      else if (incoming===peer) endIncoming(error?.name==='QuotaExceededError' ? error :
        error?.message || 'Could not open a place to save the movie.');
      return false;
    }
  }

  async function acceptRequest(id,data) {
    const details = {id,movie:data.movie,link:data.link,room:client.room.id};
    if (!source || source.id!==data.movie) return signal(details,'end',{reason:'changed'});
    if (outgoing) {
      if (outgoing.id===id && outgoing.link===data.link) return;
      return signal(details,'end',{reason:'busy'});
    }
    let peer;
    try {
      peer = outgoing = makePeer({...details,source,sent:0,acked:0},()=>{
        if (outgoing===peer) endOutgoing('network');
      });
      updateTransfer();
      offerToViewer(peer);
      arm(peer,connectTimeout,'The viewer could not connect to the host.');
      await peer.pc.setLocalDescription(await peer.pc.createOffer());
      if (!peer.closed && !await signal(peer,'offer',{description:peer.pc.localDescription.toJSON()})) peer.fail();
    } catch {
      if (peer) peer.fail();
      else signal(details,'end',{reason:'network'});
    }
  }

  async function applySignal(peer,data,host) {
    if (peer.closed) return;
    if (data.action==='ice') {
      if (typeof data.candidate?.candidate!=='string' || data.candidate.candidate.length>4096) return;
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate);
      else if (peer.pendingIce.length<64) peer.pendingIce.push(data.candidate);
      return;
    }
    if (data.action!==(host?'answer':'offer') || data.description?.type!==data.action ||
        typeof data.description.sdp!=='string' || data.description.sdp.length>12_000 ||
        peer.pc.remoteDescription) return;
    await peer.pc.setRemoteDescription(data.description);
    for (const candidate of peer.pendingIce.splice(0)) {
      if (peer.closed) return;
      await peer.pc.addIceCandidate(candidate);
    }
    if (!host && !peer.closed) {
      await peer.pc.setLocalDescription(await peer.pc.createAnswer());
      if (!peer.closed && !await signal(peer,'answer',{description:peer.pc.localDescription.toJSON()})) peer.fail('Could not establish the direct connection.');
    }
  }

  const endMessages = {
    changed:'The host changed the movie before the download finished.',
    busy:'The host is already sending the movie to someone else. Try again when their download finishes.',
    network:'The host couldn’t send the movie. Try the download again.'
  };
  window.addEventListener('room-data',event=>{
    const {data,from} = event.detail;
    if (!client.connected || data?.type!==signalType || data.to!==client.user?.id ||
        !validId(data.movie) || !validId(data.link) ||
        !client.room?.members.some(member=>member.id===from && member.state==='approved')) return;
    const host = isHost();
    if (host && data.action==='request') {
      acceptRequest(from,data).catch(()=>{});
      return;
    }
    const peer = host ? outgoing : incoming;
    if (!peer || !activeRoom(peer) || peer.id!==from || peer.link!==data.link || peer.movie!==data.movie) return;
    if (host && (data.action==='cancel' || (data.action==='saved' && peer.done))) return endOutgoing();
    if (!host && data.action==='end') {
      if (!peer.ended || data.reason==='changed') {
        const message = Object.hasOwn(endMessages,data.reason) ? endMessages[data.reason] : endMessages.network;
        endIncoming(message,false);
      }
      return;
    }
    if (!host && !peer.requested) return;
    peer.signals = peer.signals.then(()=>applySignal(peer,data,host)).catch(()=>{
      if (!peer.closed) peer.fail('Couldn’t set up the direct connection. Try again.');
    });
  });
  for (const event of ['room-ready','room-left','pagehide']) window.addEventListener(event,()=>{
    endIncoming('',false);
    endOutgoing();
    source = null;
  });
  window.addEventListener('room-disconnected',()=>{
    endIncoming('The room disconnected before the movie was saved. Try again after reconnecting.',false);
    endOutgoing();
  });
  window.addEventListener('room-roster',event=>{
    const online = new Set(event.detail.members.filter(member=>member.state==='approved' && member.online).map(member=>member.id));
    if (outgoing && !online.has(outgoing.id)) endOutgoing();
    if (incoming && !online.has(incoming.id) && !incoming.finishing) endIncoming('The host went offline before the movie was saved.',false);
  });

  return {
    start,setSource,
    cancel(){endIncoming();},
    get active(){return !!incoming;}
  };
}
