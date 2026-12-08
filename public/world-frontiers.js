import * as T from 'three';

const fullTurn = Math.PI*2;
const fixedGateInfo = [
  {name:'Sea Beach', x:-4, z:53, facing:Math.PI, tint:0x59fbdf,
    target:{x:44,z:52,yaw:Math.PI*.5}, back:{x:38,z:56,facing:Math.PI*.5}},
  {name:'Hell', x:52, z:0, facing:-Math.PI*.5, tint:0xff754e,
    target:{x:52,z:-44,yaw:Math.PI}, back:{x:44,z:-40,facing:Math.PI}},
  {name:'Heaven', x:-51, z:-4, facing:Math.PI*.5, tint:0xffe7ac,
    target:{x:-48,z:-49,yaw:Math.PI}, back:{x:-43,z:-45,facing:0}}
];

function randomSequence(seed) {
  return ()=>{
    seed = seed*16807%2147483647;
    return seed/2147483647;
  };
}

function grain(color,bright,dark,seed) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  context.fillStyle = color;
  context.fillRect(0,0,128,128);
  const random = randomSequence(seed);
  for (let i=0;i<2200;i++) {
    context.globalAlpha = .1+random()*.24;
    context.fillStyle = i%2 ? bright : dark;
    context.fillRect(random()*128,random()*128,1+random()*4,1+random()*1.5);
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function localGroup(scene,x,y,z) {
  const group = new T.Group();
  group.position.set(x,y,z);
  scene.add(group);
  return group;
}

function instantMesh(parent,geometry,material,x=0,y=0,z=0) {
  const object = new T.Mesh(geometry,material);
  object.position.set(x,y,z);
  parent.add(object);
  return object;
}

function flatSurface(parent,points,material,y) {
  const shape = new T.Shape();
  for (const [index,[x,z]] of points.entries()) {
    if (index===0) shape.moveTo(x,-z);
    else shape.lineTo(x,-z);
  }
  shape.closePath();
  const geometry = new T.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI/2);
  const uv = geometry.attributes.uv;
  for (let i=0;i<uv.count;i++) uv.setXY(i,uv.getX(i)/7,uv.getY(i)/7);
  const floor = instantMesh(parent,geometry,material,0,y,0);
  floor.receiveShadow = true;
  return floor;
}

function liquidMaterial(kind) {
  const palette = {
    sea:{base:0x0079a9,light:0x4dded0,bright:0xdffbff},
    river:{base:0x173e58,light:0x4496a3,bright:0xffb66b},
    lava:{base:0x6a1108,light:0xef4407,bright:0xffb127}
  }[kind];
  return new T.ShaderMaterial({
    uniforms:T.UniformsUtils.merge([T.UniformsLib.fog,{
      clock:{value:0}, base:{value:new T.Color(palette.base)}, light:{value:new T.Color(palette.light)},
      bright:{value:new T.Color(palette.bright)}, mode:{value:['sea','river','lava'].indexOf(kind)}
    }]),
    fog:true,
    vertexShader:[
      'varying vec2 surface;',
      '#include <fog_pars_vertex>',
      'void main(){',
      'surface=(modelMatrix*vec4(position,1.0)).xz;',
      'vec4 mvPosition=modelViewMatrix*vec4(position,1.0);',
      'gl_Position=projectionMatrix*mvPosition;',
      '#include <fog_vertex>',
      '}'
    ].join('\n'),
    fragmentShader:[
      'varying vec2 surface;',
      'uniform float clock,mode;',
      'uniform vec3 base,light,bright;',
      '#include <fog_pars_fragment>',
      'void main(){',
      'vec2 p=surface;',
      'float roll=sin(p.x*.72+p.y*.37+clock*1.35)+.48*sin(p.x*.41-p.y*.62-clock*.91);',
      'float flecks=sin(p.y*5.1+p.x*2.7+roll*1.2)*sin(p.x*2.8+p.y*.43-clock*.42);',
      'float ripple=smoothstep(.55,1.28,roll+.31*flecks);',
      'vec3 color=mix(base,light,.33+.48*ripple);',
      'if(mode<.5){',
      'float shore=59.0+sin(p.y*.16)*1.5;',
      'float d=p.x-shore;',
      'float crest=sin(d*1.21-clock*.9+roll*.32+sin(p.y*.7)*.24);',
      'float foam=smoothstep(.81,.99,crest)*exp(-max(0.0,d)*.21);',
      'color=mix(color,light,.33*exp(-max(d,0.0)*.19));',
      'color=mix(color,bright,foam*.63+ripple*.063);',
      '}else if(mode<1.5){',
      'float streak=exp(-abs(p.y-12.0+roll*1.6)*.45);',
      'color=mix(color,bright,streak*smoothstep(.05,.76,ripple)*.64);',
      '}else{',
      'float veins=1.0-smoothstep(.05,.30,abs(roll+.25*flecks));',
      'color=mix(color,bright,veins*.68);',
      '}',
      'gl_FragColor=vec4(color,1.0);',
      '#include <tonemapping_fragment>',
      '#include <colorspace_fragment>',
      '#include <fog_fragment>',
      '}'
    ].join('\n')
  });
}

