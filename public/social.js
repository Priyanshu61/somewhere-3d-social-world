import './voice.js';
import {resolveMedia,sharedURL,clearFileOffer} from './local-media.js?v=venue-media';
import {togglePanel,setPanel} from './hud.js';
import * as world from './world-v3.js';
import {client,startRooms} from './rooms.js';
import {cafeMenu} from './cafe-menu.js?v=park-and-cafe';
import {createParkAudio,parkSongAt} from './park-music.js?v=park-and-cafe';
const $=s=>document.querySelector(s),media=$('#media');
let guest=false,name='You',room=null,mediaRevision=0,currentMedia=null,toastTimer;
const mediaSession=crypto.randomUUID(),lastMoves=new Map(),reservations=new Map();
function normalSpeed(){if(media.defaultPlaybackRate!==1)media.defaultPlaybackRate=1;if(media.playbackRate!==1)media.playbackRate=1;}
media.addEventListener('ratechange',normalSpeed);media.addEventListener('loadstart',normalSpeed);media.addEventListener('play',normalSpeed);media.addEventListener('loadedmetadata',normalSpeed);media.addEventListener('seeking',normalSpeed);normalSpeed();
media.crossOrigin='anonymous';
const venueMediaHint = document.createElement('p');
venueMediaHint.hidden = true;
venueMediaHint.textContent = 'Visit Moonlight Cinema for movies or the Listening Lounge for music.';
$('#hostlabel').after(venueMediaHint);
const mediaHalls = {video:'cinema', audio:'music'};
const hallMessage = kind => kind === 'video' ? 'Movies play inside Moonlight Cinema.' : 'Music plays inside the Listening Lounge.';
const inMediaHall = kind => !!mediaHalls[kind] && world.mediaVenue() === mediaHalls[kind];
function toast(t){$('#toast').textContent=t;$('#toast').style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').style.display='none',5500)}
function send(d){client.send(d).catch(()=>toast('Could not send this update. Reconnect to your room.'))}
function message(t,n,mine,id){$('.welcome')?.remove();const e=document.createElement('div');e.className='msg'+(mine?' mine':'');const b=document.createElement('b');b.textContent=n;const p=document.createElement('p');p.textContent=t;e.append(b,p);$('#messages').append(e);while($('#messages').children.length>150)$('#messages').firstElementChild.remove();$('#messages').scrollTop=$('#messages').scrollHeight;world.speech(t,mine,id)}

const cafeStatus = $('#cafeOrderStatus');
const cafeItems = $('#cafeItems');
const cafeOrderTimes = new Map();
let myCafeOrder = null;
for (const [item,dish] of Object.entries(cafeMenu)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.cafeOrder = item;
  const icon = document.createElement('span');
  icon.className = 'dish-icon';
  icon.setAttribute('aria-hidden','true');
  icon.textContent = dish.icon;
  const label = document.createElement('span');
  const title = document.createElement('strong');
  title.textContent = dish.name;
  const description = document.createElement('small');
  description.textContent = dish.description;
  label.append(title, description);
  button.append(icon, label);
  button.onclick = () => orderAtCafe(item);
  cafeItems.append(button);
}

function resetCafeOrderStatus() {
  myCafeOrder = null;
  cafeOrderTimes.clear();
  cafeStatus.textContent = '';
  for (const button of cafeItems.children) button.disabled = false;
}
for (const event of ['room-left','room-ready']) window.addEventListener(event,resetCafeOrderStatus);

function orderAtCafe(item) {
  const table = world.cafeTable();
  if (!table) return toast('Go inside Rawh Cafe to order.');
  if (!client.connected) return toast('Connect to your room before ordering.');
  if (myCafeOrder) return;
  const order = {type:'cafe-order',id:crypto.randomUUID(),table,item};
  if (!world.placeCafeOrder(order)) {
    cafeStatus.textContent = 'The attendant is busy. Try again in a moment.';
    return;
  }
  myCafeOrder = order.id;
  for (const button of cafeItems.children) button.disabled = true;
  const title = cafeMenu[item].name;
  cafeStatus.textContent = title + ' is on the way.';
  $('#activity').hidden = true;
  document.activeElement?.blur();
  toast(cafeStatus.textContent);
  send(order);
}

window.addEventListener('cafe-served',event=>{
  const {id,item} = event.detail;
  if (id !== myCafeOrder) return;
  myCafeOrder = null;
  for (const button of cafeItems.children) button.disabled = false;
  cafeStatus.textContent = cafeMenu[item].name + ' has been served.';
  if (world.currentVenue() === 'cafe') toast(cafeStatus.textContent);
});

const parkButton = $('#parkListen');
const parkTrack = $('#parkTrack');
const parkAudio = createParkAudio(()=>{
  showParkSound();
  toast('The band’s audio could not start. Tap Listen to the band to try again.');
});

function showParkSound() {
  parkButton.setAttribute('aria-pressed',String(parkAudio.enabled));
  parkButton.textContent = parkAudio.enabled ? 'Mute the band' : 'Listen to the band';
}

parkButton.onclick = async () => {
  if (world.currentVenue() !== 'park') return;
  parkButton.disabled = true;
  parkAudio.update(world.parkVolume());
  try {
    await parkAudio.toggle();
    showParkSound();
  } finally {
    parkButton.disabled = false;
  }
};
$('#chat').onsubmit=e=>{e.preventDefault();const text=$('#message').value.trim();if(!text)return;if(!client.connected){toast('Join a room before sending a message.');return}message(text,name,true);send({type:'chat',text});$('#message').value=''};
$('#profile').onclick=()=>$('#settings').showModal();
window.addEventListener('account-ready',e=>{name=e.detail.name;$('#myname').textContent=name});
window.addEventListener('room-ready',e=>{room=e.detail;guest=room.hostId!==client.user.id;world.resetSession();lastMoves.clear();reservations.clear();world.setRole(!guest);$('#messages').replaceChildren();$('#roomlabel').textContent=room.name;$('#hostlabel').textContent=guest?'Your host selects shared playback. Volume is yours.':'You control shared playback for this room.';$('#playpause').textContent=guest?'Mute my audio':'Play / pause';$('#seek').disabled=guest;resetMedia();});
window.addEventListener('room-connected',()=>{$('#connection').textContent='Connected · end-to-end encrypted';send({type:'hello'});send({type:'move',...world.getState()});if(!guest)sendSnapshot()});
window.addEventListener('room-disconnected',()=>{$('#connection').textContent='Disconnected · retrying';world.disconnect();lastMoves.clear();reservations.clear()});
window.addEventListener('room-left',()=>{world.resetSession();room=null;lastMoves.clear();reservations.clear();resetMedia();$('#messages').replaceChildren();$('#people').textContent='1 / 10 here';$('#connection').textContent='Choose a private room'});
window.addEventListener('room-roster',e=>{room=e.detail;const online=new Set(room.members.filter(m=>m.online).map(m=>m.id));for(const id of lastMoves.keys())if(!online.has(id)){world.disconnect(id);lastMoves.delete(id);reservations.delete(id)}$('#people').textContent=online.size+' / 10 here';});
window.addEventListener('room-data',e=>receive(e.detail.data,e.detail.from));
function receive(d,id){
 if(!d||typeof d!=='object'||!room)return;const member=room.members.find(m=>m.id===id);if(!member)return;const fromHost=id===room.hostId;
 if(d.type==='chat'&&typeof d.text==='string')message(d.text.slice(0,500),member.name,false,id);
 if(d.type==='hello'){send({type:'move',...world.getState()});if(!guest)sendSnapshot()}
 if(d.type==='wave'){world.speech('👋 Hey there!',false,id);world.wave(false,id)}
 if(d.type==='move'){if(![d.x,d.z,d.r].every(Number.isFinite))return;const move={...d};if(!guest&&reservations.has(id))move.seat=reservations.get(id);lastMoves.set(id,move);world.remoteMove(move,id)}
 if(d.type==='stand'){reservations.delete(id);const prev=lastMoves.get(id);if(prev){prev.seat=null;world.remoteMove(prev,id)}}
 if(d.type==='seat-request'&&!guest){const ok=Number.isInteger(d.id)&&lastMoves.has(id)&&world.seatRequest(d.id,id);if(ok){reservations.set(id,d.id);world.reserveSeat(d.id,id)}send({type:'seat-result',to:id,id:d.id,ok})}
 if(d.type==='seat-result'&&fromHost&&d.to===client.user.id){if(d.ok)world.applySeat(d.id);else toast('That seat is occupied. Choose another.')}
 if(d.type==='cafe-order' && typeof d.id==='string' && /^[0-9a-f-]{36}$/.test(d.id) &&
    typeof d.item==='string' && Object.hasOwn(cafeMenu,d.item) && ['left','right'].includes(d.table)) {
   const time = performance.now();
   if (time - (cafeOrderTimes.get(id) ?? -Infinity) >= 2700 && world.placeCafeOrder(d)) cafeOrderTimes.set(id,time);
 }
 if(d.type==='media-state'&&fromHost)receiveMedia(d);
 if(d.type==='order'&&typeof d.item==='string')message('Ordered '+d.item.slice(0,50),member.name,false,id);
}
function openMenu() {
  const venue = world.currentVenue();
  $('#activity').hidden = false;
  $('#venueTitle').textContent = world.destinations[venue]?.name || 'Shared activities';
  $('#hostlabel').hidden = !world.mediaVenue();
  $('#foodmenu').hidden = venue !== 'restaurant';
  $('#cafeMenu').hidden = venue !== 'cafe';
  $('#parkMenu').hidden = venue !== 'park';
  $('#filmsection').hidden = venue !== 'cinema';
  $('#musicsection').hidden = venue !== 'music';
  venueMediaHint.hidden = !!venue;
  $('#activity').focus();
}

let lastMove='',lastMoveAt=0,previousVenue=null;
window.addEventListener('world-send',e=>{
  if(e.detail.type==='move'){
    updateMediaVenue();
    const now=performance.now(),value=JSON.stringify(e.detail);
    if(now-lastMoveAt<200||value===lastMove&&now-lastMoveAt<8000)return;
    lastMove=value;lastMoveAt=now;
  }
  send(e.detail);
});
window.addEventListener('notice',e=>toast(e.detail));window.addEventListener('venue-menu',openMenu);window.addEventListener('arrive',e=>{$('#placetitle').textContent=world.destinations[e.detail].name;updateMediaVenue()});
function togglePlaybackControls() {
  if (world.mediaVenue()) togglePanel('player');
  else toast('Go inside the cinema or Listening Lounge to use playback controls.');
}
$('#view').onclick=world.reset;$('#wave').onclick=()=>{world.speech('👋 Hello!');world.wave();send({type:'wave'})};$('#maptoggle').onclick=()=>togglePanel('map');$('#chattoggle').onclick=()=>togglePanel('chat');$('#playertoggle').onclick=togglePlaybackControls;$('#mediatoggle').onclick=openMenu;$('#closemedia').onclick=()=>{$('#activity').hidden=true;document.activeElement.blur()};$('#quality').onchange=e=>world.quality(e.target.value);$('#screenview').onclick=()=>{world.watch();$('#activity').hidden=true};$('#cinemaMax').onclick=()=>{world.watch();document.activeElement.blur()};
let pendingMedia=null, appliedMedia=null, guestAudio=true, lastHardSync=0, seekRevision=0, wantsTap=false;

function updateMediaVenue() {
  const venue = world.currentVenue();
  parkAudio.update(world.parkVolume());
  if (venue === 'park') {
    const title = parkSongAt().title;
    if (parkTrack.textContent !== title) parkTrack.textContent = title;
  }
  if (venue === previousVenue) return;
  previousVenue = venue;
  document.body.dataset.mediaVenue = world.mediaVenue() || '';
  window.dispatchEvent(new Event('media-venue-change'));
  if (!$('#activity').hidden) openMenu();
  if (currentMedia && !inMediaHall(currentMedia.kind)) {
    media.pause();
    $('#playbackstatus').textContent = hallMessage(currentMedia.kind);
  }
  if (venue !== 'cinema' && window.somewhereDiagnostics().cinemaExpanded) world.watch(false);
  if (guest) {
    appliedMedia = null;
    applyMedia();
  }
}

function allowedURL(value) {
  try {
    const url = new URL(value, location.href);
    if (url.protocol === 'blob:') return url.origin === location.origin;
    return url.protocol === 'https:' || url.origin === location.origin;
  } catch { return false; }
}

function resetMedia() {
  pendingMedia = appliedMedia = currentMedia = null;
  guestAudio = true;
  wantsTap = false;
  media.muted = false;
  media.pause();
  media.removeAttribute('src');
  media.load();
  world.clearVideoTexture();
  $('#nowplaying').textContent = 'Choose music in Activities';
  $('#playbackstatus').textContent = 'Choose a film or music in Activities';
}

function loadMedia(url, kind='video', title='Shared media', fromFile=false) {
  if (!inMediaHall(kind)) return toast(hallMessage(kind));
  if (guest) return toast('The room host chooses shared media.');
  if (!allowedURL(url)) return toast('Use a secure, direct media URL.');
  if (!fromFile) clearFileOffer();
  window.dispatchEvent(new Event('media-selected'));
  currentMedia = {url:new URL(url,location.href).href, kind, title};
  world.clearVideoTexture();
  normalSpeed();
  media.muted = true;
  media.src = currentMedia.url;
  media.loop = url.includes('bunny-demo') || kind === 'audio';
  media.load();
  $('#nowplaying').textContent = title;
  $('#activity').hidden = true;
  media.play().catch(error => {
    if (error.name !== 'AbortError') toast('Press Play if your browser blocked automatic playback.');
  });
  sendSnapshot();
}

function sendSnapshot() {
  if (guest || !currentMedia || !client.connected) return;
  send({type:'media-state', ...currentMedia, url:sharedURL(currentMedia.url), time:media.currentTime,
    paused:media.paused, loop:media.loop, seek:seekRevision, revision:++mediaRevision, session:mediaSession});
}

function receiveMedia(data) {
  if (typeof data.url !== 'string' || typeof data.session !== 'string' || !Number.isFinite(data.time) ||
      !Number.isSafeInteger(data.revision) || !Object.hasOwn(mediaHalls,data.kind) ||
      (!data.url.startsWith('file:') && !allowedURL(data.url))) return;
  if (pendingMedia?.session === data.session && data.revision <= pendingMedia.revision) return;
  pendingMedia = data;
  applyMedia();
}

function applyMedia() {
  const data = pendingMedia;
  if (!guest || !data) return;
  const url = resolveMedia(data.url);
  const title = String(data.title || 'Shared media').slice(0, 160);
  if (!inMediaHall(data.kind)) {
    media.pause();
    $('#playbackstatus').textContent = hallMessage(data.kind);
    return;
  }
  if (!url) {
    // Stop the old soundtrack while the guest selects or receives the new file.
    if (currentMedia) {
      currentMedia = appliedMedia = null;
      media.pause();
      media.removeAttribute('src');
      media.load();
      world.clearVideoTexture();
    }
    $('#nowplaying').textContent = title;
    $('#playbackstatus').textContent = 'Open Activities to load the shared file';
    return;
  }
  if (media.src !== url) {
    currentMedia = {url,kind:data.kind,title};
    appliedMedia = null;
    wantsTap = false;
    world.clearVideoTexture();
    window.dispatchEvent(new Event('media-selected'));
    normalSpeed();
    media.src = url;
    media.load();
  }
  $('#nowplaying').textContent = title;
  media.loop = !!data.loop;
  if (!media.readyState) return; // loadedmetadata applies the latest snapshot.
  if (!matchesMediaType(data.kind)) return;

  let target = Math.max(0, data.time);
  if (Number.isFinite(media.duration) && media.duration > 0) {
    target = media.loop ? target % media.duration : Math.min(target, media.duration);
  }
  if (!appliedMedia || appliedMedia.session !== data.session || appliedMedia.paused !== data.paused ||
      appliedMedia.seek !== data.seek || (Math.abs(target-media.currentTime) > 2.5 && performance.now()-lastHardSync > 10_000)) {
    if (Math.abs(target-media.currentTime) > .15) media.currentTime = target;
    lastHardSync = performance.now();
  }
  appliedMedia = data;
  normalSpeed();
  media.muted = !guestAudio;
  if (data.paused) media.pause();
  else if (media.paused && !wantsTap) {
    media.play().catch(error => {
      if (media.src !== url || error.name !== 'NotAllowedError') return;
      wantsTap = true;
      guestAudio = false;
      $('#playpause').textContent = 'Enable audio';
      $('#playbackstatus').textContent = 'Tap Enable audio to join playback';
    });
  }
}

function matchesMediaType(kind) {
  if ((media.videoWidth > 0) === (kind === 'video')) return true;
  media.pause();
  $('#playbackstatus').textContent = kind === 'video' ?
    'This source has no video. Use a movie file or a direct video link.' :
    'Choose an audio-only file for the Listening Lounge.';
  return false;
}

media.addEventListener('loadedmetadata',()=>{
  if (guest) applyMedia();
  else if (currentMedia && matchesMediaType(currentMedia.kind)) media.muted = false;
});
media.addEventListener('loadeddata',()=>{
  if (currentMedia?.kind === 'video' && media.videoWidth) world.showCinemaVideo(media);
});
window.addEventListener('local-media-ready',e=>loadMedia(e.detail.url,e.detail.kind,e.detail.title,true));
window.addEventListener('local-media-received',e=>{
  if (pendingMedia?.url === 'file:' + e.detail.id) applyMedia();
});
media.addEventListener('play',()=>{
  if (!currentMedia || !inMediaHall(currentMedia.kind)) media.pause();
  else sendSnapshot();
});
for (const event of ['pause','ended']) media.addEventListener(event,sendSnapshot);
media.addEventListener('seeked',()=>{
  if (!guest && currentMedia) {
    seekRevision++;
    sendSnapshot();
  }
});
setInterval(sendSnapshot,2000);
media.onwaiting=()=>$('#playbackstatus').textContent='Buffering…';
media.onplaying=()=>$('#playbackstatus').textContent=currentMedia?.kind==='audio'?'Music playing · together':'Playing on the theater screen';
media.onpause=()=>{
  if(currentMedia)$('#playbackstatus').textContent=inMediaHall(currentMedia.kind)?'Paused':hallMessage(currentMedia.kind);
};
media.onerror=()=>{
  if (!currentMedia) return;
  $('#playbackstatus').textContent='Cannot load media';
  toast(media.src.startsWith('blob:')?'This file could not play. Try an MP4 (H.264) or WebM video.':'Use a direct video URL that allows cross-origin playback.');
};
$('#playpause').onclick=()=>{
  const kind = (guest ? pendingMedia : currentMedia)?.kind;
  if (kind && !inMediaHall(kind)) return toast(hallMessage(kind));
  if (!world.mediaVenue()) return;
  if (guest) {
    guestAudio = !guestAudio;
    wantsTap = false;
    media.muted = !guestAudio;
    $('#playpause').textContent=guestAudio?'Mute my audio':'Enable audio';
    if (guestAudio) applyMedia();
    return;
  }
  if (!media.src) return toast('Choose a film or music first.');
  if (media.readyState && !matchesMediaType(kind)) return;
  if (media.paused) media.play().catch(()=>toast('Playback could not start.'));
  else media.pause();
};
$('#volume').oninput=e=>media.volume=Number(e.target.value);
$('#seek').oninput=e=>{if(!guest&&inMediaHall(currentMedia?.kind)&&Number.isFinite(media.duration))media.currentTime=media.duration*Number(e.target.value)/100};
$('#seek').disabled=!!guest;
media.ontimeupdate=()=>{if(Number.isFinite(media.duration))$('#seek').value=media.currentTime/media.duration*100};
$('#demoMovie').onclick=()=>loadMedia('./assets/bunny-demo.mp4','video','Big Buck Bunny · 10-second preview');
$('#demoMusic').onclick=()=>loadMedia('./assets/evening.wav','audio','Evening in Somewhere · original ambient loop');
$('#mediaform').onsubmit=e=>{e.preventDefault();loadMedia($('#mediaurl').value,'video','Your selected film')};

document.querySelectorAll('[data-order]').forEach(b=>b.onclick=()=>{if(world.currentVenue()!=='restaurant')return;const item=b.dataset.order;message('Ordered '+item+' ☕',name,true);send({type:'order',item});toast(item+' added to your table · free virtual order')});
window.somewhereSocial=()=>({room:room?.id,guest,connected:client.connected,memberCount:room?.members.filter(m=>m.state==='approved').length||0,media:{url:media.src,time:media.currentTime,paused:media.paused,rate:media.playbackRate}});
startRooms();

function cinemaChat(visible){document.body.classList.toggle('cinema-chat-visible',visible);$('#cinemaChat').textContent=visible?'Hide chat':'Chat';$('#cinemaChat').setAttribute('aria-expanded',String(visible));if(visible){setPanel('chat',true);setPanel('player',false)}}
window.addEventListener('cinema-mode',()=>cinemaChat(false));$('#cinemaChat').onclick=()=>cinemaChat(!document.body.classList.contains('cinema-chat-visible'));$('#cinemaControls').onclick=()=>{cinemaChat(false);togglePlaybackControls()};
document.querySelector('[data-close-panel="chat"]').addEventListener('click',()=>cinemaChat(false));

$('#chooseFile').onclick=openMenu;
