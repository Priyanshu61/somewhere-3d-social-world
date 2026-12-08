import * as T from 'three';

export const coastOffset = 240;
export const coastLimits = Object.freeze({minX:-38,maxX:52,minZ:184,maxZ:296});
const shore = z=>23+5*Math.sin(z*.039)+1.6*Math.sin(z*.103+1.4);
const pierZ = -9;
const pierEnd = 41;
const boardwalkX = -5;
const shelter={x:13.5,z:-14};
const palms = [
  [-10,-9,6.7,.7], [-9,-4,8.1,1.25], [-10,4,7.2,.95], [-12,8,8.5,.56],
  [7,-14,6.5,1.2], [10,-20,8.2,.65], [3,-25,6.2,.84], [12,-32,7.4,1.65],
  [14,11,5.9,.7], [17,14.5,7.1,1.45], [15,16,5.5,1.1], [7,20,8.6,1.10], [10,26,6.2,.8], [2,29,6.9,1.12],
  [-7,37,7.7,1.24], [-18,47,9.6,1.6], [3,48,8.0,1.12], [-17,-45,9.1,1.26],
  [-10,-54,7.1,.73], [3,-48,8.6,1.26], [-27,23,8.4,-.55]
];

function generator(seed) {
  return ()=>{
    seed=seed*16807%2147483647;
    return seed/2147483647;
  };
}

export function blocksCoast(x,z) {
  const localZ=z-coastOffset;
  const onPier=Math.abs(localZ-pierZ)<1.32 && x<pierEnd-.32;
  const underRail=Math.abs(localZ-pierZ)>1.32 && Math.abs(localZ-pierZ)<1.77 && x>shore(pierZ)-4 && x<pierEnd+.35;
  const atShelter=Math.abs(x-shelter.x)<2.8 && Math.abs(localZ-shelter.z)<2.02;
  const atBreakwater=Math.abs(localZ)>52.5 && x>17.2;
  return (x>shore(localZ)-.36 && !onPier) || underRail || atShelter || atBreakwater ||
    palms.some(([px,pz])=>Math.hypot(x-px,localZ-pz)<.47);
}

export function onBoardwalk(x,z) {
  return x>=boardwalkX && x<pierEnd && Math.abs(z-coastOffset-pierZ)<1.67;
}

function texture(loader,file,colorSpace) {
  const map=loader.load('./assets/'+file);
  map.colorSpace=colorSpace;
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.anisotropy=8;
  return map;
}

function add(parent,geometry,material,x=0,y=0,z=0) {
  const object=new T.Mesh(geometry,material);
  object.position.set(x,y,z);
  object.receiveShadow=true;
  parent.add(object);
  return object;
}