function portalFilm(tint) {
  return new T.ShaderMaterial({
    transparent:true, depthWrite:false, side:T.DoubleSide,
    uniforms:{tint:{value:new T.Color(tint)}, clock:{value:0}},
    vertexShader:'varying vec2 tex; void main(){tex=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader:[
      'varying vec2 tex;',
      'uniform vec3 tint;',
      'uniform float clock;',
      'void main(){',
      'vec2 p=(tex-.5)*2.0;',
      'float r=length(p);',
      'if(r>1.0) discard;',
      'float a=atan(p.y,p.x);',
      'float smoke=sin(17.0*r-3.0*a+clock*1.8)*.5+.5;',
      'float warp=sin(7.0*a+4.0*r-clock*1.4)*.5+.5;',
      'float rim=smoothstep(.68,.98,r);',
      'gl_FragColor=vec4(tint*(.44+.18*warp+rim*.8)+vec3(.17*smoke),.45+.13*smoke+.37*rim);',
      '#include <tonemapping_fragment>',
      '#include <colorspace_fragment>',
      '}'
    ].join('\n')
  });
}

function makeGate(parts,gate) {
  const {scene,box,cyl,sphere,sign}=parts;
  const group = localGroup(scene,gate.x,0,gate.z);
  group.rotation.y = gate.facing;
  const metal = new T.MeshStandardMaterial({color:0x3b4846,metalness:.57,roughness:.52});
  const stone = new T.MeshStandardMaterial({color:0x576163,roughness:.92});
  const glow = new T.MeshStandardMaterial({color:gate.tint,emissive:gate.tint,emissiveIntensity:1.35,roughness:.36});
  box(4.6,.14,3.2,stone,0,.035,.14,group,.1);
  box(3.8,.13,2.6,metal,0,.12,.18,group,.09);
  const ring = instantMesh(group,new T.TorusGeometry(1.6,.19,12,60),metal,0,1.87,0);
  ring.scale.y = 1.07;
  ring.castShadow = true;
  const inset = instantMesh(group,new T.TorusGeometry(1.43,.045,8,60),glow,0,1.87,.07);
  inset.scale.y = 1.13;
  const film = portalFilm(gate.tint);
  const portal = instantMesh(group,new T.PlaneGeometry(2.88,3.21),film,0,1.87,0);
  portal.renderOrder = 2;
  for (const side of [-1,1]) {
    box(.51,1.15,.58,metal,side*1.65,.63,.13,group,.07);
    box(.24,.074,.3,glow,side*1.65,1.23,.16,group,.025);
    cyl(.075,.67,metal,side*2.4,.35,1.72,group);
    const lamp = sphere(.12,glow,side*2.4,.73,1.72,group);
    lamp.castShadow = false;
    for (let i=0;i<4;i++) {
      const marker = box(.19,.032,.16,glow,side*1.26,.046,3+i*.89,group,.018);
      marker.castShadow = false;
    }
  }
  const label = sign(gate.name,0,0,0,gate.return?'VILLAGE GATE':'FRONTIER GATE');
  group.add(label);
  label.position.set(0,4.3,.09);
  label.scale.set(.76,.72,1);
  label.material.side = T.DoubleSide;
  label.castShadow = false;
  return {film,glow};
}

