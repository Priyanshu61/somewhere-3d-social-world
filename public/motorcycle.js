import * as T from 'three';
import {RoundedBoxGeometry} from './vendor/RoundedBoxGeometry.js';

const halfPi = Math.PI / 2;
const radius = .352;
const frontAxle = .79;
const rearAxle = -.745;
const yAxis = new T.Vector3(0,1,0);
const materials = {
  paint: new T.MeshPhysicalMaterial({
    color:0x15181b,metalness:.62,roughness:.24,clearcoat:1,clearcoatRoughness:.10,envMapIntensity:1.2
  }),
  leather: new T.MeshStandardMaterial({color:0x282525,roughness:.81}),
  stitching: new T.MeshStandardMaterial({color:0x66594f,roughness:.8}),
  chrome: new T.MeshStandardMaterial({color:0xd6e0e4,metalness:.9,roughness:.23,envMapIntensity:1.4}),
  alloy: new T.MeshStandardMaterial({color:0xaeb7bc,metalness:.76,roughness:.37}),
  frame: new T.MeshStandardMaterial({color:0x232424,metalness:.67,roughness:.48}),
  rubber: new T.MeshStandardMaterial({color:0x17181a,roughness:.92}),
  tread: new T.MeshStandardMaterial({color:0x444447,roughness:.96}),
  gold: new T.MeshStandardMaterial({color:0xdbb672,metalness:.74,roughness:.34}),
  light: new T.MeshStandardMaterial({color:0xfff4d5,emissive:0xffdfaa,emissiveIntensity:1.4,roughness:.25}),
  tail: new T.MeshStandardMaterial({color:0xc81f23,emissive:0xdc1522,emissiveIntensity:.65,roughness:.26}),
  indicator: new T.MeshStandardMaterial({color:0xff951e,emissive:0xeb7e12,emissiveIntensity:.35,roughness:.27})
};

function mesh(parent,geometry,material,x=0,y=0,z=0,shadow=false) {
  const object = new T.Mesh(geometry,material);
  object.position.set(x,y,z);
  object.castShadow = shadow;
  object.receiveShadow = shadow;
  parent.add(object);
  return object;
}

function panel(parent,material,x,y,z,w,h,d,fillet=.02) {
  return mesh(parent,new RoundedBoxGeometry(w,h,d,2,fillet),material,x,y,z,true);
}

function cylinder(parent,material,x,y,z,r,len,axis='y',segments=20) {
  const object=mesh(parent,new T.CylinderGeometry(r,r,len,segments),material,x,y,z);
  if (axis==='x') object.rotation.z=halfPi;
  if (axis==='z') object.rotation.x=halfPi;
  return object;
}

function pipe(parent,material,points,r,segments=18) {
  const curve = new T.CatmullRomCurve3(points.map(point=>new T.Vector3(...point)));
  return mesh(parent,new T.TubeGeometry(curve,segments,r,8,false),material,0,0,0,true);
}

function bar(parent,material,start,end,width) {
  const a = new T.Vector3(...start), b = new T.Vector3(...end);
  const delta = b.clone().sub(a);
  const center=a.lerp(b,.5);
  const piece=cylinder(parent,material,...center,width,delta.length(),'y',10);
  piece.quaternion.setFromUnitVectors(yAxis,delta.normalize());
  return piece;
}

