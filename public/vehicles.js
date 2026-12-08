import * as Three from 'three';
import {RoundedBoxGeometry} from './vendor/RoundedBoxGeometry.js';
import {buildMotorcycle} from './motorcycle.js';

const halfPi = Math.PI / 2;
const materials = {
  rubber: new Three.MeshStandardMaterial({color:0x17191c,roughness:.93}),
  tread: new Three.MeshStandardMaterial({color:0x090b0d,roughness:.9}),
  alloy: new Three.MeshStandardMaterial({color:0xc0c9d3,metalness:.86,roughness:.24}),
  steel: new Three.MeshStandardMaterial({color:0x717986,metalness:.72,roughness:.4}),
  carbon: new Three.MeshStandardMaterial({color:0x151a1e,metalness:.43,roughness:.42}),
  glass: new Three.MeshPhysicalMaterial({
    color:0x182f3c,metalness:.35,roughness:.16,clearcoat:1,clearcoatRoughness:.08,envMapIntensity:1.4
  }),
  cabinGlass: new Three.MeshPhysicalMaterial({
    color:0x6c8e9b,metalness:.16,roughness:.15,clearcoat:1,clearcoatRoughness:.09,
    transparent:true,opacity:.37,depthWrite:false,envMapIntensity:1.2,side:Three.DoubleSide
  }),
  leather: new Three.MeshStandardMaterial({color:0x29262b,roughness:.75}),
  piping: new Three.MeshStandardMaterial({color:0x646069,roughness:.62}),
  led: new Three.MeshStandardMaterial({
    color:0xebfdff,emissive:0xa7eaff,emissiveIntensity:1.55,roughness:.18
  }),
  tail: new Three.MeshStandardMaterial({color:0xde132e,emissive:0xff1134,emissiveIntensity:.9,roughness:.24}),
  caliper: new Three.MeshStandardMaterial({color:0xda5c2c,metalness:.35,roughness:.46}),
  harness: new Three.MeshStandardMaterial({color:0x202835,roughness:.8})
};

// Stations run from the rear bumper toward the nose. Each stores the
// normalized longitudinal position, width, belt height, and hood/deck height.
const carDesigns = [
  {
    id:'aster-r',name:'Aster R',color:0xde382e,halfLength:2.16,halfWidth:1.01,radius:.34,
    axle:1.31,cabinHeight:1.21,cabinWidth:.75,cabinBack:-1.06,roofBack:-.58,roofFront:.28,cabinFront:.87,
    x:-2.04,z:-14,yaw:0,spokes:7,convertible:true,seatY:.49,
    sections:[
      [-1,.83,.50,.60],[-.89,.97,.59,.74],[-.65,1,.64,.81],[-.45,.95,.61,.76],
      [.08,.92,.57,.72],[.40,.94,.57,.73],[.58,.99,.61,.74],[.82,.95,.52,.65],[1,.77,.36,.48]
    ]
  },
  {
    id:'tide-gt',name:'Tide GT',color:0x236b9e,halfLength:2.3,halfWidth:1.02,radius:.36,
    axle:1.39,cabinHeight:1.33,cabinWidth:.72,cabinBack:-1.54,roofBack:-.97,roofFront:-.05,cabinFront:.65,
    x:2.04,z:-8,yaw:Math.PI,spokes:10,seatY:.53,
    sections:[
      [-1,.83,.53,.65],[-.91,.94,.60,.73],[-.63,1,.64,.82],[-.27,.95,.59,.76],
      [.28,.94,.59,.73],[.61,1,.63,.77],[.87,.91,.57,.72],[1,.79,.49,.63]
    ]
  },
  {
    id:'summit-e',name:'Summit E',color:0x979c85,halfLength:2.23,halfWidth:1.03,radius:.38,
    axle:1.36,cabinHeight:1.49,cabinWidth:.77,cabinBack:-1.75,roofBack:-1.17,roofFront:.26,cabinFront:.89,
    x:2.04,z:12,yaw:Math.PI,spokes:5,suv:true,seatY:.67,
    sections:[
      [-1,.87,.59,.82],[-.88,.95,.67,.91],[-.57,1,.68,.91],[-.25,.97,.65,.86],
      [.25,.95,.65,.84],[.61,1,.69,.88],[.86,.97,.61,.81],[1,.83,.51,.68]
    ]
  }
];

