const signalType = 'cinema-live';
const ice = {iceServers:[{urls:'stun:stun.l.google.com:19302'}]};
const movieProfiles = [
  {height:240, width:426, bitrate:220_000},
  {height:360, width:640, bitrate:480_000},
  {height:480, width:854, bitrate:850_000},
  {height:720, width:1280, bitrate:1_550_000}
];
const startProfile = 2;
const validId = value => typeof value==='string' && /^[0-9a-f-]{36}$/.test(value);
export const canBroadcastMovie = video => typeof RTCPeerConnection==='function' &&
  typeof (video.captureStream || video.mozCaptureStream)==='function';

export function createCinemaStream({client,video,inCinema,showStream,detachStream}) {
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
    clearTimeout(peer.timer);
    clearTimeout(peer.qualityTimer);
    peer.pc.close();
  }
  function dropHost(id,reason) {
    const peer = hostPeers.get(id);
    if (!peer) return;
    hostPeers.delete(id);
    close(peer);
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
  function setHostMovie(id) {
    if (id===hostMovie) return;
    for (const key of hostPeers.keys()) dropHost(key,'ended');
    captureController?.abort();
    captured?.getTracks().forEach(track=>track.stop());
    captured = captureController = null;
    hostMovie = id;
    render();
  }
  function setOffer(id,title='the movie') {
    if (id===offer?.id || (!id && !offer)) return;
    leave();
    offer = id ? {id,title} : null;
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

  function fail(peer) {
    if (viewer===peer) leave(true,'The live connection couldn’t start. Try Watch live again. If it keeps failing, use a direct video link or the file option below.');
    else if (hostPeers.get(peer.id)===peer) dropHost(peer.id,'network');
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
        return;
      }
      const reports = await peer.pc.getStats();
      const outbound = [...reports.values()].find(report=>report.type==='outbound-rtp' && report.kind==='video');
      const pair = reports.get(reports.get(outbound?.transportId)?.selectedCandidatePairId);
      const available = pair?.availableOutgoingBitrate;
      const estimated = Number.isFinite(available) && available>0;
      const current = movieProfiles[peer.profile];
      const next = movieProfiles[peer.profile+1];
      const limited = outbound?.qualityLimitationReason;
      const busy = limited==='cpu' || (estimated ? available<current.bitrate+75_000 : limited==='bandwidth');
      peer.pressure = busy ? peer.pressure+1 : 0;
      const healthy = !busy && limited!=='bandwidth' && estimated && next && available>next.bitrate*1.35;
      peer.headroom = healthy ? peer.headroom+1 : 0;
      if (peer.pressure>=2 && peer.profile>0) {
        const budget = estimated ? available*.85-75_000 : movieProfiles[peer.profile-1].bitrate;
        const lower = movieProfiles.slice(0,peer.profile).findLastIndex(profile=>profile.bitrate<=budget);
        await setProfile(peer,Math.max(0,lower));
        peer.pressure = peer.headroom = 0;
      } else if (peer.headroom>=4) {
        await setProfile(peer,peer.profile+1);
        peer.pressure = peer.headroom = 0;
      }
    } catch {
      // Browser congestion control continues if this browser cannot change a profile.
    } finally {
      if (hostPeers.get(peer.id)===peer && peer.pc.connectionState==='connected') {
        peer.qualityTimer = setTimeout(()=>updateQuality(peer),1500);
      }
    }
  }

  function monitor(peer) {
    const {pc} = peer;
    peer.timer = setTimeout(()=>fail(peer),25_000);
    pc.onconnectionstatechange = ()=>{
      if (pc.connectionState==='failed') fail(peer);
      if (pc.connectionState==='disconnected') {
        clearTimeout(peer.timer);
        clearTimeout(peer.qualityTimer);
        peer.timer = setTimeout(()=>fail(peer),12_000);
      }
      if (pc.connectionState==='connected') {
        clearTimeout(peer.timer);
        if (peer.senders) {
          clearTimeout(peer.qualityTimer);
          setProfile(peer,peer.profile).catch(()=>{}).finally(()=>{
            if (hostPeers.get(peer.id)===peer && pc.connectionState==='connected') {
              peer.qualityTimer = setTimeout(()=>updateQuality(peer),1500);
            }
          });
        }
        if (viewer===peer) {
          note = 'Connected. The host controls play, pause, and seeking.';
          render();
        }
      }
    };
  }

  async function watch() {
    if (viewer) return leave();
    if (!offer || !inCinema()) return;
    if (!client.connected) return leave(false,'Reconnect to your room before watching.');
    if (typeof RTCPeerConnection!=='function') return leave(false,'This browser can’t receive live movies.');
    let peer;
    try {
      peer = viewer = makePeer(client.room.hostId,offer.id,crypto.randomUUID());
    } catch {
      return leave(false,'Could not start the live connection in this browser.');
    }
    const ungrouped = new MediaStream();
    let shown = false;
    peer.pc.ontrack = ({track,receiver,streams})=>{
      if (viewer!==peer) return;
      try {
        if ('jitterBufferTarget' in receiver) receiver.jitterBufferTarget = 160;
      } catch {}
      // The sender groups both tracks so browsers can keep picture and sound aligned.
      const stream = streams[0] || ungrouped;
      if (!streams.length) ungrouped.addTrack(track);
      if (!shown && track.kind==='video') {
        shown = true;
        showStream(stream,offer.title);
      }
    };
    note = 'Connecting to the host…';
    render();
    monitor(peer);
    if (!await send(peer,'watch')) fail(peer);
  }
  button.onclick = watch;

  async function setTracks(peer) {
    if (hostPeers.get(peer.id)!==peer) return;
    for (const kind of ['video','audio']) {
      const track = captured?.getTracks().find(track=>track.kind===kind && track.readyState==='live') || null;
      if (peer.senders[kind].track!==track) await peer.senders[kind].replaceTrack(track);
    }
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
      Object.assign(peer,{profile:startProfile,pressure:0,headroom:0});
      peer.senders = {};
      const options = {direction:'sendonly',streams:[captured]};
      peer.senders.video = peer.pc.addTransceiver('video',{...options,sendEncodings:[encoding(startProfile)]}).sender;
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
    if (!asHost && data.action==='end') return leave(false,data.reason==='network' ?
      'The connection was interrupted. Try Watch live again.' : 'The host ended this live movie.');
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
  return {setHostMovie,setOffer,leave,get watching(){return !!viewer;}};
}
