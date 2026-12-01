import * as T from 'three';
import {animateAvatar,turnToward} from './avatar-motion.js?v=park-and-cafe';
import {cafeMenu} from './cafe-menu.js?v=park-and-cafe';

function group(parent, x=0, y=0, z=0) {
  const node = new T.Group();
  node.position.set(x,y,z);
  parent.add(node);
  return node;
}

export function buildCafe({scene,box,cyl,sphere,mesh,avatar}, venue, onServed) {
  const room = group(scene,venue.x,0,venue.z);
  const station = new T.Vector3(0,.18,-3.1);
  const attendant = avatar(0xece0bb,{backpack:false, apron:0x23564d});
  room.add(attendant);
  attendant.position.copy(station);
  const tray = group(attendant.userData.rig,0,1.17,.46);
  box(.59,.035,.39,0x9a673d,0,0,0,tray,.025);
  tray.visible = false;

  const queue = [];
  const dishes = new Map();
  const occupied = new Map();
  let active = null, carried = null;

  function makeDish(item,parent) {
    const dish = group(parent);
    if (item === 'chai' || item === 'coffee') {
      const cup = item === 'chai' ? 0x82a88c : 0xdac696;
      const drink = item === 'chai' ? 0xad713e : 0x654027;
      cyl(.142,.031,0xf4ebd9,0,.02,0,dish);
      cyl(.098,.14,cup,0,.098,0,dish);
      cyl(.085,.011,drink,0,.17,0,dish);
      mesh(new T.TorusGeometry(.044,.012,8,18),cup,.104,.107,0,dish);
      if (item === 'coffee') {
        const foam = sphere(.028,0xf2d5a5,0,.178,0,dish);
        foam.scale.y = .1;
      }
    } else {
      cyl(.175,.035,0xf2e8d5,0,.021,0,dish);
      if (item === 'sandwich') {
        box(.21,.04,.17,0xd9984e,0,.063,0,dish,.015);
        box(.218,.02,.177,0x689b52,0,.091,0,dish,.007);
        box(.203,.019,.161,0xdd7252,0,.111,0,dish,.007);
        box(.21,.045,.17,0xe2a75f,0,.14,0,dish,.015);
      } else {
        box(.18,.12,.155,0x592e20,0,.103,0,dish,.016);
        box(.181,.019,.156,0xba784a,0,.1,0,dish,.004);
        box(.185,.028,.161,0x6e402a,0,.166,0,dish,.009);
        sphere(.027,0xaf364c,0,.194,0,dish);
      }
    }
    return dish;
  }

  function removeDish(dish) {
    if (!dish) return;
    dish.removeFromParent();
    dish.traverse(node => node.geometry?.dispose());
  }

  function begin(order) {
    const side = order.table === 'left' ? -1 : 1;
    const stop = new T.Vector3(side*1.77,.18,-.16);
    const aisle = new T.Vector3(side*1.77,.18,-1.85);
    active = {order, side, phase:'prepare', elapsed:0, path:[aisle,stop]};
    carried = makeDish(order.item,tray);
  }

  function putOnTable(time) {
    const {order,side} = active;
    const slot = occupied.get(order.table) || 0;
    const key = order.table + slot;
    removeDish(dishes.get(key)?.dish);
    const dish = makeDish(order.item,room);
    dish.position.set(side*2.74,1.11,slot === 0 ? -.34 : .34);
    dishes.set(key,{dish, item:order.item, expires:time+45});
    occupied.set(order.table,1-slot);
    removeDish(carried);
    carried = null;
    onServed(order);
  }

  return {
    place(order) {
      if (!Object.hasOwn(cafeMenu,order.item) || !['left','right'].includes(order.table) || queue.length >= 6) return false;
      queue.push(order);
      return true;
    },
    update(dt,time) {
      for (const [key,data] of dishes) if (time >= data.expires) {
        removeDish(data.dish);
        dishes.delete(key);
      }
      if (!active && queue.length) begin(queue.shift());
      let speed = 0;
      let carrying = false;
      if (active) {
        active.elapsed += dt;
        if (active.phase === 'prepare' && active.elapsed >= .55) active.phase = 'deliver';
        if (active.phase === 'deliver' || active.phase === 'return') {
          carrying = active.phase === 'deliver';
          const target = active.path[0];
          const delta = target.clone().sub(attendant.position);
          const distance = delta.length();
          if (distance <= 2.2 * dt) {
            attendant.position.copy(target);
            active.path.shift();
            if (!active.path.length) {
              if (carrying) {
                active.phase = 'serve';
                active.elapsed = 0;
              } else active = null;
            }
          } else {
            speed = 2.2;
            attendant.position.addScaledVector(delta, speed * dt / distance);
            turnToward(attendant,Math.atan2(delta.x,delta.z),dt);
          }
        } else if (active.phase === 'serve') {
          carrying = true;
          turnToward(attendant,active.side * Math.PI / 2,dt);
          if (active.elapsed >= .62) {
            putOnTable(time);
            carrying = false;
            active.phase = 'return';
            active.path = [new T.Vector3(active.side*1.77,.18,-1.85),station];
          }
        }
      }
      tray.visible = carrying;
      animateAvatar(attendant,{speed, carrying},dt,time);
    },
    reset() {
      queue.length = 0;
      active = null;
      tray.visible = false;
      removeDish(carried);
      carried = null;
      attendant.position.copy(station);
      attendant.rotation.y = 0;
      for (const {dish} of dishes.values()) removeDish(dish);
      dishes.clear();
      occupied.clear();
    },
    getState() {
      return {phase:active?.phase || 'idle', waiting:queue.length, dishes:[...dishes.values()].map(dish => dish.item)};
    }
  };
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

  const guitarist = avatar(0xc08045,{backpack:false});
  const keys = avatar(0x8b76ad,{backpack:false});
  const drummer = avatar(0x397a78,{backpack:false});
  stage.add(guitarist,keys,drummer);
  guitarist.position.set(-1.74,.45,.02);
  keys.position.set(.04,.45,-.31);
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
  cyl(.024,.99,0x4d564c,2.17,.945,.46,stage);
  const cymbal = cyl(.25,.026,0xe1b858,2.17,1.46,.46,stage);
  drummer.userData.limbs.forEach(({elbow}) => {
    const stick = cyl(.012,.31,0xe5c49a,0,-.22,.185,elbow);
    stick.rotation.x = Math.PI / 2;
  });

  return (beat,dt,time) => {
    const tap = Math.sin(beat * 2 * Math.PI);
    for (const performer of [guitarist,keys,drummer]) {
      animateAvatar(performer,{},dt,time);
      performer.userData.rig.rotation.z += Math.sin(beat*Math.PI) * .04;
    }
    const [strum,fret] = guitarist.userData.limbs;
    strum.arm.rotation.x = -.95 + tap*.24;
    strum.elbow.rotation.x = -.82;
    fret.arm.rotation.x = -.79;
    fret.elbow.rotation.x = -.92 + Math.sin(beat*Math.PI/2)*.14;
    keys.userData.limbs.forEach(({arm,elbow},index) => {
      arm.rotation.x = -.75;
      elbow.rotation.x = -1.17 + Math.sin(beat*2*Math.PI + index*Math.PI/2)*.19;
    });
    drummer.userData.limbs.forEach(({arm,elbow},index) => {
      arm.rotation.x = -.68;
      elbow.rotation.x = -.83 + Math.sin(beat*2*Math.PI+index*Math.PI)*.41;
    });
    cymbal.rotation.z = tap * .034;
  };
}
