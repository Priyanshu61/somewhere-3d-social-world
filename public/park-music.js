// Original melodies and accompaniment for The Willow Trio. All sounds are synthesized.
const sampleRate = 24_000;
const songs = [
  {
    title:'Willow Waltz', bpm:108, beats:3,
    chords:[[50,53,57],[46,50,53],[41,45,48],[48,52,55],[43,46,50],[46,50,53],[45,49,52],[50,53,57]],
    melody:[
      [74,77,79,null,81,77],[77,null,74,72,null,70],[69,72,77,76,72,null],[67,72,76,null,74,72],
      [70,74,null,79,77,74],[77,74,72,null,70,74],[73,null,76,81,79,76],[74,null,77,72,74,null]
    ],
    encore:[
      [81,84,86,null,84,81],[82,null,81,77,74,null],[76,77,81,null,84,81],[79,76,74,72,76,null],
      [82,86,null,84,82,79],[77,null,82,81,77,74],[76,81,85,null,81,76],[77,null,74,69,74,null]
    ]
  },
  {
    title:'Sun Through Leaves', bpm:112, beats:4,
    chords:[[48,52,55],[45,48,52],[41,45,48],[43,47,50],[40,43,47],[45,48,52],[41,45,48],[43,47,53]],
    melody:[
      [72,null,76,79,null,81,79,76],[72,76,null,74,69,null,72,76],[77,null,81,84,81,77,null,76],[74,79,null,77,74,71,null,74],
      [76,79,83,null,81,79,76,null],[76,null,72,74,76,81,null,79],[77,null,76,72,69,72,77,null],[79,77,74,null,71,74,72,null]
    ],
    encore:[
      [84,83,79,null,76,79,81,84],[81,null,79,76,null,84,81,76],[81,84,null,84,86,84,81,77],[79,83,86,null,83,79,77,null],
      [79,null,83,88,86,83,79,76],[84,81,null,79,76,79,81,null],[86,null,84,81,77,81,84,null],[83,79,77,74,72,null,null,null]
    ]
  }
];

const settings = ['Harbor', 'Sunset', 'Boardwalk', 'Neon', 'Palm', 'Moonlit', 'Rainy', 'Cypress', 'Ocean', 'Midnight'];
const moods = ['Cruise', 'Boogie', 'Stroll', 'Drive', 'Dream', 'Groove', 'Jam', 'Breeze', 'Swing', 'Haze'];
const harmonies = [
  [0,-3,-7,-5], [0,-5,-3,-7], [0,-2,-4,-5], [0,5,3,7], [0,-7,-5,-2]
];
for (const [settingIndex,setting] of settings.entries()) {
  for (const [moodIndex,mood] of moods.entries()) {
    let seed = 6731+settingIndex*3343+moodIndex*1217;
    const roll = limit => {
      seed = seed*16807%2147483647;
      return seed%limit;
    };
    const beats = moodIndex%4===2 ? 3 : 4;
    const root = 45+(settingIndex*7+moodIndex*2)%12;
    const progression = harmonies[(settingIndex+moodIndex)%harmonies.length];
    const chords = Array.from({length:8},(_,bar)=>{
      const tonic = root+progression[(bar+(bar>=4 && moodIndex%2 ? 1 : 0))%4];
      return [tonic,tonic+(roll(3)===0?3:4),tonic+7];
    });
    const phrase = octave=>chords.map(([tonic,third,fifth])=>{
      const notes = [tonic,third,fifth,tonic+2,tonic+9];
      return Array.from({length:beats*2},(_,step)=>step%2 && roll(4)<2 ?
        null : notes[roll(step===0?3:notes.length)]+octave);
    });
    songs.push({title:setting+' '+mood,bpm:88+roll(43),beats,chords,melody:phrase(12),encore:phrase(24)});
  }
}

export const parkTrackCount = songs.length;
let totalFrames = 0;
for (const song of songs) {
  song.start = totalFrames / sampleRate;
  song.beatLength = 60 / song.bpm;
  song.duration = Math.round(16 * song.beats * song.beatLength * sampleRate) / sampleRate;
  totalFrames += Math.round(song.duration * sampleRate);
}
const duration = totalFrames / sampleRate;

export function parkSongAt(timestamp = Date.now()) {
  const position = (timestamp / 1000) % duration;
  let start = 0, end = songs.length;
  while (end-start>1) {
    const middle = Math.floor((start+end)/2);
    if (position>=songs[middle].start) start = middle;
    else end = middle;
  }
  const song = songs[start];
  const offset = position-song.start;
  return {title:song.title, beat:offset/song.beatLength, offset, index:start};
}

