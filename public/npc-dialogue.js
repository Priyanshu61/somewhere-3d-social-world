import {npcLines,npcNames,speakerFor} from './npc-lines.js';

// Sample the next 30 ms of the voice, before the player's volume control.
function mouthLevel(context, buffer, started) {
  const samples = buffer.getChannelData(0);
  const rate = buffer.sampleRate;
  return () => {
    const start = Math.max(0, Math.floor((context.currentTime-started)*rate));
    const end = Math.min(samples.length,start+Math.ceil(.03*rate));
    let energy = 0;
    for (let i=start; i<end; i+=4) energy += samples[i]*samples[i];
    return end>start ? Math.min(1,7*Math.sqrt(energy*4/(end-start))) : 0;
  };
}

export function createNpcDialogue({caption,getContext,animate}) {
  let enabled = true, volume = .3, active = null;
  const clips = new Map();

  function silence() {
    if (!active) return;
    active.cancelled = true;
    active.controller?.abort();
    if (active.source) {
      active.source.stop();
      active.source.disconnect();
      active.gain.disconnect();
    }
    if (active.utterance) window.speechSynthesis.cancel();
    active.level = ()=>0;
  }

  function stop() {
    if (!active) return;
    silence();
    clearTimeout(active.timer);
    active = null;
    animate(null);
    caption.hidden = true;
    caption.textContent = '';
  }

  function expire(line, ms) {
    clearTimeout(line.timer);
    line.timer = setTimeout(()=>{ if (active===line) stop(); },ms);
  }

  function fallback(line) {
    const synthesis = window.speechSynthesis;
    if (!synthesis || !window.SpeechSynthesisUtterance || line.cancelled) return;
    try {
      const utterance = new window.SpeechSynthesisUtterance(line.words);
      utterance.lang = 'en-US';
      utterance.volume = volume;
      const local = synthesis.getVoices().find(v=>v.localService && /^en\b/i.test(v.lang));
      if (local) utterance.voice = local;
      utterance.onend = utterance.onerror = ()=>{
        line.utterance = null;
        line.level = ()=>0;
      };
      line.utterance = utterance;
      synthesis.speak(utterance);
    } catch { line.utterance = null; }
  }

  async function play(line, file) {
    const context = getContext();
    if (!context || context.state!=='running') return fallback(line);
    try {
      let buffer = clips.get(file);
      if (!buffer) {
        const controller = line.controller = new AbortController();
        const timeout = setTimeout(()=>controller.abort(),2500);
        try {
          const response = await fetch('./assets/npc/'+file+'.mp3',{signal:controller.signal});
          if (!response.ok) throw Error('Speech clip unavailable');
          buffer = await context.decodeAudioData(await response.arrayBuffer());
          // Bound decoded audio memory on phones. The HTTP cache keeps the rest.
          if (clips.size>=8) clips.delete(clips.keys().next().value);
          clips.set(file,buffer);
        } finally {
          clearTimeout(timeout);
          line.controller = null;
        }
      }
      if (line.cancelled || active!==line || document.hidden) return;
      const source = line.source = context.createBufferSource();
      source.buffer = buffer;
      const gain = line.gain = context.createGain();
      gain.gain.value = volume;
      source.connect(gain);
      gain.connect(context.destination);
      source.onended = ()=>{
        source.disconnect();
        gain.disconnect();
        line.level = ()=>0;
        line.source = null;
      };
      const start = context.currentTime;
      source.start(start);
      line.level = mouthLevel(context,buffer,start);
      expire(line,Math.max(3000,buffer.duration*1000+450));
    } catch {
      if (!line.cancelled && active===line) fallback(line);
    }
  }

  function speak(venue, key, ambient=false) {
    if (document.hidden || !Object.hasOwn(npcLines,venue) || !Object.hasOwn(npcLines[venue],key)) return;
    // Other tables never interrupt your exchange with the server.
    if (ambient && active && (active.source || active.controller || active.utterance ||
        performance.now()-active.started<2000)) return;
    stop();
    const words = npcLines[venue][key];
    const speaker = speakerFor(venue,key);
    const line = active = {words,started:performance.now(),level:()=>.4+.3*Math.sin(performance.now()*.024)};
    const label = document.createElement('strong');
    label.textContent = npcNames[speaker];
    caption.replaceChildren(label,document.createTextNode(words));
    caption.hidden = false;
    animate(speaker,()=>line.level(),key==='hello' || key==='back');
    expire(line,Math.max(3400,words.split(/\s+/).length*420));
    if (enabled && volume) play(line,venue+'-'+key);
  }

  return {
    speak, stop,
    setEnabled(value) {
      enabled = Boolean(value);
      if (!enabled) silence();
    },
    setVolume(value) {
      volume = Math.max(0,Math.min(1,value));
      if (!volume) silence();
      else if (active?.source) active.gain.gain.setTargetAtTime(volume,getContext().currentTime,.03);
    }
  };
}