function spread(parent,geometry,material,items) {
  const batch = new T.InstancedMesh(geometry,material,items.length);
  const marker = new T.Object3D();
  for (const [index,item] of items.entries()) {
    marker.position.set(item.x,item.y,item.z);
    marker.rotation.set(item.rx||0,item.ry||0,item.rz||0);
    marker.scale.set(item.sx,item.sy,item.sz);
    marker.updateMatrix();
    batch.setMatrixAt(index,marker.matrix);
    if (item.color) batch.setColorAt(index,new T.Color(item.color));
  }
  batch.instanceMatrix.needsUpdate = true;
  batch.receiveShadow = true;
  parent.add(batch);
  return batch;
}

function rockField(parent,count,seed,locate) {
  const random = randomSequence(seed);
  const rock = new T.MeshStandardMaterial({roughness:.95,flatShading:true});
  const items = Array.from({length:count},(_,index)=>{
    const site = locate(index,random);
    return {...site,ry:random()*fullTurn,rz:(random()-.5)*.22};
  });
  return spread(parent,new T.DodecahedronGeometry(1,1),rock,items);
}

function palms(parent,spots) {
  const bark = new T.MeshStandardMaterial({color:0x705746,roughness:.95,flatShading:true});
  const leaf = new T.MeshStandardMaterial({roughness:.78,side:T.DoubleSide});
  const leaves = [];
  for (const [x,z,height,bend] of spots) {
    const points = [];
    for (let i=0;i<=7;i++) {
      const ratio = i/7;
      points.push(new T.Vector3(x+bend*ratio*ratio,.03+height*ratio,z+.17*ratio));
    }
    const curve = new T.CatmullRomCurve3(points);
    const trunk = instantMesh(parent,new T.TubeGeometry(curve,9,.16,7,false),bark);
    trunk.castShadow = true;
    for (let i=0;i<9;i++) {
      const angle = i*2.4+x;
      const long = i%4===0 ? 1.55 : 1.9;
      leaves.push({
        x:x+bend+Math.sin(angle)*long*.58,y:height-.08+(i%3)*.21,z:z+.17+Math.cos(angle)*long*.58,
        sx:.33+(i%3)*.043,sy:.082,sz:long,ry:angle,rx:.15+(i%4)*.11,color:i%2?0x2d6247:0x507740
      });
    }
  }
  const geometry = new T.SphereGeometry(1,7,6);
  const crown = spread(parent,geometry,leaf,leaves);
  crown.castShadow = true;
}

const beachPalms = [[41,47,4.8,-1],[50,58,6.3,1.15],[57.8,54,5.7,-1.25],[55.5,66,6.9,1.55],[48,64,5.2,1.1],
  [56,75,7,-1.2],[42,69,5.8,.75],[57,72,4.5,.82]];
const beachShade = [[53.2,49.4,0xf5ac78],[57.3,51.6,0xf1dac3],[56.3,59.4,0x83c9c0]];
const heavenColumns = [[-52,-46],[-46,-46],[-52,-50],[-46,-50],[-52,-54],[-46,-54]];

function beach(scene,parts) {
  const {box,cyl,mesh}=parts;
  const land = localGroup(scene,0,0,0);
  const sand = new T.MeshStandardMaterial({map:grain('#cfb18b','#fbe1b9','#8c7456',422),roughness:1});
  flatSurface(land,[[36,45],[47,44],[56,43],[69,40],[80,45],[85,82],[53,87],[35,76]],sand,.04);
  const sea = liquidMaterial('sea');
  const coast = [];
  for (let z=40;z<=88;z+=2) coast.push([59+Math.sin(z*.16)*1.5,z]);
  coast.push([113,88],[114,40]);
  flatSurface(land,coast,sea,.071);
  palms(land,beachPalms);
  const slats = new T.MeshStandardMaterial({map:grain('#a3835c','#e0be89','#5a4339',112),roughness:.88});
  for (let i=0;i<28;i++) {
    const slat = box(.34,.09,2.5,slats,48+i*.37,.09,56.7,land);
    slat.castShadow = false;
  }
  for (const x of [48.2,52,55.5,58]) {
    for (const z of [55.53,57.85]) cyl(.065,.85,0x6e5645,x,.45,z,land);
  }
  for (const z of [55.53,57.85]) box(10,.07,.07,0xc09b73,53.3,.77,z,land);
  for (const [x,z,color] of beachShade) {
    cyl(.033,2.5,0x837264,x,1.29,z,land);
    const fabric = new T.MeshStandardMaterial({color,side:T.DoubleSide,roughness:1});
    mesh(new T.ConeGeometry(1.17,.38,12,1,true),fabric,x,2.53,z,land).rotation.y=x;
    const towel = box(1,.022,.56,color,x+.72,.083,z+.62,land);
    towel.rotation.y = .38;
    towel.castShadow = false;
  }
  rockField(land,43,97,(_,random)=>{
    const x=40+random()*24,z=50+random()*26,size=.05+random()*.22;
    return {x,y:.1,z,sx:size,sy:size*.31,sz:size*.72,color:random()>.4?0xac886c:0xfad8ad};
  });
  return sea;
}

