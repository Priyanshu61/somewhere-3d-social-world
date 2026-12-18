import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {makeWardrobe,updateWardrobe} from './avatar-wardrobe.js';

export const avatarPresets=Object.freeze(['man','woman','classic']);

const models={
  man:{file:'./assets/avatar-man.glb?v=expressions',scale:1.085},
  woman:{file:'./assets/avatar-woman.glb?v=expressions',scale:1.10}
};
const loader=new GLTFLoader();
const pending=new Map();
const jointDelta=new T.Quaternion();

function load(preset) {
  if (!pending.has(preset)) {
    const {file}=models[preset];
    pending.set(preset,loader.loadAsync(file).then(result=>result.scene).catch(error=>{
      pending.delete(preset);
      throw error;
    }));
  }
  return pending.get(preset);
}

function restArms(bones) {
  for (const [name,side] of [['right',1],['left',-1]]) {
    const upper=bones.get(name+'UpperArm');
    const lower=bones.get(name+'LowerArm');
    const hand=bones.get(name+'Hand');
    const restDirection=new T.Vector3(side*.13,-1,0).normalize();
    upper.quaternion.setFromUnitVectors(lower.position.clone().normalize(),restDirection);
    const forearmDirection=new T.Vector3(side*.052,-1,-.045)
      .normalize().applyQuaternion(upper.quaternion.clone().invert());
    lower.quaternion.setFromUnitVectors(hand.position.clone().normalize(),forearmDirection);
  }
}

function makeModel(template,actor,preset) {
  const object=clone(template);
  object.name='Character '+preset;
  // The source models face -Z. The movement and seat rigs face +Z.
  object.rotation.y=Math.PI;
  object.scale.setScalar(models[preset].scale);
  const bones=new Map(), expressions=[];
  object.traverse(node=>{
    if (node.userData.humanoidBone) bones.set(node.userData.humanoidBone,node);
    if (node.isMesh) {
      node.castShadow=node.receiveShadow=true;
      if (node.morphTargetDictionary) expressions.push(node);
    }
  });
  restArms(bones);
  object.updateMatrixWorld(true);
  const targets=[['head',actor.head]];
  for (const [index,side] of ['right','left'].entries()) {
    const {leg,shin,arm,elbow}=actor.limbs[index];
    targets.push([side+'UpperLeg',leg],[side+'LowerLeg',shin],[side+'UpperArm',arm],[side+'LowerArm',elbow]);
  }
  const joints=targets.map(([name,driver])=>{
    const bone=bones.get(name);
    const basis=bone.getWorldQuaternion(new T.Quaternion());
    return {bone,driver,basis,inverse:basis.clone().invert(),rest:bone.quaternion.clone()};
  });
  const fingers=[];
  for (const [hand,sign] of [['right',1],['left',-1]]) {
    const axis=new T.Vector3(0,0,sign).applyQuaternion(
      bones.get(hand+'Hand').getWorldQuaternion(new T.Quaternion()).invert());
    for (const [i,digit] of ['Index','Middle','Ring','Little'].entries()) {
      for (const part of ['Proximal','Intermediate','Distal']) {
        const bone=bones.get(hand+digit+part);
        if (bone) fingers.push({bone,axis,sign,weight:(part==='Intermediate'?1:.54)*(.81+.14*i)});
      }
    }
  }
  const anchor=name=>bones.get(name).getWorldPosition(new T.Vector3());
  const arms=['right','left'].map(side=>{
    const shoulder=anchor(side+'UpperArm'),elbow=anchor(side+'LowerArm');
    const upper=elbow.clone().sub(shoulder),lower=anchor(side+'Hand').sub(elbow);
    return {shoulder,a:upper.length(),b:lower.length()+.086,upper:upper.normalize(),lower:lower.normalize()};
  });
  const wardrobe=makeWardrobe(object,bones,preset,actor.speaker);
  return {object,joints,bones,fingers,arms,expressions,preset,wardrobe,apron:actor.apron,scale:models[preset].scale};
}

export function clearAvatarPreset(actor) {
  const state=actor.userData;
  state.modelRequest=null;
  const model=state.model;
  if (model) {
    model.object.removeFromParent();
    const skeletons=new Set();
    model.object.traverse(node=>{if (node.isSkinnedMesh) skeletons.add(node.skeleton);});
    model.wardrobe.dispose();
    for (const skeleton of skeletons) skeleton.dispose();
  }
  state.model=null;
  if (state.classicModel) state.classicModel.visible=true;
}

export async function showAvatarPreset(actor,preset) {
  const state=actor.userData;
  clearAvatarPreset(actor);
  if (preset==='classic' || !state.classicModel) return true;
  const request={preset};
  state.modelRequest=request;
  try {
    const template=await load(preset);
    if (state.modelRequest!==request) return false;
    state.model=makeModel(template,state,preset);
    updateWardrobe(state.model,state.appearance);
    state.rig.add(state.model.object);
    state.classicModel.visible=false;
    updateAvatarPreset(actor);
    return true;
  } catch (error) {
    if (state.modelRequest!==request) return false;
    console.warn('Character unavailable',error);
    clearAvatarPreset(actor);
    return false;
  }
}

export function updateAvatarPreset(actor) {
  const {model,eyes,mouth,pose}=actor.userData;
  if (!model) return;
  for (const {bone,driver,basis,inverse,rest} of model.joints) {
    // Transform the existing pose into the corresponding mesh bone's resting axes.
    jointDelta.copy(inverse).multiply(driver.quaternion).multiply(basis);
    bone.quaternion.copy(rest).multiply(jointDelta);
  }
  const blink=T.MathUtils.clamp((1-eyes[0].scale.y)*1.11,0,1);
  const speaking=mouth.visible ? Math.min(.65,mouth.scale.y*16) : 0;
  const greeting=actor.userData.waveUntil>performance.now();
  if (pose) {
    model.bones.get('upperChest').rotation.set(-pose.breath,pose.twist,0);
    model.bones.get('rightFoot').rotation.x=pose.ankle[0];
    model.bones.get('leftFoot').rotation.x=pose.ankle[1];
    const grip=pose.grip;
    if (model.grip!==grip || model.greeting!==greeting) {
      for (const {bone,axis,weight,sign} of model.fingers) {
        bone.quaternion.setFromAxisAngle(axis,weight*(greeting&&sign<0?.035:grip));
      }
      model.grip=grip;
      model.greeting=greeting;
    }
  }
  for (const mesh of model.expressions) {
    const weights=mesh.morphTargetInfluences,face=mesh.morphTargetDictionary;
    weights[face.AU_45_Blink]=blink;
    weights[face.AK_25_JawOpen]=speaking*.66;
    weights[face.AU_12_LipCornerPuller]=greeting?.77:.41-speaking*.25;
    weights[face.AU_06_CheekRaiser]=greeting?.34:.16;
    weights[face.AU_02_OuterBrowRaiser]=(greeting?.32:.09)+speaking*.24;
    weights[face.AU_41_LidDroop]=.11*(1-blink);
    weights[face.AA_VI_13_O]=speaking*.35;
  }
}
