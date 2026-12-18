import * as T from 'three';
import {animateAvatar,turnToward,reachPalm} from './avatar-motion.js?v=tailored';
import {diningMenus} from './cafe-menu.js?v=shared-dining';

const down = new T.Vector3(0,-1,0);
const shoulderToElbow = .24;
const elbowToHand = .24;
const beat = 1.6;
const mealLength = beat * 2;
const smooth = (start,end,value) => T.MathUtils.smoothstep(value,start,end);

function group(parent,x=0,y=0,z=0) {
  const node = new T.Group();
  node.position.set(x,y,z);
  parent.add(node);
  return node;
}

function removeModel(model) {
  model?.removeFromParent();
  model?.traverse(node=>node.geometry?.dispose());
}

function reachHand({arm,elbow}, point, side) {
  const axis = point.clone().sub(arm.position);
  const distance = Math.min(axis.length(),shoulderToElbow+elbowToHand-.008);
  axis.normalize();
  const pole = new T.Vector3(side*.48,-1,-.09);
  pole.addScaledVector(axis,-pole.dot(axis)).normalize();
  const mid = axis.clone().multiplyScalar(distance*.5)
    .addScaledVector(pole,Math.sqrt(shoulderToElbow**2-(distance*.5)**2));
  arm.quaternion.setFromUnitVectors(down,mid.clone().normalize());
  const lower = axis.multiplyScalar(distance).sub(mid).normalize();
  elbow.quaternion.setFromUnitVectors(down,lower.applyQuaternion(arm.quaternion.clone().invert()));
}

function createMealPose(actor,held,style) {
  const {limbs,head,mouth,smile} = actor.userData;
  const reach=(index,point)=>{
    if (!reachPalm(actor,index,point.x,point.y,point.z)) reachHand(limbs[index],point,index?1:-1);
  };
  return elapsed => {
    const phase = (elapsed % beat) / beat;
    const lift = smooth(.115,.36,phase) * (1-smooth(.56,.89,phase));
    const jaw = Math.sin(elapsed*31)*.5+.5;
    const eating = lift>.82 && style!=='sip';
    const chewing = phase>.6 && phase<.94 && style!=='sip';
    if (eating || chewing) {
      smile.visible = false;
      mouth.visible = true;
      mouth.scale.y = .014 + (eating ? .025 : .011)*jaw;
    }
    head.rotation.x = (style==='sip' ? -.105 : .09)*lift;
    head.rotation.y *= 1-lift;

    const preset=actor.userData.model?.preset;
    const offsetY=preset==='man'?.086:preset==='woman'?.039:0;
    const offsetZ=preset==='man'?-.026:preset==='woman'?-.089:0;
    if (style==='hands') {
      const center = new T.Vector3(0,1.36+.286*lift,.38-.103*lift);
      center.y+=offsetY*.7*lift;
      center.z+=offsetZ*lift;
      reach(0,center.clone().add(new T.Vector3(-.106,-.02,0)));
      reach(1,center.clone().add(new T.Vector3(.106,-.02,0)));
      held.position.copy(center);
      held.rotation.x = -.27*lift;
    } else {
      const hand = style==='sip' ?
        new T.Vector3(.26-.168*lift,1.29+.346*lift,.362-.091*lift) :
        new T.Vector3(.26-.14*lift,1.29+.396*lift,.362-.041*lift);
      hand.y+=offsetY*lift*(style==='sip'?1:.21);
      hand.z+=offsetZ*lift;
      if (preset && style==='fork') hand.z-=.057*lift;
      reach(1,hand);
      held.position.copy(hand);
      held.position.x -= style==='sip'?.067:.025;
      held.position.y -= style==='sip'?.035:0;
      held.rotation.x = (style==='sip'?-.78:.6)*lift;
      if (style==='fork') held.rotation.y = Math.PI*(1-lift)+.53*lift;
    }
    if (style==='sip') held.userData.food.userData.liquid.position.y = elapsed<beat?.139:.105;
    else held.userData.food.scale.setScalar(elapsed<beat?1:.67);
  };
}

