import * as T from 'three';

export const skinTones=Object.freeze({light:0xf2cdb6,warm:0xd7a17a,deep:0x83523d});
export const outfitColors=Object.freeze({coral:0xc96961,teal:0x358686,violet:0x8766a8,gold:0xc99b4f});
export const pantColors=Object.freeze({denim:0x445873,tailored:0x343746,light:0xb2a68e});
export const shoeColors=Object.freeze({sneakers:0xc7c6bf,boots:0x574337,dress:0x252a34});
export const hairColors=Object.freeze({natural:0x322520,black:0x201c1b,brown:0x52341f,blond:0xc29a58,auburn:0x913e28});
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

const skinMultipliers={
  light:[1.26,1.34,1.42],warm:[1,1,1],deep:[.44,.38,.32]
};
const skinLift={light:.017,warm:0,deep:0};
const garmentTones={
  casual:0xffffff,jacket:0x9babc7,formal:0x515b6c
};
const hairCurl=new T.SphereGeometry(1,11,8);
const hairLight=new T.Color(0xc6b19e), hairShade=new T.Color(0x7a665a);
const lockColors=[];
for (let i=0;i<hairCurl.attributes.position.count;i++) {
  const x=hairCurl.attributes.position.getX(i), y=hairCurl.attributes.position.getY(i);
  const mix=.36+.23*y+.12*Math.sin(x*32+y*11);
  const shade=hairShade.clone().lerp(hairLight,mix);
  lockColors.push(shade.r,shade.g,shade.b);
}
hairCurl.setAttribute('color',new T.Float32BufferAttribute(lockColors,3));

function styledMaterial(material,part,isWoman,uniforms) {
  const style=material.clone();
  style.customProgramCacheKey=()=>`wardrobe-${part}-${isWoman}`;
  style.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nvarying vec3 vWardrobePosition;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvWardrobePosition=position;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`
      #include <common>
      varying vec3 vWardrobePosition;
      uniform vec3 wardrobeSkin, wardrobeHair, wardrobeTop, wardrobePants, wardrobeShoes;
      uniform float wardrobeSkinLift, wardrobeHairTint, wardrobeCut, wardrobeFootwear;
      #define WARDROBE_FACE ${part==='head'?1:0}
      #define WARDROBE_HAIR ${part==='opacity'?1:0}
      #define WARDROBE_WOMAN ${isWoman?1:0}
    `).replace('#include <map_fragment>',`
      #include <map_fragment>
      #ifdef USE_MAP
        vec3 original=diffuseColor.rgb;
        float value=dot(original,vec3(.299,.587,.114));
        float warm=smoothstep(.055,.145,original.r-original.b);
        float skin=warm*smoothstep(.085,.26,value);
        #if WARDROBE_HAIR
          skin=0.0;
          diffuseColor.rgb=mix(original,wardrobeHair*(.58+2.1*sqrt(value)),wardrobeHairTint);
        #elif WARDROBE_FACE
          // Eye and mouth islands sit below the main face on the texture atlas.
          float mainFace=1.0-smoothstep(.708+sin(vMapUv.x*3.14159)*.115,
            .741+sin(vMapUv.x*3.14159)*.115,vMapUv.y);
          float hairline=WARDROBE_WOMAN==1?1.645:1.72;
          vec3 p=vWardrobePosition;
          float cap=smoothstep(hairline-.035,hairline+.025,p.y);
          float sides=smoothstep(.054,.096,abs(p.x))*smoothstep(hairline-.105,hairline-.075,p.y);
          float nape=smoothstep(WARDROBE_WOMAN==1?.079:.008,WARDROBE_WOMAN==1?.122:.049,p.z)*
            smoothstep(hairline-.122,hairline-.093,p.y);
          float coloredHair=max(max(cap,sides),nape)*(1.0-skin);
          skin*=mainFace*(1.0-cap*.84);
          diffuseColor.rgb=mix(original,wardrobeHair*(.58+1.9*sqrt(value)),coloredHair*wardrobeHairTint);
        #else
          vec3 p=vWardrobePosition;
          float atLeg=1.0-smoothstep(.275,.355,abs(p.x));
          float waist=WARDROBE_WOMAN==1?.99:.925;
          float lower=atLeg*(1.0-smoothstep(waist-.012,waist+.014,p.y));
          // Keep the neckline and hands continuous with the face texture.
          float hand=smoothstep(.46,.57,abs(p.x));
          float neck=smoothstep(1.22,1.47,p.y)*(1.0-smoothstep(.089,.126,abs(p.x)));
          skin*=max(hand,neck);
          float legacyUpper=WARDROBE_WOMAN==1?.265:.148;
          float shoeHeight=wardrobeFootwear==1.0 ? max(legacyUpper,.245) : legacyUpper;
          float footwear=lower*(1.0-smoothstep(shoeHeight-.012,shoeHeight+.035,p.y));
          float topWeight=(1.0-lower)*(1.0-skin);
          float fabric=WARDROBE_WOMAN==1 ? .70+value*.95 : .48+value*.57;
          vec3 top=wardrobeTop*fabric;
          float fillY=WARDROBE_WOMAN==1?1.36:1.40;
          float upperFront=(1.0-smoothstep(-.075,-.039,p.z))*smoothstep(1.03,1.29,p.y);
          float opening=1.0-smoothstep(.015+(p.y-1.24)*.25,.033+(p.y-1.24)*.25,abs(p.x));
          if (wardrobeCut==2.0) {
            float insert=opening*upperFront*(1.0-smoothstep(fillY,fillY+.065,p.y));
            top=mix(top,vec3(.66,.64,.60)*(fabric*.40+.60),insert*.92);
            float tie=(1.0-smoothstep(.009,.018,abs(p.x)))*upperFront*smoothstep(1.14,1.25,p.y);
            top=mix(top,wardrobeTop*.56,tie*.95);
          } else if (wardrobeCut==1.0) {
            float seam=(1.0-smoothstep(.004,.011,abs(p.x)))*upperFront;
            float pockets=(1.0-smoothstep(.008,.023,abs(p.y-1.11)))*
              smoothstep(.038,.069,abs(p.x))*(1.0-smoothstep(.12,.17,abs(p.x)))*
              (1.0-smoothstep(-.07,-.035,p.z));
            top=mix(top,top*.41,max(seam,pockets)*.83);
          }
          vec3 pants=wardrobePants*(.61+clamp(value,0.0,.48)*1.13);
          if (WARDROBE_WOMAN==0) pants*=.93;
          vec3 shoes=wardrobeShoes*(.62+min(value,.36)*.86);
          if (wardrobeFootwear==0.0) {
            float sole=1.0-smoothstep(.048,.072,p.y);
            shoes=mix(shoes,vec3(.68,.65,.59),sole*.87);
          }
          diffuseColor.rgb=mix(original,top,topWeight*.90);
          diffuseColor.rgb=mix(diffuseColor.rgb,pants,lower*(1.0-footwear)*.94);
          diffuseColor.rgb=mix(diffuseColor.rgb,shoes,footwear*.97);
        #endif
        diffuseColor.rgb=mix(diffuseColor.rgb,original*wardrobeSkin+wardrobeSkinLift,skin);
      #endif
    `);
  };
  return style;
}

