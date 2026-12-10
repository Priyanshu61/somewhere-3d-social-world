import {client} from './rooms.js';
import {mediaVenue} from './world-v3.js';
import {createCinemaDownload} from './cinema-download.js?v=buffer-graphics';
import {canStoreFullMovie,openMovieDestination,removeAbandonedMovies} from './cinema-storage.js';

const TRANSFER_LIMIT = 50 * 1024 * 1024;
const MOVIE_LIMIT = 10_000_000_000;
const CHUNK = 10_000;
const SAMPLE = 64 * 1024;
const types = {
  mp3:'audio/mpeg', m4a:'audio/mp4', wav:'audio/wav', ogg:'audio/ogg', opus:'audio/ogg',
  flac:'audio/flac', aac:'audio/aac', mp4:'video/mp4', webm:'video/webm', mov:'video/quicktime'
};
let source, offer, incoming, selectedFile, selection = 0;
let buffering = false;
let queue = Promise.resolve();
const queued = new Set();

const panel = document.createElement('section');
panel.id = 'filePanel';
panel.innerHTML = `
  <h3 id="fileHeading">Play from your device</h3>
  <p id="fileHelp"></p>
  <label for="localMedia">Choose a file from your device</label>
  <label id="browseMedia" for="localMedia" class="primary" tabindex="0" role="button">Browse audio / video files</label>
  <p id="pickerHelp">You can also drop an audio or video file here, or use the file chooser below.</p>
  <input id="localMedia" aria-describedby="fileHelp fileProgress" type="file" accept="video/*,audio/*,.mp3,.m4a,.wav,.ogg,.opus,.flac,.aac,.mp4,.webm,.mov">
  <button id="acceptMedia" class="primary" type="button" hidden>Receive shared file</button>
  <div id="fullMovieOptions" hidden>
    <label id="shareFullMovieLabel" hidden><input id="shareFullMovie" type="checkbox"> Allow approved room members to buffer a full copy</label>
    <p id="fullMovieHelp"></p>
    <button id="bufferFullMovie" class="primary" type="button" hidden>Buffer full movie</button>
    <button id="removeBufferedMovie" class="soft" type="button" hidden>Remove buffered copy</button>
    <p id="fullMovieStatus" role="status"></p>
  </div>
  <p id="fileProgress" role="status"></p>`;
const filmSection = document.querySelector('#filmsection');
const musicSection = document.querySelector('#musicsection');
filmSection.prepend(panel);
const input = panel.querySelector('#localMedia');
const browse = panel.querySelector('#browseMedia');
const label = panel.querySelector('label[for="localMedia"]');
const accept = panel.querySelector('#acceptMedia');
const status = panel.querySelector('#fileProgress');
const help = panel.querySelector('#fileHelp');
const heading = panel.querySelector('#fileHeading');
const fullOptions = panel.querySelector('#fullMovieOptions');
const shareFullMovie = panel.querySelector('#shareFullMovie');
const shareLabel = panel.querySelector('#shareFullMovieLabel');
const fullHelp = panel.querySelector('#fullMovieHelp');
const bufferMovie = panel.querySelector('#bufferFullMovie');
const removeMovie = panel.querySelector('#removeBufferedMovie');
const fullStatus = panel.querySelector('#fullMovieStatus');
const audioFiles = 'audio/*,.mp3,.m4a,.wav,.ogg,.opus,.flac,.aac';
const movieFiles = 'video/*,.mp4,.webm,.mov';
const isHost = () => !!client.user && client.room?.hostId === client.user.id;
const digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
  b => b.toString(16).padStart(2, '0')).join('');

// A quick match check for local copies. Never reads the entire movie.
function movieFingerprint(file) {
  const offsets = [0, Math.floor((file.size - SAMPLE) / 2), file.size - SAMPLE];
  const samples = offsets.map(offset => file.slice(offset, offset + SAMPLE));
  return new Blob(samples).arrayBuffer().then(digest);
}

const fileHash = (file,localCopy) => localCopy ? movieFingerprint(file) : file.arrayBuffer().then(digest);
const formatSize = bytes => bytes>=1_000_000_000 ?
  (bytes/1_000_000_000).toFixed(1)+' GB' : (bytes/1_000_000).toFixed(1)+' MB';
let lastProgressAt = 0, lastProgressBytes = 0, bytesPerSecond = 0;

