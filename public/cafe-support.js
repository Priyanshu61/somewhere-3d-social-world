import * as T from 'three';
import {openSupport} from './support.js';

// The box sits on the left edge of Rawh Cafe's countertop, clear of Ari's route.
export function addCafeSupport({scene,box,mesh,camera,canvas,cafe,canOpen}) {
  const group = new T.Group();
  group.position.set(cafe.x-2.82,1.375,cafe.z-4.26);
  group.rotation.y = .18;
  scene.add(group);

  const brass = new T.MeshStandardMaterial({color:0xf6bc61,roughness:.41,metalness:.32});
  box(.87,.48,.56,0x225c50,0,.265,0,group,.045);
  box(.91,.065,.59,brass,0,.035,0,group,.022);
  box(.94,.095,.64,brass,0,.52,0,group,.03);
  box(.42,.012,.06,0x372d1e,0,.568,.042,group,.005);

  const face = document.createElement('canvas');
  face.width = 512;
  face.height = 212;
  const ink = face.getContext('2d');
  ink.fillStyle = '#194537';
  ink.fillRect(0,0,512,212);
  ink.strokeStyle = '#eac482';
  ink.lineWidth = 6;
  ink.strokeRect(6,6,500,200);
  ink.fillStyle = '#fff2cb';
  ink.textAlign = 'center';
  ink.font = 'bold 124px Georgia, serif';
  ink.fillText('Donate',256,146);
  const print = new T.CanvasTexture(face);
  print.colorSpace = T.SRGBColorSpace;
  mesh(new T.PlaneGeometry(.79,.33),new T.MeshBasicMaterial({map:print}),0,.27,.283,group);

  const heart = new T.Shape();
  heart.moveTo(0,0);
  heart.bezierCurveTo(-.048,.047,-.22,.133,-.22,.246);
  heart.bezierCurveTo(-.22,.37,-.069,.41,0,.303);
  heart.bezierCurveTo(.069,.41,.22,.37,.22,.246);
  heart.bezierCurveTo(.22,.133,.048,.047,0,0);
  const enamel = new T.MeshStandardMaterial({color:0xfb7051,emissive:0x681c0c,roughness:.37});
  const badge = mesh(new T.ExtrudeGeometry(heart,{
    depth:.036,bevelThickness:.014,bevelSize:.012,bevelSegments:3
  }),enamel,0,.558,.024,group);
  badge.rotation.z = -.12;

  const ray = new T.Raycaster();
  const pointer = new T.Vector2();
  let press;
  function hitsBox(event) {
    if (!canOpen()) return false;
    const rect = canvas.getBoundingClientRect();
    pointer.set((event.clientX-rect.left)/rect.width*2-1,1-(event.clientY-rect.top)/rect.height*2);
    ray.setFromCamera(pointer,camera);
    return ray.intersectObjects(group.children,false).length>0;
  }
  function hover(value) {
    canvas.style.cursor = value ? 'pointer' : '';
    enamel.emissiveIntensity = value ? 2 : 1;
  }
  canvas.addEventListener('pointerdown',event=>{
    press = event.isPrimary && event.button===0 && hitsBox(event) ? {id:event.pointerId,x:event.clientX,y:event.clientY} : null;
  });
  canvas.addEventListener('pointermove',event=>{
    if (press && Math.hypot(event.clientX-press.x,event.clientY-press.y)>7) press=null;
    if (!event.buttons && event.pointerType==='mouse') hover(hitsBox(event));
  });
  canvas.addEventListener('pointerleave',()=>hover(false));
  canvas.addEventListener('pointercancel',()=>{press=null;});
  canvas.addEventListener('pointerup',event=>{
    const tap = press;
    press = null;
    if (tap?.id===event.pointerId && hitsBox(event)) {
      hover(false);
      openSupport();
    }
  });
}