function spokeWheel(spin,front) {
  const width=front ? .10 : .127;
  const profile=[
    [.274,-width*.40],[.299,-width*.49],[.331,-width*.48],[.343,-width*.34],
    [radius,-width*.10],[radius,width*.10],[.343,width*.34],[.331,width*.48],
    [.299,width*.49],[.274,width*.40]
  ];
  mesh(spin,new T.LatheGeometry(profile.map(([r,x])=>new T.Vector2(r,x)),44),
    materials.rubber,0,0,0,true).rotation.z=halfPi;
  const rim = mesh(spin,new T.TorusGeometry(.279,.012,8,42),materials.chrome);
  rim.rotation.y=halfPi;
  for (const side of [-1,1]) {
    mesh(spin,new T.TorusGeometry(.291,.006,7,40),materials.alloy,side*width*.43).rotation.y=halfPi;
  }
  cylinder(spin,materials.alloy,0,0,0,.057,.17,'x');
  cylinder(spin,materials.frame,0,0,0,.044,.188,'x');
  const spokes = new T.InstancedMesh(new T.CylinderGeometry(.004,.004,1,5),materials.chrome,32);
  const tread = new T.InstancedMesh(new T.BoxGeometry(.018,.006,.028),materials.tread,64);
  const joint = new T.Object3D();
  const axle = new T.Vector3();
  for (let i=0;i<32;i++) {
    const side=i%2===0 ? -1 : 1;
    const outer=i*Math.PI/16;
    const inner=outer+side*.57;
    const a=new T.Vector3(side*.061,Math.cos(inner)*.046,Math.sin(inner)*.046);
    const b=new T.Vector3(side*.008,Math.cos(outer)*.278,Math.sin(outer)*.278);
    axle.copy(b).sub(a);
    const length=axle.length();
    joint.position.copy(a).lerp(b,.5);
    joint.quaternion.setFromUnitVectors(yAxis,axle.normalize());
    joint.scale.set(1,length,1);
    joint.updateMatrix();
    spokes.setMatrixAt(i,joint.matrix);
  }
  joint.scale.setScalar(1);
  for (let i=0;i<64;i++) {
    const theta=i*Math.PI/32;
    joint.position.set((i%2 ? -.016 : .016),Math.cos(theta)*(radius-.003),Math.sin(theta)*(radius-.003));
    joint.rotation.set(theta,0,i%2 ? .29 : -.29);
    joint.updateMatrix();
    tread.setMatrixAt(i,joint.matrix);
  }
  spin.add(spokes,tread);
  cylinder(spin,materials.alloy,.076,0,0,front ? .164 : .126,.013,'x');
  const drilled=new T.InstancedMesh(new T.CircleGeometry(.007,7),materials.frame,18);
  joint.rotation.set(0,halfPi,0);
  for (let i=0;i<18;i++) {
    const theta=i*Math.PI/9;
    const ring=front ? .145 : .109;
    joint.position.set(.083,Math.cos(theta)*ring,Math.sin(theta)*ring);
    joint.updateMatrix();
    drilled.setMatrixAt(i,joint.matrix);
  }
  spin.add(drilled);
}

function wheel(model,front) {
  const hub = new T.Group();
  hub.position.set(0,radius,front ? frontAxle : rearAxle);
  const spin = new T.Group();
  hub.add(spin);
  model.add(hub);
  spokeWheel(spin,front);
  return {hub,spin,front};
}