function transferTime(seconds) {
  const remaining = Math.ceil(seconds);
  if (remaining<60) return remaining+' sec';
  const minutes = Math.ceil(remaining/60);
  return minutes<60 ? minutes+' min' : Math.floor(minutes/60)+' hr '+minutes%60+' min';
}

const cinemaDownload = createCinemaDownload({
  client,
  inCinema:()=>mediaVenue()==='cinema',
  openDestination:openMovieDestination,
  onTransferChange:active=>document.body.classList.toggle('movie-transfer-active',active),
  onProgress(bytes,total) {
    if (!bytes) return;
    const now = performance.now();
    const elapsed = now-lastProgressAt;
    if (bytes!==total && elapsed<1000) return;
    if (lastProgressBytes && bytes>lastProgressBytes && elapsed>0) {
      const sample = (bytes-lastProgressBytes)*1000/elapsed;
      bytesPerSecond = bytesPerSecond ? bytesPerSecond*.7+sample*.3 : sample;
    }
    lastProgressAt = now;
    lastProgressBytes = bytes;
    const rate = bytesPerSecond ? ' · '+(bytesPerSecond/1_000_000).toFixed(2)+' MB/s · about '+
      transferTime((total-bytes)/bytesPerSecond)+' left' : '';
    fullStatus.textContent = bytes===total ? 'Checking the complete movie…' :
      'Buffering '+(100*bytes/total).toFixed(1)+'% · '+formatSize(bytes)+' of '+formatSize(total)+rate;
  },
  async onComplete(movie,blob,destination,signal) {
    if (blob.size!==movie.size || await fileHash(blob,movie.localCopy)!==movie.hash) {
      throw Error('The movie could not be verified. Try buffering it again.');
    }
    if (signal?.aborted || !buffering || offer?.id!==movie.id) throw Error('Buffering was canceled.');
    buffering = false;
    joinPlayback(movie.id,blob.slice(0,blob.size,movie.mime),()=>destination.abort());
    fullStatus.textContent = 'Full movie ready. Playback follows your host.';
    updatePicker();
  },
  onError(error) {
    buffering = false;
    fullStatus.textContent = error?.name==='QuotaExceededError' ?
      'Browser storage filled up. Free up disk space and try again.' :
      String(typeof error==='string' ? error : error?.message || 'Transfer interrupted. Try Buffer full movie again.');
    updatePicker();
  }
});

function updateFullOptions(venue) {
  const host = isHost();
  const hostVideo = host && source?.mime.startsWith('video/');
  const available = !host && offer?.fullBuffer;
  const ready = !host && !!selectedFile?.dispose && selectedFile.id===offer?.id;
  const supported = typeof RTCPeerConnection==='function' && canStoreFullMovie();
  fullOptions.hidden = venue!=='cinema' || !(hostVideo || available || ready);
  shareLabel.hidden = !hostVideo;
  shareFullMovie.checked = !!source?.fullBuffer;
  bufferMovie.hidden = !available || selectedFile?.id===offer?.id;
  bufferMovie.disabled = !supported || !!incoming;
  bufferMovie.textContent = buffering ? 'Cancel buffering' : 'Buffer full movie';
  removeMovie.hidden = !ready;
  fullHelp.textContent = hostVideo ?
    'This sends the original file to approved guests who ask for it. Keep this tab open. Pause at the start if you want to wait for everyone.' :
    ready ? 'The copy stays in this browser until you remove it, change movies, or leave the room.' :
    available && supported ?
      'Wait for the full '+formatSize(offer.size)+' copy to finish before watching. This uses free space on your device.' :
      'Full movie buffering requires browser storage and a peer connection. Try Chrome or Edge.';
}

function updatePicker() {
  const venue = mediaVenue();
  const section = venue === 'cafe' ? musicSection : filmSection;
  if (panel.parentElement !== section) {
    const livePanel = filmSection.querySelector('#cinemaLive');
    if (venue === 'cafe') section.append(panel);
    else if (livePanel) livePanel.after(panel);
    else section.prepend(panel);
  }
  const matching = !isHost() && offer?.localCopy && venue === 'cinema';
  panel.hidden = !venue;
  heading.textContent = venue === 'cinema' ? 'Play a movie from your device' : 'Play music from your device';
  help.textContent = venue === 'cinema' ?
    'Movies up to 10 GB. Choose a file to share it in original quality.' :
    'Audio files up to 50 MB. Friends can receive the file here.';
  input.accept = venue === 'cinema' ? movieFiles : audioFiles;
  label.textContent = matching ? 'Choose your copy of ' + offer.name :
    isHost() ? 'Choose a file from your device' : 'Shared playback is controlled by your room host';
  browse.textContent = matching ? 'Choose my copy of the movie' : venue === 'cinema' ? 'Browse video files' : 'Browse audio files';
  accept.hidden = !offer || !!offer.localCopy || (offer.fullBuffer && !incoming) || selectedFile?.id === offer.id ||
    venue !== (offer.mime.startsWith('video/') ? 'cinema' : 'cafe');
  updateFullOptions(venue);
}

