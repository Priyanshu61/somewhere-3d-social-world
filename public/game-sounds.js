const defaultVolume = 0.35;

const birdCalls = [
  [[0, .10, 1710, 2590], [.17, .12, 2420, 2010], [.34, .11, 2160, 2900]],
  [[0, .14, 1960, 2780], [.21, .10, 2810, 2440]],
  [[0, .08, 2450, 3190], [.115, .08, 2520, 3210], [.25, .16, 3100, 2250]]
];

const grass = {filter:'bandpass',frequency:820,bandwidth:.7,length:.16,texture:.25,pitch:85,impact:.12};
const pavement = {filter:'lowpass',frequency:1250,bandwidth:.7,length:.12,texture:.23,pitch:108,impact:.18};
const sand = {filter:'bandpass',frequency:610,bandwidth:.6,length:.19,texture:.30,pitch:84,impact:.10};
const volcanic = {filter:'bandpass',frequency:710,bandwidth:.75,length:.15,texture:.28,pitch:81,impact:.17};
const wood = {filter:'lowpass',frequency:1150,bandwidth:.7,length:.13,texture:.20,pitch:117,impact:.19};
const surfaces = new Map([
  ['grass',grass], ['path',grass],
  ['asphalt',pavement], ['stone',pavement], ['road',pavement],
  ['sand',sand], ['beach',sand],
  ['volcanic',volcanic], ['lava',volcanic], ['ash',volcanic],
  ['wood',wood], ['indoors',wood]
]);

