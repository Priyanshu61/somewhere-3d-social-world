import * as T from 'three';
import {buildCars,buildCar,buildJetpack} from './vehicles.js';

export const flightCeiling = 19;
const nearby = (item, position, radius) => Math.hypot(item.x-position.x,item.z-position.z)<radius;
const blend = (current,target,speed,dt) => T.MathUtils.lerp(current,target,1-Math.exp(-speed*dt));

export function createTravel({scene,me,keys,frontiers,blocked,land,look,announce,portalEffect}) {
  const cars = buildCars({scene});
  const parked = cars.map(car=>({car,x:car.x,z:car.z,yaw:car.yaw}));
  const remoteCars = new Map();
  let driving=null, speed=0, steer=0, jetpack=false, throttle=0;
  const pack = buildJetpack();
  pack.position.set(0,1.22,-.405);
  pack.visible = false;
  me.userData.rig.add(pack);

  function setPack(actor,charged,firing=false) {
    let item = actor===me ? pack : actor.userData.travelPack;
    if (!item && charged) {
      item = actor.userData.travelPack = buildJetpack();
      item.position.set(0,1.22,-.405);
      actor.userData.rig.add(item);
    }
    if (!item) return;
    item.visible = charged;
    for (const plume of item.userData.plumes || []) plume.visible = charged && firing;
  }

  function drawCar(car,x,z,yaw,turn,velocity,dt) {
    car.model.position.set(x,0,z);
    car.model.rotation.y = yaw;
    if (!dt) car.model.rotation.set(0,yaw,0);
    for (const wheel of car.wheels) {
      if (wheel.front) wheel.hub.rotation.y = turn*.42;
      wheel.spin.rotation.x += velocity*dt/car.radius;
    }
  }

  function keepParkedModels() {
    const used = new Set([...remoteCars.values()].map(car=>car.id));
    for (const {car} of parked) car.model.visible = car===driving || !used.has(car.id);
  }

  function leaveCar() {
    if (!driving) return true;
    const p = me.position;
    const angle = me.rotation.y;
    const points = [1,-1].map(side=>({
      x:p.x+Math.cos(angle)*side*1.7,z:p.z-Math.sin(angle)*side*1.7
    }));
    points.push({x:p.x-Math.sin(angle)*3,z:p.z-Math.cos(angle)*3});
    const exit = points.find(point=>Math.abs(point.x)<59 && Math.abs(point.z)<59 && !blocked(point.x,point.z));
    if (!exit) {
      announce('Move the car away from the wall to get out.');
      return false;
    }
    const car = driving;
    const spot = parked.find(entry=>entry.car===car);
    drawCar(car,spot.x,spot.z,spot.yaw,0,0,0);
    driving=null;
    speed=steer=0;
    me.visible=true;
    land(exit);
    look(angle);
    keepParkedModels();
    return true;
  }

  function action() {
    if (driving) return {label:'Exit car',activate:leaveCar};
    if (me.position.y>.35) return null;
    const gate = frontiers.portals.find(item=>nearby(item,me.position,2.8));
    if (gate) return {
      label:gate.return ? 'Return to village' : 'Enter '+gate.name,
      activate(){
        land(gate.target);
        look(gate.target.yaw ?? 0);
        portalEffect();
        announce(gate.return ? 'Back in Somewhere Village' : gate.name);
      }
    };
    if (nearby(frontiers.jetpack,me.position,3)) return {
      label:jetpack?'Return jetpack':'Equip jetpack',
      activate(){
        jetpack=!jetpack;
        setPack(me,jetpack);
        announce(jetpack?'Jetpack ready. Hold Space to rise and Shift to descend.':'Jetpack returned.');
      }
    };
    const spot = parked.find(item=>item.car.model.visible && nearby(item,me.position,3.3));
    if (spot) return {
      label:'Drive '+spot.car.name,
      activate(){
        driving=spot.car;
        me.visible=false;
        land(spot);
        look(spot.yaw);
        throttle=0;
        announce('W / S to accelerate or reverse · A / D to steer · Space to brake');
      }
    };
    return null;
  }

  function holding(key,alternate) {
    return keys.has(key) || keys.has(alternate);
  }

  function drive(dt) {
    const accelerate = Number(holding('w','arrowup'))-Number(holding('s','arrowdown'));
    const turn = Number(holding('a','arrowleft'))-Number(holding('d','arrowright'));
    const braking = keys.has(' ');
    const aim = braking ? 0 : accelerate<0 ? -6 : accelerate ? 19 : 0;
    speed=blend(speed,aim,braking?10:accelerate?2.2:1.4,dt);
    steer=blend(steer,turn,10,dt);
    const yaw=me.rotation.y+steer*Math.min(Math.abs(speed)/4,1)*Math.sign(speed)*1.5*dt;
    const x=T.MathUtils.clamp(me.position.x+Math.sin(yaw)*speed*dt,-58,58);
    const z=T.MathUtils.clamp(me.position.z+Math.cos(yaw)*speed*dt,-58,58);
    const otherCars=[...cars,...remoteCars.values()].filter(car=>car!==driving && car.model.visible);
    const blockedCar=[-1.9,0,1.9].some(offset=>[-.84,.84].some(side=>{
      const px=x+Math.sin(yaw)*offset+Math.cos(yaw)*side;
      const pz=z+Math.cos(yaw)*offset-Math.sin(yaw)*side;
      return blocked(px,pz) || otherCars.some(({model})=>{
        const dx=px-model.position.x, dz=pz-model.position.z, angle=model.rotation.y;
        return Math.abs(dx*Math.cos(angle)-dz*Math.sin(angle))<1 &&
          Math.abs(dx*Math.sin(angle)+dz*Math.cos(angle))<2.2;
      });
    }));
    if (blockedCar) speed=0;
    else {
      me.position.set(x,0,z);
      me.rotation.y=yaw;
    }
    drawCar(driving,me.position.x,me.position.z,me.rotation.y,steer,speed,dt);
    driving.model.rotation.z=blend(driving.model.rotation.z,steer*Math.abs(speed)*.0017,4,dt);
    driving.model.rotation.x=blend(driving.model.rotation.x,accelerate*Math.abs(speed)*-.001,5,dt);
    return Math.abs(speed);
  }

  function fly(height,dt) {
    throttle=blend(throttle,keys.has(' ') ? 8.5 : keys.has('shift') ? -7 : -1.7,4.5,dt);
    const next = T.MathUtils.clamp(height+throttle*dt,0,flightCeiling);
    setPack(me,true,keys.has(' ') && next>0);
    return next;
  }

  function remoteTravel(actor,state,dt) {
    const model = cars.find(car=>car.id===state.car);
    let vehicle=remoteCars.get(actor);
    if (vehicle && vehicle.id!==model?.id) {
      removeVehicle(vehicle);
      remoteCars.delete(actor);
      vehicle=null;
      keepParkedModels();
    }
    if (model && !vehicle) {
      vehicle=buildCar(model.id);
      scene.add(vehicle.model);
      remoteCars.set(actor,vehicle);
      keepParkedModels();
    }
    actor.visible=!vehicle;
    if (vehicle) drawCar(vehicle,actor.position.x,actor.position.z,actor.rotation.y,0,state.pace || 0,dt);
    setPack(actor,state.jetpack===true,state.y>.1 && !vehicle);
  }

  function disconnect(actor) {
    const car=remoteCars.get(actor);
    if (car) {
      removeVehicle(car);
      remoteCars.delete(actor);
      keepParkedModels();
    }
    setPack(actor,false);
  }

  function removeVehicle(vehicle) {
    vehicle.model.removeFromParent();
    vehicle.model.traverse(node=>node.geometry?.dispose());
  }

  return {
    action, drive, fly, remoteTravel, disconnect,
    get driving(){return !!driving;},
    get jetpack(){return jetpack;},
    get speed(){return speed;},
    carId:()=>driving?.id || null,
    validCar:id=>cars.some(car=>car.id===id),
    parked:()=>parked.map(({x,z,car})=>({x,z,name:car.name,id:car.id})),
    reset(){
      driving=null;
      speed=steer=throttle=0;
      for (const spot of parked) {
        Object.assign(spot,{x:spot.car.x,z:spot.car.z,yaw:spot.car.yaw});
        drawCar(spot.car,spot.x,spot.z,spot.yaw,0,0,0);
      }
      jetpack=false;
      setPack(me,false);
      keepParkedModels();
    }
  };
}