shareFullMovie.onchange = () => {
  if (!isHost() || mediaVenue()!=='cinema' || !source?.mime.startsWith('video/')) return;
  source.fullBuffer = shareFullMovie.checked;
  source.bufferRevision++;
  cinemaDownload.setSource(source.fullBuffer ? source : null);
  announce();
  fullStatus.textContent = source.fullBuffer ? 'Friends can now choose Buffer full movie.' : '';
};
bufferMovie.onclick = () => {
  if (buffering) {
    stopBuffering('Buffering canceled.');
    updatePicker();
    return;
  }
  if (isHost() || !offer?.fullBuffer || mediaVenue()!=='cinema') return;
  buffering = true;
  lastProgressAt = lastProgressBytes = bytesPerSecond = 0;
  fullStatus.textContent = 'Connecting to the host…';
  window.dispatchEvent(new Event('local-movie-buffer-start'));
  updatePicker();
  cinemaDownload.start(offer);
};
removeMovie.onclick = () => {
  if (!selectedFile?.dispose) return;
  const {id} = selectedFile;
  releaseFile();
  window.dispatchEvent(new CustomEvent('local-media-removed',{detail:{id}}));
  fullStatus.textContent = 'Buffered copy removed.';
  updatePicker();
};

function stopBuffering(message='') {
  buffering = false;
  cinemaDownload.cancel();
  fullStatus.textContent = message;
}

browse.onkeydown = event => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    input.click();
  }
};
panel.addEventListener('dragover', event => {
  event.preventDefault();
  panel.classList.add('file-dragging');
});
panel.addEventListener('dragleave', () => panel.classList.remove('file-dragging'));
panel.addEventListener('drop', event => {
  event.preventDefault();
  panel.classList.remove('file-dragging');
  selectFile(event.dataTransfer.files[0]);
});
input.onchange = () => {
  const file = input.files[0];
  input.value = '';
  selectFile(file);
};
input.addEventListener('cancel', () => status.textContent = 'No file selected. You can browse again.');

export function resolveMedia(url) {
  if (!url?.startsWith('file:')) return url;
  return selectedFile?.id === url.slice(5) ? selectedFile.url : null;
}

export function getOriginalMovie(id) {
  return source && source.id===id && source.mime.startsWith('video/') ? source : null;
}
export function sharedURL(url) {
  return source && selectedFile?.url === url ? 'file:' + source.id : url;
}

export function clearFileOffer() {
  if (source) client.send({type:'file-clear', id:source.id}).catch(() => {});
  reset();
}

function releaseFile() {
  if (!selectedFile) return;
  const {url,dispose} = selectedFile;
  selectedFile = null;
  URL.revokeObjectURL(url);
  dispose?.().catch(()=>{});
}

function saveFile(id, blob, dispose) {
  releaseFile();
  const url = URL.createObjectURL(blob);
  selectedFile = {id, url, dispose};
  return url;
}

function announce() {
  if (!source) return;
  const {id, name, size, mime, hash, localCopy, fullBuffer, bufferRevision} = source;
  client.send({type:'file-offer', id, name, size, mime, hash, localCopy, fullBuffer, bufferRevision}).catch(() => {});
}

function joinPlayback(id, blob, dispose) {
  if (!dispose && buffering) stopBuffering();
  saveFile(id, blob, dispose);
  updatePicker();
  status.textContent = 'File ready. Joining shared playback.';
  window.dispatchEvent(new CustomEvent('local-media-received', {detail:{id}}));
}