export function createGameSounds() {
  let context, master, birds, footstepNoise, unlocking;
  let realmBed, windBuffer;
  let volume = defaultVolume;
  let wasOutside = false, wasWalking = false, wasRunning = false, wasLanded = false;
  let nextBird = 0, nextFootstep = 0;

  async function unlock() {
    if (context?.state==='running') return true;
    if (unlocking) return unlocking;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return false;

    try {
      if (!context) {
        context = new AudioContext();
        master = context.createGain();
        master.gain.value = volume;
        master.connect(context.destination);
        birds = context.createGain();
        birds.gain.value = 0;
        birds.connect(master);

        footstepNoise = context.createBuffer(1,Math.ceil(context.sampleRate*.29),context.sampleRate);
        const samples = footstepNoise.getChannelData(0);
        for (let i=0; i<samples.length; i++) samples[i] = Math.random()*2-1;
      }
      unlocking = context.resume().then(()=>context.state==='running',()=>false);
      return await unlocking;
    } catch {
      return false;
    } finally {
      unlocking = null;
    }
  }

  function chirp(start) {
    const bird = birdCalls[Math.floor(Math.random()*birdCalls.length)];
    const pitch = .82+Math.random()*.27;
    for (const [offset,length,from,to] of bird) {
      const time = start+offset;
      const tone = context.createOscillator();
      const envelope = context.createGain();
      tone.type = 'sine';
      tone.frequency.setValueAtTime(from*pitch,time);
      tone.frequency.exponentialRampToValueAtTime(to*pitch,time+length*.60);
      tone.frequency.exponentialRampToValueAtTime(to*pitch*.94,time+length);
      envelope.gain.setValueAtTime(.0001,time);
      envelope.gain.exponentialRampToValueAtTime(.042,time+.025);
      envelope.gain.exponentialRampToValueAtTime(.0001,time+length);
      tone.connect(envelope).connect(birds);
      tone.start(time);
      tone.stop(time+length);
    }
  }

  function impactEnvelope(envelope,time,attack,length,peak) {
    envelope.gain.setValueAtTime(.0001,time);
    envelope.gain.exponentialRampToValueAtTime(peak,time+attack);
    envelope.gain.exponentialRampToValueAtTime(.0001,time+length);
  }

  function step(time,material,running,landed) {
    const force = landed ? .82 : running ? .64 : .48;
    const length = material.length*(landed ? 1.4 : 1);
    const source = context.createBufferSource();
    const color = context.createBiquadFilter();
    const envelope = context.createGain();
    source.buffer = footstepNoise;
    source.playbackRate.value = .9+Math.random()*.16;
    color.type = material.filter;
    color.frequency.value = material.frequency*(.85+Math.random()*.3);
    color.Q.value = material.bandwidth;
    impactEnvelope(envelope,time,.029,length,material.texture*force);
    source.connect(color).connect(envelope).connect(master);
    source.start(time);
    source.stop(time+length);

    const heel = context.createOscillator();
    const body = context.createGain();
    const pitch = material.pitch*(.9+Math.random()*.2)*(landed ? .69 : 1);
    const decay = landed ? .15 : .094;
    heel.frequency.setValueAtTime(pitch,time);
    heel.frequency.exponentialRampToValueAtTime(pitch*.79,time+decay*.76);
    impactEnvelope(body,time,.027,decay,material.impact*force);
    heel.connect(body).connect(master);
    heel.start(time);
    heel.stop(time+decay);
  }

  function setVolume(value) {
    if (!Number.isFinite(value)) return;
    volume = Math.min(1,Math.max(0,value));
    if (master) master.gain.setTargetAtTime(volume,context.currentTime,.055);
  }

  function updateRealmBed(kind,now) {
    if (realmBed?.kind===kind) return;
    if (realmBed) {
      realmBed.gain.gain.setTargetAtTime(0,now,.18);
      realmBed.source.stop(now+.75);
      realmBed=null;
    }
    if (!kind) return;
    if (!windBuffer) {
      windBuffer=context.createBuffer(1,Math.floor(context.sampleRate*2.4),context.sampleRate);
      const noise=windBuffer.getChannelData(0);
      for (let i=0;i<noise.length;i++) noise[i]=Math.random()*2-1;
    }
    const source=context.createBufferSource();
    const filter=context.createBiquadFilter();
    const gain=context.createGain();
    source.buffer=windBuffer;
    source.loop=true;
    source.playbackRate.value=kind==='Hell'?.67:1;
    filter.type=kind==='Hell'?'lowpass':'bandpass';
    filter.frequency.value=kind==='Hell'?225:kind==='Sea Beach'?530:410;
    gain.gain.value=0;
    source.connect(filter).connect(gain).connect(master);
    const bedLevel=kind==='Hell'?.17:kind==='Sea Beach'?.015:.080;
    gain.gain.setTargetAtTime(bedLevel,now,.35);
    source.start(now);
    realmBed={kind,gain,source,bedLevel};
  }

  function update({outdoors,walking,running,surface,realm,landed=false}) {
    if (context?.state!=='running') return;
    const now = context.currentTime;
    const hell = typeof realm==='string' && realm.toLowerCase()==='hell';
    const heaven = typeof realm==='string' && realm.toLowerCase()==='heaven';
    const hearBirds = !!outdoors && !hell && !heaven;
    updateRealmBed(volume && outdoors && !document.hidden && (hell || heaven || realm==='Sea Beach') ? realm : undefined,now);
    if (realmBed?.kind==='Sea Beach') {
      const swell=.55+.45*Math.sin(now*1.22+Math.sin(now*.39));
      realmBed.gain.gain.setTargetAtTime(realmBed.bedLevel*(.55+swell*swell),now,.22);
    }
    if (hearBirds!==wasOutside) {
      wasOutside = hearBirds;
      birds.gain.setTargetAtTime(hearBirds ? 1 : 0,now,.15);
      nextBird = now+1.2+Math.random()*2;
    }
    if (walking && !wasWalking) nextFootstep = now;
    if (walking && running && !wasRunning) nextFootstep = Math.min(nextFootstep,now+.16);
    wasWalking = walking;
    wasRunning = running;
    const justLanded = landed && !wasLanded;
    wasLanded = landed;
    if (!volume || document.hidden) return;

    if (hearBirds && now>=nextBird) {
      chirp(now);
      nextBird = now+7+Math.random()*8;
    }
    if (justLanded || (walking && now>=nextFootstep)) {
      const key = typeof surface==='string' ? surface.toLowerCase() : '';
      const material = surfaces.get(key) || (outdoors ? hell ? volcanic : grass : wood);
      step(now,material,running,justLanded);
      nextFootstep = now+(justLanded ? .26 : running ? .24 : .41);
    }
  }

  document.addEventListener('visibilitychange',()=>{
    if (document.hidden && context?.state==='running' && realmBed) updateRealmBed(undefined,context.currentTime);
  });
  return {unlock,setVolume,update,get context() { return context; }};
}
