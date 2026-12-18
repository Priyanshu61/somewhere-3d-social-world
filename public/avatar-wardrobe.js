import * as T from 'three';
import {fitClothes} from './avatar-clothes.js';
import {styleHead} from './avatar-hair.js';

export const skinTones=Object.freeze({light:0xf2cdb6,warm:0xd7a17a,deep:0x83523d});
export const outfitColors=Object.freeze({coral:0xc54837,teal:0x147578,violet:0x7756aa,gold:0xd38b26});
export const pantColors=Object.freeze({denim:0x415578,tailored:0x343746,light:0xb2a68e});
export const shoeColors=Object.freeze({sneakers:0xc7c6bf,boots:0x574337,dress:0x252a34});
export const hairColors=Object.freeze({natural:0x3e2a24,black:0x201c1b,brown:0x52341f,blond:0xc29a58,auburn:0x913e28});
export const bodyShapes=Object.freeze({
  slim:Object.freeze([.88,.93]),
  average:Object.freeze([1,1]),
  broad:Object.freeze([1.14,1.13])
});
export const topStyles=Object.freeze(['casual','jacket','formal']);
export const hairStyles=Object.freeze(['swept','curly','bun']);
export const defaultAppearance=Object.freeze({
  preset:'classic',skin:'warm',outfit:'coral',hair:'swept',hairColor:'natural',
  body:'average',top:'casual',pants:'denim',shoes:'sneakers'
});

const skinMultipliers={light:[1.19,1.3,1.38],warm:[1.02,1.01,1],deep:[.41,.34,.30]};

// Keep the face, hands and trousers from the licensed base meshes. The replacement
// garments have their own silhouettes, so the old collars and boots must not poke through.
const fitted=new WeakSet();
function tailor(geometry,face,woman) {
  if (fitted.has(geometry)) return;
  const p=geometry.attributes.position;
  const index=geometry.index.array, kept=[];
  const keep=i=>{
    if (face) return !woman || p.getZ(i)<.151;
    const x=Math.abs(p.getX(i)),y=p.getY(i);
    if (x>(woman?.437:.498)) return woman ? geometry.attributes.uv.getY(i)<.24 : geometry.attributes.uv.getY(i)>.809;
    return x<.254 && y<(woman?.959:.945) && y>.122;
  };
  for (let i=0;i<index.length;i+=3) {
    const a=index[i],b=index[i+1],c=index[i+2];
    if (keep(a) || keep(b) || keep(c)) kept.push(a,b,c);
  }
  geometry.setIndex(kept);
  if (!face) {
    // Tuck the old waistband and cuffs inside the new hem and high tops.
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
      if (Math.abs(x)>.27) continue;
      if (y>.84) {
        const shrink=1-.19*T.MathUtils.smoothstep(y,.847,.95);
        p.setXYZ(i,x*shrink,Math.min(y,.961),z*shrink);
      } else if (y<.254) {
        const cx=Math.sign(x)*.119,cz=woman?.062:.014;
        const width=(woman?.68:.54)+(woman?.32:.46)*T.MathUtils.smoothstep(y,.17,.254);
        p.setXYZ(i,cx+(x-cx)*width,Math.max(.108,y),cz+(z-cz)*width);
      }
    }
    p.needsUpdate=true;
  }
  fitted.add(geometry);
}

function fabric(material,face,woman,uniforms) {
  const style=material.clone();
  style.customProgramCacheKey=()=>'cast-'+face+'-'+woman;
  style.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nvarying vec3 vWardrobePosition;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvWardrobePosition=position;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`
      #include <common>
      varying vec3 vWardrobePosition;
      uniform vec3 wardrobeSkin, wardrobeHair, wardrobePants;
      uniform float wardrobeHairTint;
    `).replace('#include <map_fragment>',`
      #include <map_fragment>
      vec3 original=diffuseColor.rgb;
      float value=dot(original,vec3(.299,.587,.114));
      vec3 p=vWardrobePosition;
      ${face ? `
        float mainFace=1.0-smoothstep(.704+.115*sin(vMapUv.x*3.14159),.752+.115*sin(vMapUv.x*3.14159),vMapUv.y);
        float hairline=${woman?'1.64':'1.724'};
        float scalp=max(smoothstep(hairline-.025,hairline+.04,p.y),
          smoothstep(${woman?'.076,.107':'.005,.048'},p.z)*smoothstep(hairline-.12,hairline-.08,p.y));
        float hair=scalp*(1.0-smoothstep(.035,.13,original.r-original.b));
        vec3 skin=original*wardrobeSkin;
        diffuseColor.rgb=mix(original,skin,mainFace*(1.0-hair));
        diffuseColor.rgb=mix(diffuseColor.rgb,wardrobeHair*(.64+2.45*sqrt(value)),hair*wardrobeHairTint);
      ` : `
        float hand=smoothstep(.31,.43,abs(p.x));
        float denim=${woman?'.39+1.82*sqrt(value)':'.39+4.4*sqrt(value)'};
        diffuseColor.rgb=mix(wardrobePants*clamp(denim,.38,1.42),original*wardrobeSkin,hand);
      `}
    `);
  };
  return style;
}

export function makeWardrobe(object,bones,preset,role) {
  const woman=preset==='woman',head=bones.get('head');
  const uniforms={
    wardrobeSkin:{value:new T.Vector3(1,1,1)},
    wardrobeHair:{value:new T.Color()},wardrobeHairTint:{value:0},wardrobePants:{value:new T.Color()}
  };
  const materials=[];
  object.traverse(node=>{
    if (!node.isMesh || !node.material?.map) return;
    const part=node.material.name.split('_').at(-1);
    if (part==='opacity') {node.visible=false;return;}
    const face=part==='head';
    tailor(node.geometry,face,woman);
    node.material=fabric(node.material,face,woman,uniforms);
    materials.push(node.material);
  });
  const hairStyle=styleHead(head,object.scale.y,woman,role);
  const clothes=fitClothes(object,bones);
  return {uniforms,head,woman,hair:hairStyle.hair,hairStyle,clothes,dispose(){
    clothes.clear();
    hairStyle.dispose();
    for (const material of materials) material.dispose();
  }};
}

export function updateWardrobe(model,appearance) {
  const {uniforms,head,woman,hairStyle,clothes}=model.wardrobe;
  const [width,depth]=bodyShapes[appearance.body];
  model.object.scale.set(width*model.scale,model.scale,depth*model.scale);
  head.scale.set(1.035/width,1.025,1.035/depth);
  uniforms.wardrobeSkin.value.fromArray(skinMultipliers[appearance.skin]);
  uniforms.wardrobeHair.value.setHex(hairColors[appearance.hairColor]);
  uniforms.wardrobeHairTint.value=appearance.hairColor==='natural'?0:1;
  uniforms.wardrobePants.value.setHex(pantColors[appearance.pants]);
  hairStyle.set(appearance.hair,hairColors[appearance.hairColor]);
  const top=appearance.top;
  const color=new T.Color(outfitColors[appearance.outfit]);
  if (top==='formal') color.lerp(new T.Color(0x243042),.81);
  if (top==='jacket') color.multiplyScalar(.68);
  clothes.dress({woman,top,color:color.getHex(),shoes:appearance.shoes,apron:model.apron});
}