function volcanic(scene,parts) {
  const {box,cyl}=parts;
  const land = localGroup(scene,0,0,0);
  const basalt = new T.MeshStandardMaterial({map:grain('#463837','#886353','#201e28',905),roughness:.96});
  flatSurface(land,[[39,-34],[71,-30],[79,-44],[75,-73],[47,-72],[34,-58]],basalt,.062);
  const lava = liquidMaterial('lava');
  flatSurface(land,[[49,-53],[55,-51],[63,-52],[71,-44],[75,-48],[74,-68],[65,-73],[50,-68]],lava,.089);
  const glow = new T.MeshStandardMaterial({color:0xda4e27,emissive:0x9b2a06,emissiveIntensity:.95});
  rockField(land,44,663,(index,random)=>{
    const wall = index<30;
    const x=wall?(index%2?62:38)+random()*5:54+random()*15;
    const z=wall?-38-random()*30:-58-random()*9;
    const size=wall?.95+random()*2.1:.34+random()*.8;
    return {x,y:size*.65,z,sx:size*.8,sy:size*(.85+random()),sz:size,color:random()>.5?0x443b43:0x60473e};
  }).castShadow = true;
  const cliff = new T.MeshStandardMaterial({color:0x493a40,flatShading:true,roughness:1});
  for (const [x,z,h] of [[59,-65,12],[63,-66,16],[66,-70,20],[71,-67,14],[74,-65,10],[44,-67,11]]) {
    const pinnacle = instantMesh(land,new T.CylinderGeometry(.3,3.5,h,6),cliff,x,h*.40,z);
    pinnacle.rotation.z = (x%4-2)*.16;
    pinnacle.castShadow = true;
  }
  for (const side of [-1,1]) {
    for (let i=0;i<6;i++) {
      const x=52+side*(3+i*.14),z=-43-i*1.5;
      cyl(.13,.85,0x493739,x,.45,z,land);
      cyl(.135,.16,glow,x,.88,z,land);
    }
  }
  box(5.7,.19,3.8,basalt,51.7,.093,-50.9,land,.12);
  for (let i=0;i<8;i++) {
    const angular = box(1.2,.045,.17,glow,47.2-i*.31,.108,-49.2-i*1.05,land);
    angular.rotation.y = i*.7;
    angular.castShadow = false;
  }
  return lava;
}