for (const design of carDesigns) {
  design.paint = new Three.MeshPhysicalMaterial({
    color:design.color,metalness:.57,roughness:.27,clearcoat:1,clearcoatRoughness:.1,envMapIntensity:1.15
  });
}

function addMesh(parent,geometry,material,x=0,y=0,z=0,shadow=false) {
  const object = new Three.Mesh(geometry,material);
  object.position.set(x,y,z);
  object.castShadow = shadow;
  object.receiveShadow = shadow;
  parent.add(object);
  return object;
}

function panel(parent,material,x,y,z,width,height,depth,radius=.02,shadow=false) {
  const geometry = new RoundedBoxGeometry(width,height,depth,2,radius);
  return addMesh(parent,geometry,material,x,y,z,shadow);
}

function cylinder(parent,material,x,y,z,radius,depth,sides=24) {
  return addMesh(parent,new Three.CylinderGeometry(radius,radius,depth,sides),material,x,y,z);
}

function loft(rings,materialsAt,capEnds=true) {
  const points = rings.flat(2);
  const width = rings[0].length;
  const geometry = new Three.BufferGeometry();
  geometry.setAttribute('position',new Three.Float32BufferAttribute(points,3));
  const byMaterial = [[],[]];
  function triangle(a,b,c,materialIndex) {
    byMaterial[materialIndex].push(a,b,c);
  }
  for (let slice=0; slice<rings.length-1; slice++) {
    for (let edge=0; edge<width; edge++) {
      const a = slice*width+edge;
      const b = slice*width+((edge+1)%width);
      const material = materialsAt(slice,edge);
      triangle(a,a+width,b,material);
      triangle(b,a+width,b+width,material);
    }
  }
  if (capEnds) {
    const end = (rings.length-1)*width;
    for (let edge=1; edge<width-1; edge++) {
      triangle(0,edge,edge+1,0);
      triangle(end,end+edge+1,end+edge,0);
    }
  }
  geometry.addGroup(0,byMaterial[0].length,0);
  if (byMaterial[1].length) geometry.addGroup(byMaterial[0].length,byMaterial[1].length,1);
  geometry.setIndex(byMaterial.flat());
  geometry.computeVertexNormals();
  return geometry;
}

function sampleStations(design,z) {
  const position = z/design.halfLength;
  const stations = design.sections;
  const second = stations.findIndex(station=>station[0]>=position-1e-8);
  if (second<=0) return stations[second<0 ? stations.length-1 : 0].slice(1);
  const before = stations[second-1], after = stations[second];
  const t = Three.MathUtils.smoothstep(position,before[0],after[0]);
  return before.slice(1).map((value,index)=>Three.MathUtils.lerp(value,after[index+1],t));
}

function wheelOpening(design,z) {
  const fromAxle = Math.abs(Math.abs(z)-design.axle);
  const radius = design.radius+.055;
  if (fromAxle>=radius) return design.suv ? .24 : .18;
  return design.radius*.55+Math.sqrt(Math.max(0,radius**2-fromAxle**2));
}

function bodyGeometry(design) {
  const rings = [];
  for (let i=0; i<=56; i++) {
    const z = (i/28-1)*design.halfLength;
    const [size,belt,top] = sampleStations(design,z);
    const w = size*design.halfWidth;
    const opening = Math.min(belt-.024,wheelOpening(design,z));
    // Drop the inner deck through the cabin while retaining both structural sills.
    const cockpit = Three.MathUtils.smoothstep(z,design.cabinBack-.06,design.cabinBack+.15) *
      (1-Three.MathUtils.smoothstep(z,design.cabinFront-.24,design.cabinFront+.02));
    const inner = Three.MathUtils.lerp(top,.27,cockpit);
    rings.push([
      [-w*.88,opening,z],[-w,Math.min(top-.014,Math.max(belt-.11,opening+.02)),z],
      [-w*.99,belt,z],[-w*.8,Three.MathUtils.lerp(belt,top,.74),z],
      [-w*.67,top-.012,z],[-w*.605,inner,z],[0,inner,z],
      [w*.605,inner,z],[w*.67,top-.012,z],
      [w*.8,Three.MathUtils.lerp(belt,top,.74),z],[w*.99,belt,z],
      [w,Math.min(top-.014,Math.max(belt-.11,opening+.02)),z],[w*.88,opening,z]
    ]);
  }
  // The closing faces form the underbody.
  const geometry = loft(rings,()=>0);
  geometry.clearGroups();
  return geometry;
}

