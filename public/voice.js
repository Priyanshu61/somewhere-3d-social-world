import {client} from './rooms.js';
import {setPanel} from './hud.js';

// Audio travels over encrypted WebRTC; signaling uses the existing encrypted room.
const peers=new Map();
const remoteSessions = new Map();
let stream=null,session='',epoch=0,muted=false,volume=1,busy=false;
let startedAt=0, autoRetried=false;
let micTest;
const bar=document.createElement('div');bar.id='voiceControls';
bar.innerHTML='<button id="voiceJoin">Join voice</button><button id="voiceMute" hidden aria-pressed="false">Mute mic</button><button id="voiceLeave" hidden>Leave voice</button><label hidden>Voice volume <input id="voiceVolume" aria-label="Voice volume" type="range" min="0" max="1" step="0.05" value="1"></label><span id="voiceStatus" role="status">Voice off</span>';
document.querySelector('#chat').before(bar);
const shortcut=document.createElement('button');shortcut.id='voiceToggle';shortcut.textContent='Voice chat';shortcut.onclick=()=>setPanel('chat',true);document.querySelector('.gameactions').append(shortcut);
const join=bar.querySelector('#voiceJoin'),mute=bar.querySelector('#voiceMute'),leave=bar.querySelector('#voiceLeave'),status=bar.querySelector('#voiceStatus');
const retry = document.createElement('button');
retry.type = 'button';
retry.id = 'voiceRetry';
retry.textContent = 'Retry voice';
leave.after(retry);
const enable=document.createElement('button');
enable.type='button';
enable.textContent='Enable voices';
bar.append(enable);
const micSettings = document.createElement('details');
micSettings.innerHTML = '<summary>Microphone settings</summary><div><label>Microphone <select id="voiceInput" disabled><option value="">Browser default</option></select></label><button type="button" id="voiceTest">Test mic</button><meter id="voiceLevel" aria-label="Microphone signal" min="0" max="1" value="0"></meter><small id="voiceInputStatus" role="status"></small></div>';
bar.append(micSettings);
const input = micSettings.querySelector('select');
const inputStatus = micSettings.querySelector('small');
const level = micSettings.querySelector('meter');
const test = micSettings.querySelector('button');
const notice=text=>window.dispatchEvent(new CustomEvent('notice',{detail:text}));
function send(data){return client.send({type:'voice',session,startedAt,...data}).catch(()=>false)}
const connectedCount = () => [...peers.values()].filter(p=>p.pc.connectionState==='connected').length;
function render() {
 join.hidden=!!stream;
 join.disabled=busy;
 mute.hidden=leave.hidden=bar.querySelector('label').hidden=!stream;
 mute.textContent=muted?'Unmute mic':'Mute mic';
 mute.setAttribute('aria-pressed',String(muted));
 const connected=connectedCount();
 const blocked=[...peers.values()].some(p=>p.playBlocked);
 const stalled=[...peers.values()].some(p=>p.stalled);
 enable.hidden=!blocked;
 retry.hidden=!stream || (connected>0 && !stalled);
 micSettings.hidden=!stream;
 let message=busy?'Waiting for microphone permission…':'Voice off';
 if(stream) {
  const mic=muted?'Mic muted':'Mic on';
  if(blocked) message=mic+' · Tap Enable voices to hear your friends.';
  else if(stalled) message=mic+' · '+connected+' connected. A voice link stalled. Try Retry voice.';
  else if(connected) message=mic+' · '+connected+' connected';
  else if(peers.size) message=mic+' · Connecting to your friend’s voice…';
  else message=mic+' · Waiting for a friend to select Join voice in this room.';
 }
 if(status.textContent!==message) status.textContent=message;
}
function drop(id){const p=peers.get(id);if(!p)return;peers.delete(id);clearTimeout(p.timer);p.pc.close();p.audio.srcObject=null;p.audio.remove();render()}
function stop(announce=true){epoch++;stopMicTest();micSettings.open=false;if(announce&&stream)send({action:'leave'});stream?.getTracks().forEach(t=>t.stop());stream=null;session='';for(const id of [...peers.keys()])drop(id);remoteSessions.clear();muted=false;busy=false;render()}

async function captureMic(deviceId) {
 const device = deviceId ? {deviceId:{exact:deviceId}} : {};
 try {
  return await navigator.mediaDevices.getUserMedia({
   audio:{...device,echoCancellation:true,noiseSuppression:true,autoGainControl:true}
  });
 } catch(error) {
  if(error.name!=='OverconstrainedError') throw error;
  return navigator.mediaDevices.getUserMedia({audio:deviceId ? device : true});
 }
}

function setMic(captured) {
 stream=captured;
 for(const track of stream.getAudioTracks()) {
  track.enabled=!muted;
  track.onended=()=>{if(stream===captured) stop()};
 }
}