export function buildDiningRoom({scene,box,cyl,sphere,mesh,avatar}, id, venue, onChange) {
  const menu = diningMenus[id];
  const room = group(scene,venue.x,0,venue.z);
  const station = new T.Vector3(0,.18,-3.1);
  const attendant = avatar(id==='cafe'?0xece0bb:0xffead3,{
    backpack:false, speaker:id, apron:id==='cafe'?0x23564d:0xa35338
  });
  room.add(attendant);
  attendant.position.copy(station);
  const tray = group(attendant.userData.rig,0,1.17,.46);
  box(.59,.035,.39,0x9a673d,0,0,0,tray,.025);
  tray.visible = false;

  const queue = [];
  const servings = new Map();
  const slots = new Map();
  let delivery, trayDish;
  const pastaCream = 0xffdfa0;

  function foodModel(item,parent) {
    const food = group(parent);
    if (item==='chai' || item==='coffee') {
      const cup = item==='chai'?0x89af92:0xe1c78f;
      const cupProfile = [[0,0],[.071,0],[.082,.026],[.101,.143],[.091,.143],[.077,.026],[0,.016]];
      mesh(new T.LatheGeometry(cupProfile.map(([radius,height])=>new T.Vector2(radius,height)),20),cup,0,0,0,food);
      const liquid = cyl(.087,.007,item==='chai'?0xba7642:0x7c4d34,0,.139,0,food);
      food.userData.liquid = liquid;
      mesh(new T.TorusGeometry(.043,.012,8,18),cup,.102,.088,0,food);
    } else if (item==='sandwich' || item==='toast') {
      box(.22,.038,.173,0xd39a59,0,.022,0,food,.014);
      box(.217,.018,.169,0x678e49,0,.049,0,food,.008);
      box(.211,.02,.16,0xc66049,0,.066,0,food,.008);
      if (item==='sandwich') box(.22,.042,.173,0xe2a75f,0,.094,0,food,.015);
      else for (const side of [-1,1]) sphere(.026,0xb9513d,side*.057,.081,0,food).scale.y=.52;
    } else if (item==='salad') {
      for (let i=0;i<8;i++) {
        const leaf = sphere(.057,i%2?0x52793b:0x75924b,Math.cos(i*2.4)*.084,.042,Math.sin(i*2.4)*.082,food);
        leaf.scale.set(1,.34,.67);
        leaf.rotation.y = i*2.4;
      }
      for (const [x,z] of [[-.055,0],[.055,-.048],[0,.069]]) sphere(.032,0xc4573d,x,.059,z,food);
    } else if (item==='alfredo') {
      for (let i=0;i<9;i++) {
        const ribbon = new T.PlaneGeometry(.022,.22,1,18);
        const points = ribbon.attributes.position;
        for (let j=0;j<points.count;j++) {
          const along = points.getY(j);
          const fold = along*56+i*.7;
          points.setXYZ(j,points.getX(j)+Math.sin(fold)*.026,Math.cos(fold)*.012,-along);
        }
        ribbon.computeVertexNormals();
        const noodle = mesh(ribbon,i%2?pastaCream:0xffe8b8,0,.025+i*.006,0,food);
        noodle.rotation.y = i*2.4;
      }
      for (const [x,z] of [[-.038,-.025],[.032,.029],[.019,-.052]]) {
        sphere(.009,0x658b42,x,.084,z,food).scale.y = .4;
      }
    } else {
      const lemon = item==='tart';
      box(.18,.1,.155,lemon?0xb37c4b:0x5a3627,0,.052,0,food,.015);
      box(.183,.029,.156,lemon?0xf5ca63:0x80503b,0,.11,0,food,.009);
      sphere(.022,0xae4c48,0,.137,0,food);
    }
    return food;
  }

  function plateModel(item,parent) {
    const plate = group(parent);
    cyl(menu[item].style==='sip'?.135:.174,.029,0xf2ead9,0,.017,0,plate);
    const food = foodModel(item,plate);
    food.position.y = .034;
    plate.userData.food = food;
    return plate;
  }

  function heldModel(item,actor) {
    const held = group(actor.userData.rig);
    if (menu[item].style!=='fork') {
      const food = foodModel(item,held);
      held.userData.food = food;
      return held;
    }
    box(.025,.018,.15,0xc3cacf,0,0,-.024,held,.007);
    for (const tooth of [-.017,0,.017]) box(.008,.012,.044,0xc3cacf,tooth,.004,-.114,held);
    const biteColors = {salad:0x879855,tart:0xe6b742,alfredo:pastaCream};
    held.userData.food = sphere(.026,biteColors[item] ?? 0x694133,0,.021,-.115,held);
    return held;
  }

  function refresh(serving,status) {
    serving.status = status;
    onChange({...serving.order,status});
  }

  function beginDelivery(serving) {
    const direction = serving.order.table==='left'?-1:1;
    const aisle = new T.Vector3(direction*1.77,.18,-1.85);
    const stop = new T.Vector3(direction*1.77,.18,-.16);
    delivery = {serving,direction,aisle,phase:'prepare',elapsed:0,path:[aisle,stop]};
    trayDish = plateModel(serving.order.item,tray);
    refresh(serving,'preparing');
  }

  function serve(time) {
    const {serving,direction} = delivery;
    const dish = plateModel(serving.order.item,room);
    const front = serving.slot < 2 ? 1 : -1;
    dish.position.set(direction*3+(serving.slot%2? .24 : -.24),1.113,front*.64);
    serving.dish = dish;
    serving.expiry = time+120;
    removeModel(trayDish);
    trayDish = null;
    refresh(serving,'served');
  }

  function updateAttendant(dt,time) {
    if (!delivery && queue.length) beginDelivery(queue.shift());
    let carrying = false, speed = 0;
    if (delivery) {
      delivery.elapsed += dt;
      if (delivery.phase==='prepare' && delivery.elapsed>=.55) delivery.phase='deliver';
      if (delivery.phase==='serve') {
        carrying = true;
        turnToward(attendant,delivery.direction*Math.PI/2,dt);
        if (delivery.elapsed>=.54) {
          serve(time);
          delivery.phase='return';
          delivery.path=[delivery.aisle,station];
          carrying = false;
        }
      } else if (delivery.phase==='deliver' || delivery.phase==='return') {
        carrying = delivery.phase==='deliver';
        const target = delivery.path[0];
        const offset = target.clone().sub(attendant.position);
        const distance = offset.length();
        speed = 2.2;
        if (distance <= speed*dt) {
          attendant.position.copy(target);
          delivery.path.shift();
          if (!delivery.path.length && carrying) {
            delivery.phase='serve';
            delivery.elapsed=0;
          } else if (!delivery.path.length) delivery = null;
        } else {
          attendant.position.addScaledVector(offset,speed*dt/distance);
          turnToward(attendant,Math.atan2(offset.x,offset.z),dt);
        }
      }
    }
    if (!delivery) turnToward(attendant,0,dt);
    tray.visible = carrying;
    animateAvatar(attendant,{speed,carrying},dt,time);
  }

  function startMeal(serving,actor) {
    const {item} = serving.order;
    const style = menu[item].style;
    const held = heldModel(item,actor);
    held.visible = false;
    const tableX = venue.x+(serving.order.table==='left'?-3:3);
    const meal = {actor,held,style,elapsed:0,tableX,tableZ:venue.z,apply:createMealPose(actor,held,style)};
    serving.meal = meal;
    actor.userData.meal = meal;
    refresh(serving,'eating');
  }

  function finishMeal(serving,time) {
    const {actor,held,style} = serving.meal;
    actor.userData.meal = null;
    removeModel(held);
    serving.meal = null;
    const food = serving.dish.userData.food;
    if (style==='sip') {
      food.visible = true;
      food.userData.liquid.visible = false;
    } else food.visible = false;
    serving.expiry = time+14;
    refresh(serving,'finished');
  }

  function removeServing(serving) {
    if (serving.meal) {
      serving.meal.actor.userData.meal = null;
      removeModel(serving.meal.held);
    }
    removeModel(serving.dish);
    slots.delete(serving.order.table+serving.slot);
    servings.delete(serving.order.id);
  }

  function activeOrder(owner) {
    return [...servings.values()].find(s=>s.order.owner===owner && s.status!=='finished');
  }

  return {
    place(order) {
      if (queue.length>=6 || servings.has(order.id) || activeOrder(order.owner)) return false;
      const orderSlots = order.side==='front'?[0,1,2,3]:[2,3,0,1];
      const slot = orderSlots.find(index=>{
        const serving = slots.get(order.table+index);
        return !serving || serving.status==='finished';
      });
      if (slot===undefined) return false;
      const previous = slots.get(order.table+slot);
      if (previous) removeServing(previous);
      const serving = {order,slot,status:'queued'};
      servings.set(order.id,serving);
      slots.set(order.table+slot,serving);
      queue.push(serving);
      return true;
    },
    mealFor(owner) {
      const serving = activeOrder(owner);
      return serving ? {...serving.order,status:serving.status} : null;
    },
    requestMeal(id,owner,findActor) {
      const serving = servings.get(id);
      if (!serving || serving.order.owner!==owner || serving.findActor || serving.status==='finished') return false;
      serving.findActor = findActor;
      return true;
    },
    update(dt,time) {
      updateAttendant(dt,time);
      for (const serving of servings.values()) {
        if (serving.status==='served' && serving.findActor) {
          const actor = serving.findActor();
          if (actor && !actor.userData.meal) startMeal(serving,actor);
        }
        if (serving.meal) {
          serving.meal.elapsed += dt;
          if (!serving.meal.held.visible && serving.meal.elapsed>=.18) {
            serving.meal.held.visible = true;
            if (serving.meal.style!=='fork') serving.dish.userData.food.visible = false;
          }
          if (serving.meal.style==='fork' && serving.meal.elapsed>=beat) serving.dish.userData.food.scale.setScalar(.56);
          if (serving.meal.elapsed>=mealLength) finishMeal(serving,time);
        } else if (time>=serving.expiry) {
          removeServing(serving);
          refresh(serving,'cleared');
        }
      }
    },
    reset() {
      queue.length = 0;
      delivery = null;
      tray.visible = false;
      removeModel(trayDish);
      trayDish = null;
      attendant.position.copy(station);
      attendant.rotation.y = 0;
      for (const serving of servings.values()) removeServing(serving);
    },
    getState() {
      return {
        phase:delivery?.phase || 'idle',
        dishes:[...servings.values()].filter(s=>s.dish).map(s=>s.order.item),
        meals:[...servings.values()].map(s=>({item:s.order.item,status:s.status}))
      };
    }
  };
}
