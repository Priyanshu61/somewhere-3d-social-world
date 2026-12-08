import {updateAvatarPreset} from './avatar-presets.js';

const ease = (value, target, amount) => value + (target - value) * amount;

export function turnToward(avatar, angle, dt) {
  const delta = angle - avatar.rotation.y;
  avatar.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-dt * 12));
}

export function animateAvatar(avatar, {
  speed = 0, ground = 0, seated = false, airborne = false, rising = false, landing = 0, carrying = false, flying = false, ride = null
}, dt, time) {
  const state = avatar.userData;
  const {rig, limbs, eyes, head} = state;
  const blend = 1 - Math.exp(-dt * 15);
  const strength = Math.min(1, speed / 2.5);
  const run = Math.max(0, Math.min(1, (speed - 2.7) / 3.2));
  if (!seated && !airborne && !ride) state.stride += dt * speed * 2.45;
  const stride = Math.sin(state.stride);
  const bob = Math.abs(Math.cos(state.stride)) * .056 * strength;
  const breath = Math.sin(time * 2.3 + state.idleOffset);
  const blink = (time + state.idleOffset) % 4.7 > 4.59;
  eyes.forEach(eye => eye.scale.y = ease(eye.scale.y, blink ? .1 : 1, blend));
  state.mouth.visible = false;
  state.smile.visible = true;

  rig.position.y = ease(rig.position.y, ground + (seated ? -.35 : airborne ? 0 : bob - .13 * landing), blend);
  rig.rotation.x = ease(rig.rotation.x, flying ? .08+.19*strength : seated ? 0 : airborne ? .11 : .08 * strength + .13 * run + .12 * landing, blend);
  rig.rotation.z = ease(rig.rotation.z, flying ? .035*breath : seated || airborne ? 0 : stride * .043 * strength + breath * .009, blend);
  if (ride) rig.rotation.x=ease(rig.rotation.x,ride.kind==='bike'?.16:.03,blend);
  head.rotation.y = ease(head.rotation.y, breath * .095 * (1 - strength), blend);
  head.rotation.x = ease(head.rotation.x, -.03 * strength - .05 * run + breath * .018, blend);

  const waving = state.waveUntil > time * 1000;
  limbs.forEach(({leg, shin, arm, elbow}, index) => {
    const side = index === 0 ? -1 : 1;
    const step = -side * stride;
    let thigh = step * strength * (.39 + .28 * run);
    let knee = Math.max(0, -step) * strength * (.31 + .46 * run) + .32 * landing;
    let shoulder = -step * strength * (.39 + .19 * run) + breath * .028;
    let armOut = side * .055;
    let bend = -.12 - .46 * run;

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
    if (carrying) {
      shoulder = -.23;
      bend = -1.3;
      armOut = 0;
    } else if (waving && index === 1) {
      shoulder = -.32;
      bend = -.36 + Math.sin(time * 14) * .23;
      armOut = 2.48;
    }
    if (ride?.kind!=='bike') leg.rotation.z=ease(leg.rotation.z,0,blend);
    leg.rotation.x = ease(leg.rotation.x, thigh, blend);
    shin.rotation.x = ease(shin.rotation.x, knee, blend);
    arm.rotation.x = ease(arm.rotation.x, shoulder, blend);
    arm.rotation.z = ease(arm.rotation.z, armOut, blend);
    elbow.rotation.x = ease(elbow.rotation.x, bend, blend);
  });
  state.meal?.apply(state.meal.elapsed);
  updateAvatarPreset(avatar);
}