function cabinGeometry(design) {
  const peak = design.cabinHeight;
  const w = design.cabinWidth;
  const shape = [
    [design.cabinBack,w*.92,sampleStations(design,design.cabinBack)[2]-.012,.015],
    [(design.cabinBack+design.roofBack)/2,w*.96,peak-.21,.13],
    [design.roofBack,w*.88,peak-.07,.23],
    [(design.roofBack+design.roofFront)/2,w*.84,peak,.29],
    [design.roofFront,w*.81,peak-.05,.24],
    [(design.roofFront+design.cabinFront)/2,w*.89,peak-.22,.135],
    [design.cabinFront,w*.91,sampleStations(design,design.cabinFront)[2]-.009,.015]
  ];
  const rings = shape.map(([z,halfWidth,top,sideHeight])=>{
    const base = Math.min(top-.02,sampleStations(design,z)[2]-.02);
    return [
      [-halfWidth,base,z],[-halfWidth*.84,top-sideHeight*.34,z],
      [-halfWidth*.61,top-.023,z],[0,top,z],[halfWidth*.61,top-.023,z],
      [halfWidth*.84,top-sideHeight*.34,z],[halfWidth,base,z]
    ];
  });
  // Side glazing on all stations, tinted windshield and rear screen surrounding the painted roof.
  return loft(rings,(slice,edge)=>edge===0 || edge===5 || slice<2 || slice>3 ? 1 : 0,false);
}

function trimSpline(group,material,points,radius,segments=12) {
  const curve = new Three.CatmullRomCurve3(points.map(point=>new Three.Vector3(...point)));
  return addMesh(group,new Three.TubeGeometry(curve,segments,radius,6,false),material);
}

function roadsterScreen(group,design) {
  const upper = [[-.62,1.12,.32],[-.40,1.185,.27],[0,1.205,.26],[.40,1.185,.27],[.62,1.12,.32]];
  const lower = [[-.74,.707,.76],[-.48,.743,.8],[0,.755,.84],[.48,.743,.8],[.74,.707,.76]];
  const glass = new Three.BufferGeometry();
  const vertices = [], indices = [];
  for (let index=0;index<upper.length;index++) {
    vertices.push(...upper[index],...lower[index]);
    if (!index) continue;
    const a = 2*(index-1), b = a+1, c = a+2, d = a+3;
    indices.push(a,b,c,b,d,c);
  }
  glass.setAttribute('position',new Three.Float32BufferAttribute(vertices,3));
  glass.setIndex(indices);
  glass.computeVertexNormals();
  addMesh(group,glass,materials.cabinGlass);
  trimSpline(group,materials.carbon,upper,.026);
  trimSpline(group,materials.carbon,lower,.027);
  for (const side of [0,4]) {
    const top=upper[side], foot=lower[side];
    trimSpline(group,design.paint,[top,[top[0]*1.14,(top[1]+foot[1])/2,(top[2]+foot[2])/2],foot],.044);
  }
  const mirror=panel(group,materials.carbon,0,1.105,.23,.205,.075,.033,.014);
  mirror.rotation.y=.075;
  panel(group,materials.steel,0,1.105,.206,.168,.051,.008,.007).rotation.y=.075;
  for (const side of [-1,1]) {
    trimSpline(group,materials.carbon,[[side*.12,.761,.788],[side*.30,.755,.80],[side*.54,.742,.774]],.012,7);
  }
}

function roadsterDetails(group,design) {
  for (const side of [-1,1]) {
    const points = [[-.82,.65],[-.79,.54],[-.70,.32],[-.46,.285],[-.02,.29],
      [.37,.307],[.58,.356],[.63,.52],[.63,.635]].map(([z,y])=>{
      const [relativeWidth,belt] = sampleStations(design,z);
      const outer = design.halfWidth*relativeWidth;
      const factor = y>belt ? .94 : Three.MathUtils.lerp(.88,.999,Three.MathUtils.smoothstep(y,.18,belt-.11));
      return [side*(outer*factor+.005),y,z];
    });
    trimSpline(group,materials.carbon,points,.006,22);
    panel(group,materials.carbon,side*.53,.797,-1.35,.27,.018,.22,.013);
    for (const z of [-1.405,-1.35,-1.295]) {
      panel(group,design.paint,side*.53,.81,z,.271,.02,.016,.006);
    }
  }
  const plate = panel(group,materials.carbon,0,.423,-2.169,.29,.124,.027,.018);
  plate.rotation.x=.11;
  panel(group,materials.steel,0,.423,-2.187,.25,.088,.014,.009).rotation.x=.11;
  panel(group,materials.carbon,0,.423,-2.197,.172,.022,.01,.004);
}