async function listMics() {
 const captured=stream;
 if(!captured) return;
 const devices=await navigator.mediaDevices.enumerateDevices().catch(()=>[]);
 if(stream!==captured) return;
 const microphones=devices.filter(device=>device.kind==='audioinput' && device.deviceId && device.deviceId!=='default');
 input.replaceChildren(new Option('Browser default',''),...microphones.map((device,index)=>
  new Option(device.label || 'Microphone '+(index+1),device.deviceId)));
 const current=captured.getAudioTracks()[0]?.getSettings().deviceId;
 if(microphones.some(device=>device.deviceId===current)) input.value=current;
 input.disabled=false;
}

input.onchange=async()=>{
 if(!stream || input.disabled) return;
 const previous=stream;
 const deviceId=input.value;
 input.disabled=true;
 inputStatus.textContent='Switching microphone…';
 try {
  const next=await captureMic(deviceId);
  if(stream!==previous) {
   next.getTracks().forEach(track=>track.stop());
   return;
  }
  stopMicTest();
  setMic(next);
  previous.getTracks().forEach(track=>track.stop());
  autoRetried=false;
  reconnect();
  inputStatus.textContent='Microphone switched. Select Test mic and speak.';
 } catch {
  if(stream===previous) inputStatus.textContent='Couldn’t open that microphone. Your previous input is still selected.';
 } finally {
  listMics();
 }
};

function stopMicTest() {
 if(micTest) {
  clearInterval(micTest.timer);
  micTest.context.close().catch(()=>{});
  micTest=undefined;
 }
 test.textContent='Test mic';
 level.value=0;
 inputStatus.textContent='';
}

test.onclick=async()=>{
 if(micTest) return stopMicTest();
 if(!stream || muted) {
  inputStatus.textContent='Unmute your mic, then try again.';
  return;
 }
 const Audio = window.AudioContext || window.webkitAudioContext;
 if(!Audio) {
  inputStatus.textContent='Mic test unavailable in this browser.';
  return;
 }
 const context=new Audio();
 const attempt=micTest={context};
 test.textContent='Stop test';
 try {
  const analyser=context.createAnalyser();
  const silence=context.createGain();
  silence.gain.value=0;
  context.createMediaStreamSource(stream).connect(analyser).connect(silence).connect(context.destination);
  await context.resume();
  if(micTest!==attempt) return;
  inputStatus.textContent='Speak to check the meter.';
  const samples=new Float32Array(analyser.fftSize);
  attempt.timer=setInterval(()=>{
   analyser.getFloatTimeDomainData(samples);
   const rms=Math.sqrt(samples.reduce((sum,value)=>sum+value*value,0)/samples.length);
   level.value=Math.min(1,rms*6);
  },100);
 } catch {
  if(micTest!==attempt) return;
  stopMicTest();
  inputStatus.textContent='Mic test unavailable in this browser.';
 }
};
micSettings.ontoggle=()=>{
 if(micSettings.open) listMics();
 else stopMicTest();
};