function pluck(context, note, start, length, volume, color) {
  const envelope = context.createGain();
  envelope.gain.setValueAtTime(.0001,start);
  envelope.gain.exponentialRampToValueAtTime(volume,start + .012);
  envelope.gain.exponentialRampToValueAtTime(.0001,start + length);
  envelope.connect(context.destination);
  const oscillator = context.createOscillator();
  oscillator.type = color;
  oscillator.frequency.value = 440 * 2 ** ((note - 69) / 12);
  oscillator.connect(envelope);
  oscillator.start(start);
  oscillator.stop(start + length);
}

function kick(context, start) {
  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  oscillator.frequency.setValueAtTime(94,start);
  oscillator.frequency.exponentialRampToValueAtTime(40,start + .13);
  envelope.gain.setValueAtTime(.0001,start);
  envelope.gain.exponentialRampToValueAtTime(.14,start + .012);
  envelope.gain.exponentialRampToValueAtTime(.0001,start + .19);
  oscillator.connect(envelope).connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + .2);
}

function brush(context, noise, start, volume) {
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const envelope = context.createGain();
  source.buffer = noise;
  filter.type = 'bandpass';
  filter.frequency.value = 3500;
  envelope.gain.setValueAtTime(volume,start);
  envelope.gain.exponentialRampToValueAtTime(.0001,start + .1);
  source.connect(filter).connect(envelope).connect(context.destination);
  source.start(start);
}

function renderSong(song) {
  const OfflineContext = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const mix = new OfflineContext(1,Math.round(song.duration*sampleRate),sampleRate);
  const noise = mix.createBuffer(1,Math.round(.11 * sampleRate),sampleRate);
  const samples = noise.getChannelData(0);
  let seed = 411;
  for (let i = 0; i < samples.length; i++) {
    seed = seed * 16807 % 2147483647;
    samples[i] = 2 * seed / 2147483647 - 1;
  }
    for (let bar = 0; bar < 16; bar++) {
      const chord = song.chords[bar % 8];
      const melody = (bar < 8 ? song.melody : song.encore)[bar % 8];
      const start = bar * song.beats * song.beatLength;
      for (let pulse = 0; pulse < song.beats; pulse++) {
        const time = start + pulse * song.beatLength;
        if (pulse === 0 || song.beats === 4 && pulse === 2) kick(mix,time);
        brush(mix,noise,time + song.beatLength * .5,pulse % 2 ? .057 : .032);
        pluck(mix,chord[pulse === 2 ? 2 : 0] - 12,time,.4,pulse === 0 ? .19 : .092,'sine');
        if (pulse > 0 || song.beats === 4) {
          chord.forEach((note,index) => pluck(mix,note,time + .018 * index,.35,.064,'triangle'));
        }
      }
      melody.forEach((note,index) => {
        if (note === null) return;
        const time = start + index * song.beatLength / 2;
        const length = melody[index+1] === null ? .48 : .25;
        pluck(mix,note,time,length,.13,'triangle');
        pluck(mix,note+12,time,.17,.022,'sine');
      });
    }
  return mix.startRendering();
}

export function createParkAudio(onError) {
  let context, gain, rendered, source, renderedIndex;
  let enabled = false, volume = 0, version = 0;
  function stop() {
    if (!source) return;
    source.stop();
    source.disconnect();
    source = null;
  }
  async function play() {
    const attempt = ++version;
    try {
      const {index} = parkSongAt();
      if (renderedIndex!==index) {
        renderedIndex = index;
        rendered = renderSong(songs[index]);
      }
      const buffer = await rendered;
      if (attempt !== version || !enabled || !volume || source) return;
      const position = parkSongAt();
      if (position.index!==index) return play();
      source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(gain);
      const playing = source;
      playing.onended = ()=>{
        if (source!==playing) return;
        source = null;
        playing.disconnect();
        if (enabled && volume) play();
      };
      source.start(0,position.offset);
    } catch {
      if (attempt !== version) return;
      enabled = false;
      rendered = null;
      renderedIndex = undefined;
      onError();
    }
  }
  return {
    get enabled() { return enabled; },
    async toggle() {
      if (enabled) {
        enabled = false;
        version++;
        stop();
        return;
      }
      try {
        if (!context) {
          const AudioContext = window.AudioContext || window.webkitAudioContext;
          context = new AudioContext();
          gain = context.createGain();
          gain.gain.value = 0;
          gain.connect(context.destination);
        }
        await context.resume();
        enabled = true;
        gain.gain.setTargetAtTime(volume,context.currentTime,.1);
        if (volume) await play();
      } catch {
        enabled = false;
        onError();
      }
    },
    update(nextVolume) {
      if (volume === nextVolume) return;
      const entered = !volume && nextVolume;
      volume = nextVolume;
      if (!enabled) return;
      gain.gain.setTargetAtTime(volume,context.currentTime,.1);
      if (!volume) {
        version++;
        stop();
      } else if (entered) {
        play();
      }
    }
  };
}