function fender(hub,front) {
  const count=25;
  const vertices=[],indices=[];
  const start=front ? -1.02 : -1.64;
  const end=front ? 1.51 : 1.12;
  for (let i=0;i<count;i++) {
    const angle=start+i*(end-start)/(count-1);
    for (let j=0;j<5;j++) {
      const cross=j/2-1;
      const r=radius+.046-.017*cross*cross;
      vertices.push(cross*(front ? .076 : .087),Math.cos(angle)*r,Math.sin(angle)*r);
      if (i && j) {
        const v=i*5+j;
        indices.push(v-6,v-1,v,v-6,v,v-5);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material=materials.paint.clone();
  material.side=T.DoubleSide;
  mesh(hub,geometry,material,0,0,0,true);
}

function fuelTank(model) {
  // A swept oval with a narrow tail, scalloped knee area, and lower flange.
  const rings=[[-.32,.028,.856,.899],[-.28,.095,.83,.963],[-.18,.147,.81,1.013],
    [-.02,.185,.813,1.056],[.16,.209,.839,1.076],[.32,.201,.861,1.064],
    [.44,.159,.882,1.032],[.51,.094,.903,1.002],[.54,.016,.925,.944]];
  const vertices=[],indices=[];
  const width=20;
  rings.forEach(([z,r,bottom,top],i)=>{
    for (let j=0;j<width;j++) {
      const angle=j*Math.PI*2/width;
      const y=(Math.cos(angle)*.5+.5);
      vertices.push(Math.sin(angle)*r*(.77+.23*y),bottom+(top-bottom)*y,z);
      if (i) {
        const a=(i-1)*width+j, b=(i-1)*width+(j+1)%width;
        const c=i*width+j, d=i*width+(j+1)%width;
        indices.push(a,c,b,b,c,d);
      }
    }
  });
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  mesh(model,geometry,materials.paint,0,0,0,true);
  cylinder(model,materials.chrome,0,1.079,.19,.046,.019);
  for (const side of [-1,1]) {
    pipe(model,materials.gold,[[-.153,.893,-.11],[-.18,.944,-.035],[-.199,.966,.18],
      [-.16,.938,.38],[-.132,.904,.391],[-.146,.873,.24],[-.172,.868,.025],[-.153,.893,-.11]]
      .map(([x,y,z])=>[x*side,y,z]),.005,24);
    const emblem=cylinder(model,materials.gold,side*.193,.925,.22,.031,.013,'x');
    emblem.rotation.y=.12*side;
  }
}

function engineAndFrame(model) {
  for (const side of [-1,1]) {
    const x=side*.104;
    pipe(model,materials.frame,[[x,.88,.53],[x,.59,.38],[x,.314,.21],[x,.255,-.23],
      [x,.32,-.49],[x,.733,-.49],[x,.865,-.03],[x,.88,.53]],.024,23);
    bar(model,materials.frame,[x,.78,-.27],[side*.137,.377,-.746],.024);
    bar(model,materials.frame,[side*.143,.365,-.74],[x,.43,-.15],.026);
    bar(model,materials.chrome,[side*.142,.378,-.69],[side*.138,.755,-.48],.029);
    const coil=[];
    for (let i=0;i<=48;i++) {
      const t=i/48, angle=t*Math.PI*14;
      coil.push([side*.145+Math.cos(angle)*.04,.465+t*.238,-.643+t*.123+Math.sin(angle)*.04]);
    }
    pipe(model,materials.alloy,coil,.008,72);
    panel(model,materials.paint,side*.139,.655,-.37,.064,.205,.225,.049).rotation.x=-.13;
    bar(model,materials.rubber,[side*.12,.385,-.04],[side*.265,.385,-.04],.025);
    bar(model,materials.rubber,[side*.12,.467,-.59],[side*.25,.467,-.59],.022);
  }
  panel(model,materials.alloy,0,.417,.01,.338,.251,.29,.06);
  const cover=cylinder(model,materials.chrome,.174,.407,.028,.097,.038,'x');
  cover.castShadow=true;
  cylinder(model,materials.chrome,-.174,.419,-.021,.082,.035,'x');
  panel(model,materials.frame,0,.59,.102,.212,.29,.181,.029);
  for (let i=0;i<8;i++) {
    panel(model,i%2 ? materials.alloy : materials.chrome,0,.48+i*.029,.104,.243,.012,.224,.006);
  }
  panel(model,materials.chrome,0,.723,.102,.242,.045,.184,.021);
  bar(model,materials.chrome,[.105,.705,.129],[.051,.555,.22],.012);
  pipe(model,materials.chrome,[[.117,.634,.225],[.19,.50,.37],[.221,.32,.29],[.233,.252,.04],
    [.241,.251,-.34],[.241,.273,-.7]],.028,22);
  cylinder(model,materials.chrome,.241,.275,-.81,.043,.55,'z');
  cylinder(model,materials.alloy,.241,.275,-1.095,.037,.035,'z');
  cylinder(model,materials.frame,.241,.275,-1.114,.028,.009,'z');
}

function fork(frontWheel) {
  const {hub}=frontWheel;
  const lampY=.805,lampZ=-.029;
  for (const side of [-1,1]) {
    bar(hub,materials.alloy,[side*.116,-.018,.036],[side*.116,.56,-.225],.028);
    bar(hub,materials.paint,[side*.115,.32,-.117],[side*.115,.737,-.308],.047);
    cylinder(hub,materials.chrome,side*.124,.069,.006,.064,.035,'x');
    pipe(hub,materials.chrome,[[0,.774,-.31],[side*.13,.777,-.30],
      [side*.219,.851,-.31],[side*.377,.889,-.409]],.018,12);
    bar(hub,materials.rubber,[side*.31,.878,-.388],[side*.396,.893,-.422],.026);
    pipe(hub,materials.alloy,[[side*.238,.871,-.32],[side*.273,1.022,-.333],
      [side*.356,1.075,-.367]],.008,8);
    panel(hub,materials.chrome,side*.371,1.076,-.367,.096,.061,.034,.022).rotation.y=side*.25;
    cylinder(hub,materials.frame,side*.181,.674,.011,.039,.071,'z');
    cylinder(hub,materials.indicator,side*.181,.674,.053,.032,.014,'z');
  }
  panel(hub,materials.paint,0,.739,-.244,.267,.078,.216,.03);
  cylinder(hub,materials.paint,0,lampY,lampZ-.06,.104,.151,'z');
  cylinder(hub,materials.chrome,0,lampY,lampZ+.012,.107,.035,'z');
  cylinder(hub,materials.light,0,lampY,lampZ+.033,.083,.016,'z');
  for (const offset of [-.050,-.025,0,.025,.05]) {
    const h=Math.sqrt(.076**2-offset**2)*1.87;
    panel(hub,materials.chrome,offset,lampY,lampZ+.045,.002,h,.003,.001);
  }
  cylinder(hub,materials.chrome,0,.896,-.257,.053,.033);
  cylinder(hub,materials.frame,0,.916,-.257,.044,.009);
}

function tandemSeat(model) {
  const seats = [{x:0,y:.94,z:-.275},{x:0,y:.985,z:-.668}];
  panel(model,materials.leather,0,.902,-.288,.303,.111,.438,.051).rotation.x=-.05;
  panel(model,materials.leather,0,.943,-.674,.319,.092,.427,.045).rotation.x=.09;
  for (let i=0;i<11;i++) {
    const z=-.106-i*.067;
    const y=i<6 ? .952 : .986-(z+.66)*.085;
    panel(model,materials.stitching,0,y,z,i<6?.231:.258,.002,.004,.001).castShadow=false;
  }
  for (const side of [-1,1]) {
    pipe(model,materials.chrome,[[side*.14,.79,-.56],[side*.17,.855,-.78],
      [side*.168,.905,-.96],[side*.085,.91,-.989]],.012,14);
    cylinder(model,materials.frame,side*.139,.506,-1.031,.031,.056,'z');
    cylinder(model,materials.indicator,side*.139,.506,-1.065,.025,.015,'z');
  }
  panel(model,materials.frame,0,.546,-1.050,.21,.102,.059,.023);
  panel(model,materials.tail,0,.56,-1.085,.147,.053,.021,.013);
  panel(model,materials.alloy,0,.425,-1.079,.169,.065,.018,.007).rotation.x=.12;
  return seats;
}

export function buildMotorcycle() {
  const model=new T.Group();
  model.name='Bullet';
  const x=-2.1,z=22,yaw=0;
  model.position.set(x,0,z);
  model.rotation.y=yaw;
  const front=wheel(model,true), rear=wheel(model,false);
  fender(front.hub,true);
  fender(rear.hub,false);
  engineAndFrame(model);
  fuelTank(model);
  fork(front);
  const seats=tandemSeat(model);
  return {
    id:'bullet',name:model.name,kind:'bike',model,wheels:[front,rear],x,z,yaw,radius,
    seats,exhaust:[{x:.241,y:.275,z:-1.13}]
  };
}
