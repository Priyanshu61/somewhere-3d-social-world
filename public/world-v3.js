import {chooseSeatExit} from './seating.js';
import {RGBELoader} from 'three/addons/loaders/RGBELoader.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {SSAOPass} from 'three/addons/postprocessing/SSAOPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import * as T from 'three';
import {RoundedBoxGeometry} from './vendor/RoundedBoxGeometry.js';
import {makeSky,makeHill,makeTerrainMaterial,makeVegetation} from './scenery.js?v=coast';
import {animateAvatar,turnToward} from './avatar-motion.js?v=tailored';
import {buildParkBand,stageOffset} from './venue-life.js?v=tailored';
import {buildDiningRoom} from './dining.js?v=tailored';
import {addCafeSupport} from './cafe-support.js';
import {diningMenus} from './cafe-menu.js?v=shared-dining';

import {dressVillage} from './street-detail.js';
import {attachAvatarDetails} from './avatar-detail.js';
import {createPreview} from './avatar-preview.js';
import {avatarPresets,clearAvatarPreset,showAvatarPreset,updateAvatarPreset} from './avatar-presets.js';
import {bodyShapes,defaultAppearance,hairColors,hairStyles,outfitColors,pantColors,shoeColors,skinTones,topStyles,updateWardrobe} from './avatar-wardrobe.js';
import {buildFrontiers} from './world-frontiers.js';
import {onBoardwalk} from './coast.js';
import {createTravel,flightCeiling} from './world-travel.js';
import {parkSongAt} from './park-music.js?v=park-audio';

export const destinations={
 cafe:{name:'Rawh Cafe',x:-16,z:-11,color:0xe8b194},
 restaurant:{name:'Olive & Ember',x:16,z:-11,color:0xe5cd96},
 park:{name:'Willow Park',x:-16,z:17,color:0x73996e},
 cinema:{name:'Moonlight Cinema',x:16,z:17,color:0x414d59},
 games:{name:'Juniper Game House',x:0,z:-38,color:0xbfa6d7}
};
const $=s=>document.querySelector(s),emit=(t,d)=>window.dispatchEvent(new CustomEvent(t,{detail:d}));
const scene=new T.Scene();
scene.background=new T.Color('#c5dfe2');scene.fog=new T.Fog('#c5dfe2',50,135);
const camera=new T.PerspectiveCamera(55,1,.15,180),renderer=new T.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.shadowMap.enabled=true;
renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.toneMapping=T.ACESFilmicToneMapping;
renderer.toneMappingExposure=1.04;$('#world').prepend(renderer.domElement);$('#loading')?.remove();
const hemisphere=new T.HemisphereLight(0xc9dbef,0x807a58,1.2);scene.add(hemisphere);
const sun=new T.DirectionalLight(0xffe9c7,2.65);
sun.position.set(-35,50,15);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);
Object.assign(sun.shadow.camera,{left:-65,right:65,top:65,bottom:-65,far:155});
sun.shadow.normalBias=.027;sun.shadow.bias=-.0001;scene.add(sun);
const pmrem=new T.PMREMGenerator(renderer),roomEnvironment=new RoomEnvironment();scene.environment=pmrem.fromScene(roomEnvironment,.04).texture;scene.environmentIntensity=.32;roomEnvironment.dispose();pmrem.dispose();
const composer=new EffectComposer(renderer);composer.addPass(new RenderPass(scene,camera));const ao=new SSAOPass(scene,camera,innerWidth,innerHeight);ao.kernelRadius=12;ao.minDistance=.005;ao.maxDistance=.12;composer.addPass(ao);composer.addPass(new OutputPass());
let graphicsPreset='balanced', movieRendering=false, lastMovieDraw=0;
const sky=makeSky(scene);
const proceduralBackground = scene.background;
const indoorReflections = scene.environment;
const outdoorSkies = new Map();
const loadedSkies = new Set();
const skyFiles={sunny:'./assets/village-day.hdr',golden:'./assets/village-golden.hdr',coast:'./assets/coast-sunset.hdr'};
function skyName() {
  if (activeRealm==='Sea Beach' || sunsetRiver) return 'coast';
  if (!activeRealm) return worldMood.name;
  return null;
}

function setPhotographicSky(moodName) {
  const background=outdoorSkies.get(moodName);
  sky.dome.visible=!background;
  scene.background=background || proceduralBackground;
  scene.backgroundIntensity=moodName==='coast' ? .115 : moodName==='golden' ? .72 : .86;
  const rotation=moodName==='coast' ? .40+(sunsetRiver?Math.PI:0) : 0;
  scene.backgroundRotation.y=scene.environmentRotation.y=rotation;
  scene.environment=background || indoorReflections;
  if (activeRealm==='Sea Beach') frontiers.setCoastSky(background,scene.backgroundIntensity,rotation);
  if (!skyFiles[moodName] || loadedSkies.has(moodName)) return;
  loadedSkies.add(moodName);
  new RGBELoader().load(skyFiles[moodName],map=>{
    map.mapping=T.EquirectangularReflectionMapping;
    outdoorSkies.set(moodName,map);
    if (skyName()===moodName) applyAtmosphere();
  },undefined,()=>loadedSkies.delete(moodName));
}



let worldMood={name:'sunny',ambient:1.2};const fireflyPositions=new Float32Array(90);for(let i=0;i<30;i++){fireflyPositions[i*3]=-16+Math.sin(i*2.3)*5;fireflyPositions[i*3+1]=1+(i%6)*.3;fireflyPositions[i*3+2]=17+Math.cos(i*1.7)*5}const fireflyGeometry=new T.BufferGeometry();fireflyGeometry.setAttribute('position',new T.BufferAttribute(fireflyPositions,3));const fireflies=new T.Points(fireflyGeometry,new T.PointsMaterial({color:0xeaff8d,size:.09,transparent:true,opacity:.9,blending:T.AdditiveBlending,depthWrite:false}));scene.add(fireflies);fireflies.visible=false;
const weather = {
  sunny:{top:'#437fac',horizon:'#c5dfe2',cloud:'#f9f8ef',shade:'#93adbc',glow:.28,sun:0xffe9c7,power:2.65,ambient:1.2,position:[-35,50,15]},
  golden:{top:'#7888bd',horizon:'#eec19b',cloud:'#ffe1c4',shade:'#9495aa',glow:.45,sun:0xffb66e,power:2.8,ambient:1.1,position:[-45,20,15]},
  evening:{top:'#172d54',horizon:'#657b9a',cloud:'#9fa9c6',shade:'#526987',glow:.10,sun:0xaccaf5,power:.6,ambient:.75,position:[-35,29,15]}
};
let activeRealm=null, sunsetRiver=false;
const coastWeather={
  top:'#66798a',horizon:'#e0b29b',cloud:'#f6d4a9',shade:'#9f8990',glow:.54,
  sun:0xffc18b,power:2.55,ambient:1.20,position:[61,6.6,14],fog:[38,152],
  ground:0xab8f77,fill:0xd1def4,reflection:.38
};
const riverWeather={...coastWeather,position:[-61,6.6,-14],power:2.16,ambient:1.36,fog:[46,137]};
const realmWeather={
  'Sea Beach':coastWeather,
  Hell:{top:'#100d19',horizon:'#35171d',cloud:'#67313a',shade:'#120d18',glow:.17,sun:0xff6038,power:1.35,ambient:.68,position:[-32,26,-5],fog:[10,68],ground:0x432037,fill:0xff9875,reflection:.07},
  Heaven:{top:'#9caee0',horizon:'#f5e8f3',cloud:'#fffbf5',shade:'#a9a6da',glow:.50,sun:0xffe4c1,power:2.2,ambient:1.42,position:[-24,38,-8],fog:[12,76],ground:0xb9b7dc,fill:0xf2f4ff,reflection:.41}
};
sun.target.position.set(0,0,0);
scene.add(sun.target);

export function setMood(id) {
  if (!Object.hasOwn(weather,id)) return;
  worldMood.name=id;
  applyAtmosphere();
}

