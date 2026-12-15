const signalType = 'cinema-live';
const ice = {iceServers:[{urls:['stun:stun.cloudflare.com:3478','stun:stun.l.google.com:19302']}]};
const movieProfiles = [
  {height:240, width:426, bitrate:220_000},
  {height:360, width:640, bitrate:480_000},
  {height:480, width:854, bitrate:850_000},
  {height:720, width:1280, bitrate:1_550_000},
  {height:1080, width:1920, bitrate:3_000_000}
];
const startProfile = 1;
const audioReserve = 75_000;
const sampleInterval = 750;
const connectTimeout = 12_000;
const frameTimeout = 6_000;
const sourceTimeout = 20_000;
const holdMessages = {
  paused:'The host paused the movie.',
  seeking:'The host is seeking…',
  buffering:'The host’s movie is loading…',
  ended:'The host reached the end of the movie.'
};
const validId = value => typeof value==='string' && /^[0-9a-f-]{36}$/.test(value);
export const canBroadcastMovie = video => typeof RTCPeerConnection==='function' &&
  typeof (video.captureStream || video.mozCaptureStream)==='function';

export function createCinemaStream({client,video,inCinema,showStream,detachStream,onFirstFrame,onStatus,onTimeout,onStart}) {
  const panel = document.createElement('section');
  panel.id = 'cinemaLive';
  panel.className = 'venue-menu';
  panel.hidden = true;
  panel.innerHTML = '<h3>Live movie</h3><p id="cinemaLiveStatus" role="status"></p><button type="button" class="primary" id="watchLive">Watch live</button>';
  document.querySelector('#filmsection').prepend(panel);
  const button = panel.querySelector('button');
  const status = panel.querySelector('p');
  const hostPeers = new Map();
  let viewer = null, offer = null, hostMovie = null, captured = null, captureController = null;
  let note = '';

  const host = () => !!client.user && client.room?.hostId===client.user.id;
  function send(peer,action,extra={}) {
    return client.send({type:signalType, movie:peer.movie, link:peer.link, to:peer.id, action, ...extra}).catch(()=>false);
  }
  function render() {
    const active = host() ? hostMovie : offer;
    panel.hidden = !active;
    button.hidden = host() || !offer;
    button.textContent = viewer ? 'Stop watching live' : 'Watch live';
    if (!active) return;
    status.textContent = host() ? hostPeers.size ?
      hostPeers.size+' live connection'+(hostPeers.size===1?'':'s')+' for this movie.' :
      'Friends can choose Watch live here. Keep your movie open while they watch.' :
      note || 'Watch '+offer.title+' live from the host’s device.';
  }

  function close(peer) {
    peer.handoff?.removeEventListener('abort',peer.cancelHandoff);
    clearTimeout(peer.timer);
    clearTimeout(peer.qualityTimer);
    clearInterval(peer.frameTimer);
    if (peer.frameCallback != null) video.cancelVideoFrameCallback(peer.frameCallback);
    peer.pc.close();
  }
  function releaseCapture() {
    captureController?.abort();
    captured?.getTracks().forEach(track=>track.stop());
    captured = captureController = null;
  }
  function dropHost(id,reason) {
    const peer = hostPeers.get(id);
    if (!peer) return;
    hostPeers.delete(id);
    close(peer);
    if (!hostPeers.size) releaseCapture();
    if (reason) send(peer,'end',{reason});
    render();
  }
  function leave(announce=true,message='') {
    if (viewer) {
      const peer = viewer;
      viewer = null;
      if (announce) send(peer,'leave');
      close(peer);
      detachStream();
    }
    note = message;
    render();
  }
  function report(message) {
    if (note===message) return;
    note = message;
    render();
    onStatus(message);
  }
  function setHostMovie(id) {
    if (id===hostMovie) return;
    for (const key of hostPeers.keys()) dropHost(key,'ended');
    releaseCapture();
    hostMovie = id;
    render();
  }
  function setOffer(id,title='the movie',playback='playing') {
    if (id && id===offer?.id) {
      if (offer.playback!==playback) {
        offer.playback = playback;
        if (viewer?.pc.connectionState==='connected') {
          viewer.lastFrameAt = performance.now();
          viewer.holdStartedAt = viewer.lastFrameAt;
          checkFrames(viewer);
        }
        render();
      }
      return;
    }
    if (!id && !offer) return;
    leave();
    offer = id ? {id,title,playback} : null;
    render();
  }

  function makePeer(id,movie,link) {
    const pc = new RTCPeerConnection(ice);
    const peer = {pc,id,movie,link,pendingIce:[],queue:Promise.resolve()};
    pc.onicecandidate = event=>{
      if (event.candidate) send(peer,'ice',{candidate:event.candidate.toJSON()});
    };
    return peer;
  }

  function stopWithMessage(message) {
    leave(true,message);
    onTimeout(message);
  }

  function fail(peer) {
    if (viewer===peer) {
      if (peer.handoff) return leave(true,'Direct streaming is unavailable. Continuing in original quality.');
      if (!peer.retry && inCinema() && client.connected && offer?.id===peer.movie) {
        leave();
        startWatching(true);
        return;
      }
      const message = peer.receivedFrame || peer.pc.connectionState==='connected' ?
        'The live picture stopped arriving. Ask the host to press Play or share a direct video link.' :
        'Couldn’t connect directly to the host. Try Watch live again or ask for a direct video link.';
      stopWithMessage(message);
    }
    else if (hostPeers.get(peer.id)===peer) dropHost(peer.id,'network');
  }

  function frameArrived(peer) {
    if (viewer!==peer) return;
    peer.lastFrameAt = performance.now();
    if (!peer.receivedFrame) {
      peer.receivedFrame = true;
      onFirstFrame();
    }
    if (offer.playback==='playing') report('Live from your host');
  }

  function observeFrames(peer) {
    if (typeof video.requestVideoFrameCallback!=='function') return;
    const next = ()=>{
      if (viewer!==peer) return;
      frameArrived(peer);
      peer.frameCallback = video.requestVideoFrameCallback(next);
    };
    peer.frameCallback = video.requestVideoFrameCallback(next);
  }

  function checkFrames(peer) {
    if (viewer!==peer || peer.pc.connectionState!=='connected') return;
    if (peer.stream && !peer.frameCallback && video.videoWidth && video.readyState>=2 &&
        video.currentTime!==peer.lastTime) {
      peer.lastTime = video.currentTime;
      frameArrived(peer);
    }
    const hold = holdMessages[offer.playback];
    if (hold || document.hidden) {
      peer.lastFrameAt = performance.now();
      if (document.hidden) peer.holdStartedAt = peer.lastFrameAt;
      if ((offer.playback==='buffering' || offer.playback==='seeking') &&
          peer.lastFrameAt-peer.holdStartedAt>=sourceTimeout) {
        stopWithMessage('The host’s movie is stuck loading. Ask the host to play it again or choose a different file.');
        return;
      }
      if (hold) report(hold);
      return;
    }
    const pastFrame = performance.now()-peer.lastFrameAt;
    if (pastFrame>=frameTimeout) fail(peer);
    else if (peer.receivedFrame && pastFrame<2500) report('Live from your host');
    else report(peer.retry?'Waiting for the lower-quality stream…':'Waiting for the live picture…');
  }

  function encoding(profileIndex) {
    const profile = movieProfiles[profileIndex];
    return {
      maxBitrate:profile.bitrate,
      maxFramerate:30,
      scaleResolutionDownBy:Math.max(1,video.videoWidth/profile.width,video.videoHeight/profile.height)
    };
  }

  async function setProfile(peer,index) {
    const sender = peer.senders.video;
    const parameters = sender.getParameters();
    if (!parameters.encodings.length) return;
    Object.assign(parameters.encodings[0],encoding(index));
    parameters.degradationPreference = 'maintain-framerate';
    await sender.setParameters(parameters);
    peer.profile = index;
  }

  async function updateQuality(peer) {
    if (hostPeers.get(peer.id)!==peer || peer.pc.connectionState!=='connected') return;
    try {
      if (video.paused || video.seeking || video.readyState<3) {
        peer.pressure = peer.headroom = 0;
        peer.previous = null;
        // captureStream can continue encoding a frozen image indefinitely.
        // Give the final frame one full interval, including after a paused seek.
        if (video.paused && !video.seeking && peer.senders.video.track) {
          if (peer.holding) await setTracks(peer,true);
          peer.holding = true;
        }
        return;
      }
      const reports = await peer.pc.getStats();
      const outbound = [...reports.values()].find(report=>report.type==='outbound-rtp' && report.kind==='video');
      if (!outbound || hostPeers.get(peer.id)!==peer) return;
      const pair = reports.get(reports.get(outbound.transportId)?.selectedCandidatePairId);
      const remote = reports.get(outbound.remoteId);
      const available = pair?.availableOutgoingBitrate;
      const estimated = Number.isFinite(available) && available>0;
      const current = movieProfiles[peer.profile];
      const next = movieProfiles[peer.profile+1];
      // Measure actual queues and loss. Chrome can report "bandwidth" simply
      // because this sender is capped, even on an otherwise idle connection.
      const previous = peer.previous;
      peer.previous = outbound;
      const packets = previous?.id===outbound.id ? outbound.packetsSent-previous.packetsSent : 0;
      const queue = packets>0 ? (outbound.totalPacketSendDelay-previous.totalPacketSendDelay)/packets : 0;
      const loss = remote && remote.timestamp!==peer.lastFeedback ? remote.fractionLost : 0;
      peer.lastFeedback = remote?.timestamp;
      const busy = outbound.qualityLimitationReason==='cpu' || queue>.055 || loss>.04 ||
        (estimated && available<current.bitrate*.9+audioReserve);
      peer.pressure = busy ? peer.pressure+1 : 0;
      const needsDetail = video.videoWidth>current.width || video.videoHeight>current.height;
      const healthy = !busy && estimated && next && (needsDetail || peer.profile<startProfile) &&
        available>next.bitrate+audioReserve && packets>0;
      peer.headroom = healthy ? peer.headroom+1 : 0;
      // One burst of loss can be reflected in several reports. Let a smaller
      // stream drain that queue before reacting again, unless capacity collapses.
      const sinceDrop = performance.now()-(peer.lastDrop ?? -Infinity);
      const congestion = sinceDrop>1800 && (peer.pressure>=2 || queue>.12 || loss>.1);
      if (peer.profile>0 && (congestion || (estimated && available<current.bitrate*.8))) {
        const budget = estimated ? available*.85-audioReserve : movieProfiles[peer.profile-1].bitrate;
        const lower = movieProfiles.slice(0,peer.profile).findLastIndex(profile=>profile.bitrate<=budget);
        await setProfile(peer,Math.max(0,lower));
        peer.lastDrop = performance.now();
        peer.pressure = peer.headroom = 0;
      } else if (peer.headroom>=4 && sinceDrop>=6_000) {
        await setProfile(peer,peer.profile+1);
        peer.pressure = peer.headroom = 0;
      }
    } catch {
      // Browser congestion control continues if this browser cannot change a profile.
    } finally {
      if (hostPeers.get(peer.id)===peer && peer.pc.connectionState==='connected') {
        peer.qualityTimer = setTimeout(()=>updateQuality(peer),sampleInterval);
      }
    }
  }

  function monitor(peer) {
    const {pc} = peer;
    peer.timer = setTimeout(()=>fail(peer),connectTimeout);
    pc.onconnectionstatechange = ()=>{
      if (pc.connectionState==='failed') fail(peer);
      if (pc.connectionState==='disconnected') {
        clearTimeout(peer.timer);
        clearTimeout(peer.qualityTimer);
        if (viewer===peer) report('Reconnecting to the host…');
        peer.timer = setTimeout(()=>fail(peer),frameTimeout);
      }
      if (pc.connectionState==='connected') {
        clearTimeout(peer.timer);
        if (peer.senders) {
          clearTimeout(peer.qualityTimer);
          setProfile(peer,peer.profile).catch(()=>{}).finally(()=>{
            if (hostPeers.get(peer.id)===peer && pc.connectionState==='connected') {
              peer.qualityTimer = setTimeout(()=>updateQuality(peer),sampleInterval);
            }
          });
        }
        if (viewer===peer) {
          peer.lastFrameAt = performance.now();
          peer.holdStartedAt = peer.lastFrameAt;
          checkFrames(peer);
        }
      }
    };
  }

  async function startWatching(retry=false,handoff=null) {
    if (!offer || !inCinema()) return;
    if (!client.connected) return leave(false,'Reconnect to your room before watching.');
    if (typeof RTCPeerConnection!=='function') return leave(false,'This browser can’t receive live movies.');
    let peer;
    try {
      peer = viewer = makePeer(client.room.hostId,offer.id,crypto.randomUUID());
    } catch {
      return leave(false,'Could not start the live connection in this browser.');
    }
    peer.retry = retry;
    if (handoff) {
      peer.handoff=handoff;
      peer.cancelHandoff=()=>{if (viewer===peer) leave();};
      handoff.addEventListener('abort',peer.cancelHandoff,{once:true});
    }
    const ungrouped = new MediaStream();
    peer.pc.ontrack = ({track,streams})=>{
      if (viewer!==peer) return;
      // The sender groups both tracks so browsers can keep picture and sound aligned.
      const stream = streams[0] || ungrouped;
      if (!streams.length) ungrouped.addTrack(track);
      if (!peer.stream && track.kind==='video') {
        const attach=()=>{
          if (viewer!==peer || peer.stream) return;
          if (peer.handoff) {
            peer.handoff.removeEventListener('abort',peer.cancelHandoff);
            peer.handoff=null;
            onStart?.(true);
          }
          peer.stream=stream;
          showStream(stream,offer.title);
          observeFrames(peer);
        };
        // Keep the original picture and sound until the first live media
        // arrives. Some networks allow the room relay but block direct WebRTC.
        if (peer.handoff && track.muted) track.addEventListener('unmute',attach,{once:true});
        else attach();
      }
    };
    report(retry?'Retrying at lower quality…':'Connecting to the host…');
    monitor(peer);
    peer.frameTimer = setInterval(()=>checkFrames(peer),1000);
    if (!await send(peer,'watch',{recovery:retry})) fail(peer);
  }
  function watchLive(handoff=null) {
    if (viewer || !offer || handoff?.aborted || !inCinema() || !client.connected || typeof RTCPeerConnection!=='function') return false;
    if (!handoff) onStart?.();
    startWatching(false,handoff);
    return true;
  }
  button.onclick = ()=>{
    if (viewer) return leave();
    if (!offer || !inCinema()) return;
    if (!watchLive()) leave(false,client.connected ?
      'This browser can’t receive live movies.' : 'Reconnect to your room before watching.');
  };

  function setTracks(peer,suspend=false) {
    peer.trackQueue = (peer.trackQueue || Promise.resolve()).then(async()=>{
      if (hostPeers.get(peer.id)!==peer || !peer.senders?.audio) return;
      if (suspend && (!video.paused || video.seeking)) return;
      if (!suspend) peer.holding = false;
      for (const kind of ['video','audio']) {
        const track = suspend ? null :
          captured?.getTracks().find(track=>track.kind===kind && track.readyState==='live') || null;
        if (peer.senders[kind].track!==track) await peer.senders[kind].replaceTrack(track);
      }
    });
    return peer.trackQueue;
  }

  function capture() {
    if (captured) return;
    captured = (video.captureStream || video.mozCaptureStream).call(video);
    captureController = new AbortController();
    const refresh = ()=>{
      for (const track of captured.getVideoTracks()) {
        if ('contentHint' in track) track.contentHint = 'motion';
      }
      for (const peer of hostPeers.values()) setTracks(peer).catch(()=>fail(peer));
    };
    for (const event of ['addtrack','removetrack']) captured.addEventListener(event,refresh,{signal:captureController.signal});
    for (const track of captured.getVideoTracks()) {
      if ('contentHint' in track) track.contentHint = 'motion';
    }
  }

  async function startViewer(data,id) {
    const existing = hostPeers.get(id);
    if (existing?.link===data.link) return;
    dropHost(id);
    const peer = makePeer(id,data.movie,data.link);
    hostPeers.set(id,peer);
    monitor(peer);
    render();
    try {
      capture();
      Object.assign(peer,{profile:data.recovery===true ? 0 : startProfile,pressure:0,headroom:0});
      peer.senders = {};
      const options = {direction:'sendonly',streams:[captured]};
      peer.senders.video = peer.pc.addTransceiver('video',{...options,sendEncodings:[encoding(peer.profile)]}).sender;
      peer.senders.audio = peer.pc.addTransceiver('audio',options).sender;
      await setTracks(peer);
      await peer.pc.setLocalDescription(await peer.pc.createOffer());
      if (!await send(peer,'offer',{description:peer.pc.localDescription.toJSON()})) fail(peer);
    } catch { fail(peer); }
  }

  async function applySignal(peer,data,asHost) {
    const {pc} = peer;
    if (data.action==='ice') {
      if (typeof data.candidate?.candidate!=='string' || data.candidate.candidate.length>4096) return;
      if (pc.remoteDescription) await pc.addIceCandidate(data.candidate);
      else if (peer.pendingIce.length<64) peer.pendingIce.push(data.candidate);
      return;
    }
    if (data.action!==(asHost?'answer':'offer') || data.description?.type!==data.action ||
        typeof data.description.sdp!=='string' || data.description.sdp.length>12_000) return;
    await pc.setRemoteDescription(data.description);
    for (const candidate of peer.pendingIce.splice(0)) await pc.addIceCandidate(candidate);
    if (!asHost) {
      await pc.setLocalDescription(await pc.createAnswer());
      if (!await send(peer,'answer',{description:pc.localDescription.toJSON()})) fail(peer);
    }
  }

  function receive({data,from}) {
    if (data?.type!==signalType || data.to!==client.user?.id || !validId(data.movie) || !validId(data.link) ||
        !client.room?.members.some(member=>member.id===from && member.state==='approved')) return;
    const asHost = host();
    if (asHost && data.action==='watch') {
      if (data.movie===hostMovie) startViewer(data,from).catch(()=>{});
      return;
    }
    const peer = asHost ? hostPeers.get(from) : viewer;
    if (!peer || peer.id!==from || peer.link!==data.link || peer.movie!==data.movie) return;
    if (asHost && data.action==='leave') return dropHost(from);
    if (!asHost && data.action==='end') {
      if (data.reason==='network') return fail(peer);
      return leave(false,'The host ended this live movie.');
    }
    peer.queue = peer.queue.then(()=>applySignal(peer,data,asHost)).catch(()=>fail(peer));
  }

  window.addEventListener('room-data',event=>receive(event.detail));
  for (const event of ['room-ready','room-left','pagehide']) window.addEventListener(event,()=>{
    leave(false);
    setOffer(null);
    setHostMovie(null);
  });
  window.addEventListener('room-disconnected',()=>{
    leave(false);
    for (const key of hostPeers.keys()) dropHost(key);
  });
  window.addEventListener('room-roster',event=>{
    const online = new Set(event.detail.members.filter(member=>member.online).map(member=>member.id));
    for (const key of hostPeers.keys()) if (!online.has(key)) dropHost(key);
    if (viewer && !online.has(viewer.id)) leave(false,'The host went offline. Try again when they return.');
  });
  for (const event of ['seeked','playing']) video.addEventListener(event,()=>{
    if (!captured) return;
    for (const peer of hostPeers.values()) setTracks(peer).catch(()=>fail(peer));
  });
  return {setHostMovie,setOffer,watchLive,leave,get watching(){return !!viewer;}};
}