function beachFloor(land,loader) {
  const geometry=new T.PlaneGeometry(158,244,140,180).rotateX(-Math.PI/2).translate(-29,0,0);
  const positions=geometry.attributes.position, uv=geometry.attributes.uv;
  const colors=new Float32Array(positions.count*3), tint=new T.Color();
  const dry=new T.Color('#fff2db'), wet=new T.Color('#ab876a'), dune=new T.Color('#bdaf87');
  for (let i=0;i<positions.count;i++) {
    const x=positions.getX(i), z=positions.getZ(i), depth=x-shore(z);
    const grain=.53+.23*Math.sin(x*.73+z*.51)+.24*Math.sin(z*.86-x*.15);
    const bank=T.MathUtils.smoothstep(-x,-1,35);
    const highDune=T.MathUtils.smoothstep(-x,27,53);
    const height=.016+grain*.034+bank*.09+highDune*(1.8+Math.sin(z*.21)*.83);
    positions.setY(i,height-.62*T.MathUtils.smoothstep(depth,-.12,3.2));
    uv.setXY(i,x/4.8,z/4.8);
    tint.copy(dry).lerp(dune,bank*(.30+grain*.26));
    tint.lerp(wet,T.MathUtils.smoothstep(depth,-3,.55)*.77);
    tint.toArray(colors,i*3);
  }
  geometry.setAttribute('color',new T.BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  add(land,geometry,new T.MeshStandardMaterial({
    map:texture(loader,'coast-sand.jpg',T.SRGBColorSpace),
    normalMap:texture(loader,'coast-sand-normal.jpg',T.NoColorSpace),
    normalScale:new T.Vector2(.25,.25),roughness:.94,vertexColors:true,envMapIntensity:.25
  }));
}

function ocean(land) {
  const material=new T.ShaderMaterial({
    uniforms:T.UniformsUtils.merge([T.UniformsLib.fog,{
      clock:{value:0},panorama:{value:null},photoReady:{value:false},
      exposure:{value:0},azimuth:{value:0}
    }]),
    fog:true,
    vertexShader:`
      varying vec2 surface;
      varying vec3 worldPoint;
      #include <fog_pars_vertex>
      void main() {
        surface=position.xz;
        worldPoint=(modelMatrix*vec4(position,1.0)).xyz;
        vec4 mvPosition=modelViewMatrix*vec4(position,1.0);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader:`
      uniform float clock,exposure,azimuth;
      uniform sampler2D panorama;
      uniform bool photoReady;
      varying vec2 surface;
      varying vec3 worldPoint;
      #include <fog_pars_fragment>
      float rand(vec2 p) {
        p=fract(p*vec2(.1031,.11369));
        p+=dot(p,p.yx+19.19);
        return fract((p.x+p.y)*p.x);
      }
      float noise(vec2 p) {
        vec2 n=floor(p), f=fract(p);
        f=f*f*(3.0-2.0*f);
        return mix(mix(rand(n),rand(n+vec2(1,0)),f.x),
          mix(rand(n+vec2(0,1)),rand(n+vec2(1,1)),f.x),f.y);
      }
      vec3 skyAt(vec3 ray) {
        vec2 uv=vec2(fract((atan(ray.z,ray.x)+azimuth)*.15915494+.5),
          asin(clamp(ray.y,-1.0,1.0))*.31830989+.5);
        return texture2D(panorama,uv).rgb*exposure;
      }
      void main() {
        vec2 p=surface;
        float coast=23.0+5.0*sin(p.y*.039)+1.6*sin(p.y*.103+1.4);
        float d=p.x-coast;
        float surge=sin(clock*1.73+p.y*.069)*.61+.23*sin(p.y*.41+clock*.7);
        if (d<-.57-surge) discard;
        vec2 drift=vec2(clock*.21,-clock*.063);
        float sand=noise(p*2.9+drift);
        float chop=noise(p*.39+drift*.5);
        float swell=noise(p*.125-drift*.42);
        float a=cos(dot(p,vec2(.71,.27))+clock*1.16+swell*2.4);
        float b=cos(dot(p,vec2(.49,-.62))+clock*.91+chop*2.1);
        float c=cos(dot(p,vec2(2.9,1.32))+clock*1.26+chop*3.2);
        vec3 normal=normalize(vec3(.075*a+.052*b+.017*c,1.0,.044*a-.056*b+.014*c));
        vec3 eye=normalize(cameraPosition-worldPoint);
        float fresnel=pow(1.0-clamp(dot(normal,eye),0.0,1.0),3.0);
        vec3 shallow=mix(vec3(.075,.29,.245),vec3(.13,.43,.345),sand*.40+chop*.36);
        vec3 deep=mix(vec3(.025,.125,.168),vec3(.054,.216,.248),chop*.48+a*.14+.17);
        vec3 color=mix(shallow,deep,smoothstep(1.0,32.0,d));
        vec3 reflection=vec3(.22,.32,.39);
        if (photoReady) reflection=min(skyAt(reflect(-eye,normal)),vec3(1.36));
        color=mix(color,reflection,fresnel*.50);
        vec3 sunset=normalize(vec3(1.0,.108,.23));
        float glint=pow(max(dot(reflect(-sunset,normal),eye),0.0),154.0);
        float sheen=pow(max(dot(reflect(-sunset,normal),eye),0.0),27.0);
        color+=vec3(1.0,.47,.18)*(glint*.47+sheen*.043);
        float wave=sin(d*1.8+clock*1.72+p.y*.059+chop*2.08);
        float bubbles=noise(p*8.2+drift*1.5);
        float foam=smoothstep(.73,.986,wave+(.5-bubbles)*.20)*exp(-max(d,0.0)*.30);
        float swash=1.0-smoothstep(.0,.50,abs(d+.57+surge));
        float lacing=clamp((foam*.72+swash*.48)*(.24+.76*bubbles),0.0,.80);
        color=mix(color,vec3(.80,.84,.75),lacing);
        float distanceToHorizon=smoothstep(fogNear,fogFar,vFogDepth);
        vec3 line=photoReady ? skyAt(normalize(vec3(-eye.x,0.0,-eye.z))) : fogColor;
        gl_FragColor=vec4(mix(color,line,distanceToHorizon),1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const geometry=new T.PlaneGeometry(246,420).rotateX(-Math.PI/2).translate(130,.079,0);
  add(land,geometry,material);
  return material;
}

function timber(land,loader) {
  const wood=new T.MeshStandardMaterial({color:0x77564b,map:texture(loader,'coast-wood.jpg',T.SRGBColorSpace),roughness:.87});
  const posts=new T.MeshStandardMaterial({color:0x6d5346,roughness:.86});
  const length=pierEnd-boardwalkX;
  const boardCount=Math.ceil(length/.34);
  const deck=new T.InstancedMesh(new T.BoxGeometry(.326,.08,3.4),wood,boardCount);
  const stamp=new T.Object3D();
  for (let i=0;i<boardCount;i++) {
    stamp.position.set(boardwalkX+i*.34,.165,pierZ);
    stamp.updateMatrix();
    deck.setMatrixAt(i,stamp.matrix);
    deck.setColorAt(i,new T.Color().setScalar(.57+(i*37%41)/77));
  }
  deck.receiveShadow=true;
  land.add(deck);
  const beam=new T.BoxGeometry(.15,1.32,.15);
  const footing=new T.CylinderGeometry(.15,.17,1.25,9);
  for (const side of [-1,1]) {
    const z=pierZ+side*1.63;
    const rail=add(land,new T.BoxGeometry(22,.075,.14),posts,pierEnd-11,.91,z);
    rail.castShadow=true;
    add(land,new T.BoxGeometry(22,.037,.047),posts,pierEnd-11,.55,z);
    for (let x=pierEnd-.25;x>pierEnd-22;x-=2.4) {
      add(land,beam,posts,x,.34,z).castShadow=true;
      add(land,footing,posts,x,-.43,pierZ+side*1.35);
    }
  }
  add(land,new T.BoxGeometry(.12,.075,3.35),posts,pierEnd-.13,.91,pierZ).castShadow=true;
  for (const x of [2.5,12.5]) {
    const z=pierZ-2.42;
    add(land,new T.BoxGeometry(2.1,.14,.45),wood,x,.50,z).castShadow=true;
    add(land,new T.BoxGeometry(2.1,.34,.09),wood,x,.74,z-.195).castShadow=true;
    for (const offset of [-.83,.83]) add(land,new T.BoxGeometry(.1,.51,.43),posts,x+offset,.25,z);
  }
  lifeguardShelter(land,wood);
}

function lifeguardShelter(land,wood) {
  const {x,z}=shelter;
  const painted=new T.MeshStandardMaterial({color:0x3e7774,roughness:.77,map:wood.map});
  const trim=new T.MeshStandardMaterial({color:0xecd6b6,roughness:.77});
  const dark=new T.MeshStandardMaterial({color:0x334241,roughness:.8});
  const roof=new T.MeshStandardMaterial({color:0x7e998e,roughness:.72,metalness:.2});
  const cabin=new T.Group();
  cabin.position.set(x,0,z);
  land.add(cabin);
  function board(w,h,d,material,px,py,pz) {
    const result=add(cabin,new T.BoxGeometry(w,h,d),material,px,py,pz);
    result.castShadow=true;
    return result;
  }
  board(3.9,.18,3.78,wood,.31,.80,0);
  for (const x of [-1.28,1.28]) {
    for (const z of [-1.57,1.57]) {
      board(.18,.81,.18,wood,x,.41,z);
      board(.12,.70,.14,wood,x*.72,.46,z).rotation.z=x*.28;
    }
  }
  board(2.65,2.15,.11,painted,-.29,1.97,-1.63);
  board(2.65,2.15,.11,painted,-.29,1.97,1.63);
  board(.11,2.15,3.27,painted,-1.59,1.97,0);
  board(.10,.93,3.27,painted,1.03,1.35,0);
  board(.1,.20,3.27,painted,1.03,2.95,0);
  board(.10,1.06,2.12,dark,1.01,2.34,0);
  for (const z of [-1.61,-.69,.69,1.61]) board(.14,1.2,.068,trim,1.09,2.34,z);
  board(.19,.085,3.35,trim,1.09,1.82,0);
  board(.19,.085,3.35,trim,1.09,2.89,0);
  for (const z of [-1.64,1.64]) board(.12,1.1,.8,painted,1.04,2.35,z*.76);
  for (const side of [-1,1]) {
    for (let i=0;i<14;i++) {
      const pz=side*(.095+i*.139);
      board(3.45,.055,.16,roof,-.28,3.59-Math.abs(pz)*.27,pz).rotation.x=side*.267;
    }
    board(3.55,.11,.11,trim,-.28,3.07,side*2.03);
  }
  for (let i=0;i<4;i++) board(.35,.13,1.0,wood,1.35+i*.34,.72-i*.185,0);
  for (const z of [-1.83,1.83]) {
    board(1.1,.08,.087,trim,1.67,1.42,z);
    board(.10,.64,.10,trim,2.15,1.14,z);
  }
  const buoy=add(cabin,new T.TorusGeometry(.23,.056,9,30),
    new T.MeshStandardMaterial({color:0xef8255,roughness:.64}),1.118,1.37,1.11);
  buoy.rotation.y=Math.PI*.5;
}

function rockBreakwater(land,loader) {
  const material=new T.MeshStandardMaterial({
    color:0x9f9289,roughness:.9,map:texture(loader,'basalt-diff.webp',T.SRGBColorSpace),
    normalMap:texture(loader,'basalt-normal.webp',T.NoColorSpace),normalScale:new T.Vector2(.39,.39)
  });
  const shape=new T.IcosahedronGeometry(1,2);
  const position=shape.attributes.position;
  for (let i=0;i<position.count;i++) {
    const x=position.getX(i), y=position.getY(i), z=position.getZ(i);
    const weight=1+.17*Math.sin(x*7.6+z*3.1)*Math.cos(y*10.8);
    position.setXYZ(i,x*weight,y*weight,z*weight);
  }
  shape.computeVertexNormals();
  const random=generator(1187);
  const rocks=new T.InstancedMesh(shape,material,74);
  const stamp=new T.Object3D();
  for (let i=0;i<74;i++) {
    const sign=i<40?-1:1, index=i<40?i:i-40;
    const x=19+index*.82+random()*3;
    const z=sign*(56+Math.sin(index*.22)*3+random()*6);
    const size=(.52+(1-index/45)*3.3)*(.56+.73*random());
    stamp.position.set(x,size*.24,z);
    stamp.rotation.y=random()*6.28;
    stamp.scale.set(size,size*(.49+random()*.26),size*(.8+random()*.5));
    stamp.updateMatrix();
    rocks.setMatrixAt(i,stamp.matrix);
    rocks.setColorAt(i,new T.Color().setScalar(.67+.29*random()));
  }
  rocks.castShadow=rocks.receiveShadow=true;
  land.add(rocks);
}

function palmFronds() {
  const vertices=[], colors=[];
  const green=new T.Color(0x526b30), tips=new T.Color(0x8a9a44), stem=new T.Color(0x5b6430);
  function triangle(a,b,c,color) {
    vertices.push(...a,...b,...c);
    for (let i=0;i<3;i++) colors.push(color.r,color.g,color.b);
  }
  for (let branch=0;branch<15;branch++) {
    const angle=branch*2.39996, dx=Math.cos(angle), dz=Math.sin(angle);
    const length=2.45+(branch%4)*.24, droop=(branch%5)*.29;
    function point(t,side=0,lower=0) {
      const reach=t*length;
      return [dx*reach-dz*side,.08+Math.sin(t*Math.PI*.89)*(.64+droop*.35)-t*t*droop-lower,dz*reach+dx*side];
    }
    for (let step=0;step<22;step++) {
      const t=step/22, next=(step+1)/22, width=.027*(1.07-t);
      triangle(point(t,-width),point(t,width),point(next),stem);
      if (!step) continue;
      const vane=Math.pow(Math.sin(Math.PI*t),.8)*(.68+(branch%3)*.14);
      const leaf=green.clone().lerp(tips,t*.32+(branch%3)*.14);
      for (const side of [-1,1]) {
        const mid=point(t+.045,side*vane*.37,.033);
        const tip=point(t+.12,side*vane,.095+vane*.13);
        triangle(point(t),mid,tip,leaf);
        triangle(point(t),tip,point(t+.039,side*vane*.34,.052),leaf);
      }
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  return geometry;
}

function vegetation(land,loader) {
  const bark=new T.MeshStandardMaterial({color:0x886558,map:texture(loader,'coast-wood.jpg',T.SRGBColorSpace),roughness:.93});
  const leaves=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.78});
  const fronds=palmFronds();
  const crowns=[];
  for (const [index,[x,z,height,bend]] of palms.entries()) {
    const path=[];
    for (let i=0;i<=9;i++) {
      const t=i/9;
      path.push(new T.Vector3(x+bend*t*t,height*t,z+.34*t*t));
    }
    const curve=new T.CatmullRomCurve3(path);
    const trunk=new T.TubeGeometry(curve,21,.16,9);
    add(land,trunk,bark).castShadow=true;
    const crown=add(land,fronds,leaves,x+bend,height-.04,z+.34);
    crown.rotation.y=index*2.4;
    crown.castShadow=true;
    crowns.push(crown);
  }

  const random=generator(1410);
  const count=145;
  const grass=new T.InstancedMesh(new T.ConeGeometry(.12,.94,4),new T.MeshStandardMaterial({roughness:1}),count*7);
  const stamp=new T.Object3D();
  for (let i=0;i<count;i++) {
    const x=-8-random()*19, z=(random()-.5)*140;
    const height=.55+random()*.92;
    for (let j=0;j<7;j++) {
      stamp.position.set(x+random()*.56,.08+height*.27,z+random()*.56);
      stamp.scale.set(.12+random()*.15,height,.09+random()*.21);
      stamp.rotation.set((random()-.5)*.73,random()*6.28,(random()-.5)*.65);
      stamp.updateMatrix();
      const index=i*7+j;
      grass.setMatrixAt(index,stamp.matrix);
      grass.setColorAt(index,new T.Color(j%3===0?0x8d8151:0x6d6c3d));
    }
  }
  grass.receiveShadow=true;
  land.add(grass);
  return crowns;
}

export function buildCoast(scene) {
  const land=new T.Group();
  land.position.z=coastOffset;
  land.visible=false;
  scene.add(land);
  const loader=new T.TextureLoader();
  beachFloor(land,loader);
  const water=ocean(land);
  timber(land,loader);
  rockBreakwater(land,loader);
  const crowns=vegetation(land,loader);
  return {
    setSky(map,exposure,azimuth) {
      water.uniforms.panorama.value=map || null;
      water.uniforms.photoReady.value=Boolean(map);
      water.uniforms.exposure.value=exposure;
      water.uniforms.azimuth.value=azimuth;
    },
    update(time,visible) {
      land.visible=visible;
      if (!visible) return;
      water.uniforms.clock.value=time;
      for (const [i,crown] of crowns.entries()) {
        crown.rotation.x=Math.sin(time*1.45+i*.85)*.046;
        crown.rotation.z=Math.sin(time*.94+i*1.9)*.061;
      }
    }
  };
}