function cockpit(group,design,seats) {
  const front = design.cabinFront;
  const dashY = design.suv ? .92 : .79;
  panel(group,materials.leather,0,.34,-.03,1.24,.12,1.6,.044);
  panel(group,materials.leather,0,dashY,front-.12,1.38,.19,.32,.072,true);
  panel(group,materials.piping,0,dashY-.042,front-.295,1.18,.027,.014,.006);
  panel(group,materials.carbon,0,.48,-.015,.17,.23,1.37,.057);
  panel(group,materials.piping,0,.603,.215,.123,.02,.30,.017);
  cylinder(group,materials.steel,0,.644,.26,.023,.09,12).rotation.z=-.18;
  panel(group,materials.leather,.011,.697,.26,.07,.047,.059,.022);
  for (const seat of seats) {
    const {x,y,z} = seat;
    panel(group,materials.leather,x,y-.045,z+.055,.453,.15,.50,.056,true);
    panel(group,materials.piping,x,y+.033,z+.085,.277,.012,.359,.006);
    for (const side of [-1,1]) {
      panel(group,materials.leather,x+side*.193,y+.021,z+.027,.10,.111,.43,.041);
    }
    const back = panel(group,materials.leather,x,y+.267,z-.23,.424,.48,.146,.062,true);
    back.rotation.x=-.17;
    panel(group,materials.piping,x,y+.295,z-.146,.296,.328,.033,.014).rotation.x=-.17;
    panel(group,materials.leather,x,y+.553,z-.29,.223,.156,.124,.044).rotation.x=-.17;
    if (design.convertible) {
      trimSpline(group,materials.alloy,[
        [x-.23,.75,z-.40],[x-.20,1.132,z-.44],[x-.11,1.21,z-.464],
        [x+.11,1.21,z-.464],[x+.20,1.132,z-.44],[x+.23,.75,z-.40]
      ],.036,15);
      panel(group,materials.carbon,x,.73,z-.455,.49,.076,.15,.034);
    }
  }
  const wheel = new Three.Group();
  wheel.position.set(seats[0].x,dashY+.017,front-.385);
  wheel.rotation.x=-.27;
  group.add(wheel);
  addMesh(wheel,new Three.TorusGeometry(.171,.022,10,27),materials.leather);
  panel(wheel,materials.carbon,0,0,0,.14,.117,.042,.021);
  for (const side of [-1,1]) {
    const spoke=panel(wheel,materials.alloy,side*.093,-.031,.003,.11,.038,.024,.009);
    spoke.rotation.z=-side*.27;
  }
  panel(wheel,materials.steel,0,-.092,.005,.044,.116,.014,.007);
  for (const shift of [-.087,.015,.117]) {
    const dial=cylinder(group,materials.alloy,seats[0].x+shift,dashY+.08,front-.268,.043,.012,16);
    dial.rotation.x=halfPi;
    const face=cylinder(group,materials.carbon,dial.position.x,dial.position.y,dial.position.z-.009,.036,.012,16);
    face.rotation.x=halfPi;
    panel(group,materials.tail,face.position.x,face.position.y-.006,face.position.z-.009,.008,.027,.005,.002).rotation.z=.47;
  }
}

