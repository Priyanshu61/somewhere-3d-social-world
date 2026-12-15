import {createOriginalMoviePeer} from './cinema-original-peer.js?v=cinema-route';
import {openMovieRangeSource,prepareMovieRangeWorker} from './cinema-range-source.js?v=cinema-route';
import {createMovieRelay} from './cinema-relay-client.js?v=cinema-route';
import {openMovieRoute,warmRelay} from './cinema-route.js';

const maxMovieBytes = 10_000_000_000;
const streamingTimeout = 40_000;

export function originalMovie(movie,sharedUrl) {
  if (typeof movie?.id!=='string' || !/^[\da-f-]{36}$/.test(movie.id) ||
      sharedUrl!=='file:'+movie.id || !Number.isSafeInteger(movie.size) ||
      movie.size<1 || movie.size>maxMovieBytes ||
      typeof movie.mime!=='string' || !/^video\/[a-z0-9][a-z0-9.+-]{0,49}$/i.test(movie.mime)) return null;
  return {id:movie.id,size:movie.size,mime:movie.mime,relay:movie.relay===true};
}

function bufferAhead(video,time=video.currentTime) {
  const buffered=video.buffered;
  for (let i=0;i<buffered.length;i++) {
    if (buffered.start(i)<=time+.06 && buffered.end(i)>time) return buffered.end(i)-time;
  }
  return 0;
}