function lock(group,material,x,y,z,sx,sy,sz,twist=0) {
  const mesh=new T.Mesh(hairCurl,material);
  mesh.position.set(x,y,z);
  mesh.scale.set(sx,sy,sz);
  mesh.rotation.z=twist;
  mesh.castShadow=true;
  group.add(mesh);
}

function addHair(head,preset,material) {
  const curly=new T.Group(), bun=new T.Group();
  const woman=preset==='woman';
  const y=(woman?.151:.183), z=woman?-.025:.015;
  curly.name='Curly hair';
  bun.name='Bun';
  for (let i=0;i<17;i++) {
    const angle=i*2.39996;
    const radius=Math.sqrt(i/17);
    const x=Math.cos(angle)*.087*radius, depth=Math.sin(angle)*.103*radius;
    const height=y+.028*(1-radius)-Math.max(0,depth)*.44;
    const size=.035+((i*9)%7)*.0017;
    lock(curly,material,x,height,z+depth,size,.033+(i%3)*.004,size*1.15,angle);
  }
  lock(bun,material,0,y+.014,z+.106,.070,.062,.057,-.19);
  for (let i=0;i<7;i++) {
    const angle=i*2.39996;
    lock(bun,material,Math.cos(angle)*.033,y+.012+Math.sin(angle)*.038,z+.141,.028,.027,.028,angle);
  }
  head.add(curly,bun);
  return {curly,bun};
}

export function makeWardrobe(object,head,preset) {
  const uniforms={
    wardrobeSkin:{value:new T.Vector3(1,1,1)},
    wardrobeSkinLift:{value:0},
    wardrobeHair:{value:new T.Color()},
    wardrobeHairTint:{value:0},
    wardrobeTop:{value:new T.Color()},
    wardrobePants:{value:new T.Color()},
    wardrobeShoes:{value:new T.Color()},
    wardrobeCut:{value:0},
    wardrobeFootwear:{value:0}
  };
  const hairMaterial=new T.MeshStandardMaterial({roughness:.79,vertexColors:true});
  const materials=[hairMaterial];
  const hairCards=[];
  object.traverse(node=>{
    if (!node.isMesh || !node.material?.map) return;
    const name=node.material.name;
    const part=name.split('_').at(-1);
    if (!['body','head','opacity'].includes(part)) return;
    if (part==='opacity') hairCards.push(node);
    node.material=styledMaterial(node.material,part,preset==='woman',uniforms);
    materials.push(node.material);
  });
  return {uniforms,head,materials,hair:addHair(head,preset,hairMaterial),hairCards,hairMaterial};
}

export function updateWardrobe(model,appearance) {
  const {uniforms,head,hair,hairCards,hairMaterial}=model.wardrobe;
  const [width,depth]=bodyShapes[appearance.body];
  model.object.scale.set(width*model.scale,model.scale,depth*model.scale);
  head.scale.set(1/width,1,1/depth);
  uniforms.wardrobeSkin.value.fromArray(skinMultipliers[appearance.skin]);
  uniforms.wardrobeSkinLift.value=skinLift[appearance.skin];
  uniforms.wardrobeHair.value.setHex(hairColors[appearance.hairColor]);
  uniforms.wardrobeHairTint.value=appearance.hairColor==='natural'?0:1;
  hairMaterial.color.copy(uniforms.wardrobeHair.value);
  uniforms.wardrobeTop.value.setHex(outfitColors[appearance.outfit]).lerp(new T.Color(garmentTones[appearance.top]),
    appearance.top==='casual'?.39:appearance.top==='jacket'?.12:.69);
  uniforms.wardrobePants.value.setHex(pantColors[appearance.pants]);
  uniforms.wardrobeShoes.value.setHex(shoeColors[appearance.shoes]);
  uniforms.wardrobeCut.value=topStyles.indexOf(appearance.top);
  uniforms.wardrobeFootwear.value=['sneakers','boots','dress'].indexOf(appearance.shoes);
  for (const [style,group] of Object.entries(hair)) group.visible=style===appearance.hair;
  for (const model of hairCards) model.visible=appearance.hair==='swept';
}
