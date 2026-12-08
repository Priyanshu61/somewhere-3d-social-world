import * as T from 'three';

export function dressVillage({scene,box,cyl},roofs) {
  const detail = new T.Group();
  scene.add(detail);
  const stoneTrim = new T.MeshStandardMaterial({color:0xb9ae95,roughness:.82});
  const darkTrim = new T.MeshStandardMaterial({color:0x304142,roughness:.49,metalness:.32});
  const windowGlass = new T.MeshPhysicalMaterial({
    color:0x486c74,metalness:.54,roughness:.22,clearcoat:.56,envMapIntensity:.85
  });
  const shopLights = new T.MeshStandardMaterial({
    color:0xf8d9b4,emissive:0xf9a765,emissiveIntensity:1.3,roughness:.4
  });
  for (const {v:{x,z}} of roofs) {
    const exterior=new T.Group();
    exterior.position.set(x,0,z);
    detail.add(exterior);
    const top=new T.Group();
    exterior.add(top);
    for (const side of [-1,1]) {
      box(12.7,.26,.16,stoneTrim,0,5.2,side*6.05,top,.025);
      box(.16,.26,12.1,stoneTrim,side*6.25,5.2,0,top,.025);
      box(.19,.4,11.6,darkTrim,side*6.06,.34,0,exterior,.03);
      for (const offset of [-3.05,2.05]) {
        box(.085,1.65,1.76,darkTrim,side*6.19,2.66,offset,exterior,.025);
        box(.04,1.44,1.55,windowGlass,side*6.25,2.66,offset,exterior,.018);
        box(.05,1.45,.032,darkTrim,side*6.28,2.66,offset,exterior);
        box(.05,.03,1.56,darkTrim,side*6.28,2.66,offset,exterior);
        box(.24,.10,1.84,stoneTrim,side*6.25,1.82,offset,exterior,.025);
      }
      box(4.1,.27,.72,darkTrim,side*3.56,3.93,5.98,exterior,.03);
      box(3.75,.035,.047,shopLights,side*3.56,3.79,6.22,exterior,.01).castShadow=false;
    }
    box(1.6,.68,1.08,darkTrim,3.28,5.45,-3.45,top,.08);
    for (let i=0;i<6;i++) box(1.25,.027,.05,stoneTrim,3.28,5.81,-3.84+i*.15,top).castShadow=false;
  }

  const drains=new T.InstancedMesh(new T.BoxGeometry(.4,.018,.76),
    new T.MeshStandardMaterial({color:0x454b4c,roughness:.64,metalness:.32}),24);
  const slots=new T.InstancedMesh(new T.BoxGeometry(.24,.008,.035),new T.MeshBasicMaterial({color:0x151c1d}),144);
  const sample=new T.Object3D();
  let drainIndex=0;
  for (const x of [-30,0,30]) {
    for (const z of [-40,-12,18,43]) {
      for (const side of [-1,1]) {
        sample.position.set(x+side*3.15,.029,z);
        sample.updateMatrix();
        drains.setMatrixAt(drainIndex,sample.matrix);
        for (let i=0;i<6;i++) {
          sample.position.set(x+side*3.15,.041,z-.27+i*.105);
          sample.updateMatrix();
          slots.setMatrixAt(drainIndex*6+i,sample.matrix);
        }
        drainIndex++;
      }
    }
  }
  drains.receiveShadow=true;
  detail.add(drains,slots);
  const planters=[[-22.7,-4.6],[-9.2,-4.6],[22.65,-4.6],[9.35,-4.6],[-22.5,11],[-9.6,22.4]];
  const foliage = new T.InstancedMesh(
    new T.SphereGeometry(1,10,8),
    new T.MeshStandardMaterial({color:0xe2e8c5,roughness:.89,envMapIntensity:.21}),
    16*planters.length
  );
  const tint = [0x365930,0x486c38,0x567e40,0x668d48].map(value=>new T.Color(value));
  for (const [index,[x,z]] of planters.entries()) {
    cyl(.72,.38,stoneTrim,x,.21,z,detail);
    cyl(.68,.075,0x443932,x,.42,z,detail).castShadow=false;
    for (let i=0;i<16;i++) {
      const angle=(i*2.39996+index);
      const offset=.12+.37*(i%7)/6;
      sample.position.set(x+Math.cos(angle)*offset,.54+(i%5)*.066,z+Math.sin(angle)*offset);
      sample.scale.set(.25,.18+(i%3)*.055,.24);
      sample.rotation.y=angle;
      sample.updateMatrix();
      foliage.setMatrixAt(index*16+i,sample.matrix);
      foliage.setColorAt(index*16+i,tint[i%tint.length]);
    }
  }
  foliage.castShadow=foliage.receiveShadow=true;
  detail.add(foliage);
  return detail;
}