function applyAtmosphere() {
  const mood=realmWeather[activeRealm] || (sunsetRiver ? riverWeather : weather[worldMood.name]);
  const center=activeRealm ? frontiers.realmBounds(activeRealm) : null;
  worldMood.ambient=mood.ambient;
  document.body.classList.toggle('evening-world',worldMood.name==='evening' && !activeRealm && !sunsetRiver);
  document.body.dataset.realm=activeRealm || '';
  sky.zenith.value.set(mood.top);
  sky.horizon.value.set(mood.horizon);
  sky.cloud.value.set(mood.cloud);
  sky.cloudShade.value.set(mood.shade);
  sky.sunlight.value.setHex(mood.sun);
  sky.glow.value=mood.glow;
  scene.fog.color.set(mood.horizon);
  [scene.fog.near,scene.fog.far]=mood.fog || [42,135];
  proceduralBackground.set(mood.horizon);
  setPhotographicSky(skyName());
  hemisphere.color.setHex(mood.fill ?? 0xc9dbef);
  hemisphere.groundColor.setHex(mood.ground ?? 0x807a58);
  scene.environmentIntensity=mood.reflection ?? .45;
  sun.color.setHex(mood.sun);
  sun.intensity=mood.power;
  sun.position.fromArray(mood.position);
  sky.sunDirection.value.copy(sun.position).normalize();
  sun.target.position.set(center?(center.minX+center.maxX)/2:0,0,center?(center.minZ+center.maxZ)/2:0);
  sun.position.add(sun.target.position);
  sun.target.updateMatrixWorld();
  fireflies.visible=worldMood.name==='evening' && !activeRealm && !sunsetRiver;
  architecture.visible=!activeRealm;
  renderer.shadowMap.needsUpdate=true;
}
const mats=new Map(),colliders=[],cameraObjects=[],seats=[],roofs=[];let screen,screenLight;function material(c){if(!mats.has(c))mats.set(c,new T.MeshStandardMaterial({color:c,roughness:.72}));return mats.get(c)}function mesh(geo,c,x,y,z,p=scene){const m=new T.Mesh(geo,typeof c==='number'?material(c):c);m.position.set(x,y,z);m.castShadow=m.receiveShadow=true;p.add(m);return m}function box(w,h,d,c,x,y,z,p=scene,r=0){return mesh(r?new RoundedBoxGeometry(w,h,d,2,r):new T.BoxGeometry(w,h,d),c,x,y,z,p)}function sphere(r,c,x,y,z,p=scene){return mesh(new T.SphereGeometry(r,16,12),c,x,y,z,p)}function cyl(r,h,c,x,y,z,p=scene){return mesh(new T.CylinderGeometry(r,r,h,20),c,x,y,z,p)}function obstacle(w,h,d,c,x,y,z){const m=box(w,h,d,c,x,y,z);if (c?.userData?.stucco) tileBoxUV(m,w,h,d);colliders.push({x,z,w,d});cameraObjects.push(m);return m}
function textTexture(title,sub=''){const c=document.createElement('canvas');c.width=1024;c.height=256;const ctx=c.getContext('2d');ctx.fillStyle='#203c35';ctx.fillRect(0,0,1024,256);ctx.fillStyle='#f4e4bd';ctx.textAlign='center';ctx.font='500 65px Georgia';ctx.fillText(title,512,125);ctx.font='18px sans-serif';ctx.fillText(sub,512,185);const texture=new T.CanvasTexture(c);texture.colorSpace=T.SRGBColorSpace;return texture}function sign(t,x,y,z,sub=''){return mesh(new T.PlaneGeometry(6,1.5),new T.MeshBasicMaterial({map:textTexture(t,sub)}),x,y,z)}
function noise(base,lines=false){const c=document.createElement('canvas');c.width=c.height=256;const x=c.getContext('2d');x.fillStyle=base;x.fillRect(0,0,256,256);let n=11;for(let i=0;i<12000;i++){n=(n*16807)%2147483647;x.fillStyle=i%2?'#ffffff09':'#0000000c';x.fillRect(n%256,(n>>8)%256,lines?30:2,1)}if(lines){x.strokeStyle='#30271e55';for(let y=0;y<256;y+=32){x.beginPath();x.moveTo(0,y);x.lineTo(256,y);x.stroke()}}const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;t.colorSpace=T.SRGBColorSpace;return t}const wood=new T.MeshStandardMaterial({map:noise('#977553',true),roughness:.55}),grass=makeTerrainMaterial();box(160,.4,160,grass,0,-.25,0);const loader=new T.TextureLoader();
function roadTexture(url,colorSpace) {
  const texture=loader.load(url);
  texture.wrapS=texture.wrapT=T.RepeatWrapping;
  texture.colorSpace=colorSpace;
  texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  return texture;
}
const roadDiffuse=roadTexture('./assets/asphalt-diff.jpg',T.SRGBColorSpace);
const roadNormal=roadTexture('./assets/asphalt-normal.jpg',T.NoColorSpace);
function roadSurface(width,length) {
  const geometry=new T.PlaneGeometry(width,length);
  const uv=geometry.attributes.uv;
  for(let index=0;index<uv.count;index++) uv.setXY(index,uv.getX(index)*width/2.1,uv.getY(index)*length/2.1);
  return geometry;
}
const asphalt = new T.MeshStandardMaterial({
  color:0x9ba4a1,map:roadDiffuse,normalMap:roadNormal,normalScale:new T.Vector2(.74,.74),roughness:.84
});
const plasterMap=roadTexture('./assets/stucco-diff.webp',T.SRGBColorSpace);
const plasterNormal=roadTexture('./assets/stucco-normal.webp',T.NoColorSpace);
function tileBoxUV(object,width,height,depth) {
  const attributes=object.geometry.attributes;
  for (let i=0;i<attributes.uv.count;i++) {
    const spanX=Math.abs(attributes.normal.getX(i))>.5 ? depth : width;
    const spanY=Math.abs(attributes.normal.getY(i))>.5 ? depth : height;
    attributes.uv.setXY(i,attributes.uv.getX(i)*spanX/1.5,attributes.uv.getY(i)*spanY/1.5);
  }
}
const street = roadSurface(7,110);
for (const x of [-30,0,30]) {
  const segment=mesh(street,asphalt,x,.021,0);
  segment.rotation.x=-Math.PI/2;
  segment.castShadow=false;
}
const crossStreet=roadSurface(74,7);
for (const z of [-24,3,30]){
  const segment=mesh(crossStreet,asphalt,0,.023,z);
  segment.rotation.x=-Math.PI/2;
  segment.castShadow=false;
}
const pave=loader.load('./assets/pavement.jpg');pave.colorSpace=T.SRGBColorSpace;pave.wrapS=pave.wrapT=T.RepeatWrapping;pave.repeat.set(3,3);const paveNormal=loader.load('./assets/pavement-normal.jpg');paveNormal.wrapS=paveNormal.wrapT=T.RepeatWrapping;paveNormal.repeat.set(3,3);const stone=new T.MeshStandardMaterial({map:pave,normalMap:paveNormal,normalScale:new T.Vector2(.35,.35),roughness:.95});for(const x of [-30,0,30])for(const s of [-1,1])box(1,.13,108,stone,x+s*4,.02,0);for(const z of [-24,3,30])for(const s of [-1,1])box(73,.14,1,stone,0,.02,z+s*4);for(const z of [-24,3,30])for(let x=-34;x<35;x+=4)if(Math.abs(x)>4&&Math.abs(x-30)>4&&Math.abs(x+30)>4)box(1.7,.015,.12,0xdfd9b5,x,.04,z);for(const x of [-30,0,30])for(let z=-49;z<49;z+=4)if(![-24,3,30].some(v=>Math.abs(v-z)<4))box(.12,.015,1.7,0xdfd9b5,x,.04,z);

const hills=[[-49,-32],[48,-15],[-48,32],[48,42],[-22,-57],[23,57]];
const vegetation=makeVegetation(scene,destinations,hills);
let seed=100;function random(){seed=(seed*16807)%2147483647;return seed/2147483647}
function tree(x,z,scale=1) {
  vegetation.tree(x,z,scale);
  colliders.push({x,z,w:.58*scale,d:.58*scale});
}
for (let i=0;i<70;i++) {
  const x=(random()-.5)*140,z=(random()-.5)*130;
  if (x>35 && (z>43 || z<-35) || x<-38 && z<-39 || x<-36 && z>-24 && z<40) continue;
  if (Math.abs(x)>40 || Math.abs(z)>53) tree(x,z,.8+random()*.6);
}
for(const [x,z,scale] of [[-24,-14,1.14],[-8,-15,.9],[24,-16,1.04],[-24,19,1.18],[8,20,.91],[8,-35,1.06]]) {
  tree(x,z,scale);
}
for (const [x,z] of hills) {
  mesh(makeHill(x+z),grass,x,-.045,z);
  colliders.push({x,z,w:12,d:12});
}
function chair(id,x,z,r=0,c=0x8b7561){const g=new T.Group();g.position.set(x,0,z);g.rotation.y=r;scene.add(g);box(.72,.16,.72,c,0,.55,0,g,.07);box(.72,.7,.15,c,0,.98,-.29,g,.06);for(let a of [-.27,.27])for(let b of [-.27,.27])cyl(.035,.5,0x39443e,a,.25,b,g);seats.push({id:seats.length,venue:id,x,z,r,exit:{x:x+Math.sin(r)*.9,z:z+Math.cos(r)*.9}})}function lamp(x,z){cyl(.045,4.5,0x394740,x,2.2,z);cyl(.3,.12,0x2b3b35,x,4.45,z);sphere(.17,new T.MeshStandardMaterial({color:0xffe4b1,emissive:0xffcc7b,emissiveIntensity:2}),x,4.3,z)}for(let z=-45;z<=45;z+=12)for(let x of [-5,5])lamp(x,z);
for(const[id,v]of Object.entries(destinations)){const{x,z}=v;
const color=new T.MeshStandardMaterial({color:v.color,map:plasterMap,normalMap:plasterNormal,normalScale:new T.Vector2(.65,.65),roughness:.87,envMapIntensity:.35});
color.userData.stucco=true;
box(13,.15,13,id==='park'?grass:stone,x,.02,z);if(id==='park'){box(2.9,.018,13,stone,x,.102,z);box(6.5,.018,1.8,stone,x,.104,z);for(let a of [-4.5,4.5])for(let b of [-4.5,4.5])tree(x+a,z+b);for(let i=0;i<4;i++)chair(id,x-2+i*1.2,z+.6,Math.PI,0x8e795b);sign(v.name,x-3.56,2.45,z+4.8,'THE WILLOW TRIO').scale.set(.65,.67,1);continue}obstacle(12,4.8,.35,color,x,2.4,z-5.7);obstacle(.35,4.8,11.4,color,x-6,2.4,z);obstacle(.35,4.8,11.4,color,x+6,2.4,z);for(let s of [-1,1]){obstacle(4.7,1,.3,color,x+s*3.65,.5,z+5.7);obstacle(4.7,.6,.3,color,x+s*3.65,4.5,z+5.7);box(4.7,3.2,.08,new T.MeshPhysicalMaterial({color:0xbdd2ce,transparent:true,opacity:.2,roughness:.1,metalness:.15,side:T.DoubleSide}),x+s*3.65,2.6,z+5.7);for(let k of [-2.2,0,2.2])box(.06,3.3,.12,0x38483e,x+s*3.65+k,2.6,z+5.7)}for(const trimSide of [-1,1])box(4.7,.15,.45,0xe0d3ba,x+trimSide*3.65,1.02,z+5.8);box(12.2,.15,.45,0xe0d3ba,x,4.15,z+5.8);box(2.5,.2,.4,0x354d41,x,4.2,z+5.7);for(let a of [-1.25,1.25])box(.13,4.2,.4,wood,x+a,2.1,z+5.7);sign(v.name,x,5.8,z+5.95,id==='cinema'?'A SCREEN. YOUR PEOPLE. YOUR EVENING.':'MAKE YOURSELF AT HOME');roofs.push({mesh:box(12.5,.3,12,0x396b65,x,4.95,z),v});box(11.5,.1,11,id==='cinema'?0x35313c:wood,x,.13,z);
 if(id==='cinema'){box(10,4,.25,0x121b23,x,2.7,z-5.35);screen=mesh(new T.PlaneGeometry(9.6,5.4),new T.MeshBasicMaterial({map:textTexture('Moonlight Cinema','CHOOSE A FILM · PRESS F AT YOUR SEAT')}),x,2.7,z-5.18);screen.scale.y=.65;for(let row=0;row<3;row++)for(let side of [-1,1])for(let col=0;col<2;col++)chair(id,x+side*(1.5+col*1.15),z-1+row*1.8,Math.PI,0x673e49);for(let side of [-1,1]){box(.2,3.5,10,0x382a36,x+side*5.75,2,z);for(let k=0;k<5;k++)box(.06,.04,.6,new T.MeshStandardMaterial({color:0xe2ba71,emissive:0xe2ba71,emissiveIntensity:2}),x+side*5.5,.2,z-3+k*1.7)}screenLight=new T.PointLight(0xa7cde4,0,14,1.5);screenLight.position.set(x,3,z-3);scene.add(screenLight)}else{obstacle(7,1.1,1.1,wood,x,.7,z-4.5);box(7.2,.15,1.3,0xddd7c7,x,1.3,z-4.5);for(let i=-2;i<=2;i++){cyl(.12,.25,0xe9e3d4,x+i,1.5,z-4.5);box(.5,.08,.4,wood,x+i,2.5,z-5.35)}for(let a of [-3,3]){const table=cyl(.95,.12,wood,x+a,1.05,z);cyl(.09,.9,0x37443d,x+a,.5,z);colliders.push({x:x+a,z,w:1.9,d:1.9});cameraObjects.push(table);chair(id,x+a,z+1.4,Math.PI);chair(id,x+a,z-1.4,0);if(a!==3||id!=='games'){cyl(.1,.15,0xf3e8d0,x+a,1.2,z);sphere(.18,0x6c8a59,x+a+.35,1.43,z)}}decorateVenue(id,x,z);for(let a of [-3,3]){cyl(.025,1.2,0x343c33,x+a,4.3,z);mesh(new T.ConeGeometry(.45,.3,24,1,true),new T.MeshStandardMaterial({color:0xb68c52,side:T.DoubleSide}),x+a,3.65,z);sphere(.12,new T.MeshStandardMaterial({color:0xffe1a5,emissive:0xffc77a,emissiveIntensity:1.5}),x+a,3.6,z)}}const interiorLight=new T.PointLight(id==='cinema'?0xa5b5d7:0xffddb0,id==='cinema'?3:10,13,1.5);interiorLight.position.set(x,3.8,z);scene.add(interiorLight);lamp(x-6.5,z+6);lamp(x+6.5,z+6)}


