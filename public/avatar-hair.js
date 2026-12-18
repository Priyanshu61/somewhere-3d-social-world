import * as T from 'three';
import {Surface,tau,mix} from './avatar-surface.js';

const styles=new Map();
const smooth=T.MathUtils.smoothstep;
// Each cut is a continuous swept surface. Flowing highlights and lowlights
// follow the part instead of using separate solid pieces for the strands.
function sculpt(woman,style) {
  const key=(woman?'w':'m')+style;
  if (styles.has(key)) return styles.get(key);
  const g=new Surface();
  const curl=style==='curly', tied=style==='bun', long=woman&&style==='swept';
  const quiff=!woman&&style==='swept';
  const side=woman?.104:.112, height=woman?.13:.144;
  const tint=new T.Color(1,1,1);
  const strands=a=>.91+.22*Math.sin(21*a)+.24*Math.sin(47*a+1)+.28*Math.sin(100*a)
    +.14*Math.cos(71*a)+.13*Math.cos(12*a);
  function scalp(u,v) {
    const a=u*tau, front=Math.cos(a),s=Math.sin(a);
    const wave=Math.sin(a*5+.35)*.045+.025*Math.cos(a*9);
    const start=-.19+.71*front+wave+(quiff?.15*s:0);
    const lat=mix(start,Math.PI/2,v), c=Math.cos(lat),h=Math.sin(lat);
    const sweep=quiff?(.87*h-.24):tied?-.64*s*h:.27*s*h;
    const flow=a+sweep+.05*Math.sin(a*3+v*6);
    const w=Math.min(1,v*12);
    const ripples=.002*Math.sin(flow*15)+.001*Math.cos(flow*28);
    let volume=0;
    if (curl) {
      const q=Math.sin(a*15+Math.sin(24*lat)*2)*c;
      const bump=Math.cos(lat*33+s*9)+Math.sin(a*28+lat*9)*c;
      volume=.016+.009*q+.004*bump;
    } else if (quiff) volume=.021*smooth(front,-.84,.9)*(.5+.5*h)*smooth(c,0,.52);
    else if (long) volume=.008;
    const r=(volume+ripples)*w-.015*(1-w);
    const z=(.137+r)*c*front+.006;
    return [(side+r)*c*s-(quiff?.011:0)*h*h,.113+(height+r)*h,z,
      (.64+.36*w)*(.77+.29*h)*strands(flow)+(curl?.14*Math.sin(23*lat+a*16):0)];
  }
  g.panel(144,curl?38:26,scalp,tint,null,true);
  if (long) {
    // Split the fringe, drape the sides past the jaw and taper at the shoulders.
    for (const sign of [-1,1]) {
      g.panel(94,33,(u,v)=>{
        const a=mix(.79,Math.PI+.28,u);
        const sweep=Math.sin(v*8+u*3)*.009;
        const flow=a+.043*Math.sin(v*7+u*5);
        const layer=.008*Math.cos(14*a)+.003*Math.cos(a*43);
        const w=1-smooth(v,.48,1);
        const r=(.117+layer+sweep+.008*Math.cos(v*13))*(.86+.14*smooth(u,0,.085));
        const h=-.119+.035*Math.cos(a*4)+.016*Math.cos(23*a)+.008*Math.sin(62*a);
        const x=sign*(Math.sin(a)*r*(.86+.14*w)+.009*(1-v)+.012*w);
        const y=mix(h,.196+.044*Math.cos(a),v);
        const p=[x,y,.004+.132*Math.cos(a)-.017*(1-v)];
        const end=scalp(sign*(a-.54*(1-u))/tau,.78);
        const top=smooth(v,.62,1);
        return [mix(p[0],end[0],top),mix(p[1],end[1],top)+.026*Math.sin(top*Math.PI),
          mix(p[2],end[2],top),(.42+.64*Math.sin(v*2.9))*strands(flow)];
      },tint);
      for(let i=0;i<4;i++) {
        const w=.002*i;
        g.cord([[sign*.025,.225,.081],[sign*.073,.196,.091-w],
          [sign*.093,.129,.075-w],[sign*.089,.044,.062+w],[sign*.109,-.047,.058-w]],
          v=>(.006-w*.45)*Math.sin(v*Math.PI),tint,null,5,15);
      }
    }
  }
  if (tied) {
    g.panel(64,22,(u,v)=>{
      const a=u*tau,b=(v-.5)*Math.PI, flow=a+Math.sin(b)*1.6;
      const r=.073+.008*Math.sin(flow*9)+.004*Math.cos(a*7);
      return [Math.sin(a)*r*Math.cos(b),.215+Math.sin(b)*.072,-.10+r*Math.cos(a)*Math.cos(b),strands(flow)];
    },tint,null,true);
    for(const sign of [-1,1]) {
      g.cord([[sign*.041,.19,.092],[sign*.073,.161,.09],[sign*.091,.112,.069],
        [sign*.087,.071,.057],[sign*.082,.048,.06]],v=>.0045*Math.sin(v*Math.PI),tint,null,5,14);
    }
  }
  const geometry=g.geometry();
  styles.set(key,geometry);
  return geometry;
}

function frames(woman,role) {
  const g=new Surface();
  const glasses=role==='cafe'||role==='keys',metal=0xf8cc84;
  const y=woman?.081:.09, z=woman?.125:.136;
  for(const side of [-1,1]) {
    if (glasses) {
      const frame=role==='cafe'?0x312420:metal;
      const outline=[];
      for (let i=0;i<=20;i++) {
        const a=tau*i/20;
        outline.push([side*(.041+Math.cos(a)*.033),y+Math.sin(a)*.026,z-Math.cos(a)*.008]);
      }
      g.cord(outline,.0026,frame,null,6,20);
      g.cord([[0,y+.009,z+.009],[side*.01,y+.006,z+.009]],.0024,frame);
      g.cord([[side*.072,y+.007,z-.007],[side*.085,y+.01,.094],[side*.092,y+.008,.009]],.0021,frame);
    }
    if (woman || role==='drums') {
      const x=side*(woman?.088:.102);
      g.bead([x,.047,.012],.005,.006,.006,metal);
      const hoop=[];
      for (let i=0;i<=14;i++) {
        const a=tau*i/14;hoop.push([x+.011*Math.cos(a),.034+.014*Math.sin(a),.012]);
      }
      g.cord(hoop,.0021,metal,null,5,14);
    }
  }
  return g.geometry();
}

export function styleHead(head,scale,woman,role) {
  const mount=new T.Group();
  mount.rotation.y=Math.PI;
  mount.scale.setScalar(1/scale);
  head.add(mount);
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.61,side:T.DoubleSide});
  const hair={};
  for (const key of ['swept','curly','bun']) {
    const group=hair[key]=new T.Group();
    group.name=key;
    mount.add(group);
  }
  const accessory=frames(woman,role);
  const metal=new T.MeshStandardMaterial({roughness:.39,metalness:.35,vertexColors:true});
  if (accessory.attributes.position.count) mount.add(new T.Mesh(accessory,metal));
  function set(style,color) {
    material.color.setHex(color);
    for (const [key,group] of Object.entries(hair)) {
      group.visible=key===style;
      if (group.visible&&!group.children.length) {
        const locks=new T.Mesh(sculpt(woman,key),material);
        locks.castShadow=true;
        group.add(locks);
      }
    }
  }
  return {hair,set,dispose(){accessory.dispose();material.dispose();metal.dispose();}};
}