function sanctuary(scene,parts) {
  const {box,cyl,mesh}=parts;
  const land = localGroup(scene,0,0,0);
  const marble = new T.MeshStandardMaterial({map:grain('#e8dfce','#fff5dc','#b9b4c5',74),roughness:.72});
  const trim = new T.MeshStandardMaterial({color:0xb99751,metalness:.55,roughness:.32});
  flatSurface(land,[[-68,-64],[-53,-68],[-42,-58],[-38,-47],[-44,-39],[-64,-39],[-72,-53]],marble,.062);
  for (let i=0;i<9;i++) {
    const paving = box(3.6,.05,.78,marble,-49,.09,-46-i*.92,land,.035);
    paving.castShadow = false;
  }
  for (const [x,z] of heavenColumns) {
    box(.87,.14,.87,marble,x,.12,z,land,.05);
    const shaft=mesh(new T.CylinderGeometry(.27,.39,4.15,12),marble,x,2.28,z,land);
    shaft.castShadow = true;
    cyl(.49,.15,trim,x,4.43,z,land);
    box(1,.13,.95,marble,x,4.58,z,land,.035);
  }
  const arch = instantMesh(land,new T.TorusGeometry(3,.16,10,48,Math.PI),trim,-49,4.55,-54);
  arch.castShadow = true;
  const cloudMaterial = new T.MeshStandardMaterial({color:0xf5efff,roughness:1,transparent:true,opacity:.77,depthWrite:false});
  const random = randomSequence(669);
  const cloud = Array.from({length:74},(_,i)=>{
    const angle=i*.76,spread=12+random()*25;
    return {x:-51+Math.sin(angle)*spread,y:.31+random()*1.4,z:-53+Math.cos(angle)*spread,
      sx:1.5+random()*3.4,sy:1+random()*1.5,sz:1.6+random()*2.6};
  });
  // Leave the central walkable space clear and put the cloud banks at the horizon edge.
  return spread(land,new T.SphereGeometry(1,12,8),cloudMaterial,
    cloud.filter(({x,z})=>x<-57 || z<-62));
}

const riverCenter = z=>-48+Math.sin((z-3)*.12)*2.6;
const riverWidth = 6.2;
const riverCrossings = [-4,25];
function overlooks(scene,parts) {
  const {box,cyl,sphere}=parts;
  const land = localGroup(scene,0,0,0);
  const wetStone = new T.MeshStandardMaterial({map:grain('#756858','#a39374','#4a5146',500),roughness:.9});
  const banks = [];
  const near = [], far = [];
  for (let z=-22; z<=38;z+=2) {
    const center=riverCenter(z);
    near.push([center+riverWidth*.5,z]);
    far.unshift([center-riverWidth*.5,z]);
    banks.push([center+riverWidth*.5+.85,z]);
  }
  flatSurface(land,banks.concat(near.slice().reverse()),wetStone,.052);
  const river=liquidMaterial('river');
  flatSurface(land,near.concat(far),river,.069);
  const wood = new T.MeshStandardMaterial({map:grain('#9d7860','#d1ac77','#68584c',800),roughness:.83});
  for (const z of riverCrossings) {
    const x=riverCenter(z);
    for (let i=0;i<21;i++) box(.45,.13,2.4,wood,x-4.5+i*.45,.11,z,land);
    for (const side of [-1,1]) {
      for (let i=0;i<4;i++) cyl(.053,.82,0x736351,x-4.35+i*2.97,.50,z+side*1.18,land);
      box(9.1,.069,.069,0xa48569,x,.85,z+side*1.18,land);
    }
  }
  box(8,.24,8.6,wetStone,-39.4,.09,15,land,.14);
  box(1.25,.19,1.25,0x3a544e,-37,.23,15,land,.09);
  const indicator = new T.MeshStandardMaterial({color:0x9ee8df,emissive:0x73c4d1,emissiveIntensity:1.4});
  const beacon = instantMesh(land,new T.TorusGeometry(.69,.024,8,32),indicator,-37,.345,15);
  beacon.rotation.x=-Math.PI*.5;
  const crate=localGroup(land,-37,1.05,15);
  box(.49,.65,.26,0x4b6365,0,0,0,crate,.075);
  box(.33,.31,.044,indicator,0,.04,.151,crate,.026);
  for (const side of [-1,1]) {
    const canister = new T.MeshStandardMaterial({color:0x778c94,metalness:.61,roughness:.43});
    cyl(.10,.69,canister,side*.25,-.01,-.08,crate);
    cyl(.112,.092,0x293f43,side*.25,-.38,-.08,crate);
  }
  const sun = instantMesh(land,new T.SphereGeometry(4.5,24,16),
    new T.MeshBasicMaterial({color:0xffb15f,fog:false,toneMapped:false}),-83,9,12);
  sun.visible = false;
  const reflection = new T.MeshBasicMaterial({color:0xff9b5c,transparent:true,opacity:.06,depthWrite:false});
  const glow = sphere(6.65,reflection,-83,9,12,land);
  glow.castShadow=false;
  glow.visible=false;
  const preview = instantMesh(land,new T.PlaneGeometry(3.5,1.95),
    new T.MeshBasicMaterial({color:0xffffff,side:T.DoubleSide}),-40.45,1.83,17.95);
  preview.rotation.y=Math.PI*.5;
  preview.visible = false;
  new T.TextureLoader().load('./assets/river-overlook.webp',texture=>{
    texture.colorSpace=T.SRGBColorSpace;
    preview.material.map=texture;
    preview.material.needsUpdate=true;
    preview.visible=true;
  },undefined,()=>{});
  for (const z of [16.5,19.4]) cyl(.055,2.15,0x6e6e63,-40.51,1.2,z,land);
  const label=parts.sign('Sunset River',-40.4,3.16,17.94,'JETPACK OVERLOOK');
  label.rotation.y=Math.PI*.5;
  label.scale.set(.62,.62,1);
  label.castShadow = false;
  const reeds = [];
  const random = randomSequence(240);
  for (let i=0;i<105;i++) {
    const z=-18+random()*55;
    const side=i%2?1:-1;
    const x=riverCenter(z)+side*(riverWidth*.5+.32+random()*.66);
    if (riverCrossings.some(crossing=>Math.abs(crossing-z)<2)) continue;
    reeds.push({x,y:.23,z,sx:.027,sy:.33+random()*.4,sz:.08,rz:(random()-.5)*.27,color:random()>.4?0x536237:0x738246});
  }
  spread(land,new T.ConeGeometry(1,1,4),new T.MeshStandardMaterial({roughness:1}),reeds);
  return {river,sun,glow,crate,indicator};
}

