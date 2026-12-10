import * as T from 'three';
import {client} from './rooms.js';
import {createRideSeats} from './ride-seats.js';
import {createVehicleEffects} from './vehicle-effects.js';
import {buildCars,buildCar,buildJetpack} from './vehicles.js';

export const flightCeiling = 19;
const nearby = (item, position, radius) => Math.hypot(item.x-position.x,item.z-position.z)<radius;
const blend = (current,target,speed,dt) => T.MathUtils.lerp(current,target,1-Math.exp(-speed*dt));
const stoppedSpeed = 1.15;
const villageBounds = {minX:-60,maxX:60,minZ:-60,maxZ:60};

export function createTravel({scene,me,keys,frontiers,blocked,land,look,announce,portalEffect}) {
  const cars = buildCars({scene});
  const parked = cars.map(car=>({car,x:car.x,z:car.z,yaw:car.yaw}));
  const remoteCars = new Map();
  const effects=createVehicleEffects({scene});
  const seatPoint=new T.Vector3();
  let passenger=null, exitPoint=null, driveInput=0;
  const spotFor=id=>parked.find(entry=>entry.car.id===id);
  const visibleCar=id=>driving?.id===id ? driving : [...remoteCars.values()].find(car=>car.id===id);
  const rideSeats=createRideSeats({
    client,
    validCar:id=>!!spotFor(id),
    canBoard(id,role,point) {
      if (!Number.isFinite(point?.x) || !Number.isFinite(point?.z)) return false;
      if (role==='driver') return nearby(spotFor(id),point,3.5);
      const car=visibleCar(id);
      return !!car && Math.abs(car.motion||0)<stoppedSpeed && nearby(car.model.position,point,3.7);
    },
    onChange:applySeat,
    onReject:announce
  });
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
    for (const {car} of parked) {
      car.model.visible = car===driving || (!visibleCar(car.id) && !rideSeats.find(car.id,'driver'));
    }
  }

  function safeExit(position,angle) {
    const bounds = boundsFor(position);
    const points=[1,-1].map(side=>({
      x:position.x+Math.cos(angle)*side*1.85,z:position.z-Math.sin(angle)*side*1.85
    }));
    points.push({x:position.x-Math.sin(angle)*3,z:position.z-Math.cos(angle)*3});
    points.push({x:position.x+Math.sin(angle)*3,z:position.z+Math.cos(angle)*3});
    return points.find(point=>inside(bounds,point.x,point.z) && !blocked(point.x,point.z));
  }

  function boundsFor({x,z}) {
    return frontiers.realmBounds(frontiers.realmAt(x,z)) || villageBounds;
  }

  function inside(bounds,x,z) {
    return x>bounds.minX+.2 && x<bounds.maxX-.2 && z>bounds.minZ+.2 && z<bounds.maxZ-.2;
  }

  function carFits(car,x,z,yaw,bounds) {
    const otherCars=[...cars,...remoteCars.values()].filter(other=>other!==car && other.model.visible);
    const forwardX=Math.sin(yaw), forwardZ=Math.cos(yaw);
    const bike=car.kind==='bike';
    return (bike?[-1.1,0,1.1]:[-2.17,0,2.17]).every(offset=>(bike?[-.31,.31]:[-.89,.89]).every(side=>{
      const px=x+forwardX*offset+forwardZ*side;
      const pz=z+forwardZ*offset-forwardX*side;
      return inside(bounds,px,pz) && !blocked(px,pz) && !otherCars.some(({model})=>{
        const dx=px-model.position.x, dz=pz-model.position.z, angle=model.rotation.y;
        return Math.abs(dx*Math.cos(angle)-dz*Math.sin(angle))<1 &&
          Math.abs(dx*Math.sin(angle)+dz*Math.cos(angle))<2.2;
      });
    }));
  }

  function portalArrival(gate) {
    const aim=gate.vehicleTarget || gate.target;
    const angle=aim.yaw ?? 0;
    const bounds=boundsFor(aim);
    const forwardX=Math.sin(angle), forwardZ=Math.cos(angle);
    for (const [forward,lateral] of [[0,0],[3,0],[0,-3],[0,3],[5,0],[3,-3],[3,3],[-2,0]]) {
      const x=aim.x+forwardX*forward+forwardZ*lateral;
      const z=aim.z+forwardZ*forward-forwardX*lateral;
      if (carFits(driving,x,z,angle,bounds) && safeExit({x,z},angle)) return {x,z,yaw:angle};
    }
    return null;
  }

  function crossPortal(gate) {
    if (driving && Math.abs(speed)>stoppedSpeed) return announce('Stop at the portal before crossing.');
    const point=driving ? portalArrival(gate) : gate.target;
    if (!point) return announce('The exit is blocked. Try the portal again when it is clear.');
    speed=steer=driveInput=0;
    land(point,true);
    const angle=point.yaw ?? 0;
    look(angle);
    if (driving) {
      driving.motion=driving.throttle=0;
      drawCar(driving,point.x,point.z,angle,0,0,0);
    }
    portalEffect();
    announce(gate.return ? 'Back in Somewhere Village' : gate.name);
  }

  function clearRider() {
    const angle=me.rotation.y;
    const destination=exitPoint && nearby(exitPoint,me.position,4) && !blocked(exitPoint.x,exitPoint.z) ?
      exitPoint : safeExit(me.position,angle);
    const last=driving || passenger;
    if (driving) {
      const spot=spotFor(driving.id);
      drawCar(driving,spot.x,spot.z,spot.yaw,0,0,0);
    }
    driving=passenger=null;
    exitPoint=null;
    speed=steer=driveInput=0;
    me.visible=true;
    if (last) {
      const parkedSpot=spotFor(last.id);
      land(destination || safeExit(parkedSpot,parkedSpot.yaw) || parkedSpot);
      look(angle);
    }
  }

  function applySeat() {
    const assigned=rideSeats.mySeat();
    if (!assigned) {
      if (driving || passenger) clearRider();
    } else if (assigned.role==='driver' && !driving) {
      const spot=spotFor(assigned.car);
      driving=spot.car;
      passenger=null;
      land(spot);
      look(spot.yaw);
      announce(driving.kind==='bike'?'W / S to ride · A / D to lean · Space to brake':
        'W / S to accelerate or reverse · A / D to steer · Space to brake');
    } else if (assigned.role==='passenger' && !passenger) {
      passenger=spotFor(assigned.car).car;
      const leader=visibleCar(assigned.car)?.model;
      if (leader) land(leader.position);
      look(leader?.rotation.y ?? passenger.yaw);
      announce('Passenger seat · Press E to get out when stopped.');
    }
    keepParkedModels();
  }

  function leaveRide() {
    if (Math.abs(rideSpeed())>stoppedSpeed) {
      announce('Stop before getting out.');
      return;
    }
    exitPoint=safeExit(me.position,me.rotation.y);
    if (!exitPoint) return announce('Move the vehicle away from the wall before getting out.');
    rideSeats.leave();
  }

  function rideSpeed() {
    return driving ? speed : passenger ? visibleCar(passenger.id)?.motion || 0 : 0;
  }

  function action() {
    if (rideSeats.pending) return {label:rideSeats.pending==='leave'?'Getting out…':'Waiting for seat…',activate(){}};
    if (me.position.y>.35) return null;
    const gate=!passenger && frontiers.portals.find(item=>nearby(item,me.position,driving?3.7:2.8));
    if (gate) {
      const verb=driving?.kind==='bike' ? 'Ride' : 'Drive';
      const label=driving ? (gate.return ? verb+' back to village' : verb+' to '+gate.name) :
        (gate.return ? 'Return to village' : 'Enter '+gate.name);
      return {label,activate:()=>crossPortal(gate)};
    }
    if (driving || passenger) return {label:driving?.kind==='bike' || passenger?.kind==='bike'?'Get off bike':'Exit car',activate:leaveRide};
    if (nearby(frontiers.jetpack,me.position,3)) return {
      label:jetpack?'Return jetpack':'Equip jetpack',
      activate(){
        jetpack=!jetpack;
        setPack(me,jetpack);
        announce(jetpack?'Jetpack ready. Hold Space to rise and Shift to descend.':'Jetpack returned.');
      }
    };
    const stopped = [...remoteCars.values()].find(car=>Math.abs(car.motion||0)<stoppedSpeed &&
      !rideSeats.find(car.id,'passenger') && nearby(car.model.position,me.position,3.25));
    if (stopped) return {label:'Ride with your friend',activate:()=>rideSeats.join(stopped.id,'passenger',me.position)};
    const spot=parked.find(item=>item.car.model.visible && nearby(item,me.position,3.25));
    if (spot) return {
      label:(spot.car.kind==='bike'?'Ride ':'Drive ')+spot.car.name,
      activate:()=>rideSeats.join(spot.car.id,'driver',me.position)
    };
    return null;
  }

  function holding(key,alternate) {
    return keys.has(key) || keys.has(alternate);
  }

  function drive(dt) {
    const leaving=rideSeats.pending;
    const accelerate = leaving ? 0 : Number(holding('w','arrowup'))-Number(holding('s','arrowdown'));
    const turn = Number(holding('a','arrowleft'))-Number(holding('d','arrowright'));
    const braking = leaving || keys.has(' ');
    const bike=driving.kind==='bike';
    driveInput=braking ? 0 : Math.abs(accelerate);
    const aim = braking ? 0 : accelerate<0 ? (bike?-2.7:-6) : accelerate ? (bike?15:19) : 0;
    speed=blend(speed,aim,braking?10:accelerate?2.2:1.4,dt);
    steer=blend(steer,turn,10,dt);
    const yaw=me.rotation.y+steer*Math.min(Math.abs(speed)/4,1)*Math.sign(speed)*1.5*dt;
    const x=me.position.x+Math.sin(yaw)*speed*dt;
    const z=me.position.z+Math.cos(yaw)*speed*dt;
    if (!carFits(driving,x,z,yaw,boundsFor(me.position))) speed=0;
    else {
      me.position.set(x,0,z);
      me.rotation.y=yaw;
    }
    drawCar(driving,me.position.x,me.position.z,me.rotation.y,steer,speed,dt);
    driving.model.rotation.z=blend(driving.model.rotation.z,steer*Math.abs(speed)*(bike?.018:.0017),4,dt);
    driving.model.rotation.x=blend(driving.model.rotation.x,accelerate*Math.abs(speed)*-.001,5,dt);
    driving.motion=speed;
    driving.throttle=driveInput;
    return Math.abs(speed);
  }

  function fly(height,dt) {
    throttle=blend(throttle,keys.has(' ') ? 8.5 : keys.has('shift') ? -7 : -1.7,4.5,dt);
    const next = T.MathUtils.clamp(height+throttle*dt,0,flightCeiling);
    setPack(me,true,keys.has(' ') && next>0);
    return next;
  }

  function remoteTravel(id,actor,state,dt) {
    const assigned=rideSeats.find(state.car,'driver');
    const spec=assigned?.user===id ? spotFor(state.car)?.car : null;
    let vehicle=remoteCars.get(id);
    if (vehicle && vehicle.id!==spec?.id) {
      removeVehicle(vehicle);
      remoteCars.delete(id);
      vehicle=null;
      keepParkedModels();
    }
    if (spec && !vehicle) {
      vehicle=buildCar(spec.id);
      scene.add(vehicle.model);
      remoteCars.set(id,vehicle);
      keepParkedModels();
    }
    if (vehicle) {
      vehicle.motion=state.driveSpeed ?? state.pace ?? 0;
      vehicle.throttle=state.throttle || 0;
      drawCar(vehicle,actor.position.x,actor.position.z,actor.rotation.y,state.steer || 0,vehicle.motion,dt);
      if (vehicle.kind==='bike') vehicle.model.rotation.z=blend(vehicle.model.rotation.z,
        (state.steer || 0)*Math.abs(vehicle.motion)*.018,4,dt);
    }
    setPack(actor,state.jetpack===true,state.y>.1 && !vehicle);
  }

  function followPassenger() {
    const car=passenger && visibleCar(passenger.id);
    if (!car) return 0;
    const crossing=frontiers.realmAt(me.position.x,me.position.z)!==frontiers.realmAt(car.model.position.x,car.model.position.z);
    if (crossing) {
      exitPoint=null;
      land(car.model.position,true);
      look(car.model.rotation.y);
      portalEffect();
    }
    me.position.copy(car.model.position);
    me.rotation.y=car.model.rotation.y;
    return Math.abs(car.motion||0);
  }

  function riderPose(actor,id) {
    const assigned=id ? occupantsFor(id) : rideSeats.mySeat();
    const car=assigned && visibleCar(assigned.car);
    const cushion=car?.seats?.[assigned.role==='driver'?0:1];
    const rig=actor.userData.rig;
    if (!cushion) {
      rig.position.x=rig.position.z=0;
      if (actor.userData.rideScaled) {
        rig.scale.setScalar(1);
        actor.userData.rideScaled=false;
      }
      return null;
    }
    if (id && assigned.role==='passenger') actor.position.copy(car.model.position);
    const bike=car.kind==='bike';
    const scale=bike?.84:car.id==='aster-r'?.71:.53;
    rig.scale.setScalar(scale);
    actor.userData.rideScaled=true;
    actor.rotation.y=car.model.rotation.y;
    seatPoint.set(cushion.x,cushion.y,cushion.z);
    seatPoint.applyEuler(car.model.rotation).add(car.model.position).sub(actor.position);
    seatPoint.applyAxisAngle(T.Object3D.DEFAULT_UP,-actor.rotation.y);
    rig.position.x=seatPoint.x;
    rig.position.z=seatPoint.z;
    rig.position.y=seatPoint.y-(bike?.96:.99)*scale;
    rig.rotation.z=car.model.rotation.z;
    return {kind:car.kind,driver:assigned.role==='driver'};
  }

  function occupantsFor(id) {
    for (const {car} of parked) {
      for (const role of ['driver','passenger']) {
        const seat=rideSeats.find(car.id,role);
        if (seat?.user===id) return seat;
      }
    }
    return null;
  }

  function disconnect(id,actor) {
    const car=remoteCars.get(id);
    if (car) {
      removeVehicle(car);
      remoteCars.delete(id);
      keepParkedModels();
    }
    setPack(actor,false);
  }

  function removeVehicle(vehicle) {
    vehicle.model.removeFromParent();
    vehicle.model.traverse(node=>node.geometry?.dispose());
  }

  return {
    action, drive, fly, remoteTravel, disconnect, followPassenger, riderPose,
    setEffectsVolume:value=>effects.setVolume(value),
    unlockEffects:()=>effects.unlock(),
    updateEffects(dt){
      effects.update([...(driving?[driving]:[]),...remoteCars.values()].map(car=>({
        id:car.id,model:car.model,kind:car.kind,exhaust:car.exhaust,
        speed:car.motion||0,throttle:car.throttle||0
      })),me.position,dt);
    },
    motion:()=>({driveSpeed:speed,steer,throttle:driveInput}),
    get driving(){return !!driving;},
    get riding(){return !!(driving || passenger);},
    get passenger(){return !!passenger;},
    get vehicleKind(){return (driving || passenger)?.kind;},
    get jetpack(){return jetpack;},
    get speed(){return rideSpeed();},
    carId:()=>driving?.id || null,
    validCar:id=>cars.some(car=>car.id===id),
    parked:()=>parked.map(({x,z,car})=>({x,z,name:car.name,id:car.id})),
    reset(){
      rideSeats.reset();
      if (driving || passenger) clearRider();
      effects.reset();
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