function newSession() {
 session=crypto.randomUUID();
 startedAt=Math.max(Date.now(),startedAt+1);
 return send({action:'ready'});
}
function reconnect() {
 if(!stream || !client.connected) return;
 send({action:'leave'});
 for(const id of peers.keys()) drop(id);
 newSession();
 render();
}
retry.onclick=()=>{
 autoRetried=false;
 reconnect();
};
function markStalled(id,p) {
 if(peers.get(id)!==p || p.pc.connectionState==='connected') return;
 clearTimeout(p.timer);
 if(!autoRetried && !connectedCount() && client.user.id<id && client.connected) {
  autoRetried=true;
  reconnect();
  return;
 }
 p.stalled=true;
 render();
}
function waitForVoice(id,p) {
 clearTimeout(p.timer);
 p.timer=setTimeout(()=>markStalled(id,p),12000);
}
async function playVoice(id,p) {
 try {
  await p.audio.play();
  p.playBlocked=false;
 } catch {
  p.playBlocked=true;
 }
 if(peers.get(id)===p) render();
}
function peer(id,remoteSession){let p=peers.get(id);if(p?.remoteSession===remoteSession)return p;if(p)drop(id);
 const pc=new RTCPeerConnection({iceServers:[{urls:['stun:stun.cloudflare.com:3478','stun:stun.l.google.com:19302']}]});
 const audio=document.createElement('audio');audio.autoplay=true;audio.volume=volume;audio.setAttribute('playsinline','');bar.append(audio);
 p={pc,audio,remoteSession,queue:Promise.resolve(),candidates:[],offered:false};peers.set(id,p);
 stream.getTracks().forEach(t=>pc.addTrack(t,stream));
 pc.onicecandidate=e=>{if(peers.get(id)===p&&e.candidate)send({action:'ice',to:id,targetSession:remoteSession,candidate:e.candidate.toJSON()})};
 pc.ontrack=e=>{if(peers.get(id)!==p)return;audio.srcObject=e.streams[0]||new MediaStream([e.track]);playVoice(id,p)};
 pc.onconnectionstatechange=()=>{
  if(peers.get(id)!==p) return;
  if(pc.connectionState==='connected') {
   clearTimeout(p.timer);
   p.stalled=false;
  } else if(pc.connectionState==='failed') return markStalled(id,p);
  else if(pc.connectionState==='disconnected') waitForVoice(id,p);
  render();
 };
 waitForVoice(id,p);
 render();
 return p;
}
async function handle(d,id){if(!stream||!d||d.type!=='voice'||typeof d.session!=='string'||d.session.length>80||id===client.user.id||d.to&&d.to!==client.user.id)return;
 if(!client.room?.members.some(m=>m.id===id&&m.state==='approved'))return;
 if(d.targetSession&&d.targetSession!==session)return;
 if(d.action==='leave'){if(peers.get(id)?.remoteSession===d.session)drop(id);return}
 if(d.action==='ready'){
  const last=remoteSessions.get(id);
  if(Number.isSafeInteger(d.startedAt)){
   if(last && d.session!==last.session && d.startedAt<=last.startedAt) return;
   remoteSessions.set(id,{session:d.session,startedAt:d.startedAt});
  }
  const p=peer(id,d.session);if(!d.to)send({action:'ready',to:id,targetSession:d.session});
  if(client.user.id<id&&!p.offered){
   p.offered=true;
   p.queue=p.queue.then(async()=>{
    if(peers.get(id)!==p) return;
    await p.pc.setLocalDescription(await p.pc.createOffer());
    if(peers.get(id)===p) await send({action:'description',to:id,targetSession:d.session,description:p.pc.localDescription.toJSON()});
   }).catch(()=>markStalled(id,p));
  }
  return;
 }
 // Encrypted signaling sends can finish out of order. An addressed offer or ICE
 // candidate may arrive before the corresponding ready message.
 let p=peers.get(id);
 if(!p && d.to===client.user.id && d.targetSession===session && id<client.user.id &&
    (d.action==='ice'||d.action==='description'&&d.description?.type==='offer'))p=peer(id,d.session);
 if(!p||p.remoteSession!==d.session)return;
 p.queue=p.queue.then(async()=>{
  if(d.action==='description'&&['offer','answer'].includes(d.description?.type)&&typeof d.description.sdp==='string'&&d.description.sdp.length<50000){
   if(d.description.type==='offer'&&id>client.user.id)return;
   await p.pc.setRemoteDescription(d.description);for(const c of p.candidates.splice(0))await p.pc.addIceCandidate(c);
   if(d.description.type==='offer'){await p.pc.setLocalDescription(await p.pc.createAnswer());if(peers.get(id)===p)await send({action:'description',to:id,targetSession:d.session,description:p.pc.localDescription.toJSON()})}
  }else if(d.action==='ice'&&d.candidate&&typeof d.candidate.candidate==='string'&&d.candidate.candidate.length<4096){if(p.pc.remoteDescription)await p.pc.addIceCandidate(d.candidate);else if(p.candidates.length<64)p.candidates.push(d.candidate)}
 }).catch(()=>markStalled(id,p));
}
join.onclick=async()=>{if(!client.connected){notice('Join a private room first.');return}if(busy)return;busy=true;render();const attempt=++epoch;try{
 if(!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection!=='function')throw Error('unsupported');
 const captured=await captureMic();
 if(attempt!==epoch||!client.connected){captured.getTracks().forEach(t=>t.stop());return}muted=false;autoRetried=false;setMic(captured);await newSession();
 }catch(e){if(attempt===epoch)notice(e.name==='NotAllowedError'?'Microphone permission was denied. Allow it in browser settings, then join voice again.':e.name==='NotFoundError'?'No microphone found. Connect one and try again.':'Could not start your microphone. Check your device and browser permissions.')}finally{if(attempt===epoch){busy=false;render()}}};
mute.onclick=()=>{muted=!muted;stream?.getAudioTracks().forEach(t=>t.enabled=!muted);render()};leave.onclick=()=>stop();
bar.querySelector('#voiceVolume').oninput=e=>{volume=Number(e.target.value);for(const p of peers.values())p.audio.volume=volume};
enable.onclick=()=>{for(const [id,p] of peers)if(p.playBlocked)playVoice(id,p)};
window.addEventListener('room-data',e=>{handle(e.detail.data,e.detail.from).catch(()=>{})});
// Announce again if the first handshake was lost or arrived during mic permission.
setInterval(()=>{if(stream && client.connected && peers.size===0)send({action:'ready'})},4000);
for(const event of ['room-left','room-disconnected','room-ready','pagehide'])window.addEventListener(event,()=>stop(false));
window.addEventListener('room-roster',e=>{for(const id of peers.keys())if(!e.detail.members.some(m=>m.id===id&&m.online&&m.state==='approved'))drop(id)});
window.somewhereVoice=()=>({active:!!stream,muted,tracks:stream?.getTracks().map(t=>({enabled:t.enabled,state:t.readyState}))||[],peers:[...peers.values()].map(p=>({state:p.pc.connectionState})),stats:()=>Promise.all([...peers.values()].map(async p=>[...(await p.pc.getStats()).values()].filter(s=>s.type==='inbound-rtp'&&s.kind==='audio').map(s=>({bytesReceived:s.bytesReceived,packetsReceived:s.packetsReceived}))))});
render();
