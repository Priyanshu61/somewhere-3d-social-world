import * as T from 'three';
import {animateAvatar,reachPalm} from './avatar-motion.js?v=tailored';
import {updateAvatarPreset} from './avatar-presets.js';

function group(parent, x=0, y=0, z=0) {
  const node = new T.Group();
  node.position.set(x,y,z);
  parent.add(node);
  return node;
}

export const stageOffset = -3.9;

export function buildParkBand({scene,box,cyl,sphere,sign,avatar,obstacle}, park) {
  const stage = group(scene,park.x,0,park.z + stageOffset);
  obstacle(6.4,.32,3.1,0x5d4132,park.x,.26,park.z + stageOffset);
  box(6.34,.045,3,0xaa764e,0,.42,0,stage);
  for (let index = -5; index <= 5; index++) {
    box(.014,.006,2.98,0x845535,index*.49,.446,0,stage);
  }
  for (const side of [-1,1]) {
    box(.16,3.27,.16,0x2e594d,3.04*side,1.84,-1.31,stage);
    box(.62,.82,.48,0x303a34,2.82*side,.85,1.21,stage,.04);
    for (const y of [.69,.99]) {
      const speaker = cyl(.125,.018,0x171f20,2.82*side,y,1.456,stage);
      speaker.rotation.x = Math.PI / 2;
    }
  }
  box(6.5,.12,.18,0x2e594d,0,3.46,-1.31,stage);
  const banner = sign('The Willow Trio',park.x,2.95,park.z + stageOffset - 1.22,'LIVE AT WILLOW PARK');
  banner.scale.set(.71,.52,1);
  const bulb = new T.MeshStandardMaterial({color:0xffe3a4,emissive:0xffb45e,emissiveIntensity:.9});
  for (let index = -6; index <= 6; index++) {
    sphere(.055,bulb,index*.44,3.33 + .1 * (index/6)**2,-1.18,stage);
  }

  const guitarist = avatar(0xc08045,{backpack:false,speaker:'park'});
  const keys = avatar(0x8b76ad,{backpack:false,speaker:'keys'});
  const drummer = avatar(0x397a78,{backpack:false,speaker:'drums'});
  stage.add(guitarist,keys,drummer);
  guitarist.position.set(-1.74,.45,.02);
  keys.position.set(.04,.45,-.10);
  drummer.position.set(1.79,.45,-.12);
  guitarist.rotation.y=.18;
  keys.rotation.y=.04;
  drummer.rotation.y=-.12;

  const guitar = group(guitarist.userData.rig,.04,1.07,.32);
  guitar.rotation.z = -.97;
  box(.45,.5,.11,0xae6934,0,0,0,guitar,.085);
  box(.094,.63,.05,0x644837,0,.48,0,guitar,.025);
  const hole = cyl(.078,.01,0x392b26,0,.01,.058,guitar);
  hole.rotation.x = Math.PI / 2;
  for (let string = -2; string <= 2; string++) box(.004,.62,.004,0xf2dbab,string*.012,.28,.066,guitar);

  const keyboard = group(stage,.04,1.52,.31);
  box(1.1,.11,.42,0x223c39,0,0,0,keyboard,.023);
  for(let index=0;index<12;index++) {
    box(.073,.034,.25,0xf2e6d4,-.442+index*.08,.064,.036,keyboard);
    if ([0,1,3,4,5,7,8,10,11].includes(index)) box(.045,.05,.16,0x29332e,-.404+index*.08,.088,-.043,keyboard);
  }
  for (const side of [-1,1]) box(.046,1.07,.046,0x334b43,.43*side,1.005,.32,stage);

  const drum = cyl(.33,.34,0x9f5233,1.81,.82,.76,stage);
  drum.rotation.x=Math.PI/2;
  const drumSkin = cyl(.3,.02,0xe4d3b9,1.81,.82,.94,stage);
  drumSkin.rotation.x=Math.PI/2;
  cyl(.22,.17,0x9f5233,1.48,1.28,.39,stage);
  cyl(.2,.02,0xe4d3b9,1.48,1.375,.39,stage);
  cyl(.023,.81,0x4d564c,1.48,.82,.39,stage);
  cyl(.024,.99,0x4d564c,2.17,.945,.46,stage);
  const cymbal = cyl(.25,.026,0xe1b858,2.17,1.46,.46,stage);
  const sticks=drummer.userData.limbs.map(()=>cyl(.009,.31,0xe5c49a,0,0,0,stage));
  const tip=new T.Vector3();

  return (beat,dt,time) => {
    const tap = Math.sin(beat * 2 * Math.PI);
    for (const performer of [guitarist,keys,drummer]) {
      animateAvatar(performer,{},dt,time);
      performer.userData.rig.rotation.z = Math.sin(beat*Math.PI+performer.position.x*.42)*.037;
    }
    const [strum,fret] = guitarist.userData.limbs;
    strum.arm.rotation.x = -.28 + tap*.14;
    strum.arm.rotation.z = .20;
    strum.elbow.rotation.x = -.82;
    fret.arm.rotation.x = -.46;
    fret.arm.rotation.z = .30;
    fret.elbow.rotation.x = -1.32 + Math.sin(beat*Math.PI/2)*.12;
    reachPalm(guitarist,0,.022,1.063+tap*.049,.404);
    const slide=.41+.068*Math.sin(beat*Math.PI/2);
    reachPalm(guitarist,1,.04+slide*.825,1.07+slide*.565,.348);
    keys.userData.limbs.forEach(({arm,elbow},index) => {
      const touch=Math.sin(beat*2*Math.PI+index*Math.PI/2);
      if (reachPalm(keys,index,(index?.19:-.19)+.063*Math.cos(beat*2+index),1.18+touch*.027,.413)) return;
      arm.rotation.x = -.65;
      elbow.rotation.x = -.65 + Math.sin(beat*2*Math.PI + index*Math.PI/2)*.15;
    });
    drummer.userData.limbs.forEach(({arm,elbow},index) => {
      const strike=Math.sin(beat*2*Math.PI+index*Math.PI);
      if (reachPalm(drummer,index,index?.32:-.29,1.144-.071*strike,index?.34:.29)) return;
      arm.rotation.x = -.38;
      elbow.rotation.x = -.66 + Math.sin(beat*2*Math.PI+index*Math.PI)*.35;
    });
    for (const performer of [guitarist,keys,drummer]) updateAvatarPreset(performer);
    sticks.forEach((stick,i)=>{
      const hand=drummer.userData.model?.bones.get(i===0?'rightHand':'leftHand');
      const elbow=drummer.userData.limbs[i].elbow;
      const position=hand ? hand.getWorldPosition(tip) : elbow.localToWorld(tip.set(0,-.24,0));
      stick.position.copy(stage.worldToLocal(position));
      stick.rotation.x=2.02+Math.sin(beat*2*Math.PI+i*Math.PI)*.33;
      stick.translateY(hand?.212:.16);
    });
    cymbal.rotation.z = tap * .034;
  };
}
