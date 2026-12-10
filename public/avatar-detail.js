import * as T from 'three';

const stitching = new T.MeshStandardMaterial({color:0x574b45,roughness:.83});
const zipperMetal = new T.MeshStandardMaterial({color:0xb8ac8f,metalness:.62,roughness:.36});
const irisMaterial = new T.MeshStandardMaterial({color:0x544337,roughness:.48});
const lipMaterial = new T.MeshStandardMaterial({color:0x8b5148,roughness:.78});

function fabricBump() {
  const size = 64;
  const pixels = new Uint8Array(size*size*4);
  let seed = 31;
  for (let y=0; y<size; y++) {
    for (let x=0; x<size; x++) {
      const i = (y*size+x)*4;
      seed = seed*16807%2147483647;
      const grain = seed%35-17;
      const weave = Math.cos(x*Math.PI/2)*9+Math.cos(y*Math.PI/2)*12;
      const value = Math.round(128+grain+weave);
      pixels.fill(value,i,i+3);
      pixels[i+3] = 255;
    }
  }
  const texture = new T.DataTexture(pixels,size,size);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.repeat.set(3,3);
  texture.needsUpdate = true;
  return texture;
}

const weave = fabricBump();
const durableCloth = new T.MeshStandardMaterial({
  color:0x43586a,roughness:.94,bumpMap:weave,bumpScale:.011
});
const outsole = new T.MeshStandardMaterial({color:0x333537,roughness:.94});
const shoeUpper = new T.MeshStandardMaterial({
  color:0xc4bcb2,roughness:.84,bumpMap:weave,bumpScale:.007
});

// A narrower jaw and brow ridge create a readable profile in the follow camera.
const headRings = [
  [1.629,.023,.052,.054],[1.651,.067,.101,.104],[1.697,.115,.111,.139],
  [1.743,.139,.132,.154],[1.790,.154,.151,.154],[1.834,.158,.170,.166],
  [1.870,.157,.182,.177],[1.929,.151,.177,.155],[1.970,.130,.158,.13],
  [2.001,.092,.121,.091],[2.017,.039,.065,.051],[2.020,.002,.005,.002]
].map(([y,width,back,front])=>[y-1.83,width,front,back]);

