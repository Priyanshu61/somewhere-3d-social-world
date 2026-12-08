import * as T from 'three';

const smokeLimit=96;
const maxEngineVoices=4;
const soundRange=28;
const smokeRange=48;
const clamp01=value=>Math.min(1,Math.max(0,value));
const randomBetween=(min,max)=>min+(max-min)*Math.random();

// Rolls the engine through a few overlapping ratios as the car picks up speed.
const gearSpeeds=[0,5.8,10.1,15.3,21];
function engineFrequency(speed,throttle,bike) {
  if (bike) return 7.8+speed*1.25+throttle*(4.2+speed*.12);
  const gear=Math.max(0,gearSpeeds.findLastIndex(limit=>speed>=limit));
  const progress=(speed-gearSpeeds[gear])/Math.max(1,(gearSpeeds[gear+1]??28)-gearSpeeds[gear]);
  return (gear===0 ? 54 : 104+gear*8)+clamp01(progress)*128+throttle*31;
}

function engineWaves(context) {
  const car = [0,1,.56,.28,.17,.09,.12,.065,.032,.058,.021,.026];
  const bike = [0,.31,.83,.87,.78,.62,.50,.43,.36,.30,.24,.20,.14,.10,.08,.04,.025];
  return {
    car:context.createPeriodicWave(new Float32Array(car.length),Float32Array.from(car)),
    bike:context.createPeriodicWave(Float32Array.from(bike),new Float32Array(bike.length))
  };
}