async function selectFile(file) {
  if (!file) return;
  const attempt = ++selection;
  const room = client.room?.id;
  if (!room) {
    status.textContent = 'Create or join a room first using My room.';
    return;
  }
  const host = isHost();
  const movieOffer = offer;
  if (!host && !movieOffer?.localCopy) {
    status.textContent = 'Only the room host can choose shared files. You can receive their file when it is offered.';
    return;
  }
  const mime = /^(audio|video)\//.test(file.type) ? file.type : types[file.name.split('.').pop().toLowerCase()];
  const video = mime?.startsWith('video/');
  const venue = video ? 'cinema' : 'cafe';
  const localCopy = file.size > TRANSFER_LIMIT;
  if (!mime || !file.size || file.size > MOVIE_LIMIT || (localCopy && !video)) {
    status.textContent = 'Choose a video up to 10 GB or an audio file up to 50 MB.';
    return;
  }
  if (mediaVenue() !== venue) {
    status.textContent = video ? 'Choose movies inside Moonlight Cinema.' : 'Choose music inside Rawh Cafe.';
    return;
  }
  if (!document.querySelector('#media').canPlayType(mime)) {
    status.textContent = 'This browser doesn’t support that format. Try MP4 or WebM for video, or MP3 or WAV for audio.';
    return;
  }
  if (!host && file.size !== movieOffer.size) {
    status.textContent = 'This file doesn’t match. Choose the same movie file as the host.';
    return;
  }
  const blob = file.type === mime ? file : file.slice(0, file.size, mime);
  status.textContent = (host ? 'Preparing ' : 'Checking ') + file.name + '…';
  try {
    const hash = await fileHash(blob,localCopy);
    if (attempt !== selection || client.room?.id !== room || (!host && offer !== movieOffer)) return;
    if (mediaVenue() !== venue) {
      status.textContent = 'Return to the hall and select the file again.';
      return;
    }
    if (!host) {
      if (hash !== movieOffer.hash) {
        status.textContent = 'This file doesn’t match. Choose the same movie file as the host.';
        return;
      }
      joinPlayback(movieOffer.id, blob);
      return;
    }
    const id = crypto.randomUUID();
    const name = file.name.slice(0, 160);
    cinemaDownload.setSource(null);
    source = {id, blob, name, size:file.size, mime, hash, localCopy, fullBuffer:false, bufferRevision:0};
    fullStatus.textContent = '';
    const url = saveFile(id, blob);
    updatePicker();
    announce();
    status.textContent = video ? 'Movie ready. Friends can watch in original quality from Activities.' :
      'File ready. Friends can receive it from Activities.';
    window.dispatchEvent(new CustomEvent('local-media-ready', {detail:{id, url, kind:video ? 'video' : 'audio', title:name}}));
  } catch {
    if (attempt === selection) status.textContent = 'Could not read this file. Download it to your device and choose it again.';
  }
}

function interruptTransfer(message) {
  incoming = null;
  accept.disabled = false;
  status.textContent = message;
  updatePicker();
}

accept.onclick = async () => {
  if (!offer || offer.localCopy || incoming) return;
  if (mediaVenue() !== (offer.mime.startsWith('video/') ? 'cinema' : 'cafe')) return;
  const transfer = incoming = {...offer, parts:[], sizeReceived:0, index:0};
  accept.disabled = true;
  updatePicker();
  status.textContent = 'Waiting for the host to send the file…';
  const sent = await client.send({type:'file-request', id:offer.id}).catch(() => false);
  if (!sent && incoming === transfer) interruptTransfer('Could not request the file. Reconnect and try Receive again.');
};

function handleOffer(data) {
  const {id, size, mime, hash, localCopy} = data;
  const limit = localCopy === true ? MOVIE_LIMIT : TRANSFER_LIMIT;
  if (!/^[0-9a-f-]{36}$/.test(id) || !Number.isSafeInteger(size) || size <= 0 || size > limit ||
      typeof mime !== 'string' || !/^(audio|video)\//.test(mime) || !/^[0-9a-f]{64}$/.test(hash) ||
      (localCopy && (localCopy !== true || size <= TRANSFER_LIMIT || !mime.startsWith('video/')))) return;
  const fullBuffer = data.fullBuffer===true && mime.startsWith('video/');
  const bufferRevision = Number.isSafeInteger(data.bufferRevision) ? data.bufferRevision : 0;
  if (offer?.id === id) {
    if (bufferRevision<=offer.bufferRevision) return;
    offer.fullBuffer = fullBuffer;
    offer.bufferRevision = bufferRevision;
    if (!fullBuffer && buffering) stopBuffering('The host stopped sharing the full movie.');
    if (!incoming && selectedFile?.id!==id) status.textContent = offerHelp(offer);
    updatePicker();
    return;
  }
  stopBuffering();
  if (selectedFile?.dispose) releaseFile();
  offer = {id, size, mime, hash, localCopy, fullBuffer, bufferRevision, name:String(data.name).slice(0, 160)};
  incoming = null;
  updatePicker();
  accept.disabled = false;
  accept.textContent = 'Receive ' + offer.name;
  status.textContent = offerHelp(offer);
  const hall = mime.startsWith('video/') ? 'Moonlight Cinema' : 'Rawh Cafe';
  window.dispatchEvent(new CustomEvent('notice', {detail:localCopy ?
    'Your host opened a movie. Enter Moonlight Cinema and open Activities.' :
    'Your host shared a file. Open Activities in ' + hall + ' to receive it.'}));
}