export function createCinemaOriginal({client,video,inCinema,getSource,attach,detach,play,onStart,onReady,onFailure,onSlow,onStatus}) {
  const panel=document.createElement('section');
  panel.id='cinemaOriginal';
  panel.className='venue-menu';
  panel.hidden=true;
  panel.innerHTML=`<h3>Original-quality movie</h3><p role="status"></p>
    <button type="button" id="watchOriginal" class="primary">Watch in original quality</button>
    <label hidden><input type="checkbox" id="cinemaAutoLive" checked> Switch to Watch live if needed (may lower quality)</label>`;
  document.querySelector('#filmsection').prepend(panel);
  const button=panel.querySelector('button');
  const status=panel.querySelector('p');
  const adaptive=panel.querySelector('input');
  const supportsPlayback=Boolean(navigator.serviceWorker);
  const relay=createMovieRelay({client,inCinema,getSource});
  const connection=createOriginalMoviePeer({
    client,inCinema,getSource,
    onDisconnect:()=>{
      if (watching?.route==='Direct') fail('The connection to the host was interrupted. Try watching again.',true);
    },
    onPlayback:(movie,data)=>{
      if (watching?.movie.id===movie && data.session===snapshot?.session && data.revision>snapshot.revision) {
        setSnapshot({...snapshot,...data});
      }
    }
  });
  let offer=null, watching=null, pendingRelay=null, snapshot=null, snapshotAt=0, note='';
  let minimumDelay=Infinity;

  const isHost=()=>client.user?.id && client.room?.hostId===client.user.id;
  const selected=()=>watching?.source && video.src===watching.source.url;

  function render() {
    panel.hidden=!offer || !supportsPlayback;
    button.hidden=Boolean(isHost());
    const label=watching?'Stop original-quality playback':'Watch in original quality';
    if (button.textContent!==label) button.textContent=label;
    const text=note || (isHost() ?
      'Keep this tab open. Viewers share an encrypted stream from your device.' :
      'Start after a short buffer with the original picture and sound.');
    if (status.textContent!==text) status.textContent=text;
    if (watching) onStatus(text);
  }

  function leave(message='') {
    pendingRelay?.close();
    pendingRelay=null;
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

  function switchToLive() {
    if (!watching || !adaptive.checked || adaptive.parentElement.hidden || !inCinema()) return false;
    // Try only once per viewing. A browser blocked from WebRTC can continue
    // receiving original bytes without a cycle of connection attempts.
    if (watching.triedLive) return false;
    watching.triedLive=true;
    return onSlow(watching.abort.signal);
  }

  function fail(message,allowLive=false) {
    if (!watching) return;
    const tryLive=allowLive && adaptive.checked && !adaptive.parentElement.hidden && inCinema();
    leave(message);
    if (tryLive && onSlow(null)) return;
    onFailure(message);
  }

  function prepareViewer() {
    if (isHost() || !supportsPlayback || !inCinema()) return;
    prepareMovieRangeWorker().catch(()=>{});
    if (offer?.relay && !watching && !pendingRelay) {
      const movie=offer;
      pendingRelay=warmRelay(signal=>relay.connect(movie,signal));
    }
  }

  function setOffer(movie) {
    if (offer?.id===movie?.id) return;
    leave();
    connection.closeHost();
    relay.closeHost();
    offer=movie;
    snapshot=null;
    minimumDelay=Infinity;
    // Establish the host route and fetch the guest service worker while the
    // viewer is choosing how to watch. No movie bytes move until a request.
    if (movie && inCinema()) {
      if (isHost()) {
        if (client.room.members.some(m=>m.id!==client.user.id && m.online && m.state==='approved')) {
          relay.prepareHost(movie.id);
        }
      } else prepareViewer();
    }
    render();
  }

  function checkBuffer() {
    const state=watching, data=snapshot;
    if (!state || !selected() || !data || !inCinema()) return;
    const now=performance.now();
    const hostHolding=data.paused || data.playback!=='playing';
    if (hostHolding) {
      video.pause();
      state.startedAt=now;
    }
    if (state.buffering && now-state.startedAt>(state.stalls?5000:10_000) && switchToLive()) return;
    if (video.readyState<1) {
      if (now-state.lastProgress>streamingTimeout) fail('The movie data has not arrived. Try an MP4 or WebM file.',true);
      return;
    }
    const duration=Number.isFinite(video.duration) && video.duration>0 ? video.duration : Infinity;
    const loop=video.loop=Boolean(data.loop);
    const elapsed=hostHolding ? 0 : Math.min(6,(now-snapshotAt)/1000);
    const time=Math.max(0,data.time+elapsed);
    const target=loop ? time%duration : Math.min(time,duration);
    const seekChanged=state.seek!==data.seek || state.session!==data.session;
    if (seekChanged && data.playback!=='seeking') {
      const joining=state.session===undefined;
      state.seek=data.seek;
      state.session=data.session;
      state.buffering=true;
      state.align=true;
      state.startedAt=now;
      state.lastProgress=now;
      state.maxAhead=0;
      video.pause();
      // For a movie that just started, wait for the first playable window
      // instead of immediately decoding the same keyframe twice.
      if (Math.abs(video.currentTime-target)>(joining && !hostHolding?1.5:.15)) video.currentTime=target;
    }
    if (video.seeking) {
      if (now-state.lastProgress>streamingTimeout) fail('This part of the movie took too long to load.',true);
      return;
    }

    const ahead=bufferAhead(video);
    const remaining=Math.max(0,duration-video.currentTime);
    // A fast transfer needs little startup delay. Give marginal links more
    // headroom, especially after a stall. Some browsers cap preload while paused.
    const speed=state.speed*duration/state.movie.size;
    const goal=state.stalls ? 9 : speed>2 ? 3 : speed>1.25 ? 5 : 7;
    const required=Math.min(goal,remaining);
    if (ahead>state.maxAhead+.03) {
      state.maxAhead=ahead;
      state.grewAt=now;
    }
    const capped=video.readyState>=4 && ahead>=1.5 && now-state.grewAt>1800;
    if ((video.readyState>=3 && (ahead>=required-.15 || capped)) || (video.readyState>=2 && remaining<.1)) {
      state.buffering=false;
      if (!state.ready) {
        state.ready=true;
        onReady();
      }
    }
    if (hostHolding) {
      if (data.paused && data.playback!=='seeking' && Math.abs(video.currentTime-target)>.3 &&
          bufferAhead(video,target)>.05) video.currentTime=target;
      note=data.playback==='seeking'?'The host is seeking…':data.playback==='buffering'?'The host’s movie is loading…':
        data.playback==='ended'?'The movie has ended.':'The host paused the movie.';
    } else if (state.buffering) {
      video.pause();
      note='Preparing '+Math.floor(Math.min(ahead,required))+' / '+Math.ceil(required)+' seconds ahead…';
      if (now-state.lastProgress>streamingTimeout) {
        fail('Original quality is taking too long. Try Watch live or choose your own copy.');
        return;
      }
    } else {
      // Retry alignment on later progress ticks when the target is not buffered
      // yet. Never seek into missing bytes to make up routine network jitter.
      let drift=target-video.currentTime;
      if (loop && Math.abs(drift)>duration/2) drift-=Math.sign(drift)*duration;
      const reserve=Math.min(2.5,duration-target);
      // Correct once after joining or rebuffering. Small timing differences
      // during playback are less disruptive than repeated decoder restarts.
      if (state.align && Math.abs(drift)<.45) state.align=false;
      const behind=state.align ? Math.abs(drift)>=.45 :
        Math.abs(drift)>1.4 && now-state.alignedAt>8000;
      if (behind && now-snapshotAt<6000 && target<duration &&
          bufferAhead(video,target)>=reserve-.05) {
        video.currentTime=target;
        state.align=false;
        state.alignedAt=now;
      }
      // When throughput remains below the movie bitrate, switch before
      // repeated underflows. A transient dip with plenty of data is harmless.
      if (remaining>6 && ahead<2 && speed>0 && speed<.93 && now-state.startedAt>6000 &&
          now-state.lastProgress<3000 && switchToLive()) return;
      note='Original quality · '+state.route+' · '+Math.floor(ahead)+'s buffered';
      if (!video.ended) play();
    }
    render();
  }

  function setSnapshot(data) {
    if (snapshot?.session===data.session && data.revision<=snapshot.revision) return;
    adaptive.parentElement.hidden=isHost() || !data.liveId || typeof RTCPeerConnection!=='function';
    if (snapshot?.session!==data.session) minimumDelay=Infinity;
    snapshot=data;
    snapshotAt=performance.now();
    if (Number.isFinite(data.sentAt)) {
      // Measure extra delay relative to the fastest snapshot, so the clocks
      // on the two devices need not agree.
      const delay=Date.now()-data.sentAt;
      minimumDelay=Math.min(minimumDelay,delay);
      snapshotAt-=Math.min(3000,delay-minimumDelay);
    }
    checkBuffer();
  }

  async function openTransport(state) {
    const {movie,abort}=state;
    const link=movie.relay ? pendingRelay || warmRelay(signal=>relay.connect(movie,signal)) : null;
    pendingRelay=null;
    const group=client.room.members.filter(m=>m.state==='approved' && m.online).length>2;
    const read=await openMovieRoute({
      relay:link,signal:abort.signal,slowMs:group?3200:1450,
      connectDirect:signal=>connection.connect(movie.id,signal),
      onRoute:route=>{
        state.route=route;
        state.speed=state.received=0;
        state.sampleAt=performance.now();
      }
    });
    return async (start,end,signal)=>{
      const bytes=await read(start,end,signal);
      const now=performance.now();
      state.lastProgress=now;
      state.received+=bytes.length;
      const elapsed=now-state.sampleAt;
      if (elapsed>=1200) {
        const rate=state.received*1000/elapsed;
        state.speed=state.speed ? .6*state.speed+.4*rate : rate;
        state.received=0;
        state.sampleAt=now;
      }
      return bytes;
    };
  }

  async function start() {
    if (!offer || !inCinema() || !client.connected || isHost()) return;
    onStart();
    const state=watching={
      movie:offer,abort:new AbortController(),buffering:true,alignedAt:-Infinity,
      stalls:0,speed:0,received:0,maxAhead:0
    };
    note='Connecting to the host…';
    render();
    try {
      const [,read]=await Promise.all([prepareMovieRangeWorker(),openTransport(state)]);
      if (watching!==state) return;
      const {size,mime}=state.movie;
      const source=await openMovieRangeSource({size,mime,read,concurrency:state.route==='Direct'?4:8});
      if (watching!==state) return source.close();
      state.source=source;
      state.startedAt=state.lastProgress=state.sampleAt=performance.now();
      state.timer=setInterval(checkBuffer,250);
      note='Reading the original movie…';
      attach(source.url);
      render();
    } catch {
      if (watching===state) fail('Couldn’t open the original movie from the host. Try again or choose Watch live.',true);
    }
  }

  button.onclick=()=>watching?leave():start();
  video.addEventListener('waiting',()=>{
    if (!selected() || watching.buffering || video.seeking || video.paused) return;
    watching.buffering=true;
    watching.align=true;
    watching.stalls++;
    watching.maxAhead=0;
    watching.startedAt=watching.lastProgress=performance.now();
    checkBuffer();
  });
  for (const event of ['loadedmetadata','canplay','progress','seeked']) video.addEventListener(event,checkBuffer);
  video.addEventListener('error',()=>{
    if (selected()) fail('This browser couldn’t play the original movie. Try Watch live or ask for an H.264 MP4 or WebM file.',true);
  });
  for (const event of ['room-left','room-ready','pagehide']) window.addEventListener(event,()=>setOffer(null));
  window.addEventListener('room-disconnected',()=>leave());
  return {
    get watching(){return Boolean(watching);},
    setOffer,leave,
    enterCinema:prepareViewer,
    leaveCinema(){
      leave();
      connection.closeHost();
      relay.closeHost();
    },
    sync:setSnapshot,
    sendPlayback:connection.sendPlayback
  };
}