export function buildFrontiers(parts) {
  const {scene}=parts;
  const portals = [];
  const gateEffects = [];
  for (const gate of fixedGateInfo) {
    portals.push({name:gate.name,x:gate.x,z:gate.z,target:gate.target,return:false});
    const returnGate = {name:'Return to village',...gate.back,return:true,tint:gate.tint,
      target:{x:gate.x+Math.sin(gate.facing)*4,z:gate.z+Math.cos(gate.facing)*4,yaw:gate.facing}};
    portals.push(returnGate);
    gateEffects.push(makeGate(parts,gate),makeGate(parts,returnGate));
  }
  const sea = beach(scene,parts);
  const lava = volcanic(scene,parts);
  const clouds = sanctuary(scene,parts);
  const {river,sun,glow,crate,indicator}=overlooks(scene,parts);
  const blockingProps = [...beachPalms,...beachShade,...heavenColumns];

  return {
    portals,
    jetpack:{x:-37,z:15},
    areaAt(x,z) {
      if (x>35 && z>43) return 'Sea Beach';
      if (x>37 && z<-35) return 'Hell';
      if (x<-38 && z<-39) return 'Heaven';
      if (x<-34 && x>-56 && z>2 && z<23) return 'Sunset River';
      return null;
    },
    blocksWalk(x,z) {
      const riverWet=z>-22 && z<38 && Math.abs(x-riverCenter(z))<riverWidth*.5+.12;
      const hasCrossing=riverCrossings.some(crossing=>Math.abs(z-crossing)<1.02);
      const lavaWet=x>50 && z<-54;
      const seaWet=z>43 && x>59.15+Math.sin(z*.16)*1.5;
      return (riverWet && !hasCrossing) || lavaWet || seaWet ||
        blockingProps.some(([propX,propZ])=>Math.abs(x-propX)<.55 && Math.abs(z-propZ)<.55);
    },
    update(time,x,z) {
      for (const {film,glow:rim} of gateEffects) {
        film.uniforms.clock.value=time;
        rim.emissiveIntensity=1.01+.30*(.5+Math.sin(time*2.0)*.5);
      }
      sea.uniforms.clock.value=river.uniforms.clock.value=lava.uniforms.clock.value=time;
      clouds.position.x=Math.sin(time*.12)*.75;
      clouds.position.y=Math.sin(time*.23)*.12;
      crate.position.y=1.02+Math.sin(time*2.35)*.13;
      crate.rotation.y=time*.7;
      indicator.emissiveIntensity=.95+Math.sin(time*2.6)*.26;
      const atOverlook=x<-34 && x>-65 && z>-17 && z<34;
      sun.visible=glow.visible=atOverlook;
    }
  };
}
