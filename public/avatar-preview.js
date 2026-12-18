import * as T from 'three';
import {animateAvatar} from './avatar-motion.js?v=tailored';

// Draw a standing outfit on demand, reusing the world's GL context and textures.
// The preview rig never moves the player or changes their pose in a shared room.
export function createPreview(renderer,environment,makeActor,customize) {
  const dialog=document.getElementById('settings');
  const canvas=document.getElementById('outfitPreview');
  const zoom=document.getElementById('outfitZoom');
  const ctx=canvas.getContext('2d');
  const studio=new T.Scene(), camera=new T.OrthographicCamera(-1,1,1,-1,.1,12);
  const key=new T.DirectionalLight(0xffefd9,2.38);
  key.position.set(-3,4,3);
  const rim=new T.DirectionalLight(0xffecce,1.45);
  rim.position.set(3,2,-3);
  studio.add(key,rim,new T.HemisphereLight(0xe5f2ff,0xbca88c,1.24));
  studio.environment=environment;
  studio.environmentIntensity=.4;
  const paper=document.createElement('canvas');
  paper.width=2;paper.height=128;
  const brush=paper.getContext('2d'),wash=brush.createLinearGradient(0,0,0,128);
  wash.addColorStop(0,'#9bc1af');wash.addColorStop(.71,'#e1e8ca');wash.addColorStop(1,'#d6c59d');
  brush.fillStyle=wash;brush.fillRect(0,0,2,128);
  studio.background=new T.CanvasTexture(paper);
  studio.background.colorSpace=T.SRGBColorSpace;

  let actor,look='',dirty=true,close=false,angle=-.25,drag;
  const turn=amount=>{angle+=amount;dirty=true;};
  document.getElementById('turnLeft').onclick=()=>turn(-Math.PI/4);
  document.getElementById('turnRight').onclick=()=>turn(Math.PI/4);
  zoom.onclick=()=>{
    close=!close;
    zoom.textContent=close?'Full outfit':'Face';
    zoom.setAttribute('aria-pressed',String(close));
    dirty=true;
  };
  canvas.onpointerdown=e=>{
    drag=e.clientX;
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove=e=>{
    if (drag===undefined) return;
    turn((e.clientX-drag)*.018);
    drag=e.clientX;
  };
  canvas.onlostpointercapture=()=>{drag=undefined;};
  canvas.onkeydown=e=>{
    if (e.key!=='ArrowLeft'&&e.key!=='ArrowRight') return;
    e.preventDefault();
    turn(e.key==='ArrowLeft'?-.36:.36);
  };
  new ResizeObserver(()=>{dirty=true;}).observe(canvas);

  const viewport=new T.Vector4();
  return function draw(appearance) {
    if (!dialog.open || !canvas.clientWidth || !canvas.clientHeight) return;
    if (!actor) {
      actor=makeActor(0xc54837);
      actor.userData.idleOffset=.6;
      studio.add(actor);
    }
    const next=JSON.stringify(appearance);
    if (look!==next) {
      look=next;
      const change=customize(appearance,actor);
      if (change) change.then(()=>{dirty=true;});
      dirty=true;
    }
    if (!dirty) return;
    dirty=false;
    actor.rotation.y=angle;
    animateAvatar(actor,{},.36,1);
    const aspect=canvas.clientWidth/canvas.clientHeight;
    const scale=close?.46:1.17;
    const focus=close?1.633:1.015;
    Object.assign(camera,{left:-scale*aspect,right:scale*aspect,top:scale,bottom:-scale});
    camera.position.set(0,focus+(close?.17:.74),5);
    camera.lookAt(0,focus,0);
    camera.updateProjectionMatrix();
    const surface=renderer.domElement;
    const h=Math.floor(Math.min(950,surface.height,surface.width/aspect)),w=Math.floor(h*aspect);
    if (!w || !h) return;
    const ratio=renderer.getPixelRatio();
    renderer.getViewport(viewport);
    try {
      renderer.setViewport(0,0,w/ratio,h/ratio);
      renderer.render(studio,camera);
      canvas.width=w;canvas.height=h;
      ctx.drawImage(surface,0,surface.height-h,w,h,0,0,w,h);
    } finally {
      renderer.setViewport(viewport);
    }
  };
}