function wheel(parent,design,side,front) {
  const hub = new Three.Group();
  hub.position.set(side*design.halfWidth*.88,design.radius,front ? design.axle : -design.axle);
  parent.add(hub);
  const spin = new Three.Group();
  hub.add(spin);
  const r = design.radius;
  const tireSection = [[.59,-.135],[.88,-.135],[.98,-.098],[1,-.075],[1,.075],[.98,.098],[.88,.135],[.59,.135]]
    .map(([radius,offset])=>new Three.Vector2(radius*r,offset));
  const tire = addMesh(spin,new Three.LatheGeometry(tireSection,26),materials.rubber,0,0,0,true);
  tire.rotation.z = -halfPi;
  for (const groove of [-.043,0,.043]) {
    const ring = addMesh(spin,new Three.TorusGeometry(r*.998,.004,4,26),materials.tread,groove);
    ring.rotation.y = halfPi;
  }
  const sidewall = addMesh(spin,new Three.TorusGeometry(r*.783,.009,5,24),materials.tread,side*.136);
  sidewall.rotation.y = halfPi;
  const disc = cylinder(hub,materials.steel,side*.092,0,0,r*.54,.022);
  disc.rotation.z = -halfPi;
  const caliper = panel(hub,materials.caliper,side*.113,r*.34,-r*.22,.026,.13,.075,.014);
  caliper.rotation.x = -.45;
  const rim = addMesh(spin,new Three.TorusGeometry(r*.661,.021,7,26),materials.alloy,side*.147);
  rim.rotation.y = halfPi;
  const spoke = new RoundedBoxGeometry(.022,r*.5,.038,1,.01);
  spoke.translate(side*.147,r*.36,.032);
  const spokes = new Three.InstancedMesh(spoke,materials.alloy,design.spokes);
  const matrix = new Three.Matrix4();
  for (let index=0; index<design.spokes; index++) {
    const angle = index*2*Math.PI/design.spokes;
    spokes.setMatrixAt(index,matrix.makeRotationX(angle));
  }
  spin.add(spokes);
  const center = cylinder(spin,materials.alloy,side*.15,0,0,r*.18,.033,12);
  center.rotation.z = -halfPi;
  return {hub,spin,front};
}

function designDetails(model,design) {
  const {paint,halfWidth:w,halfLength:l,suv} = design;
  const front = design.sections.at(-1);
  const back = design.sections[0];
  const bumperY = suv ? .355 : .31;
  panel(model,materials.carbon,0,bumperY,l-.1,w*1.45,.24,.25,.055);
  panel(model,materials.carbon,0,bumperY,-l+.08,w*1.58,.23,.245,.055);
  panel(model,materials.carbon,0,bumperY-.13,l-.09,w*1.59,.05,.32,.022);
  for (const y of [bumperY-.025,bumperY+.025]) {
    panel(model,materials.steel,0,y,l+.029,w*.63,.013,.014,.004);
  }
  for (const side of [-1,1]) {
    const lightX = side*w*.592;
    const headlight = panel(model,materials.carbon,lightX,front[2]+.04,l-.026,.38,.128,.16,.052);
    headlight.rotation.y = side*.19;
    const beam = panel(model,materials.led,lightX,front[2]+.063,l+.044,.31,.05,.033,.016);
    beam.rotation.y = side*.18;
    beam.rotation.z = side*.09;
    const marker = panel(model,materials.led,side*w*.7,front[2]+.025,l+.001,.076,.037,.049,.014);
    marker.rotation.y = side*.53;
    panel(model,materials.carbon,side*w*.60,back[2]+.025,-l+.02,.37,.11,.10,.03);
    const lamp = panel(model,materials.tail,side*w*.60,back[2]+.03,-l-.038,.325,.045,.035,.013);
    lamp.rotation.z = side*-.08;

    panel(model,materials.carbon,side*w*.928,.24,0,.114,.116,design.axle*1.36,.034);
    const vent = panel(model,materials.carbon,side*w*.935,.51,-.74,.049,suv ? .10 : .142,.45,.02);
    vent.rotation.y = side*.14;
    const handle = panel(model,materials.alloy,side*w*.932,.654,-.21,.019,.023,.147,.008);
    handle.rotation.y = side*.055;
    const mirrorArm = panel(model,materials.carbon,side*w*.83,.86,design.cabinFront-.26,.24,.039,.058,.012);
    mirrorArm.rotation.z = side*.15;
    const mirror = panel(model,paint,side*w*.955,.893,design.cabinFront-.24,.23,.119,.138,.045);
    mirror.rotation.y = side*.07;
    panel(model,materials.glass,mirror.position.x,.9,mirror.position.z-.066,.155,.072,.012,.008);
    if (!suv) {
      const exhaust = cylinder(model,materials.alloy,side*w*.59,bumperY-.05,-l-.032,.066,.096,14);
      exhaust.rotation.x = halfPi;
      const bore = cylinder(model,materials.carbon,side*w*.59,bumperY-.05,-l-.083,.046,.008,14);
      bore.rotation.x = halfPi;
    }
  }
  panel(model,suv ? materials.tail : materials.alloy,0,back[2]+.025,-l-.025,w*.87,.023,.018,.006);
  if (suv) {
    for (const side of [-1,1]) {
      panel(model,materials.steel,side*.43,design.cabinHeight+.005,-.48,.05,.065,1.30,.016);
    }
  }
}