function offerHelp(movie) {
  if (movie.fullBuffer) return '';
  return movie.localCopy ? 'Use your own copy if the live stream is unavailable.' :
    'Shared file: '+formatSize(movie.size)+'. Choose Receive to play it.';
}

function sendFile(to, id) {
  const selected = source;
  if (selected?.id !== id || selected.localCopy) return;
  const room = client.room.id;
  const transferKey = room + ':' + id + ':' + to;
  if (queued.has(transferKey)) return;
  queued.add(transferKey);
  queue = queue.then(async () => {
    for (let offset = 0, index = 0; offset < selected.size; offset += CHUNK, index++) {
      if (client.room?.id !== room || !client.connected || source !== selected) return;
      const bytes = new Uint8Array(await selected.blob.slice(offset, offset + CHUNK).arrayBuffer());
      if (client.room?.id !== room || source !== selected) return;
      if (!await client.send({type:'file-chunk', id, to, index, bytes:btoa(String.fromCharCode(...bytes))})) return;
      await new Promise(resolve => setTimeout(resolve, 65));
    }
    if (client.room?.id === room && source === selected) await client.send({type:'file-end', id, to});
  }).catch(() => {
    if (client.room?.id === room && source === selected) status.textContent = 'Transfer interrupted. Ask your friend to receive the file again.';
  }).finally(() => queued.delete(transferKey));
}

function receiveChunk(data) {
  try {
    if (data.index !== incoming.index || typeof data.bytes !== 'string' || data.bytes.length > 14000) throw Error();
    const bytes = Uint8Array.from(atob(data.bytes), c => c.charCodeAt(0));
    incoming.sizeReceived += bytes.length;
    if (incoming.sizeReceived > incoming.size) throw Error();
    incoming.parts.push(bytes);
    incoming.index++;
    status.textContent = 'Receiving ' + Math.round(incoming.sizeReceived / incoming.size * 100) + '%';
  } catch {
    interruptTransfer('Transfer interrupted. Try Receive again.');
  }
}

async function finishTransfer(transfer) {
  const room = client.room.id;
  try {
    const blob = new Blob(transfer.parts, {type:transfer.mime});
    if (blob.size !== transfer.size || await digest(await blob.arrayBuffer()) !== transfer.hash) throw Error();
    if (client.room?.id === room && offer?.id === transfer.id) joinPlayback(transfer.id, blob);
  } catch {
    if (client.room?.id === room && offer?.id === transfer.id) interruptTransfer('File verification failed. Try Receive again.');
  }
}

window.addEventListener('room-data', event => {
  const {data, from} = event.detail;
  if (!client.room) return;
  const host = client.room.hostId;
  if (data.type === 'hello' && isHost()) announce();
  if (data.type === 'file-offer' && from === host && !isHost()) handleOffer(data);
  if (data.type === 'file-clear' && from === host && offer?.id === data.id) reset();
  if (data.type === 'file-request' && isHost()) sendFile(from, data.id);
  if (!incoming || from !== host || data.to !== client.user?.id || data.id !== incoming.id) return;
  if (data.type === 'file-chunk') receiveChunk(data);
  if (data.type === 'file-end') {
    const transfer = incoming;
    incoming = null;
    finishTransfer(transfer);
  }
});

function reset() {
  selection++;
  stopBuffering();
  cinemaDownload.setSource(null);
  releaseFile();
  source = offer = incoming = null;
  accept.hidden = true;
  status.textContent = '';
  updatePicker();
}
window.addEventListener('room-left', reset);
window.addEventListener('room-ready', reset);
window.addEventListener('pagehide', event=>{ if (!event.persisted) reset(); });
window.addEventListener('room-roster', updatePicker);
window.addEventListener('media-venue-change', updatePicker);
window.addEventListener('room-connected', () => { if (isHost()) announce(); });
window.addEventListener('room-disconnected', () => {
  if (incoming) interruptTransfer('Transfer interrupted. Reconnect and try Receive again.');
});
updatePicker();
removeAbandonedMovies();
