import {updateAvatarPreset} from './avatar-presets.js';
import * as T from 'three';

const ease = (value, target, amount) => value + (target - value) * amount;

export function turnToward(avatar, angle, dt) {
  const delta = angle - avatar.rotation.y;
  avatar.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-dt * 12));
}

const aim=new T.Vector3(),bendPlane=new T.Vector3(),upperAim=new T.Vector3(),lowerAim=new T.Vector3();
const undoShoulder=new T.Quaternion();
// Two-link arm solve in the standing rig's coordinate frame. Each character
// reaches the same hand prop even when their shoulder width or forearm differs.
export function reachPalm(actor,index,x,y,z) {
  const {model,limbs}=actor.userData;
  if (!model) return false;
  const {arm,elbow}=limbs[index];
  const {shoulder,a,b,upper,lower}=model.arms[index];
  const scale=model.object.scale;
  aim.set(x*model.scale/scale.x,y,z*model.scale/scale.z).sub(shoulder);
  const length=T.MathUtils.clamp(aim.length(),Math.abs(a-b)+.001,a+b-.001);
  aim.normalize();
  bendPlane.set(index?.59:-.59,-1,-.25);
  bendPlane.addScaledVector(aim,-bendPlane.dot(aim)).normalize();
  const along=(a*a-b*b+length*length)/(2*length);
  upperAim.copy(aim).multiplyScalar(along).addScaledVector(bendPlane,Math.sqrt(Math.max(0,a*a-along*along)));
  lowerAim.copy(aim).multiplyScalar(length).sub(upperAim);
  arm.quaternion.setFromUnitVectors(upper,upperAim.normalize());
  lowerAim.applyQuaternion(undoShoulder.copy(arm.quaternion).invert()).normalize();
  elbow.quaternion.setFromUnitVectors(lower,lowerAim);
  return true;
}

export function animateAvatar(avatar, {
  speed = 0, ground = 0, seated = false, airborne = false, rising = false, landing = 0, carrying = false, flying = false, ride = null
}, dt, time) {
  const state = avatar.userData;
  const {rig, limbs, eyes, head} = state;
  const blend = 1 - Math.exp(-dt * 15);
  const strength = Math.min(1, speed / 2.5);
  const run = Math.max(0, Math.min(1, (speed - 2.7) / 3.2));
  if (!seated && !airborne && !ride) state.stride += dt * speed * (2.45 - .46 * run);
  const stride = Math.sin(state.stride);
  const phase = Math.cos(state.stride);
  const bob = phase*phase * (.046+.021*run) * strength;
  const breath = Math.sin(time * 2.3 + state.idleOffset);
  const shift = Math.sin(time*.89+state.idleOffset);
  const walking = seated||airborne||ride ? 0 : strength;
  const idle = 1-strength;
  const pose = state.pose ??= {ankle:[0,0]};
  pose.twist = seated||ride||carrying||state.meal||state.speaker ? 0 : shift*.035*idle + stride*walking*(.098+.045*run);
  pose.breath = breath * (ride||carrying ? .002 : .012);
  pose.grip = ride||carrying||state.meal||state.speaker ? .65 : .29+.33*run;
  const blink = (time + state.idleOffset) % 4.7 > 4.59;
  eyes.forEach(eye => eye.scale.y = ease(eye.scale.y, blink ? .1 : 1, blend));
  state.mouth.visible = false;
  state.smile.visible = true;

  const sittingHeight=state.model?.preset==='woman'?-.267:-.225;
  rig.position.y = ease(rig.position.y,seated?sittingHeight:ground+(airborne?0:bob-.05*landing),blend);
  if (state.contact) {
    state.contact.visible=!ride && !seated && !airborne;
    state.contact.position.y=ground+.008;
  }
  rig.rotation.x = ease(rig.rotation.x, flying ? .08+.19*strength : seated ? 0 : airborne ? .11 : .08 * strength + .13 * run + .12 * landing, blend);
  rig.rotation.z = ease(rig.rotation.z, flying ? .035*breath : seated || airborne || carrying ? 0 : stride * .028 * strength + shift * .015*idle, blend);
  if (ride) rig.rotation.x=ease(rig.rotation.x,ride.kind==='bike'?.16:.03,blend);
  head.rotation.y = ease(head.rotation.y, shift*.13*idle - pose.twist*.72, blend);
  head.rotation.x = ease(head.rotation.x, -.03 * strength - .05 * run + breath * .018, blend);

  const waving = state.waveUntil > time * 1000;
  limbs.forEach(({leg, shin, arm, elbow}, index) => {
    const side = index === 0 ? -1 : 1;
    const step = -side * stride;
    const swing = Math.max(0,-side*phase);
    let knee = (.085+swing*swing*(.51+.59*run))*strength + .32*landing;
    let thigh = step * strength * (.46+.22*run)-knee*.46 - landing*.16;
    let shoulder = -step*strength*(.36+.23*run) + breath*.018 + side*shift*.05*idle;
    let armOut = side * (.057+strength*.018);
    let bend = -.17 - .16*strength - .55*run - side*.052*idle;
    pose.ankle[index] = ease(pose.ankle[index],airborne?.23:walking*(.17*step-.17*swing),blend);

    if (ride?.kind==='bike') {
      thigh = ride.driver ? -.62 : -.77;
      knee = ride.driver ? 1.24 : 1.32;
      shoulder = ride.driver ? -1.07 : -.72;
      armOut = side * (ride.driver ? .17 : .04);
      bend = ride.driver ? -.42 : -.68;
      leg.rotation.z=ease(leg.rotation.z,side*.17,blend);
    } else if (ride) {
      thigh = -1.48;
      knee = .93;
      shoulder = ride.driver ? -.94 : -.54;
      armOut = side * .06;
      bend = ride.driver ? -.61 : -.72;
    } else if (seated) {
      thigh = -1.52;
      knee = 1.48;
      shoulder = -.43;
      bend = -.28;
    } else if (flying) {
      thigh = -.14 + side*.06*breath;
      knee = .31+.18*strength;
      shoulder = -.32-.25*strength;
      armOut = side*.18;
      bend = -.83;
    } else if (airborne) {
      thigh = index === 0 ? -.58 : rising ? -.29 : -.17;
      knee = rising ? .82 : .43;
      shoulder = rising ? -.82 : .11;
      armOut = side * .29;
      bend = -.35;
    }
    if (ride?.kind!=='bike') leg.rotation.z=ease(leg.rotation.z,0,blend);
    leg.rotation.x = ease(leg.rotation.x, thigh, blend);
    shin.rotation.x = ease(shin.rotation.x, knee, blend);
    let waveBend=0;
    if (carrying) {
      if (reachPalm(avatar,index,side*.227,1.127,.391)) return;
      shoulder = -.18;
      bend = -1.16;
      armOut = -side*.067;
    } else if (waving && index === 1) {
      shoulder = -.43;
      bend = -.15;
      armOut = 1.38;
      waveBend=1.56+Math.sin(time*13)*.36;
    }
    arm.rotation.x = ease(arm.rotation.x, shoulder, blend);
    arm.rotation.z = ease(arm.rotation.z, armOut, blend);
    elbow.rotation.x = ease(elbow.rotation.x, bend, blend);
    elbow.rotation.z = ease(elbow.rotation.z, waveBend, blend);
    elbow.rotation.y = ease(elbow.rotation.y, 0, blend);
    arm.rotation.y = ease(arm.rotation.y, 0, blend);
  });
  state.meal?.apply(state.meal.elapsed);
  updateAvatarPreset(avatar);
}
