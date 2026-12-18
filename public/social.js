import {createGameSounds} from './game-sounds.js?v=voice-cast';
import {createNpcDialogue} from './npc-dialogue.js?v=tailored';
import {npcTopics} from './npc-lines.js';
import {createParkAudio,parkSongAt} from './park-music.js?v=park-audio';
import './voice.js?v=mic-input';
import {resolveMedia,sharedURL,clearFileOffer,getOriginalMovie} from './local-media.js?v=original-movie';
import {canBroadcastMovie,createCinemaStream} from './cinema-stream.js?v=cinema-relay';
import {createCinemaOriginal,originalMovie} from './cinema-original.js?v=cinema-route';
import {togglePanel,setPanel} from './hud.js';
import * as world from './world-v3.js';
import {client,startRooms} from './rooms.js';
import {diningMenus} from './cafe-menu.js?v=shared-dining';
import {initGameHouse} from './game-house.js?v=shared-dining';
const $=s=>document.querySelector(s),media=$('#media');
let guest=false,name='You',room=null,mediaRevision=0,currentMedia=null,toastTimer;
const mediaSession=crypto.randomUUID(),lastMoves=new Map(),reservations=new Map();
function normalSpeed(){if(media.defaultPlaybackRate!==1)media.defaultPlaybackRate=1;if(media.playbackRate!==1)media.playbackRate=1;}
media.addEventListener('ratechange',normalSpeed);media.addEventListener('loadstart',normalSpeed);media.addEventListener('play',normalSpeed);media.addEventListener('loadedmetadata',normalSpeed);media.addEventListener('seeking',normalSpeed);normalSpeed();
media.crossOrigin='anonymous';
const venueMediaHint = document.createElement('p');
venueMediaHint.hidden = true;
venueMediaHint.textContent = 'Visit Moonlight Cinema for movies or Rawh Cafe for music.';
$('#hostlabel').after(venueMediaHint);
const mediaHalls = {video:'cinema', audio:'cafe'};
const hallMessage = kind => kind === 'video' ? 'Movies play inside Moonlight Cinema.' : 'Music plays inside Rawh Cafe.';
const inMediaHall = kind => !!mediaHalls[kind] && world.mediaVenue() === mediaHalls[kind];
function toast(t){$('#toast').textContent=t;$('#toast').style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').style.display='none',5500)}
function send(d){client.send(d).catch(()=>toast('Could not send this update. Reconnect to your room.'))}
function message(t,n,mine,id){$('.welcome')?.remove();const e=document.createElement('div');e.className='msg'+(mine?' mine':'');const b=document.createElement('b');b.textContent=n;const p=document.createElement('p');p.textContent=t;e.append(b,p);$('#messages').append(e);while($('#messages').children.length>150)$('#messages').firstElementChild.remove();$('#messages').scrollTop=$('#messages').scrollHeight;world.speech(t,mine,id)}


const gameSounds = createGameSounds();
const npcCaption = $('#npcCaption');
const npcDialogue = createNpcDialogue({
  caption:npcCaption, getContext:()=>gameSounds.context, animate:world.setNpcSpeech
});
const gameVolume = $('#gameSoundsVolume');
const npcVoices = $('#npcVoices');
const gameAudioKey = 'somewhere-game-audio';
const conversations = new Map();
const greetingTimes = new Map();
let gameAudioUnlocked = false;
try {
  const saved = JSON.parse(localStorage.getItem(gameAudioKey));
  if (Number.isFinite(saved?.volume)) gameVolume.value = saved.volume;
  if (typeof saved?.voices==='boolean') npcVoices.checked = saved.voices;
} catch {}

function applyGameAudioSettings(save=false) {
  const percent = Number(gameVolume.value);
  $('#gameSoundsPercent').value = percent+'%';
  gameSounds.setVolume(percent/100);
  world.setVehicleEffectsVolume(percent/100);
  npcDialogue.setVolume(percent/100);
  npcDialogue.setEnabled(npcVoices.checked);
  if (save) {
    try { localStorage.setItem(gameAudioKey,JSON.stringify({volume:percent,voices:npcVoices.checked})); } catch {}
  }
}
applyGameAudioSettings();
gameVolume.oninput = npcVoices.onchange = ()=>applyGameAudioSettings(true);

function unlockGameAudio(event) {
  if (!event.isTrusted) return;
  gameAudioUnlocked = true;
  gameSounds.unlock().then(ready=>{if (ready) npcDialogue.prepareGreetings();});
  world.unlockVehicleEffects();
}
window.addEventListener('click',unlockGameAudio,true);
window.addEventListener('keydown',unlockGameAudio,true);
window.addEventListener('pagehide',()=>npcDialogue.stop());
document.addEventListener('visibilitychange',()=>{if (document.hidden) npcDialogue.stop();});

function speakNpc(venue,line,ambient=false) {
  if (world.currentVenue()!==venue || document.hidden) return;
  npcDialogue.speak(venue,line,ambient);
  const panel = conversations.get(venue);
  if (panel && !panel.topics.hidden) {
    panel.reply.replaceChildren(...Array.from(npcCaption.childNodes,node=>node.cloneNode(true)));
  }
}

function showQuestions(venue,open) {
  const {button,topics} = conversations.get(venue);
  button.setAttribute('aria-expanded',String(open));
  topics.hidden = !open;
  if (!open) return;
  const meal = world.getMeal(venue,client.user?.id);
  const status = meal?.status;
  speakNpc(venue,status==='served' ? 'ready' : status==='preparing' || status==='queued' ? 'waiting' : 'talk');
}

for (const [venue,questions] of Object.entries(npcTopics)) {
  const button = $({cafe:'#talkCafe',restaurant:'#talkRestaurant',park:'#talkPark'}[venue]);
  const topics = document.createElement('div');
  topics.id = venue+'Questions';
  topics.className = 'npc-topics';
  const reply = document.createElement('div');
  reply.className = 'npc-reply';
  topics.append(reply);
  for (const [key,text] of Object.entries(questions)) {
    const ask = document.createElement('button');
    ask.type = 'button';
    ask.dataset.npcTopic = key;
    ask.textContent = text;
    ask.onclick = ()=>speakNpc(venue,key);
    topics.append(ask);
  }
  conversations.set(venue,{button,topics,reply});
  button.after(topics);
  button.setAttribute('aria-controls',topics.id);
  button.onclick = ()=>showQuestions(venue,topics.hidden);
  showQuestions(venue,false);
}

window.addEventListener('npc-talk',({detail:venue})=>{
  if (!conversations.has(venue) || venue!==world.currentVenue()) return;
  if (venue==='cafe') cafeTab='food';
  openMenu();
  showQuestions(venue,true);
  conversations.get(venue).button.focus();
});

function closeQuestions() {
  for (const venue of conversations.keys()) showQuestions(venue,false);
}
new MutationObserver(()=>{
  if ($('#activity').hidden) closeQuestions();
}).observe($('#activity'),{attributes:true,attributeFilter:['hidden']});

function greetNpc(venue) {
  npcDialogue.stop();
  closeQuestions();
  if (!gameAudioUnlocked || !conversations.has(venue) || document.hidden) return;
  const now = performance.now();
  const last = greetingTimes.get(venue);
  if (last!==undefined && now-last<30000) return;
  greetingTimes.set(venue,now);
  speakNpc(venue,last===undefined ? 'hello' : 'back');
}

const diningUi = {
  cafe: {items:$('#cafeItems'),status:$('#cafeOrderStatus'),taste:$('#tasteCafe')},
  restaurant: {items:$('#restaurantItems'),status:$('#restaurantOrderStatus'),taste:$('#tasteRestaurant')}
};
const mealAction = $('#mealAction');
const diningOrderTimes = new Map();
const setText = (element,value) => {if (element.textContent!==value) element.textContent=value;};
for (const [venue,menu] of Object.entries(diningMenus)) {
  const ui = diningUi[venue];
  ui.taste.onclick = tasteMeal;
  for (const [item,dish] of Object.entries(menu)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.diningItem = item;
    const icon = document.createElement('span');
    icon.className = 'dish-icon';
    icon.setAttribute('aria-hidden','true');
    icon.textContent = dish.icon;
    const label = document.createElement('span');
    const title = document.createElement('strong');
    title.textContent = dish.name;
    const description = document.createElement('small');
    description.textContent = dish.description;
    label.append(title,description);
    button.append(icon,label);
    button.onclick = () => orderDish(venue,item);
    ui.items.append(button);
  }
}
mealAction.onclick = tasteMeal;
window.addEventListener('dining-taste',tasteMeal);

function updateDining() {
  let nearbyMeal = null;
  for (const [venue,ui] of Object.entries(diningUi)) {
    const order = world.getMeal(venue,client.user?.id);
    const served = order?.status==='served';
    const dish = order && diningMenus[venue][order.item];
    for (const button of ui.items.children) button.disabled = !!order;
    ui.taste.hidden = !served;
    if (served) {
      const near = world.nearMeal(order);
      setText(ui.status,near ? dish.name+' is ready.' : dish.name+' is ready at the '+order.table+' table.');
      setText(ui.taste,dish.style==='sip'?'Take a sip':'Eat '+dish.name);
      if (near) nearbyMeal = dish;
    } else if (dish) {
      setText(ui.status,order.status==='eating' ?
        (dish.style==='sip'?'Sipping ':'Eating ')+dish.name+'…' : dish.name+' is on the way.');
    }
  }
  mealAction.hidden = !nearbyMeal;
  if (nearbyMeal) setText(mealAction,nearbyMeal.style==='sip'?'Q · Sip':'Q · Eat');
}

function orderDish(venue,item) {
  const spot = world.diningSpot();
  if (spot?.venue!==venue) return;
  if (!client.connected) return toast('Connect to your room before ordering.');
  const order = {type:'dining-order',id:crypto.randomUUID(),item,...spot};
  if (!world.placeDiningOrder({...order,owner:client.user.id})) {
    setText(diningUi[venue].status,'Your table is full. Finish your order or try the other table.');
    return;
  }
  updateDining();
  $('#activity').hidden = true;
  document.activeElement?.blur();
  send(order);
}

function tasteMeal() {
  const venue = world.diningSpot()?.venue;
  const order = world.getMeal(venue,client.user?.id);
  if (order?.status!=='served') return;
  if (!world.nearMeal(order)) return toast('Move closer to your order at the '+order.table+' table.');
  if (!world.eatMeal(venue,order.id,client.user.id,true)) return;
  $('#activity').hidden = true;
  document.activeElement?.blur();
  send({type:'dining-taste',id:order.id,venue});
  updateDining();
}

for (const event of ['room-left','room-ready']) window.addEventListener(event,()=>{
  npcDialogue.stop();
  closeQuestions();
  greetingTimes.clear();
  diningOrderTimes.clear();
  mealAction.hidden = true;
  for (const ui of Object.values(diningUi)) {
    ui.status.textContent = '';
    ui.taste.hidden = true;
    for (const button of ui.items.children) button.disabled = false;
  }
});

window.addEventListener('dining-update',event=>{
  const {owner,venue,item,status,table} = event.detail;
  const mine = owner===client.user?.id;
  if (status==='preparing') speakNpc(venue,'order-'+item,!mine);
  if (status==='served') speakNpc(venue,'serve-'+item,!mine);
  if (!mine) return;
  const dish = diningMenus[venue][item];
  if (status==='served' && world.currentVenue()===venue) {
    toast(dish.name+' is ready at the '+table+' table. Go to your table and press Q.');
  }
  if (status==='finished') {
    setText(diningUi[venue].status,'You finished '+dish.name+'.');
    speakNpc(venue,'finished',true);
  }
  else if (status==='cleared') setText(diningUi[venue].status,'The table has been cleared.');
  updateDining();
});

const gameHouse = initGameHouse({
  client,inHouse:()=>world.currentVenue()==='games',showBoard:world.showHouseBoard,notify:toast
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
const parkDock = $('#parkMusicDock');
const parkPlayer = $('#parkPlayer');
const parkResize = $('#parkResize');
const parkStatus = $('#parkYouTubeStatus');
let parkSelection=null, dismissedParkRevision=null, parkRevision=0;
const youtubeHosts = new Set(['music.youtube.com','www.youtube.com','youtube.com','youtu.be']);

function resizeParkPlayer(expanded) {
  parkDock.classList.toggle('expanded',expanded);
  parkResize.setAttribute('aria-expanded',String(expanded));
  parkResize.textContent = expanded ? 'Minimize' : 'Expand';
}
parkResize.onclick = ()=>resizeParkPlayer(!parkDock.classList.contains('expanded'));

function stopParkPlayer() {
  if (parkDock.hidden) return;
  parkDock.hidden = true;
  document.body.classList.remove('park-player-open');
  parkPlayer.removeAttribute('src');
}
function dismissParkPlayer() {
  dismissedParkRevision = parkSelection?.revision;
  stopParkPlayer();
}
$('#parkStop').onclick = dismissParkPlayer;

function showParkSelection() {
  if (world.currentVenue()!=='park' || !parkSelection || dismissedParkRevision===parkSelection.revision) return;
  const {video,playlist} = parkSelection;
  const embed = new URL(video ? '/embed/'+video : '/embed/videoseries','https://www.youtube-nocookie.com');
  if (playlist) embed.searchParams.set('list',playlist);
  if (parkAudio.enabled) {
    parkAudio.toggle();
    showParkSound();
  }
  if (parkPlayer.getAttribute('src')!==embed.href) parkPlayer.src = embed.href;
  if (parkDock.hidden) resizeParkPlayer(false);
  parkDock.hidden = false;
  document.body.classList.add('park-player-open');
}

function parkChoice({video,playlist}) {
  const song=typeof video==='string' && /^[\w-]{11}$/.test(video) ? video : null;
  const list=typeof playlist==='string' && /^[\w-]{10,100}$/.test(playlist) ? playlist : null;
  return song || list ? {video:song,playlist:list} : null;
}
function setParkSelection(choice,revision) {
  parkSelection={...choice,revision};
  parkStatus.textContent='Shared in this room. Press Play to listen.';
  showParkSelection();
}
function shareParkChoice(choice) {
  const revision=parkRevision=Math.max(parkRevision+1,Date.now());
  setParkSelection(choice,revision);
  send({type:'park-music-state',...parkSelection});
}
function resetParkSelection() {
  parkSelection=null;
  dismissedParkRevision=null;
  parkStatus.textContent='';
  stopParkPlayer();
}
for (const event of ['room-ready','room-left']) window.addEventListener(event,resetParkSelection);

$('#parkYouTube').onsubmit = event=>{
  event.preventDefault();
  if (world.currentVenue()!=='park') return;
  let url;
  try { url = new URL($('#parkYouTubeUrl').value); } catch {}
  if (url?.protocol!=='https:' || !youtubeHosts.has(url.hostname)) {
    parkStatus.textContent = 'Paste a YouTube or YouTube Music song or playlist link.';
    return;
  }
  const choice = parkChoice({
    video:url.hostname==='youtu.be' ? url.pathname.slice(1) : url.searchParams.get('v'),
    playlist:url.searchParams.get('list')
  });
  if (!choice) {
    parkStatus.textContent = 'Paste a song’s Share link or a public playlist link.';
    return;
  }
  if (!client.connected) {
    parkStatus.textContent='Join a room to share park music.';
    return;
  }
  document.activeElement?.blur();
  $('#activity').hidden = true;
  if (guest) send({type:'park-music-request',...choice,...world.getState()});
  else shareParkChoice(choice);
};

parkButton.onclick = async ()=>{
  if (world.currentVenue()!=='park') return;
  dismissParkPlayer();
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
 if(d.type==='hello'){
   send({type:'move',...world.getState()});
   if(!guest){
     sendSnapshot();
     if(parkSelection)send({type:'park-music-state',...parkSelection,to:id});
   }
 }
 if(d.type==='park-music-request' && !guest){
   const choice=parkChoice(d);
   if(choice && Number.isFinite(d.x) && Number.isFinite(d.z) && world.currentVenue(d.x,d.z)==='park') shareParkChoice(choice);
 }
 if(d.type==='park-music-state' && fromHost && (!d.to || d.to===client.user.id)){
   const choice=parkChoice(d);
   if(choice && Number.isSafeInteger(d.revision) && (!parkSelection || d.revision>parkSelection.revision)) {
     setParkSelection(choice,d.revision);
   }
 }
 if(d.type==='wave'){world.speech('👋 Hey there!',false,id);world.wave(false,id)}
 if(d.type==='move'){if(![d.x,d.z,d.r].every(Number.isFinite))return;const move={...d};if(!guest&&reservations.has(id))move.seat=reservations.get(id);lastMoves.set(id,move);world.remoteMove(move,id)}
 if(d.type==='stand'){reservations.delete(id);const prev=lastMoves.get(id);if(prev){prev.seat=null;world.remoteMove(prev,id)}}
 if(d.type==='seat-request'&&!guest){const ok=Number.isInteger(d.id)&&lastMoves.has(id)&&world.seatRequest(d.id,id);if(ok){reservations.set(id,d.id);world.reserveSeat(d.id,id)}send({type:'seat-result',to:id,id:d.id,ok})}
 if(d.type==='seat-result'&&fromHost&&d.to===client.user.id){if(d.ok)world.applySeat(d.id);else toast('That seat is occupied. Choose another.')}
 if(d.type==='dining-order' && typeof d.id==='string' && /^[0-9a-f-]{36}$/.test(d.id) &&
    typeof d.venue==='string' && Object.hasOwn(diningMenus,d.venue)) {
   const time = performance.now();
   const key = id+':'+d.venue;
   if (time - (diningOrderTimes.get(key) ?? -Infinity) >= 2700 &&
       world.placeDiningOrder({...d,owner:id})) diningOrderTimes.set(key,time);
 }
 if(d.type==='dining-taste' && typeof d.id==='string' && typeof d.venue==='string') world.eatMeal(d.venue,d.id,id);
 if(['hello','house-action','house-state'].includes(d.type)) gameHouse.receive(d,id);
 if(d.type==='media-state'&&fromHost)receiveMedia(d);
}
let cafeTab = 'food';
function renderVenueMenu(venue) {
  const cafe = venue==='cafe';
  const music = cafe && cafeTab==='music';
  $('#venueTitle').textContent = world.destinations[venue]?.name || 'Shared activities';
  $('#hostlabel').hidden = venue!=='cinema' && !music;
  $('#rawhTabs').hidden = !cafe;
  $('#cafeFoodTab').setAttribute('aria-pressed',String(!music));
  $('#cafeMusicTab').setAttribute('aria-pressed',String(music));
  $('#restaurantMenu').hidden = venue !== 'restaurant';
  $('#cafeMenu').hidden = !cafe || music;
  $('#gameMenu').hidden = venue !== 'games';
  $('#parkMenu').hidden = venue !== 'park';
  $('#filmsection').hidden = venue !== 'cinema';
  $('#musicsection').hidden = !music;
  venueMediaHint.hidden = !!venue;
  if (venue==='games') gameHouse.render();
}
function openMenu() {
  renderVenueMenu(world.currentVenue());
  updateDining();
  $('#activity').hidden = false;
  $('#activity').focus();
}
$('#cafeFoodTab').onclick=()=>{cafeTab='food';renderVenueMenu('cafe');};
$('#cafeMusicTab').onclick=()=>{cafeTab='music';renderVenueMenu('cafe');};

let lastMove='',lastMoveAt=0,previousVenue=null;
window.addEventListener('world-send',e=>{
  if(e.detail.type==='move'){
    updateMediaVenue();
    const movement=world.movementAudio();
    const audible=!document.hidden && !document.querySelector('dialog[open]') &&
      !(world.mediaVenue()==='cinema' && !media.paused);
    gameSounds.update({...movement,
      outdoors:audible && movement.outdoors,
      walking:audible && movement.walking,
      landed:audible && movement.landed
    });
    const now=performance.now(),value=JSON.stringify(e.detail);
    if(now-lastMoveAt<200||value===lastMove&&now-lastMoveAt<8000)return;
    lastMove=value;lastMoveAt=now;
  }
  send(e.detail);
});
window.addEventListener('notice',e=>toast(e.detail));window.addEventListener('venue-menu',openMenu);window.addEventListener('arrive',e=>{$('#placetitle').textContent=world.destinations[e.detail].name;updateMediaVenue()});
function togglePlaybackControls() {
  if (world.mediaVenue()) togglePanel('player');
  else toast('Go inside Moonlight Cinema or Rawh Cafe to use playback controls.');
}
$('#view').onclick=world.reset;$('#wave').onclick=()=>{world.speech('👋 Hello!');world.wave();send({type:'wave'})};$('#maptoggle').onclick=()=>togglePanel('map');$('#chattoggle').onclick=()=>togglePanel('chat');$('#playertoggle').onclick=togglePlaybackControls;$('#mediatoggle').onclick=openMenu;$('#closemedia').onclick=()=>{$('#activity').hidden=true;document.activeElement.blur()};$('#quality').onchange=e=>world.quality(e.target.value);$('#screenview').onclick=()=>{world.watch();$('#activity').hidden=true};$('#cinemaMax').onclick=()=>{world.watch();document.activeElement.blur()};
let pendingMedia=null, appliedMedia=null, guestAudio=true, lastHardSync=0, seekRevision=0, wantsTap=false;
let candidateLiveId=null, hostWaiting=false, pendingOriginal=null;
const cinemaStream = createCinemaStream({
  client, video:media, inCinema:()=>world.mediaVenue()==='cinema',
  showStream, detachStream,
  onFirstFrame:()=>{$('#activity').hidden = true;},
  onStatus:message=>{$('#playbackstatus').textContent = message;},
  onStart:automatic=>{
    cinemaOriginal.leave();
    if (automatic) toast('Switched to Watch live. Quality adjusts to your connection.');
  },
  onTimeout:message=>{
    $('#playbackstatus').textContent = message;
    if (world.mediaVenue()==='cinema') openMenu();
    toast(message);
  }
});

const cinemaOriginal=createCinemaOriginal({
  client,video:media,inCinema:()=>world.mediaVenue()==='cinema',
  getSource:id=>currentMedia?.original?.id===id ? getOriginalMovie(id) : null,
  onStart:()=>cinemaStream.leave(),
  onStatus:message=>setText($('#playbackstatus'),message),
  onSlow:signal=>cinemaStream.watchLive(signal),
  attach(url){
    currentMedia={url,kind:'video',title:titleForMovie(pendingMedia),originalViewer:true};
    media.pause();
    media.preload='auto';
    media.muted=!guestAudio;
    wantsTap=false;
    world.clearVideoTexture();
    $('#nowplaying').textContent=currentMedia.title;
    $('#playbackstatus').textContent='Preparing original-quality playback…';
    media.src=url;
    media.load();
    window.dispatchEvent(new Event('media-selected'));
  },
  detach(url){
    if (!url || media.src!==url) return;
    currentMedia=appliedMedia=null;
    media.pause();
    media.preload='metadata';
    media.removeAttribute('src');
    media.load();
    world.clearVideoTexture();
    $('#playbackstatus').textContent='Open Activities to watch again';
  },
  play(){
    if (!media.paused || wantsTap) return;
    const source=media.src;
    media.play().catch(error=>{
      if (media.src!==source || !cinemaOriginal.watching || error.name!=='NotAllowedError') return;
      guestAudio=false;
      media.muted=true;
      $('#playpause').textContent='Enable audio';
      media.play().catch(()=>{wantsTap=true;});
    });
  },
  onReady(){
    $('#activity').hidden=true;
    $('#playbackstatus').textContent='Original-quality movie ready';
  },
  onFailure(message){
    $('#playbackstatus').textContent=message;
    if (world.mediaVenue()==='cinema') openMenu();
    toast(message);
  }
});

function showStream(stream,title) {
  if (!guest || world.mediaVenue()!=='cinema') return;
  currentMedia = {kind:'video',title,live:true};
  world.clearVideoTexture();
  window.dispatchEvent(new Event('media-selected'));
  media.pause();
  media.removeAttribute('src');
  media.loop = false;
  media.muted = !guestAudio;
  media.srcObject = stream;
  $('#nowplaying').textContent = title;
  playLive();
}

function playLive() {
  const stream = media.srcObject;
  if (!stream) return;
  media.play().catch(error=>{
    if (media.srcObject!==stream || error.name!=='NotAllowedError') return;
    guestAudio = false;
    media.muted = true;
    $('#playpause').textContent = 'Enable audio';
    media.play().then(()=>{
      if (media.srcObject===stream) toast('Tap Enable audio in playback controls to hear the movie.');
    }).catch(()=>{});
  });
}

function detachStream() {
  if (!media.srcObject) return;
  currentMedia = appliedMedia = null;
  media.pause();
  media.srcObject = null;
  media.load();
  world.clearVideoTexture();
  $('#playbackstatus').textContent = 'Open Activities to join the live movie';
}

function updateMediaVenue() {
  const venue = world.currentVenue();
  updateDining();
  parkAudio.update(world.parkVolume());
  if (venue!=='park') stopParkPlayer();
  if (venue==='park') {
    const title = parkDock.hidden ? parkSongAt().title : 'Your YouTube selection';
    if (parkTrack.textContent!==title) parkTrack.textContent=title;
  }
  if (venue === previousVenue) return;
  greetNpc(venue);
  if (previousVenue==='park') dismissedParkRevision=null;
  if (venue==='park') showParkSelection();
  if (previousVenue==='games') gameHouse.exit();
  previousVenue = venue;
  if (venue!=='cinema') {
    cinemaStream.leave();
    cinemaOriginal.leaveCinema();
  } else if (guest) cinemaOriginal.enterCinema();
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
  candidateLiveId = null;
  pendingOriginal=null;
  hostWaiting=false;
  cinemaOriginal.setOffer(null);
  guestAudio = true;
  wantsTap = false;
  media.muted = false;
  media.pause();
  media.srcObject = null;
  media.removeAttribute('src');
  media.load();
  world.clearVideoTexture();
  $('#nowplaying').textContent = 'Choose music in Activities';
  $('#playbackstatus').textContent = 'Choose a film or music in Activities';
}

function loadMedia(url, kind='video', title='Shared media', fileId=null) {
  if (!inMediaHall(kind)) return toast(hallMessage(kind));
  if (guest) return toast('The room host chooses shared media.');
  if (!allowedURL(url)) return toast('Use a secure, direct media URL.');
  if (!fileId) clearFileOffer();
  const file=kind==='video' ? getOriginalMovie(fileId) : null;
  pendingOriginal=file ? originalMovie({...file,relay:true},'file:'+fileId) : null;
  hostWaiting=false;
  cinemaOriginal.setOffer(null);
  candidateLiveId = kind==='video' && fileId && canBroadcastMovie(media) ? fileId : null;
  cinemaStream.setHostMovie(null);
  if (file && !pendingOriginal) toast('To share this movie with friends, open Somewhere in Chrome or Edge.');
  window.dispatchEvent(new Event('media-selected'));
  currentMedia = {url:new URL(url,location.href).href, kind, title, liveId:null};
  world.clearVideoTexture();
  normalSpeed();
  media.preload = file ? 'auto' : 'metadata';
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
  const playback = media.ended ? 'ended' : media.seeking ? 'seeking' :
    media.paused ? 'paused' : hostWaiting || media.readyState<3 ? 'buffering' : 'playing';
  const state={type:'media-state', ...currentMedia, url:sharedURL(currentMedia.url), time:media.currentTime,
    playback, paused:media.paused, loop:media.loop, seek:seekRevision, revision:++mediaRevision, session:mediaSession};
  cinemaOriginal.sendPlayback(currentMedia.original?.id,state);
  send(state);
}

function receiveMedia(data) {
  if (typeof data.url !== 'string' || typeof data.session !== 'string' || !Number.isFinite(data.time) ||
      !Number.isSafeInteger(data.revision) || !Object.hasOwn(mediaHalls,data.kind) ||
      (!data.url.startsWith('file:') && !allowedURL(data.url))) return;
  if (pendingMedia?.session === data.session && data.revision <= pendingMedia.revision) return;
  pendingMedia = data;
  const playback = ['paused','playing','seeking','buffering','ended'].includes(data.playback) ?
    data.playback : data.paused ? 'paused' : 'playing';
  data.playback=playback;
  cinemaOriginal.setOffer(data.kind==='video' ? originalMovie(data.original,data.url) : null);
  cinemaOriginal.sync(data);
  cinemaStream.setOffer(data.kind==='video' && typeof data.liveId==='string' && data.url==='file:'+data.liveId &&
    /^[0-9a-f-]{36}$/.test(data.liveId) ? data.liveId : null,
    titleForMovie(data),playback);
  applyMedia();
}

function titleForMovie(data) {
  return String(data.title || 'Shared media').slice(0,160);
}

function applyMedia() {
  const data = pendingMedia;
  if (!guest || !data) return;
  const url = resolveMedia(data.url);
  const title = titleForMovie(data);
  if (!inMediaHall(data.kind)) {
    media.pause();
    $('#playbackstatus').textContent = hallMessage(data.kind);
    return;
  }
  if (cinemaStream.watching) return;
  if (cinemaOriginal.watching) return;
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
    $('#playbackstatus').textContent = data.original ? 'Open Activities to watch in original quality' :
      data.liveId ? 'Open Activities and choose Watch live' : 'Open Activities to load the shared file';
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
  let drift = Math.abs(target-media.currentTime);
  if (media.loop && Number.isFinite(media.duration) && media.duration>0) drift=Math.min(drift,media.duration-drift);
  if (!appliedMedia || appliedMedia.session !== data.session || appliedMedia.paused !== data.paused ||
      appliedMedia.seek !== data.seek || (data.paused && drift>.15) ||
      (drift>2.5 && performance.now()-lastHardSync > 10_000)) {
    if (drift>.15) media.currentTime = target;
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
    'Choose an audio-only file to play in Rawh Cafe.';
  return false;
}

media.addEventListener('loadedmetadata',()=>{
  if (guest) applyMedia();
  else if (currentMedia && matchesMediaType(currentMedia.kind)) media.muted = false;
});
function projectMovie() {
  if (currentMedia?.kind === 'video' && media.videoWidth) world.showCinemaVideo(media);
}
media.addEventListener('loadeddata',projectMovie);
media.addEventListener('loadeddata',()=>{
  if (guest || !currentMedia || !media.videoWidth || media.currentSrc!==currentMedia.url) return;
  currentMedia.liveId = candidateLiveId;
  currentMedia.original=pendingOriginal;
  cinemaStream.setHostMovie(candidateLiveId);
  cinemaOriginal.setOffer(pendingOriginal);
  sendSnapshot();
});
media.addEventListener('resize',projectMovie);
window.addEventListener('local-media-ready',e=>loadMedia(e.detail.url,e.detail.kind,e.detail.title,e.detail.id));
window.addEventListener('local-movie-buffer-start',()=>{
  cinemaStream.leave();
  cinemaOriginal.leave();
});
window.addEventListener('local-media-removed',e=>{
  if (pendingMedia?.url==='file:'+e.detail.id) applyMedia();
});
window.addEventListener('local-media-received',e=>{
  if (pendingMedia?.url === 'file:' + e.detail.id) {
    cinemaStream.leave();
    cinemaOriginal.leave();
    applyMedia();
  }
});
media.addEventListener('play',()=>{
  if (!currentMedia || !inMediaHall(currentMedia.kind)) media.pause();
  else sendSnapshot();
});
for (const event of ['pause','ended','seeked']) media.addEventListener(event,sendSnapshot);
media.addEventListener('waiting',()=>{hostWaiting=true;sendSnapshot();});
media.addEventListener('playing',()=>{hostWaiting=false;sendSnapshot();});
media.addEventListener('seeking',()=>{
  if (!guest && currentMedia) {
    seekRevision++;
    sendSnapshot();
  }
});
setInterval(sendSnapshot,2000);
media.onwaiting=()=>{
  if (currentMedia?.originalViewer && media.seeking) return;
  if (!cinemaStream.watching) $('#playbackstatus').textContent=currentMedia?.originalViewer ?
    'Refilling the original-quality buffer…' : 'Buffering…';
};
media.onplaying=()=>{
  if (!cinemaStream.watching) $('#playbackstatus').textContent=currentMedia?.kind==='audio' ?
    'Music playing · together' : currentMedia?.originalViewer ? 'Playing in original quality' : 'Playing on the theater screen';
};
media.onpause=()=>{
  if(currentMedia && !cinemaStream.watching && !currentMedia.originalViewer)$('#playbackstatus').textContent=inMediaHall(currentMedia.kind)?'Paused':hallMessage(currentMedia.kind);
};
media.onerror=()=>{
  if (!currentMedia || currentMedia.originalViewer) return;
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
    if (guestAudio) {
      if (media.srcObject) playLive();
      else applyMedia();
    }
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

window.somewhereSocial=()=>({room:room?.id,guest,connected:client.connected,memberCount:room?.members.filter(m=>m.state==='approved').length||0,media:{url:media.src,time:media.currentTime,paused:media.paused,rate:media.playbackRate}});
startRooms();

function cinemaChat(visible){document.body.classList.toggle('cinema-chat-visible',visible);$('#cinemaChat').textContent=visible?'Hide chat':'Chat';$('#cinemaChat').setAttribute('aria-expanded',String(visible));if(visible){setPanel('chat',true);setPanel('player',false)}}
window.addEventListener('cinema-mode',()=>cinemaChat(false));$('#cinemaChat').onclick=()=>cinemaChat(!document.body.classList.contains('cinema-chat-visible'));$('#cinemaControls').onclick=()=>{cinemaChat(false);togglePlaybackControls()};
document.querySelector('[data-close-panel="chat"]').addEventListener('click',()=>cinemaChat(false));

$('#chooseFile').onclick=()=>{
  if (world.currentVenue()==='cafe') cafeTab='music';
  openMenu();
};