function makeSmoke(scene) {
  const positions=new Float32Array(smokeLimit*3);
  const shape=new Float32Array(smokeLimit*3);
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(positions,3).setUsage(T.DynamicDrawUsage));
  geometry.setAttribute('puff',new T.BufferAttribute(shape,3).setUsage(T.DynamicDrawUsage));
  const material=new T.ShaderMaterial({
    uniforms:T.UniformsUtils.merge([T.UniformsLib.fog,{height:{value:1}}]),
    fog:true,
    transparent:true,
    depthWrite:false,
    vertexShader:/* glsl */`
      attribute vec3 puff;
      uniform float height;
      varying vec2 smoke;
      #include <fog_pars_vertex>
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position,1.0);
        smoke = puff.yz;
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp(puff.x * height * projectionMatrix[1][1] / max(1.0, -mvPosition.z), 1.0, 100.0);
        #include <fog_vertex>
      }
    `,
    fragmentShader:/* glsl */`
      varying vec2 smoke;
      #include <fog_pars_fragment>
      void main() {
        vec2 coord = gl_PointCoord * 2.0 - 1.0;
        float angle = smoke.y * 4.1;
        mat2 spin = mat2(cos(angle), sin(angle), -sin(angle), cos(angle));
        vec2 p = spin * coord;
        float billow = length(p + vec2(0.1*sin(p.y*5.0+angle), 0.08*sin(p.x*6.0)));
        float softEdge = 1.0 - smoothstep(0.2, 0.96, billow);
        float grain = 0.90 + 0.08*sin(p.x*12.3+p.y*8.5+angle);
        float alpha = smoke.x * softEdge * grain;
        if (alpha < .004) discard;
        gl_FragColor = vec4(mix(vec3(.32,.35,.39),vec3(.56,.58,.60),softEdge),alpha);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  const particles=new T.Points(geometry,material);
  particles.frustumCulled=false;
  particles.visible=false;
  particles.renderOrder=3;
  scene.add(particles);
  const pool=Array.from({length:smokeLimit},()=>({age:0,life:0,x:0,y:0,z:0,dx:0,dy:0,dz:0,size:0,shade:0}));
  const start=new T.Vector3(), rear=new T.Vector3(), tail=new T.Vector3();
  let head=0;

  function emit({model,exhaust,kind},speed,throttle) {
    if (!exhaust?.length) return;
    model.updateWorldMatrix(true,false);
    start.set(0,0,0).applyMatrix4(model.matrixWorld);
    rear.set(0,0,-1).applyMatrix4(model.matrixWorld).sub(start).normalize();
    for (const point of exhaust) {
      tail.set(point.x,point.y,point.z).applyMatrix4(model.matrixWorld);
      const drift=Math.min(2.5,.4+speed*.08+throttle*.85);
      const particle=pool[head];
      head=(head+1)%smokeLimit;
      Object.assign(particle,{
        age:0,life:randomBetween(.72,1.36),
        x:tail.x+rear.x*.055,y:tail.y,z:tail.z+rear.z*.055,
        dx:rear.x*drift+randomBetween(-.24,.24),dy:randomBetween(.24,.62),dz:rear.z*drift+randomBetween(-.18,.18),
        size:kind==='bike' ? randomBetween(.085,.115) : randomBetween(.105,.17),
        shade:randomBetween(.1,1)
      });
    }
  }

  function update(dt) {
    let count=0;
    for (const puff of pool) {
      if (puff.age>=puff.life) continue;
      puff.age+=dt;
      const progress=puff.age/puff.life;
      if (progress>=1) continue;
      puff.x+=puff.dx*dt;
      puff.y+=puff.dy*dt;
      puff.z+=puff.dz*dt;
      const i=count*3;
      positions[i]=puff.x;
      positions[i+1]=puff.y;
      positions[i+2]=puff.z;
      shape[i]=puff.size+progress*.44;
      shape[i+1]=(1-progress)**1.9*Math.min(1,.19+progress*12)*.38;
      shape[i+2]=puff.shade+progress*.17;
      count++;
    }
    particles.visible=count>0;
    if (!count) return;
    material.uniforms.height.value=innerHeight*Math.min(devicePixelRatio || 1,1.5);
    geometry.setDrawRange(0,count);
    geometry.attributes.position.needsUpdate=geometry.attributes.puff.needsUpdate=true;
  }
  return {emit,update,clear(){
    for (const puff of pool) puff.age=puff.life;
    particles.visible=false;
  }};
}

export function createVehicleEffects({scene}) {
  const smoke=makeSmoke(scene);
  const voices=new Map(), emitters=new Map();
  let context, mix, waves, raspBuffer, unlocking;
  let volume=.30;

  async function unlock() {
    if (context?.state==='running') return true;
    if (unlocking) return unlocking;
    const AudioContext=window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return false;
    try {
      if (!context) {
        context=new AudioContext();
        mix=context.createGain();
        mix.gain.value=volume;
        mix.connect(context.destination);
        waves=engineWaves(context);
        raspBuffer=context.createBuffer(1,Math.round(context.sampleRate*.31),context.sampleRate);
        const data=raspBuffer.getChannelData(0);
        for (let i=0;i<data.length;i++) data[i]=Math.random()*2-1;
      }
      unlocking=context.resume().then(()=>context.state==='running',()=>false);
      return await unlocking;
    } catch {
      return false;
    } finally {
      unlocking=null;
    }
  }

  function makeVoice(bike) {
    const motor=context.createOscillator();
    motor.setPeriodicWave(bike ? waves.bike : waves.car);
    motor.frequency.value=bike ? 7.8 : 54;
    const secondary=context.createOscillator();
    secondary.type=bike?'sine':'triangle';
    secondary.frequency.value=bike ? 15.6 : 108;
    const color=context.createBiquadFilter();
    color.type='lowpass';
    color.Q.value=bike?.9:1.45;
    color.frequency.value=bike?225:460;
    const resonance=context.createGain();
    resonance.gain.value=bike?.19:.11;
    const highPass=context.createBiquadFilter();
    highPass.type='highpass';
    highPass.frequency.value=bike?40:44;
    const rasp=context.createBufferSource(), raspColor=context.createBiquadFilter(), texture=context.createGain();
    rasp.buffer=raspBuffer;
    rasp.loop=true;
    raspColor.type='bandpass';
    raspColor.Q.value=.63;
    texture.gain.value=0;
    const gain=context.createGain();
    gain.gain.value=0;
    motor.connect(color).connect(highPass);
    secondary.connect(resonance).connect(highPass);
    rasp.connect(raspColor).connect(texture).connect(highPass);
    highPass.connect(gain).connect(mix);
    motor.start();
    secondary.start();
    rasp.start();
    return {motor,secondary,color,rasp,raspColor,texture,gain,distance:0,fresh:true};
  }

  function releaseVoice(id,voice) {
    const now=context.currentTime;
    voice.gain.gain.setTargetAtTime(0,now,.045);
    for (const source of [voice.motor,voice.secondary,voice.rasp]) source.stop(now+.17);
    voice.rasp.onended=()=>voice.gain.disconnect();
    voices.delete(id);
  }

  function setVolume(value) {
    if (!Number.isFinite(value)) return;
    volume=clamp01(value);
    if (mix) mix.gain.setTargetAtTime(document.hidden?0:volume,context.currentTime,.06);
    if (!volume || document.hidden) for (const [id,voice] of voices) releaseVoice(id,voice);
  }

  function paintAudio(entry,dt) {
    const {vehicle,distance,speed,throttle}=entry;
    const bike=vehicle.kind==='bike';
    let voice=voices.get(vehicle.id);
    if (!voice) {
      voice=makeVoice(bike);
      voices.set(vehicle.id,voice);
    }
    const now=context.currentTime;
    const doppler=voice.fresh ? 1 : T.MathUtils.clamp(1-(distance-voice.distance)/dt/180,.89,1.12);
    const idleFlutter=bike ? 1+.022*Math.sin(now*6.2) : 1+.008*Math.sin(now*5.2);
    const frequency=engineFrequency(speed,throttle,bike)*idleFlutter*doppler;
    const presence=clamp01(1-distance/soundRange)**1.6;
    voice.fresh=false;
    voice.distance=distance;
    voice.motor.frequency.setTargetAtTime(frequency,now,.09);
    voice.secondary.frequency.setTargetAtTime(frequency*(bike?3:2.015),now,.10);
    voice.color.frequency.setTargetAtTime(bike?188+speed*14+throttle*210:325+speed*34+throttle*650,now,.14);
    voice.raspColor.frequency.setTargetAtTime((bike?155:280)+frequency*4,now,.16);
    voice.texture.gain.setTargetAtTime(throttle*(bike?.13:.23),now,.12);
    voice.gain.gain.setTargetAtTime(presence*((bike?.23:.21)+throttle*.17+Math.min(speed,22)*.005),now,.075);
  }

  function update(vehicles,listener,dt) {
    if (!Number.isFinite(dt) || dt<=0) return;
    const frame=Math.min(.08,dt);
    const nearby=[];
    const active=new Set();
    for (const vehicle of vehicles) {
      const {id,model}=vehicle;
      if (!model || model.visible===false) continue;
      const dx=model.position.x-listener.x,dz=model.position.z-listener.z;
      const dy=model.position.y-(listener.y || 0);
      const distance=Math.hypot(dx,dy,dz);
      if (distance>smokeRange) continue;
      const speed=Math.abs(vehicle.speed || 0);
      const throttle=clamp01(Math.abs(Number(vehicle.throttle) || 0));
      active.add(id);
      const pending=(emitters.get(id) || 0)+frame;
      if (pending>=.24-throttle*.115) {
        smoke.emit(vehicle,speed,throttle);
        emitters.set(id,0);
      } else emitters.set(id,pending);
      if (distance<soundRange) nearby.push({vehicle,distance,speed,throttle});
    }
    for (const id of emitters.keys()) if (!active.has(id)) emitters.delete(id);
    smoke.update(frame);
    if (context?.state!=='running' || !volume || document.hidden) return;
    nearby.sort((a,b)=>a.distance-b.distance);
    const candidates=nearby.slice(0,maxEngineVoices);
    const audible=new Set(candidates.map(entry=>entry.vehicle.id));
    for (const [id,voice] of voices) if (!audible.has(id)) releaseVoice(id,voice);
    for (const candidate of candidates) paintAudio(candidate,frame);
  }

  document.addEventListener('visibilitychange',()=>setVolume(volume));
  return {unlock,setVolume,update,reset(){
    smoke.clear();
    emitters.clear();
    for (const [id,voice] of voices) releaseVoice(id,voice);
  }};
}