const flowerMaterial=new T.MeshStandardMaterial({roughness:.7}),petals=new T.InstancedMesh(new T.SphereGeometry(.065,7,5),flowerMaterial,600),centers=new T.InstancedMesh(new T.SphereGeometry(.055,7,5),material(0xf8d153),120);const transform=new T.Object3D();let petalIndex=0,centerIndex=0;

function decorateVenue(id,x,z) {
  if (id==='cafe') {
    box(1.14,.78,.5,0x344b42,x+4.73,.69,z-2.62,scene,.065);
    box(.95,.08,.46,0x987657,x+4.73,1.12,z-2.62,scene,.02);
    const record = cyl(.173,.016,0x272b2b,x+4.68,1.169,z-2.62);
    cyl(.057,.022,0xdba663,record.position.x,1.18,record.position.z);
    box(.126,.03,.014,0xc2b690,x+4.98,1.18,z-2.57,scene,.003).rotation.y=.46;
    for (const speakerX of [x+4.06,x+5.38]) {
      box(.31,.63,.28,0x293c33,speakerX,1.43,z-2.64,scene,.035);
      const speaker = cyl(.091,.017,0x151e1a,speakerX,1.45,z-2.49);
      speaker.rotation.x=Math.PI/2;
    }
    sign('Listening corner',x+3.65,2.15,z-2.92).scale.set(.355,.38,1);
    return;
  }
  if (id==='restaurant') {
    for (const height of [1.82,2.43]) {
      box(3.7,.11,.53,wood,x,height,z-5.1,scene,.027);
      for (const shift of [-1.35,-.68,0,.68,1.35]) {
        cyl(.153,.077,height>2?0xc27252:0xe7dcc8,x+shift,height+.087,z-5.04);
        cyl(.119,.086,0xe9d6b8,x+shift,height+.155,z-5.04);
      }
    }
    box(1.6,.24,.76,0x364039,x+2.36,1.49,z-4.42,scene,.035);
    for (const offset of [-.32,.32]) {
      cyl(.207,.076,0x262e28,x+2.36+offset,1.646,z-4.42);
      cyl(.167,.14,0x9c6144,x+2.36+offset,1.742,z-4.42);
    }
    return;
  }
  for (const height of [1.7,2.28,2.86]) {
    box(4.2,.115,.62,0x7f604a,x,height,z-5.05,scene,.025);
    for (const [index,color] of [0xe2a662,0x9485b5,0x83a38c,0xc87969,0xd7c39a,0x7295aa].entries()) {
      const game = box(.49,.22,.36,color,x-1.67+index*.66,height+.165,z-4.97,scene,.026);
      game.rotation.y=Math.sin(index*2.8+height)*.12;
    }
  }
}
for(const[id,v]of Object.entries(destinations)){
 for(const side of [-1,1]){box(2.3,.45,.75,0xe2bc94,v.x+side*4.5,.3,v.z+6.6,scene,.08);box(2.1,.06,.6,0x5c5141,v.x+side*4.5,.55,v.z+6.6);for(let i=0;i<9;i++){const x=v.x+side*4.5-.9+i*.22,z=v.z+6.6+(i%2?.13:-.12),y=.74+(i%3)*.06;transform.position.set(x,y,z);transform.scale.set(1,1,1);transform.updateMatrix();centers.setMatrixAt(centerIndex++,transform.matrix);for(let n=0;n<5;n++){transform.position.set(x+Math.cos(n*1.257)*.075,y,z+Math.sin(n*1.257)*.075);transform.scale.set(1,.5,1);transform.updateMatrix();petals.setMatrixAt(petalIndex,transform.matrix);petals.setColorAt(petalIndex++,new T.Color([0xf17c97,0xb38be5,0xffb65c,0xf2f5dd][i%4]))}}}
 if(id!=='park'&&id!=='cinema'){for(let i=-5;i<=5;i++){const awning=box(.95,.12,1.4,i%2?0xfff3d5:id==='games'?0x9f81c9:0xe88875,v.x+i,4.1,v.z+6.1);awning.rotation.x=-.12}for(let i=-5;i<=5;i++)sphere(.055,new T.MeshStandardMaterial({color:0xffe2a0,emissive:0xffbe62,emissiveIntensity:1}),v.x+i,3.85-Math.cos(i*.28)*.25,v.z+6.5)}
}
petals.count=petalIndex;centers.count=centerIndex;scene.add(petals,centers);
vegetation.finish();
vegetation.quality('balanced');
for(const[x,z]of [[-23,-4],[23,-4],[-23,22],[23,22]]){cyl(.055,2.7,0x64775e,x,1.35,z);const umbrella=mesh(new T.ConeGeometry(1.5,.55,24),0xf3c36c,x,2.8,z);box(1.5,.1,1,wood,x,1,z);for(const a of [-1,1])box(.5,.5,.6,0x6fb9ac,x+a,.4,z,scene,.08);colliders.push({x,z,w:2.8,d:1.5})}
const appearanceOptions={
 preset:avatarPresets,body:Object.keys(bodyShapes),skin:Object.keys(skinTones),hair:hairStyles,hairColor:Object.keys(hairColors),
 top:topStyles,outfit:Object.keys(outfitColors),pants:Object.keys(pantColors),shoes:Object.keys(shoeColors)
};
const npcActors = new Map();
const contactMap=(()=>{
  const tile=document.createElement('canvas');
  tile.width=tile.height=96;
  const c=tile.getContext('2d'),fade=c.createRadialGradient(48,48,2,48,48,48);
  fade.addColorStop(0,'rgba(255,255,255,.56)');
  fade.addColorStop(.5,'rgba(255,255,255,.23)');
  fade.addColorStop(1,'rgba(255,255,255,0)');
  c.fillStyle=fade;
  c.fillRect(0,0,96,96);
  return new T.CanvasTexture(tile);
})();
const contactMaterial=new T.MeshBasicMaterial({
  color:0x181013,map:contactMap,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1
});
const cast = {
  cafe:{preset:'man',hair:'swept',hairColor:'black',skin:'warm',body:'slim',pants:'tailored',shoes:'boots'},
  restaurant:{preset:'woman',hair:'bun',hairColor:'brown',skin:'deep',pants:'tailored',shoes:'dress'},
  park:{preset:'man',hair:'curly',hairColor:'brown',skin:'deep',body:'broad',top:'jacket',outfit:'gold'},
  keys:{preset:'woman',hair:'swept',hairColor:'auburn',skin:'light',top:'casual',outfit:'violet',pants:'tailored'},
  drums:{preset:'man',hair:'bun',hairColor:'black',skin:'light',top:'casual',outfit:'teal',pants:'light'}
};
function avatar(color,{backpack=true,apron,speaker}={}) {
 const root=new T.Group(), g=new T.Group();
 root.add(g);
 scene.add(root);
 const cloth=new T.MeshStandardMaterial({color,roughness:.85});
 const skin=new T.MeshStandardMaterial({color:0xd7a17a,roughness:.9});
 const hairMaterial=new T.MeshStandardMaterial({color:0x342b2b,roughness:.9});
 box(.56,.66,.34,cloth,0,1.22,0,g,.12);box(.36,.48,.025,0xf7f0df,0,1.25,.177,g,.04);
 for(const side of [-1,1]){box(.14,.55,.06,cloth,side*.215,1.25,.19,g,.035);box(.14,.1,.035,0xedeee4,side*.21,1.08,.235,g,.02)}
 const hood=sphere(.24,cloth,0,1.48,-.1,g);hood.scale.set(1,.55,.8);cyl(.085,.12,skin,0,1.59,0,g);
 const headRig=new T.Group(), headModel=new T.Group();
 headRig.position.y=1.68;
 headModel.position.y=-1.68;
 headRig.add(headModel);
 g.add(headRig);
 const head=sphere(.235,skin,0,1.83,0,headModel);head.scale.set(.91,1.12,.9);sphere(.045,skin,0,1.8,.222,headModel).scale.set(.65,.8,1);
 const eyes=[];for(const side of [-1,1]){sphere(.054,skin,side*.215,1.81,0,headModel).scale.set(.7,1,.6);const eye=new T.Group();eye.position.set(side*.085,1.85,.192);headModel.add(eye);sphere(.037,0xfdf7e9,0,0,0,eye).scale.z=.4;sphere(.022,0x283e35,0,0,.015,eye).scale.z=.5;sphere(.007,0xffffff,-.007,.01,.026,eye);eyes.push(eye);const brow=box(.075,.014,.016,0x49332d,side*.085,1.912,.192,headModel,.006);brow.rotation.z=side*.1;}
 const smile=mesh(new T.TorusGeometry(.052,.007,5,16,Math.PI),0x824b3c,0,1.733,.207,headModel);smile.rotation.z=Math.PI;
 const mouth=sphere(1,0x563637,0,1.731,.213,headModel);
 mouth.scale.set(.039,.023,.016);
 mouth.visible=false;
 const hairGroups={};for(const kind of ['swept','curly','bun']){const group=new T.Group();headModel.add(group);hairGroups[kind]=group;const crown=sphere(.24,hairMaterial,0,1.96,-.045,group);crown.scale.set(1,.65,.94);if(kind==='swept'){for(let i=0;i<4;i++){const lock=sphere(.095,hairMaterial,-.15+i*.075,1.995+Math.sin(i)*.025,.08,group);lock.scale.set(1.25,.65,1)}}else if(kind==='curly'){for(let i=0;i<12;i++)sphere(.073,hairMaterial,Math.cos(i*2.4)*.185,2.01+(i%3)*.025,Math.sin(i*2.4)*.17,group)}else{sphere(.125,hairMaterial,0,2.17,-.1,group);cyl(.07,.025,0xedb76b,0,2.09,-.1,group)}group.visible=kind==='swept'}
 if (backpack) {
  box(.34,.39,.15,0x405b62,0,1.22,-.25,g,.07);
  box(.25,.13,.04,0x64868b,0,1.13,-.34,g,.025);
  for (const side of [-1,1]) box(.055,.5,.045,0x46656b,side*.19,1.28,-.175,g,.02);
 }
 if (apron) {
  box(.36,.63,.035,apron,0,1.14,.204,g,.04);
  box(.43,.18,.04,apron,0,.887,.21,g,.025);
  box(.16,.09,.015,0x548475,0,1.03,.231,g,.015);
  for (const side of [-1,1]) box(.036,.18,.027,apron,side*.133,1.46,.179,g,.012);
 }
 const limbs=[];
 for (const side of [-1,1]) {
  const leg=new T.Group();
  leg.position.set(side*.155,.97,0);
  g.add(leg);
  box(.22,.43,.25,0x334c65,0,-.2,0,leg,.07);
  const shin=new T.Group();
  shin.position.y=-.4;
  leg.add(shin);
  box(.19,.42,.22,0x334c65,0,-.2,0,shin,.06);
  box(.2,.055,.24,0x54738c,0,-.34,0,shin,.012);
  box(.235,.12,.37,0xf4eee1,0,-.41,.065,shin,.04);
  box(.24,.035,.38,0xd9c9ad,0,-.475,.065,shin,.013);

  const arm=new T.Group(), elbow=new T.Group();
  arm.position.set(side*.36,1.47,0);
  elbow.position.y=-.24;
  g.add(arm);
  arm.add(elbow);
  box(.188,.275,.218,cloth,0,-.116,0,arm,.065);
  box(.166,.23,.189,cloth,0,-.092,0,elbow,.055);
  box(.177,.055,.196,0xf5e9d8,0,-.175,0,elbow,.018);
  sphere(.077,skin,0,-.24,.02,elbow);
  limbs.push({leg,shin,arm,elbow});
 }
 root.userData={rig:g,head:headRig,limbs,eyes,mouth,smile,cloth,skin,hairMaterial,hairGroups,
  appearance:{...defaultAppearance},waveUntil:0,stride:0,idleOffset:Math.random()*6};
 attachAvatarDetails({box,sphere,mesh},root,{backpack,apron});
 const classicModel=new T.Group();
 classicModel.add(...g.children);
 g.add(classicModel);
 root.userData.classicModel=classicModel;
 const contact=new T.Mesh(new T.PlaneGeometry(.97,.68),contactMaterial);
 contact.rotation.x=-Math.PI/2;
 contact.position.y=.008;
 root.add(contact);
 root.userData.contact=contact;
 if (speaker) {
   npcActors.set(speaker,root);
   Object.assign(root.userData,{speaker,apron});
   customize(cast[speaker],root);
 }
 return root;
}
export const me=avatar(0xe76f63),friend=avatar(0x329c9b);me.position.set(-16,0,6.5);me.rotation.y=Math.PI;friend.visible=false;
export function customize(value,actor=me) {
  if (!value || typeof value!=='object') return;
  const state=actor.userData;
  const {appearance,cloth,skin,hairGroups,classicModel,classicWardrobe}=state;
  const previousPreset=appearance.preset;
  let changed=false;
  for (const [key,options] of Object.entries(appearanceOptions)) {
    const option=options.includes(value[key]) ? value[key] : defaultAppearance[key];
    if (appearance[key]===option) continue;
    appearance[key]=option;
    changed=true;
  }
  if (!changed) return;
  const [width,depth]=bodyShapes[appearance.body];
  classicModel?.scale.set(width,1,depth);
  state.head.scale.set(1/width,1,1/depth);
  const shade=appearance.top==='formal'?.55:appearance.top==='jacket'?.83:1;
  cloth.color.setHex(outfitColors[appearance.outfit]).multiplyScalar(shade);
  skin.color.setHex(skinTones[appearance.skin]);
  state.hairMaterial.color.setHex(hairColors[appearance.hairColor]);
  classicWardrobe?.pants.color.setHex(pantColors[appearance.pants]);
  classicWardrobe?.shoes.color.setHex(shoeColors[appearance.shoes]);
  for (const [key,hair] of Object.entries(hairGroups)) hair.visible=key===appearance.hair;
  if (appearance.preset!==previousPreset) {
    return showAvatarPreset(actor,appearance.preset);
  } else if (state.model) updateWardrobe(state.model,appearance);
}
export function previewAvatar(){yaw=me.rotation.y;pitch=.095;distance=3.1;immersive=false;snapCamera=true}
export function wave(mine=true,id='friend'){const g=mine?me:remotes.get(id)?.avatar;if(g)g.userData.waveUntil=performance.now()+2500}
const remotes=new Map(), keys=new Set();
const velocity=new T.Vector3(), direction=new T.Vector3(), up=new T.Vector3(0,1,0);
const spawn=new T.Vector3(-16,0,6.5);
const paceKeys=new Set(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright']);
const groundedGravity=17.5;
let remote=null, seatId=null, host=true, goal=null, last=0, netTime=0;
const followDistance=4.75;
let yaw=0, pitch=.22, distance=followDistance, dragging=false, immersive=false, snapCamera=true;
let jumpHeight=0, jumpSpeed=0, landing=0, pace=0, landedForAudio=false;

const venueObjects={scene,box,cyl,sphere,mesh,sign,avatar,obstacle};
const architecture=dressVillage({scene,box,cyl},roofs);
addCafeSupport({
  scene,box,mesh,camera,canvas:renderer.domElement,cafe:destinations.cafe,
  canOpen:()=>currentVenue()==='cafe' && !menuOpen()
});
const frontiers=buildFrontiers(venueObjects);
const villageBounds={minX:-60,maxX:60,minZ:-60,maxZ:60};
const {realmAt}=frontiers;
function updateAtmosphereLocation(x,z) {
  const realm=realmAt(x,z);
  const river=!realm && frontiers.areaAt(x,z)==='Sunset River';
  if (realm===activeRealm && river===sunsetRiver) return;
  activeRealm=realm;
  sunsetRiver=river;
  applyAtmosphere();
}
const landmarks=Object.fromEntries([
  ...frontiers.portals.filter(portal=>!portal.return).map((portal,index)=>['gateway-'+index,{...portal,label:portal.name+' portal',offset:0}]),
  ['jetpack',{...frontiers.jetpack,name:'Sunset River',label:'Sunset River jetpack',offset:0}],
  ['cars',{x:-2.05,z:-9,name:'Sports cars',label:'Sports cars',offset:0}]
]);
const waypoints={...destinations,...landmarks};
for (const [id,place] of Object.entries(landmarks)) $('#destination').append(new Option(place.label,id));
let portalTrip=Date.now();
const travel=createTravel({scene,me,keys,frontiers,blocked,
  land(position,throughPortal=false){
    resetMotion();
    me.position.set(position.x,0,position.z);
    updateAtmosphereLocation(position.x,position.z);
    if (throughPortal) portalTrip=Math.max(Date.now(),portalTrip+1);
  },
  look(angle){
    me.rotation.y=angle;
    yaw=angle+Math.PI;
    pitch=activeRealm==='Sea Beach'?.14:.26;
    distance=travel.riding?8:followDistance;
    snapCamera=true;
  },
  portalEffect(){
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    $('#portalFlash').animate([{opacity:.52},{opacity:0}],{duration:380,easing:'ease-out'});
  },
  announce(message){emit('notice',message);}
});
const travelAction=$('#travelAction');
const flightControl=$('#touchJump');
const descendControl=$('#touchDescend');

const diningRooms=Object.fromEntries(['cafe','restaurant'].map(id=>[
  id,buildDiningRoom(venueObjects,id,destinations[id],order=>emit('dining-update',order))
]));
const diningServices=Object.values(diningRooms);
const playBand=buildParkBand(venueObjects,destinations.park);
for (const {mesh:roof} of roofs) cameraObjects.push(roof);

const board=new T.Group();
board.position.set(destinations.games.x+3,1.119,destinations.games.z);
scene.add(board);
box(1.16,.062,1.16,0x4f3d32,0,0,0,board,.038);
const boardPieces=Array.from({length:9},(_,index)=>{
  const x=(index%3-1)*.337,z=(Math.floor(index/3)-1)*.337;
  box(.315,.02,.315,index%2?0xe2c797:0xf0dcb1,x,.034,z,board,.027);
  const cross=new T.Group();
  cross.position.set(x,.061,z);
  board.add(cross);
  for (const side of [-1,1]) box(.023,.022,.214,0x316956,0,0,0,cross,.009).rotation.y=side*Math.PI/4;
  const ring=mesh(new T.TorusGeometry(.088,.013,8,22),0xb96d4b,x,.062,z,board);
  ring.rotation.x=-Math.PI/2;
  cross.visible=ring.visible=false;
  return {cross,ring};
});

export function showHouseBoard(state) {
  for (const [index,{cross,ring}] of boardPieces.entries()) {
    cross.visible=state[index]==='X';
    ring.visible=state[index]==='O';
  }
}

export function setRole(value){host=value}

export function disconnect(id) {
  if (id) {
    const person=remotes.get(id);
    if (person) {
      const avatar=person.avatar;
      travel.disconnect(id,avatar);
      clearAvatarPreset(avatar);
      avatar.userData.appearance.preset='classic';
      avatar.visible=false;
      if (avatar!==friend) {
        scene.remove(avatar);
        avatar.traverse(node=>node.geometry?.dispose());
        avatar.userData.cloth.dispose();
        avatar.userData.skin.dispose();
        avatar.userData.hairMaterial.dispose();
        avatar.userData.classicWardrobe?.pants.dispose();
        avatar.userData.classicWardrobe?.shoes.dispose();
      }
      remotes.delete(id);
    }
    $('#friend-speech-'+id)?.remove();
  } else {
    for (const key of [...remotes.keys()]) disconnect(key);
  }
  remote=remotes.values().next().value?.state||null;
}

export function remoteMove(data,id='friend') {
  if (!data || ![data.x,data.z,data.r].every(Number.isFinite)) return;
  const realm=realmAt(data.x,data.z);
  if (!realm && (Math.abs(data.x)>61 || Math.abs(data.z)>61)) return;
  const car=travel.validCar(data.car) ? data.car : null;
  const jetpack=data.jetpack===true && !car;
  const seat=!realm && !car && Number.isInteger(data.seat) && seats[data.seat] ? data.seat : null;
  const y=!car && seat===null && Number.isFinite(data.y) ? T.MathUtils.clamp(data.y,0,jetpack?flightCeiling:1.25) : 0;
  let person=remotes.get(id);
  const trip=Number.isSafeInteger(data.portalTrip) ? data.portalTrip : 0;
  if (trip && person?.state?.portalTrip>trip) return;
  if (!person) {
    if (remotes.size>=9) return;
    const actor=[...remotes.values()].some(v=>v.avatar===friend) ? avatar(0x329c9b) : friend;
    person={avatar:actor,state:null};
    actor.position.set(data.x,y,data.z);
    actor.rotation.y=data.r;
    actor.visible=true;
    remotes.set(id,person);
  }
  const driveSpeed=Number.isFinite(data.driveSpeed) ? T.MathUtils.clamp(data.driveSpeed,-8,20) : undefined;
  const steer=Number.isFinite(data.steer) ? T.MathUtils.clamp(data.steer,-1,1) : 0;
  const throttle=Number.isFinite(data.throttle) ? T.MathUtils.clamp(data.throttle,0,1) : 0;
  const pace=Number.isFinite(data.pace) ? T.MathUtils.clamp(data.pace,0,car?20:jetpack?13:6.4) : null;
  if (person.state?.realm!==realm || (trip && person.state?.portalTrip!==trip) ||
      Math.hypot(person.avatar.position.x-data.x,person.avatar.position.z-data.z)>38) {
    person.avatar.position.set(data.x,y,data.z);
    person.avatar.rotation.y=data.r;
  }
  person.state={...data,seat,y,pace,car,jetpack,realm,driveSpeed,steer,throttle,portalTrip:trip};
  customize(data.appearance,person.avatar);
  remote=remotes.values().next().value?.state||null;
}

export function reserveSeat(id,who){const person=remotes.get(who);if(person)person.state.seat=id}
export function speech(text,mine=true,who='friend'){const id=mine?'speech':'friend-speech-'+who;let e=$('#'+id);if(!e){e=document.createElement('div');e.id=id;e.className='speech';$('#world').append(e)}e.textContent=text;e.dataset.until=String(performance.now()+6500);e.style.display='block'}

export function choose(id) {
  goal=Object.hasOwn(waypoints,id) ? id : null;
  $('#destination').value=goal || '';
  if (goal) emit('notice',waypoints[goal].name+' marked on your map.');
}

export function reset() {
  yaw=0;
  pitch=.22;
  distance=followDistance;
  immersive=false;
  snapCamera=true;
}

export function getState() {
  return {x:me.position.x,z:me.position.z,y:jumpHeight,r:me.rotation.y,pace,seat:seatId,car:travel.carId(),passenger:travel.passenger,...travel.motion(),jetpack:travel.jetpack,portalTrip,appearance:{...me.userData.appearance}};
}

export function seatRequest(id,who='local') {
  if (!seats[id] || [...remotes].some(([key,person])=>key!==who&&person.state.seat===id) ||
      (who!=='local'&&seatId===id)) return false;
  if (who==='local') applySeat(id);
  return true;
}

function resetMotion() {
  jumpHeight=jumpSpeed=landing=pace=0;
  landedForAudio=false;
  velocity.set(0,0,0);
  keys.clear();
}

export function applySeat(id) {
  if (me.userData.meal || travel.riding) return false;
  if (id===null) {
    if (seatId===null) return true;
    const seat=seats[seatId];
    const exit=chooseSeatExit(seat,blocked,(x,z)=>
      seats.some(other=>other.id!==seat.id&&Math.hypot(x-other.x,z-other.z)<.62) ||
      [...remotes.values()].some(person=>Math.hypot(x-person.state.x,z-person.state.z)<.7));
    if (!exit) {
      emit('notice','The aisle is occupied. Ask your friend to move or use Leave seat.');
      return false;
    }
    me.position.set(exit.x,0,exit.z);
    yaw=seat.r+Math.PI;
    pitch=.3;
    distance=5.5;
    snapCamera=true;
    seatId=null;
    if (immersive) watch(false);
    resetMotion();
    emit('world-send',{type:'stand'});
    return true;
  }

  const seat=seats[id];
  if (!seat) return;
  resetMotion();
  seatId=id;
  me.position.set(seat.x,0,seat.z);
  me.rotation.y=seat.r;
  yaw=seat.r+Math.PI+(seat.venue==='cinema'||seat.venue==='park'?0:.65);
  pitch=seat.venue==='cinema'?.22:.4;
  distance=seat.venue==='cinema'?3.4:4.3;
  emit('arrive',seat.venue);
}

export function leaveSeat() {
  if (me.userData.meal) return emit('notice','Finish eating, then you can stand.');
  if (seatId===null) return;
  const venue=destinations[seats[seatId].venue];
  if (!applySeat(null)) {
    me.position.set(venue.x,0,venue.z+6.5);
    seatId=null;
    if (immersive) watch(false);
    resetMotion();
    reset();
    emit('world-send',{type:'stand'});
  }
  emit('notice','You’re on your feet. WASD to walk.');
}

export function currentVenue(x=me.position.x,z=me.position.z) {
  for (const [id,venue] of Object.entries(destinations)) {
    const park=id==='park';
    if (Math.abs(x-venue.x)<(park?6.5:5.75) && Math.abs(z-venue.z)<(park?6.5:5.5)) return id;
  }
  return null;
}

export function diningSpot() {
  const venue=currentVenue();
  if (!Object.hasOwn(diningRooms,venue)) return null;
  const place=destinations[venue];
  return {venue,table:me.position.x<place.x?'left':'right',side:me.position.z>=place.z?'front':'back'};
}

export function placeDiningOrder(order) {
  if (!Object.hasOwn(diningRooms,order.venue) || typeof order.item!=='string' ||
      !Object.hasOwn(diningMenus[order.venue],order.item) ||
      !['left','right'].includes(order.table) || !['front','back'].includes(order.side)) return false;
  return diningRooms[order.venue].place(order);
}

export function getMeal(venue,owner) {return diningRooms[venue]?.mealFor(owner)}

export function nearMeal(order) {
  if (currentVenue()!==order.venue || jumpHeight>0) return false;
  const place=destinations[order.venue];
  return Math.hypot(me.position.x-place.x-(order.table==='left'?-3:3),me.position.z-place.z)<2.2;
}

export function eatMeal(venue,id,owner,local=false) {
  if (!Object.hasOwn(diningRooms,venue)) return false;
  const accepted=diningRooms[venue].requestMeal(id,owner,()=>local?me:remotes.get(owner)?.avatar);
  if (accepted && local) resetMotion();
  return accepted;
}

export function parkVolume() {
  if (currentVenue()!=='park') return 0;
  const {x,z}=destinations.park;
  const stageDistance=Math.hypot(me.position.x-x,me.position.z-z-stageOffset);
  return Math.max(.08,.56-stageDistance*.045);
}

function interact() {
  if (me.userData.meal) return;
  const action=seatId===null && travel.action();
  if (action) return action.activate();
  if (seatId!==null) return applySeat(null);
  if (jumpHeight>0) return;
  const seat=seats.filter(s=>Math.hypot(me.position.x-s.x,me.position.z-s.z)<2.3 &&
    ![...remotes.values()].some(person=>person.state.seat===s.id))
    .sort((a,b)=>Math.hypot(me.position.x-a.x,me.position.z-a.z)-Math.hypot(me.position.x-b.x,me.position.z-b.z))[0];
  if (!seat) return emit('notice','Move closer to an empty chair, then press E.');
  if (host) seatRequest(seat.id);
  else emit('world-send',{type:'seat-request',id:seat.id});
}

export function quality(preset) {
  graphicsPreset=preset;
  applyGraphics();
}

function applyGraphics() {
  const preset=movieRendering?'low':graphicsPreset;
  vegetation.quality(preset);
  sky.cloudDetail.value=preset==='high'?5:preset==='low'?3:4;
  renderer.setPixelRatio(Math.min(devicePixelRatio,preset==='low'?1:preset==='high'?2:1.5));
  renderer.shadowMap.enabled=graphicsPreset!=='low';
  // The theater normally has a fixed camera and dim light. Reuse its shadow map during playback.
  renderer.shadowMap.autoUpdate=!movieRendering;
  renderer.shadowMap.needsUpdate=true;
}

export function watch(value) {
  if (value!==false && mediaVenue()!=='cinema') return emit('notice','Enter the cinema to use screen view.');
  immersive=typeof value==='boolean' ? value : !immersive;
  keys.clear();
  velocity.set(0,0,0);
  snapCamera=true;
  emit('cinema-mode',immersive);
}
window.addEventListener('cinema-exit',()=>watch(false));

function menu() {
  const venue=currentVenue();
  if (venue) emit('venue-menu',venue);
  else emit('notice','Enter a venue, then press F for its menu.');
}

function startJump() {
  if (jumpHeight>0 || jumpSpeed>0 || me.userData.meal) return;
  if (seatId!==null && !applySeat(null)) return;
  if (immersive) watch(false);
  jumpSpeed=5.7;
  landing=0;
}

function menuOpen(){return !$('#activity').hidden || !!document.querySelector('dialog[open]')}

window.addEventListener('keydown',event=>{
  if (event.target.closest?.('input,textarea,select,[contenteditable]') || menuOpen()) return;
  const key=event.key.toLowerCase();
  if (key===' ' && event.target.closest?.('button,a,summary')) return;
  const walking=paceKeys.has(key);
  if (walking || key===' ') event.preventDefault();
  if (me.userData.meal && (walking || key===' ' || key==='e')) return;
  if (immersive && (walking || key==='e')) watch(false);
  if (walking && seatId!==null && !applySeat(null)) return;
  if (walking || key==='shift' || key===' ') keys.add(key);
  if (event.repeat) return;
  if (key===' ' && !travel.riding && !travel.jetpack) startJump();
  if (key==='e') interact();
  if (key==='f') menu();
    if (key==='t' && !event.ctrlKey && !event.metaKey && !event.altKey && npcActors.has(currentVenue())) {
      emit('npc-talk',currentVenue());
    }
  if (key==='q') emit('dining-taste');
});
window.addEventListener('keyup',event=>keys.delete(event.key.toLowerCase()));
window.addEventListener('blur',()=>keys.clear());
window.addEventListener('focusin',()=>keys.clear());
$('#sit').onclick=()=>{interact();$('#sit').blur()};
for (const [button,key] of [[flightControl,' '],[descendControl,'shift']]) {
  button.onpointerdown=event=>{
    event.preventDefault();
    if (menuOpen()) return;
    button.setPointerCapture(event.pointerId);
    keys.add(key);
    if (key===' ' && !travel.jetpack && !travel.riding) startJump();
  };
  button.onpointerup=button.onpointercancel=button.onlostpointercapture=()=>keys.delete(key);
}
travelAction.onclick=()=>{if(!menuOpen()) interact();travelAction.blur();};
$('#destination').onchange=event=>{choose(event.target.value);event.target.blur()};
renderer.domElement.onpointerdown=event=>{
  if (immersive) return;
  dragging=true;
  renderer.domElement.setPointerCapture(event.pointerId);
};
renderer.domElement.onpointerup=renderer.domElement.onpointercancel=()=>dragging=false;
renderer.domElement.onpointermove=event=>{
  if (!dragging) return;
  yaw-=event.movementX*.005;
  pitch=T.MathUtils.clamp(pitch+event.movementY*.004,-.1,1);
};
renderer.domElement.addEventListener('wheel',event=>{
  event.preventDefault();
  distance=T.MathUtils.clamp(distance+event.deltaY*.005,2,12);
},{passive:false});
document.querySelectorAll('[data-key]').forEach(button=>{
  button.onpointerdown=event=>{
    event.preventDefault();
    if (menuOpen() || me.userData.meal) return;
    button.setPointerCapture(event.pointerId);
    if (seatId!==null && !applySeat(null)) return;
    keys.add(button.dataset.key);
  };
  button.onpointerup=button.onpointercancel=button.onlostpointercapture=()=>keys.delete(button.dataset.key);
});

function blocked(x,z) {
  return frontiers.blocksWalk?.(x,z) || colliders.some(collider=>Math.abs(x-collider.x)<collider.w/2+.28 &&
    Math.abs(z-collider.z)<collider.d/2+.28);
}

const map=$('#map'), ctx=map.getContext('2d');
function realmReturnGate() {
  return frontiers.portals.find(gate=>gate.return && realmAt(gate.x,gate.z)===activeRealm);
}
function mapRealm(bounds) {
  const paint={
    Hell:{floor:'#38212b',frame:'#824332',text:'#ffe0be',trail:'#ffa27c'},
    Heaven:{floor:'#dcdcf0',frame:'#a9abcc',text:'#393557',trail:'#997f46'},
    'Sea Beach':{floor:'#ddc9aa',frame:'#988263',text:'#413a31',trail:'#516f68'}
  }[activeRealm];
  const u=x=>12+196*(x-bounds.minX)/(bounds.maxX-bounds.minX);
  const v=z=>29+179*(z-bounds.minZ)/(bounds.maxZ-bounds.minZ);
  ctx.fillStyle=paint.floor;
  ctx.fillRect(0,0,220,220);
  ctx.strokeStyle=paint.frame;
  ctx.strokeRect(10,26,200,185);
  ctx.font='bold 11px sans-serif';
  ctx.textAlign='center';
  ctx.fillStyle=paint.text;
  ctx.fillText(activeRealm,110,18);
  const gate=realmReturnGate();
  if (gate) {
    ctx.strokeStyle=paint.trail;
    ctx.setLineDash([3,4]);
    ctx.beginPath();
    ctx.moveTo(u(me.position.x),v(me.position.z));
    ctx.lineTo(u(gate.x),v(gate.z));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle=paint.trail;
    ctx.fillRect(u(gate.x)-4,v(gate.z)-4,8,8);
    ctx.font='9px sans-serif';
    ctx.fillStyle=paint.text;
    ctx.fillText('Village gate',T.MathUtils.clamp(u(gate.x),38,182),v(gate.z)-9);
  }
  const actors=[{x:me.position.x,z:me.position.z,local:true},
    ...[...remotes.values()].map(person=>person.state).filter(state=>state.realm===activeRealm)];
  for (const actor of actors) {
    ctx.fillStyle=actor.local ? paint.text : '#5f9fa8';
    ctx.beginPath();
    ctx.arc(u(actor.x),v(actor.z),4,0,Math.PI*2);
    ctx.fill();
  }
}
function minimap() {
  if (activeRealm) {
    mapRealm(frontiers.realmBounds(activeRealm));
    return;
  }
  const p=n=>110+n*1.8;
  ctx.fillStyle='#afbd9c';
  ctx.fillRect(0,0,220,220);
  ctx.strokeStyle='#768078';
  ctx.lineWidth=10;
  for (const x of [-30,0,30]) {
    ctx.beginPath();ctx.moveTo(p(x),0);ctx.lineTo(p(x),220);ctx.stroke();
  }
  for (const z of [-24,3,30]) {
    ctx.beginPath();ctx.moveTo(0,p(z));ctx.lineTo(220,p(z));ctx.stroke();
  }
  if (goal) {
    const place=waypoints[goal];
    ctx.strokeStyle='#fff1ba';
    ctx.lineWidth=2;
    ctx.setLineDash([3,4]);
    ctx.beginPath();
    ctx.moveTo(p(me.position.x),p(me.position.z));
    ctx.lineTo(p(place.x),p(place.z+(place.offset ?? 5.6)));
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const [id,place] of Object.entries(destinations)) {
    ctx.fillStyle=id===goal?'#f3d487':'#3f5a4b';
    ctx.fillRect(p(place.x)-8,p(place.z)-6,16,12);
    ctx.fillStyle='#233b31';
    ctx.font='8px sans-serif';
    ctx.textAlign='center';
    ctx.fillText(place.name,p(place.x),p(place.z)+16);
  }
  for (const place of Object.values(landmarks)) {
    const x=p(place.x),z=p(place.z);
    ctx.fillStyle='#6b3972';
    ctx.fillRect(x-2.5,z-2.5,5,5);
    ctx.font='8px sans-serif';
    ctx.textAlign='center';
    ctx.fillStyle='#233b31';
    ctx.fillText(place.name,T.MathUtils.clamp(x,24,196),T.MathUtils.clamp(z+(place.z>45?-9:12),10,212));
  }
  for (const [actor,color] of [[me,'#fff4cc'],...[...remotes.values()].filter(person=>!person.state.realm).map(person=>[person.avatar,'#7faecb'])]) {
    ctx.fillStyle=color;
    ctx.beginPath();
    ctx.arc(p(actor.position.x),p(actor.position.z),4,0,7);
    ctx.fill();
  }
}
map.onclick=event=>{
  if (activeRealm) {
    const gate=realmReturnGate();
    if (gate) emit('notice','Follow the dotted line to the Village gate.');
    return;
  }
  const rect=map.getBoundingClientRect();
  const x=((event.clientX-rect.left)/rect.width*220-110)/1.8;
  const z=((event.clientY-rect.top)/rect.height*220-110)/1.8;
  const closest=Object.keys(waypoints).sort((a,b)=>
    Math.hypot(x-waypoints[a].x,z-waypoints[a].z)-Math.hypot(x-waypoints[b].x,z-waypoints[b].z))[0];
  choose(closest);
};

function floorAt({x,z}) {
  if (onBoardwalk(x,z)) return .205;
  if (Math.abs(x)>65 || Math.abs(z)>65) return 0;
  const venue=currentVenue(x,z);
  if (venue && venue!=='park') return .18;
  for (const place of Object.values(destinations)) {
    if (Math.abs(x-place.x)<=6.5 && Math.abs(z-place.z)<=6.5) {
      if (place===destinations.park && (Math.abs(x-place.x)<1.45 || Math.abs(z-place.z)<.9)) return .113;
      return .095;
    }
  }
  const street=Math.abs(z)<=55?Math.min(Math.abs(x-30),Math.abs(x+30),Math.abs(x)):Infinity;
  const cross=Math.abs(x)<=37?Math.min(Math.abs(z+24),Math.abs(z-3),Math.abs(z-30)):Infinity;
  if (Math.abs(street-4)<=.5 || Math.abs(cross-4)<=.5) return .09;
  return Math.min(street,cross)<3.5?.024:-.05;
}

function updatePlayer(dt,time) {
  const seated=seatId!==null;
  const oldX=me.position.x, oldZ=me.position.z, oldY=jumpHeight;
  const meal=me.userData.meal;
  if (travel.driving) {
    pace=Math.round(travel.drive(dt)*10)/10;
  } else if (travel.passenger) {
    pace=Math.round(travel.followPassenger()*10)/10;
  } else if (!seated && meal) {
    velocity.set(0,0,0);
    turnToward(me,Math.atan2(meal.tableX-oldX,meal.tableZ-oldZ),dt);
  } else if (!seated) {
    direction.set(Number(keys.has('d')||keys.has('arrowright'))-Number(keys.has('a')||keys.has('arrowleft')),
      0,Number(keys.has('s')||keys.has('arrowdown'))-Number(keys.has('w')||keys.has('arrowup')));
    if (direction.lengthSq()) direction.normalize().applyAxisAngle(up,yaw);
    const runSpeed=travel.jetpack && jumpHeight>.3 ? 11 : keys.has('shift') ? 6.2 : 3.3;
    velocity.lerp(direction.multiplyScalar(runSpeed),1-Math.exp(-dt*(jumpHeight>0?4:11)));
    if (!direction.lengthSq() && velocity.lengthSq()<.0025) velocity.set(0,0,0);
    const bounds=frontiers.realmBounds(activeRealm) || villageBounds;
    const x=T.MathUtils.clamp(oldX+velocity.x*dt,bounds.minX+.1,bounds.maxX-.1);
    const z=T.MathUtils.clamp(oldZ+velocity.z*dt,bounds.minZ+.1,bounds.maxZ-.1);
    if (jumpHeight>7 || !blocked(x,oldZ)) me.position.x=x;
    else velocity.x=0;
    if (jumpHeight>7 || !blocked(me.position.x,z)) me.position.z=z;
    else velocity.z=0;
    if (velocity.lengthSq()>.045) turnToward(me,Math.atan2(velocity.x,velocity.z),dt);
  }

  if (travel.jetpack && !travel.riding && !seated) {
    const height=travel.fly(jumpHeight,dt);
    jumpHeight=blocked(me.position.x,me.position.z) && jumpHeight>7 ? Math.max(7.1,height) : height;
  } else if (jumpHeight>0 || jumpSpeed>0) {
    jumpHeight+=jumpSpeed*dt-.5*groundedGravity*dt*dt;
    jumpSpeed-=groundedGravity*dt;
    if (jumpHeight<=0) {
      jumpHeight=jumpSpeed=0;
      landing=1;
    }
  }
  if (oldY>0 && jumpHeight===0 && !travel.riding && !seated) landedForAudio=true;
  landing=Math.max(0,landing-dt*4.5);
  me.position.y=jumpHeight;
  const speed=dt>0?Math.hypot(me.position.x-oldX,me.position.z-oldZ)/dt:0;
  if (!travel.riding) pace=Math.round(speed*10)/10;
  const localPose=travel.riderPose(me);
  const ground=floorAt(me.position);
  animateAvatar(me,{seated,speed,ground,ride:localPose,airborne:jumpHeight>0,flying:travel.jetpack && jumpHeight>0,rising:jumpSpeed>0 || keys.has(' '),landing},dt,time);
  if (localPose) travel.riderPose(me);

  for (const [id,{state,avatar:actor}] of remotes) {
    const oldX=actor.position.x, oldY=actor.position.y, oldZ=actor.position.z;
    const follow=1-Math.exp(-dt*12);
    actor.position.x=T.MathUtils.lerp(oldX,state.x,follow);
    actor.position.y=T.MathUtils.lerp(oldY,state.seat===null?state.y:0,follow);
    actor.position.z=T.MathUtils.lerp(oldZ,state.z,follow);
    turnToward(actor,state.r,dt);
    travel.remoteTravel(id,actor,state,dt);
  }
  for (const [id,{state,avatar:actor}] of remotes) {
    const ride=travel.riderPose(actor,id);
    const airborne=actor.position.y>.06;
    const ground=floorAt(actor.position);
    animateAvatar(actor,{seated:state.seat!==null,speed:state.pace ?? 0,ground,ride,airborne,
      flying:state.jetpack && airborne,rising:false},dt,time);
    if (ride) travel.riderPose(actor,id);
  }
  travel.updateEffects(dt);
}

const ray=new T.Raycaster();
function updateCamera(dt) {
  if (travel.riding && !dragging && Math.abs(travel.speed)>.5) {
    const delta=T.MathUtils.euclideanModulo(me.rotation.y+Math.PI-yaw+Math.PI,2*Math.PI)-Math.PI;
    yaw+=delta*(1-Math.exp(-dt*3.5));
  }
  const zoom=travel.riding ? distance+Math.min(2,Math.abs(travel.speed)*.1) : distance;
  const target=me.position.clone().add(new T.Vector3(0,travel.riding ? 1.25 : seatId===null ? 1.32 : 1.2,0));
  const desired=target.clone().add(new T.Vector3(Math.sin(yaw)*zoom*Math.cos(pitch),Math.sin(pitch)*zoom,Math.cos(yaw)*zoom));
  if (immersive) {
    const fitted=Math.max((9.6*screen.scale.x)/(2*Math.tan(camera.fov*Math.PI/360)*camera.aspect*.84),
      (5.4*screen.scale.y)/(2*Math.tan(camera.fov*Math.PI/360)*.76));
    desired.set(destinations.cinema.x,2.7,destinations.cinema.z-5.18+fitted);
    target.set(destinations.cinema.x,2.7,destinations.cinema.z-5.18);
  }
  const direction=desired.clone().sub(target);
  ray.far=direction.length();
  ray.set(target,direction.normalize());
  const hits=ray.intersectObjects(cameraObjects,false);
  if (hits.length) desired.copy(target).addScaledVector(direction,Math.max(.35,hits[0].distance-.3));
  if (snapCamera) {
    camera.position.copy(desired);
    snapCamera=false;
  } else camera.position.lerp(desired,1-Math.exp(-dt*9));
  camera.lookAt(target);
}

let speakingNpc = null;
const speakerPoint = new T.Vector3();
const npcCaption = $('#npcCaption');

export function setNpcSpeech(speaker,level,greeting=false) {
  const actor = npcActors.get(speaker);
  speakingNpc = actor ? {speaker,actor,level,openness:0} : null;
  npcCaption.classList.remove('anchored');
  if (greeting && (speaker==='cafe' || speaker==='restaurant')) {
    actor.userData.waveUntil = performance.now()+1150;
  }
}

function updateNpcSpeech(time) {
  if (!speakingNpc) return;
  const {actor,level} = speakingNpc;
  const {head,mouth,smile} = actor.userData;
  const amount = speakingNpc.openness = level();
  mouth.visible = amount>.05;
  smile.visible = !mouth.visible;
  mouth.scale.set(.046-.012*amount,.006+.032*amount,.016);
  head.rotation.x = Math.sin(time*.007)*.04 + amount*.05;
  actor.getWorldPosition(speakerPoint);
  const bearing = Math.atan2(me.position.x-speakerPoint.x,me.position.z-speakerPoint.z)-actor.rotation.y;
  head.rotation.y = T.MathUtils.clamp(Math.atan2(Math.sin(bearing),Math.cos(bearing)),-.45,.45);
  updateAvatarPreset(actor);
  // Keep subtitles readable even if the player turns away from the character.
  speakerPoint.y += 2.38;
  speakerPoint.project(camera);
  const x=(speakerPoint.x*.5+.5)*innerWidth, y=(.5-speakerPoint.y*.5)*innerHeight;
  const margin=document.body.classList.contains('focus-world')?110:180;
  const visible = speakerPoint.z<1 && speakerPoint.z>-1 && x>186 && x<innerWidth-186 &&
    y>margin && y<innerHeight-115;
  npcCaption.classList.toggle('anchored',visible);
  if (visible) {
    npcCaption.style.setProperty('--npc-x',Math.round(x)+'px');
    npcCaption.style.setProperty('--npc-y',Math.round(y)+'px');
  }
}

function updateSpeech(time) {
  updateNpcSpeech(time);
  for (const [id,actor] of [['speech',me],...[...remotes].map(([id,person])=>['friend-speech-'+id,person.avatar])]) {
    const bubble=$('#'+id);
    if (!bubble) continue;
    if (Number(bubble.dataset.until)<time || Math.hypot(actor.position.x-me.position.x,actor.position.z-me.position.z)>34) {
      bubble.style.display='none';
      continue;
    }
    const point=actor.position.clone().add(new T.Vector3(0,2.6,0)).project(camera);
    bubble.style.display=point.z<1?'block':'none';
    bubble.style.left=(point.x*.5+.5)*innerWidth+'px';
    bubble.style.top=(-point.y*.5+.5)*innerHeight+'px';
    bubble.style.transform='translate(-50%,-100%)';
  }
}

new ResizeObserver(()=>{
  const w=$('#world').clientWidth,h=$('#world').clientHeight;
  renderer.setSize(w,h);
  camera.aspect=w/h;
  camera.updateProjectionMatrix();
  composer.setSize(w,h);
}).observe($('#world'));

const drawPreview=createPreview(renderer,indoorReflections,avatar,customize);
function frame(time) {
  requestAnimationFrame(frame);
  const dt=Math.min((time-last)/1000,.04)||.016;
  last=time;
  const seconds=time/1000;
  sky.cloudOffset.value=time*.000019;
  updatePlayer(dt,seconds);
  updateAtmosphereLocation(me.position.x,me.position.z);
  frontiers.update(seconds,me.position.x,me.position.z);
  for (const room of diningServices) room.update(dt,seconds);
  const park=destinations.park;
  if (Math.hypot(me.position.x-park.x,me.position.z-park.z)<45) {
    const beat=document.body.classList.contains('park-player-open') ? seconds*1.7 : parkSongAt().beat;
    playBand(beat,dt,seconds);
  }
  const venue=currentVenue();
  const cinema=venue==='cinema';
  const movie=cinema && screen.material.map?.isVideoTexture===true;
  if (movie!==movieRendering) {
    movieRendering=movie;
    lastMovieDraw=0;
    applyGraphics();
  }
  if (immersive && !cinema) watch(false);
  document.body.classList.toggle('in-cinema',cinema);
  document.body.classList.toggle('cinema-expanded',immersive);
  const cinemaMax=$('#cinemaMax');
  if (cinemaMax) {
    cinemaMax.textContent=immersive?'↙ Back to seats':'⤢ Expand screen';
    cinemaMax.setAttribute('aria-pressed',String(immersive));
  }
  const motionFov=55+Math.max(0,Math.min(7,(pace-3.4)*(travel.driving?.42:1.4)));
  const nextFov=immersive?Math.max(55,2*Math.atan((9.6*screen.scale.x)/(2*8.5*.84*camera.aspect))*180/Math.PI):motionFov;
  if (Math.abs(camera.fov-nextFov)>.025) {
    camera.fov=immersive ? nextFov : T.MathUtils.lerp(camera.fov,nextFov,1-Math.exp(-dt*5));
    camera.updateProjectionMatrix();
  }
  hemisphere.intensity=cinema?.25:worldMood.ambient;
  fireflies.material.opacity=.65+Math.sin(seconds*1.8)*.25;
  updateCamera(dt);
  updateSpeech(time);
  if (screenLight) screenLight.intensity=screen.material.map?.isVideoTexture && !$('#media').paused?5:0;
  if (time-netTime>100) {
    emit('world-send',{type:'move',...getState()});
    netTime=time;
    minimap();
    $('#location').textContent=destinations[venue]?.name || frontiers.areaAt(me.position.x,me.position.z) || 'Somewhere Village';
    $('#sit').textContent=seatId!==null?'E · Stand':'E · Take a seat';
    const action=seatId===null && travel.action();
    travelAction.hidden=!action;
    $('#sit').hidden=!!action || !!activeRealm;
    if (action) travelAction.textContent='E · '+action.label;
    descendControl.hidden=!travel.jetpack || travel.riding;
    const flightLabel=travel.driving ? 'Brake' : travel.jetpack ? 'Rise' : '↑ Jump';
    flightControl.hidden=travel.passenger;
    if (flightControl.textContent!==flightLabel) flightControl.textContent=flightLabel;
    let hint='Walk to a venue or mark a place on the map.';
    if (goal && goal!==venue) {
      const target=waypoints[goal];
      hint=target.name+' · '+Math.round(Math.hypot(target.x-me.position.x,target.z+(target.offset ?? 5.6)-me.position.z))+' m';
    } else if (venue) {
      hint=venue==='park'?'F · Park music':venue==='games'?'F · Play three in a row':'E · Sit / stand · F · Venue menu';
        if (npcActors.has(venue)) hint+=' · T · Talk';
    }
    if (activeRealm) {
      const gate=realmReturnGate();
      if (gate) hint='Village gate · '+Math.round(Math.hypot(gate.x-me.position.x,gate.z-me.position.z))+' m';
    }
    if (travel.driving) hint=Math.round(Math.abs(travel.speed)*3.6)+' km/h · WASD to drive · Space to brake · E · '+(action?.label || 'Exit car');
    else if (travel.passenger) hint='Passenger · E to get out when stopped';
    else if (action) hint='E · '+action.label;
    else if (travel.jetpack && !venue) hint='Space · Rise | Shift · Descend | WASD · Fly';
    $('#interaction').textContent=hint;
    document.body.classList.toggle('driving-world',travel.riding);
  }
  const waitingForMovie=cinema && !keys.size && $('#media').paused &&
    document.body.classList.contains('movie-transfer-active');
  if (movieRendering || waitingForMovie) {
    // Let a paused cinema spend more time transferring the movie while room updates continue.
    const interval=1000/(waitingForMovie?12:30);
    if (time-lastMovieDraw<interval-1) return;
    lastMovieDraw=time;
  }
  drawPreview(me.userData.appearance);
  if (!movieRendering && !waitingForMovie && graphicsPreset==='high') composer.render();
  else renderer.render(scene,camera);
}
camera.position.set(-16,3.5,13);
requestAnimationFrame(frame);
window.somewhereDiagnostics=()=>({
  cast:Object.fromEntries([...npcActors].map(([name,{userData:s}])=>[name,s.model?.preset||'classic'])),
  npc:speakingNpc && {speaker:speakingNpc.speaker,mouth:speakingNpc.openness},
  player:{...getState(),meal:me.userData.meal?.style || null}, friend:remote,
  peers:[...remotes].map(([id,person])=>({id,...person.state,meal:person.avatar.userData.meal?.style || null})),
  cinemaExpanded:immersive, goal, cafe:diningRooms.cafe.getState(),restaurant:diningRooms.restaurant.getState(),
  board:boardPieces.map(({cross,ring})=>cross.visible?'X':ring.visible?'O':null),seatCount:seats.length, venue:currentVenue(),
  realm:activeRealm, travel:{cars:travel.parked(),jetpack:frontiers.jetpack,portals:frontiers.portals.map(({name,x,z,target,vehicleTarget,return:back})=>({name,x,z,target,vehicleTarget,return:back}))},
  seats:seats.map(seat=>({...seat})), blocked:blocked(me.position.x,me.position.z),
  screenVideo:screen.material.map?.isVideoTexture===true, movieRendering, drawCalls:renderer.info.render.calls
});

export function resetSession() {
  disconnect();
  travel.reset();
  for (const room of diningServices) room.reset();
  seatId=null;
  resetMotion();
  me.visible=true;
  me.position.copy(spawn);
  me.rotation.y=Math.PI;
  if (immersive) watch(false);
  reset();
}

export function setVehicleEffectsVolume(value) {travel.setEffectsVolume(value);}
export function unlockVehicleEffects() {travel.unlockEffects();}
window.addEventListener('room-disconnected',()=>travel.reset());

export function movementAudio() {
  const {x,z}=me.position;
  const venue=currentVenue();
  const area=frontiers.areaAt(x,z);
  const paved=(Math.abs(z)<55 && [-30,0,30].some(center=>Math.abs(x-center)<4.5)) ||
    (Math.abs(x)<37 && [-24,3,30].some(center=>Math.abs(z-center)<4.5));
  const indoors=venue && venue!=='park';
  const surface=activeRealm==='Hell'?'volcanic':activeRealm==='Heaven'?'stone':
    area==='Sea Beach'?(onBoardwalk(x,z)?'wood':'sand'):indoors?'wood':paved?'asphalt':'grass';
  const landed=landedForAudio;
  landedForAudio=false;
  return {outdoors:!indoors,realm:activeRealm,surface,landed,walking:!travel.riding && seatId===null && jumpHeight<=0 && pace>.32,running:pace>4.1};
}

export function mediaVenue() {
  const venue=currentVenue();
  return venue==='cafe'||venue==='cinema'?venue:null;
}

const cinemaPoster = screen.material;
let cinemaVideoMaterial;
let cinemaVideoSize;

class CinemaTexture extends T.Texture {
  constructor(video) {
    super(video);
    this.isVideoTexture=true;
    this.minFilter=this.magFilter=T.LinearFilter;
    this.generateMipmaps=false;
    this.colorSpace=T.SRGBColorSpace;
    this.needsUpdate=true;
    if (video.requestVideoFrameCallback && video.cancelVideoFrameCallback) {
      const nextFrame=()=>{
        this.needsUpdate=true;
        this.frameRequest=video.requestVideoFrameCallback(nextFrame);
      };
      this.frameRequest=video.requestVideoFrameCallback(nextFrame);
    }
  }

  update() {
    if (this.frameRequest===undefined && this.image.readyState>=2) this.needsUpdate=true;
  }

  dispose() {
    if (this.frameRequest!==undefined) this.image.cancelVideoFrameCallback(this.frameRequest);
    super.dispose();
  }
}

export function showCinemaVideo(video) {
  const size = video.videoWidth + 'x' + video.videoHeight;
  if (!cinemaVideoMaterial || cinemaVideoSize !== size) {
    cinemaVideoMaterial?.map.dispose();
    cinemaVideoMaterial?.dispose();
    cinemaVideoSize = size;
    const texture = new CinemaTexture(video);
    cinemaVideoMaterial = new T.MeshBasicMaterial({map:texture, toneMapped:false});
  }
  const aspect = video.videoWidth / video.videoHeight;
  const frameAspect = 9.6 / 3.5;
  screen.material = cinemaVideoMaterial;
  screen.scale.set(Math.min(1, aspect / frameAspect), .648148 * Math.min(1, frameAspect / aspect), 1);
}

export function clearVideoTexture() {
  screen.material = cinemaPoster;
  screen.scale.set(1,.65,1);
  cinemaVideoMaterial?.map.dispose();
  cinemaVideoMaterial?.dispose();
  cinemaVideoMaterial=null;
}