export function buildCar(id) {
  if (id==='bullet') return buildMotorcycle();
  const design = carDesigns.find(car=>car.id===id);
  if (!design) return null;
  const {name,x,z,yaw} = design;
  const model = new Three.Group();
  model.name = name;
  model.position.set(x,0,z);
  model.rotation.y = yaw;
  addMesh(model,bodyGeometry(design),design.paint,0,0,0,true);
  const seats = [-.43,.43].map(x=>({x,y:design.seatY,z:design.convertible?-.29:-.25}));
  if (design.convertible) {
    roadsterScreen(model,design);
    roadsterDetails(model,design);
  } else addMesh(model,cabinGeometry(design),[design.paint,materials.cabinGlass],0,0,0,true);
  cockpit(model,design,seats);
  designDetails(model,design);
  const wheels = [];
  for (const side of [-1,1]) {
    wheels.push(wheel(model,design,side,true),wheel(model,design,side,false));
  }
  const exhaust = design.suv ? [] : [-1,1].map(side=>({
    x:side*design.halfWidth*.59,y:.26,z:-design.halfLength-.09
  }));
  return {id,name,model,wheels,x,z,yaw,radius:design.radius,kind:'car',seats,exhaust};
}

export function buildCars({scene}) {
  return [...carDesigns.map(design=>design.id),'bullet'].map(id=>{
    const car = buildCar(id);
    scene.add(car.model);
    return car;
  });
}

export function buildJetpack() {
  const pack = new Three.Group();
  const warning = new Three.MeshPhysicalMaterial({color:0xf0aa52,metalness:.62,roughness:.32,clearcoat:.7});
  const plume = new Three.MeshBasicMaterial({
    color:0x7ee9ff,transparent:true,opacity:.77,blending:Three.AdditiveBlending,depthWrite:false,toneMapped:false
  });
  const plumeCore = new Three.MeshBasicMaterial({color:0xcaf6ff,toneMapped:false});
  panel(pack,materials.harness,0,0,.05,.35,.47,.14,.055,true);
  panel(pack,materials.steel,0,.007,-.045,.24,.36,.11,.035);
  panel(pack,warning,0,.11,-.115,.15,.15,.047,.022);
  panel(pack,materials.led,0,.12,-.142,.063,.03,.01,.007);
  panel(pack,materials.carbon,0,-.086,-.112,.14,.095,.04,.016);
  const plumes = [];
  for (const side of [-1,1]) {
    const nozzleX = side*.208;
    const engine = new Three.Group();
    engine.position.set(nozzleX,-.012,-.034);
    engine.rotation.z = side*.09;
    pack.add(engine);
    const profile = [[0,.236],[.06,.234],[.093,.19],[.103,.135],[.103,-.095],
      [.109,-.127],[.091,-.179],[.083,-.21],[.061,-.21],[.055,-.162],[0,-.162]];
    addMesh(engine,new Three.LatheGeometry(profile.map(([x,y])=>new Three.Vector2(x,y)),20),
      materials.alloy,0,0,0,true);
    cylinder(engine,warning,0,.138,0,.106,.052);
    cylinder(engine,materials.carbon,0,-.111,0,.109,.031);
    cylinder(engine,materials.alloy,0,-.151,0,.102,.025);
    cylinder(engine,materials.led,0,-.187,0,.048,.01);
    for (const h of [-.006,.032,.07]) {
      panel(engine,materials.carbon,0,h,-.103,.115,.013,.012,.004);
    }
    const exhaust = new Three.Group();
    exhaust.position.y = -.20;
    exhaust.visible = false;
    engine.add(exhaust);
    const trail = addMesh(exhaust,new Three.ConeGeometry(.081,.38,14),plume,0,-.19,0);
    trail.rotation.z = Math.PI;
    const core = addMesh(exhaust,new Three.ConeGeometry(.043,.195,12),plumeCore,0,-.097,0);
    core.rotation.z = Math.PI;
    plumes.push(exhaust);
  }
  pack.userData.plumes = plumes;
  return pack;
}
