const defaultVolume = 0.35;

const birdCalls = [
  [[0, .10, 1710, 2590], [.17, .12, 2420, 2010], [.34, .11, 2160, 2900]],
  [[0, .14, 1960, 2780], [.21, .10, 2810, 2440]],
  [[0, .08, 2450, 3190], [.115, .08, 2520, 3210], [.25, .16, 3100, 2250]]
];

export function createGameSounds() {
  let context, master, birds, footstepNoise, unlocking;
  let volume = defaultVolume;
  let wasOutside = false, wasWalking = false;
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

        footstepNoise = context.createBuffer(1,Math.ceil(context.sampleRate*.15),context.sampleRate);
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

  function step(time,outdoors,running) {
    const source = context.createBufferSource();
    const color = context.createBiquadFilter();
    const envelope = context.createGain();
    const length = outdoors ? .108 : .067;
    source.buffer = footstepNoise;
    source.playbackRate.value = .95+Math.random()*.12;
    color.type = 'lowpass';
    color.frequency.value = outdoors ? 660 : 390;
    envelope.gain.setValueAtTime(.0001,time);
    envelope.gain.exponentialRampToValueAtTime(running ? .19 : .13,time+.009);
    envelope.gain.exponentialRampToValueAtTime(.0001,time+length);
    source.connect(color).connect(envelope).connect(master);
    source.start(time);
    source.stop(time+length);
  }

  function setVolume(value) {
    if (!Number.isFinite(value)) return;
    volume = Math.min(1,Math.max(0,value));
    if (master) master.gain.setTargetAtTime(volume,context.currentTime,.055);
  }

  function update({outdoors,walking,running}) {
    if (context?.state!=='running') return;
    const now = context.currentTime;
    if (outdoors!==wasOutside) {
      wasOutside = outdoors;
      birds.gain.setTargetAtTime(outdoors ? 1 : 0,now,.15);
      nextBird = now+1.2+Math.random()*2;
    }
    if (walking && !wasWalking) nextFootstep = now;
    wasWalking = walking;
    if (!volume || document.hidden) return;

    if (outdoors && now>=nextBird) {
      chirp(now);
      nextBird = now+7+Math.random()*8;
    }
    if (walking && now>=nextFootstep) {
      step(now,outdoors,running);
      nextFootstep = now+(running ? .24 : .43);
    }
  }

  return {unlock,setVolume,update};
}