function tailoredShell(rings,curvature=1,points=20) {
  const positions = [], uv = [], indices = [];
  for (const [index,[y,width,front,back=front]] of rings.entries()) {
    for (let j=0; j<=points; j++) {
      const angle = j/points * Math.PI*2;
      const side = Math.sin(angle);
      const facing = Math.cos(angle);
      const radius = facing < 0 ? back : front;
      positions.push(Math.sign(side)*Math.abs(side)**curvature*width,y,
        Math.sign(facing)*Math.abs(facing)**curvature*radius);
      uv.push(j/points,index/(rings.length-1));
      if (j===points || index===rings.length-1) continue;
      const a = index*(points+1)+j;
      const b = a+points+1;
      indices.push(a,a+1,b,a+1,b+1,b);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  // Average both sides of the UV seam so the face and clothing shade smoothly.
  const normal = geometry.attributes.normal;
  const a = new T.Vector3(), b = new T.Vector3();
  for (let i=0; i<rings.length; i++) {
    const first = i*(points+1), last = first+points;
    a.fromBufferAttribute(normal,first).add(b.fromBufferAttribute(normal,last)).normalize();
    normal.setXYZ(first,a.x,a.y,a.z);
    normal.setXYZ(last,a.x,a.y,a.z);
  }
  return geometry;
}

function replaceShape(part,rings,curvature,points) {
  if (!part) return;
  part.geometry.dispose();
  part.geometry=tailoredShell(rings,curvature,points);
}

const close = (value,target) => Math.abs(value-target)<.001;
function directMesh(parent,match) {
  return parent.children.find(node=>node.isMesh && match(node));
}

function facialDetails({sphere},data) {
  const {head,eyes,smile,mouth,skin,hairGroups,hairMaterial} = data;
  const headModel = head.children.find(child=>child.isGroup);
  if (!headModel) return;
  const skull = directMesh(headModel,node=>node.material===skin && close(node.position.y,1.83));
  if (skull) {
    replaceShape(skull,headRings,1,28);
    skull.scale.set(1,1,1);
  }
  const nose = directMesh(headModel,node=>node.material===skin && close(node.position.y,1.8));
  if (nose) {
    nose.position.set(0,1.786,.161);
    nose.scale.set(.57,1.06,.7);
    nose.rotation.x = -.32;
    sphere(.022,skin,0,1.767,.185,headModel).scale.set(1.14,.7,.82);
  }
  const eyebrows = headModel.children.filter(node=>node.isMesh && close(node.position.y,1.912));
  for (const [index,eye] of eyes.entries()) {
    const side = index===0?-1:1;
    const ear = directMesh(headModel,node=>node.material===skin && close(node.position.x,.215*side));
    if (ear) {
      ear.position.set(side*.153,1.793,-.013);
      ear.scale.set(.46,.79,.42);
      ear.rotation.z = side*.24;
    }
    eye.position.set(side*.069,1.838,.15);
    eye.rotation.y = side*.29;
    const [whites,iris,reflection] = eye.children;
    whites.scale.set(.75,.35,.42);
    iris.material = irisMaterial;
    iris.scale.set(.63,.66,.34);
    iris.position.z = .014;
    reflection.scale.setScalar(.55);
    reflection.position.set(-.004,.003,.021);
    const brow = eyebrows[index];
    if (brow) {
      brow.material = hairMaterial;
      brow.position.set(side*.071,1.875,.161);
      brow.scale.set(.89,.82,.61);
      brow.rotation.y = side*.2;
      brow.rotation.z = side*.17;
    }
  }
  smile.position.set(0,1.718,.142);
  smile.scale.set(.75,.25,.7);
  smile.material = lipMaterial;
  mouth.position.set(0,1.717,.145);
  for (const hair of Object.values(hairGroups)) {
    hair.scale.set(.83,.69,.86);
    hair.position.y = 1.966*(1-.69);
  }
  hairMaterial.bumpMap = weave;
  hairMaterial.bumpScale = .006;
}

function clothingDetails({box,mesh},data,{backpack,apron}) {
  const pantsMaterial=backpack ? durableCloth.clone() : durableCloth;
  const shoesMaterial=backpack ? shoeUpper.clone() : shoeUpper;
  if (backpack) data.classicWardrobe={pants:pantsMaterial,shoes:shoesMaterial};
  const {cloth,limbs,rig} = data;
  cloth.bumpMap = weave;
  cloth.bumpScale = .012;
  cloth.roughness = .95;
  const torso = directMesh(rig,node=>node.material===cloth && close(node.position.y,1.22));
  replaceShape(torso,[
    [-.345,.04,.025],[-.324,.208,.122],[-.267,.234,.139],
    [-.085,.205,.134],[.027,.229,.157],[.166,.254,.166],
    [.242,.273,.153],[.302,.235,.119],[.327,.118,.096],[.331,.015,.017]
  ],.72);
  const hood = directMesh(rig,node=>node.material===cloth && close(node.position.y,1.48));
  if (hood) hood.scale.set(.83,.45,.68);
  const neck = directMesh(rig,node=>node.material===data.skin && close(node.position.y,1.59));
  if (neck) {
    neck.position.y = 1.60;
    neck.scale.set(.88,.86,.9);
  }
  const chest = directMesh(rig,node=>close(node.position.y,1.25) && close(node.position.z,.177));
  if (chest) chest.visible=false;
  const jacketFacings = rig.children.filter(node=>node.material===cloth && close(node.position.z,.19));
  for (const facing of jacketFacings) facing.visible=false;
  const oldPocketFlaps = rig.children.filter(node=>node.isMesh && close(node.position.z,.235));
  for (const flap of oldPocketFlaps) flap.visible=false;
  if (!apron) {
    const seam = new T.CatmullRomCurve3([
      new T.Vector3(0,.921,.129),new T.Vector3(0,1.08,.143),new T.Vector3(0,1.27,.165),new T.Vector3(0,1.45,.169)
    ]);
    mesh(new T.TubeGeometry(seam,12,.007,5,false),stitching,0,0,0,rig);
    box(.02,.027,.014,zipperMetal,0,1.42,.173,rig,.004);
    for (const side of [-1,1]) {
      const pocket = box(.13,.012,.014,stitching,side*.147,1.081,.135,rig,.004);
      pocket.rotation.z = side*.23;
      pocket.rotation.y = side*.37;
    }
  }
  if (backpack) {
    const pack = directMesh(rig,node=>close(node.position.z,-.25));
    const frontPocket = directMesh(rig,node=>close(node.position.z,-.34));
    if (pack) pack.scale.set(.9,.97,.9);
    if (frontPocket) frontPocket.scale.set(.82,.82,.72);
    box(.162,.013,.013,zipperMetal,0,1.169,-.352,rig,.004);
  }
  for (const [i,{leg,shin,arm,elbow}] of limbs.entries()) {
    const side = i===0?-1:1;
    const thigh = directMesh(leg,()=>true);
    const calf = directMesh(shin,node=>close(node.position.y,-.2));
    const heel = directMesh(shin,node=>close(node.position.y,-.475));
    const shoe = directMesh(shin,node=>close(node.position.y,-.41));
    const shoulder = directMesh(arm,node=>node.material===cloth);
    const hand = directMesh(elbow,node=>node.material===data.skin);
    if (thigh) {
      thigh.material = pantsMaterial;
      replaceShape(thigh,[[-.242,.028,.032],[-.223,.078,.083],[-.14,.092,.097],[-.03,.104,.113],[.151,.112,.114],[.223,.09,.083],[.235,.013,.014]]);
    }
    if (calf) {
      calf.material = pantsMaterial;
      replaceShape(calf,[[-.201,.024,.03],[-.186,.066,.072],[-.104,.074,.084],[.013,.088,.095],[.119,.089,.09],[.216,.079,.075],[.229,.013,.012]]);
    }
    if (heel && shoe) {
      heel.material = outsole;
      heel.scale.set(.85,.88,.92);
      shoe.material = shoesMaterial;
      shoe.scale.set(.88,.91,.92);
      shoe.rotation.y = side*.06;
      const tongue = box(.086,.028,.126,stitching,0,-.364,.081,shin,.013);
      tongue.rotation.x = -.25;
      box(.092,.025,.021,zipperMetal,0,-.352,.102,shin,.005).rotation.x = -.25;
    }
    replaceShape(shoulder,[[-.157,.039,.041],[-.14,.073,.077],[-.067,.082,.091],[.02,.093,.094],[.092,.099,.086],[.136,.095,.08],[.169,.07,.07],[.19,.017,.018]]);
    if (shoulder) shoulder.position.x -= side*.025;
    const forearm = directMesh(elbow,node=>node.material===cloth);
    replaceShape(forearm,[[-.117,.021,.027],[-.103,.064,.068],[-.058,.071,.082],[.002,.077,.085],[.072,.072,.079],[.127,.058,.066],[.14,.014,.015]]);
    const cuff = directMesh(elbow,node=>node.material!==cloth && node.material!==data.skin);
    if (cuff) {
      cuff.scale.set(.82,.74,.83);
      cuff.material = cloth;
    }
    if (hand) {
      hand.scale.set(.67,1.05,.78);
      hand.rotation.x = -.18;
      box(.033,.055,.045,data.skin,-side*.034,-.234,.025,elbow,.013);
    }
  }
}

export function attachAvatarDetails(tools,root,style={}) {
  const data = root.userData;
  facialDetails(tools,data);
  clothingDetails(tools,data,style);
}
