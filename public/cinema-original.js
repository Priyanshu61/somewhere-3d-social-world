import {createOriginalMoviePeer} from './cinema-original-peer.js';
import {openMovieRangeSource,prepareMovieRangeWorker} from './cinema-range-source.js';

const maxMovieBytes = 10_000_000_000;
const initialBuffer = 6;
const recoveryBuffer = 4;
const streamingTimeout = 35_000;

export function originalMovie(movie,sharedUrl) {
  if (typeof movie?.id!=='string' || !/^[\da-f-]{36}$/.test(movie.id) ||
      sharedUrl!=='file:'+movie.id || !Number.isSafeInteger(movie.size) ||
      movie.size<1 || movie.size>maxMovieBytes ||
      typeof movie.mime!=='string' || !/^video\/[a-z0-9][a-z0-9.+-]{0,49}$/i.test(movie.mime)) return null;
  return {id:movie.id,size:movie.size,mime:movie.mime};
}

function bufferAhead(video) {
  const time=video.currentTime, buffered=video.buffered;
  for (let i=0;i<buffered.length;i++) {
    if (buffered.start(i)<=time+.06 && buffered.end(i)>time) return buffered.end(i)-time;
  }
  return 0;
}

export function createCinemaOriginal({client,video,inCinema,getSource,attach,detach,play,onStart,onReady,onFailure}) {
  const panel=document.createElement('section');
  panel.id='cinemaOriginal';
  panel.className='venue-menu';
  panel.hidden=true;
  panel.innerHTML='<h3>Original-quality movie</h3><p role="status"></p><button type="button" id="watchOriginal" class="primary">Watch in original quality</button>';
  document.querySelector('#filmsection').prepend(panel);
  const button=panel.querySelector('button');
  const status=panel.querySelector('p');
  const supportsPlayback=Boolean(navigator.serviceWorker) && typeof RTCPeerConnection==='function';
  const connection=createOriginalMoviePeer({
    client,inCinema,getSource,
    onDisconnect:()=>fail('The connection to the host was interrupted. Try watching again.')
  });
  let offer=null, watching=null, snapshot=null, snapshotAt=0, note='';

  const isHost=()=>client.user?.id && client.room?.hostId===client.user.id;
  const selected=()=>watching?.source && video.src===watching.source.url;

  function render() {
    panel.hidden=!offer || !supportsPlayback;
    button.hidden=Boolean(isHost());
    button.textContent=watching?'Stop original-quality playback':'Watch in original quality';
    status.textContent=note || (isHost() ?
      'Guests can watch the original movie while you keep this tab open.' :
      'Playback starts after a short buffer. Picture and sound come from the original file.');
  }

  function leave(message='') {
    const previous=watching;
    watching=null;
    if (previous) {
      clearInterval(previous.timer);
      previous.abort.abort();
      previous.source?.close();
      connection.close();
      detach(previous.source?.url);
    }
    note=message;
    render();
  }

  function fail(message) {
    if (!watching) return;
    leave(message);
    onFailure(message);
  }

  function setOffer(movie) {
    if (offer?.id===movie?.id) return;
    leave();
    connection.closeHost();
    offer=movie;
    snapshot=null;
    render();
  }

  function checkBuffer() {
    const state=watching, data=snapshot;
    if (!state || !selected() || !data || !inCinema()) return;
    const now=performance.now();
    if (video.readyState<1) {
      if (now-state.startedAt>streamingTimeout) fail('The movie data has not arrived. Try again or ask the host for an MP4 or WebM file.');
      return;
    }
    const duration=video.duration;
    const loop=Boolean(data.loop);
    video.loop=loop;
    const target=Number.isFinite(duration) && duration>0 ?
      loop ? data.time%duration : Math.min(data.time,duration) : data.time;
    const seekChanged=state.seek!==data.seek || state.session!==data.session;
    if (seekChanged && data.playback!=='seeking') {
      state.seek=data.seek;
      state.session=data.session;
      state.buffering=true;
      state.startedAt=now;
      state.bufferTarget=initialBuffer;
      if (Math.abs(video.currentTime-target)>.15) video.currentTime=target;
    }

    const hostHolding=data.paused || data.playback==='seeking' || data.playback==='buffering';
    if (hostHolding) video.pause();
    if (video.seeking) {
      if (now-state.startedAt>streamingTimeout) fail('The host connection took too long to load this part. Try watching again.');
      return;
    }

    const ahead=bufferAhead(video);
    const remaining=Number.isFinite(duration) ? Math.max(0,duration-video.currentTime) : Infinity;
    const required=Math.min(state.bufferTarget,remaining);
    const ready=video.readyState>=3 && (ahead>=required-.15 || (video.readyState>=4 && ahead>=1.5));
    if (ready || (video.readyState>=2 && remaining<.1)) {
      state.buffering=false;
      if (!state.ready) {
        state.ready=true;
        onReady();
      }
    }
    if (hostHolding) {
      note=data.playback==='seeking'?'The host is seeking…':data.playback==='buffering'?'The host’s movie is loading…':
        data.playback==='ended'?'The movie has ended.':'The host paused the movie.';
    } else if (state.buffering) {
      video.pause();
      note='Preparing '+Math.ceil(Math.min(ahead,required))+' / '+Math.ceil(required)+' seconds ahead…';
      if (now-state.startedAt>streamingTimeout) {
        fail('The connection can’t buffer the original movie fast enough. Try again, use Watch live, or choose your own copy.');
        return;
      }
    } else if (!video.ended) {
      // Catch up only within bytes the guest has already buffered. Seeking into
      // missing data to correct ordinary drift can cause another stall.
      if (state.needsAlignment && !loop) {
        const hostTime=target+Math.min(2.5,(now-snapshotAt)/1000);
        const difference=hostTime-video.currentTime;
        if (difference>.65 && difference<Math.min(ahead-3,remaining-.25)) video.currentTime=hostTime;
        state.needsAlignment=false;
      }
      note='Playing in original quality';
      play();
    }
    render();
  }

  async function start() {
    if (!offer || !inCinema() || !client.connected || isHost()) return;
    onStart();
    const state=watching={
      movie:offer,abort:new AbortController(),buffering:true,bufferTarget:initialBuffer,needsAlignment:true
    };
    note='Connecting to the host…';
    render();
    try {
      await prepareMovieRangeWorker();
      if (watching!==state) return;
      const peer=await connection.connect(state.movie.id,state.abort.signal);
      if (watching!==state) return;
      const {size,mime}=state.movie;
      const source=await openMovieRangeSource({
        size,mime,read:(start,end,signal)=>peer.read(start,end,signal)
      });
      if (watching!==state) return source.close();
      state.source=source;
      state.startedAt=performance.now();
      state.timer=setInterval(checkBuffer,300);
      note='Reading the original movie…';
      attach(source.url);
      render();
    } catch {
      if (watching===state) fail('Couldn’t open the original movie from the host. Try again or choose Watch live.');
    }
  }

  button.onclick=()=>watching?leave():start();
  video.addEventListener('waiting',()=>{
    if (!selected() || watching.buffering || video.seeking || video.paused) return;
    watching.buffering=true;
    watching.bufferTarget=recoveryBuffer;
    watching.startedAt=performance.now();
    watching.needsAlignment=true;
    checkBuffer();
  });
  for (const event of ['loadedmetadata','canplay','progress','seeked']) video.addEventListener(event,checkBuffer);
  video.addEventListener('error',()=>{
    if (selected()) fail('This browser couldn’t play the original movie. Try Watch live or ask for an H.264 MP4 or WebM file.');
  });
  for (const event of ['room-left','room-ready','pagehide']) window.addEventListener(event,()=>setOffer(null));
  window.addEventListener('room-disconnected',()=>leave());
  return {
    get watching(){return Boolean(watching);},
    setOffer,leave,
    leaveCinema(){
      leave();
      connection.closeHost();
    },
    sync(data){
      snapshot=data;
      snapshotAt=performance.now();
      checkBuffer();
    }
  };
}
