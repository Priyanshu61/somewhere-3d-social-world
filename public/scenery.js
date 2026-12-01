import * as T from 'three';

function randomSource(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function texture(size, paint, repeat = false) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  paint(canvas.getContext('2d'), size);
  const result = new T.CanvasTexture(canvas);
  result.colorSpace = T.SRGBColorSpace;
  if (repeat) result.wrapS = result.wrapT = T.RepeatWrapping;
  result.anisotropy = 4;
  return result;
}

export function makeSky(scene) {
  const uniforms = {
    zenith: {value:new T.Color('#437fac')},
    horizon: {value:new T.Color('#c5dfe2')},
    cloud: {value:new T.Color('#f6f7ef')},
    cloudShade: {value:new T.Color('#7798ad')},
    sunlight: {value:new T.Color('#fff0c2')},
    sunDirection: {value:new T.Vector3(-35, 50, 15).normalize()},
    cloudOffset: {value:0},
    cloudDetail: {value:4},
    glow: {value:.28}
  };
  const material = new T.ShaderMaterial({
    uniforms, side:T.BackSide, depthWrite:false, fog:false,
    vertexShader:`
      varying vec3 direction;
      void main() {
        direction = position;
        vec4 projected = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = projected.xyww;
      }`,
    fragmentShader:`
      varying vec3 direction;
      uniform vec3 zenith, horizon, cloud, cloudShade, sunlight, sunDirection;
      uniform float cloudOffset, glow;
      uniform int cloudDetail;
      float hash(vec2 p) {
        p = fract(p * vec2(.1031,.1030));
        p += dot(p, p.yx + 33.33);
        return fract((p.x + p.y) * p.x);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), f.x),
          mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
      }
      float cloudDensity(vec2 p) {
        float value = 0.0, weight = .54;
        for (int i=0; i<5; i++) {
          if (i >= cloudDetail) break;
          value += noise(p) * weight;
          p = mat2(1.7, 1.12, -1.12, 1.7) * p + vec2(11.1, 19.6);
          weight *= .49;
        }
        return value;
      }
      void main() {
        vec3 ray = normalize(direction);
        float height = max(0.0, ray.y);
        vec3 color = mix(horizon, zenith, pow(height, .65));
        float sunFacing = max(0.0, dot(ray, sunDirection));
        color += sunlight * glow * (pow(sunFacing, 16.0) + .50 * pow(sunFacing, 250.0));
        if (ray.y > .015) {
          vec2 field = ray.xz / (.28 + ray.y) * 3.4 + vec2(cloudOffset + 4.6, -3.8);
          float density = cloudDensity(field);
          float coverage = smoothstep(.46, .65, density) * smoothstep(.018,.15,height);
          float lit = smoothstep(.44, .70, density + .07 * noise(field * .62));
          vec3 cloudColor = mix(cloudShade, cloud, lit);
          color = mix(color, cloudColor, coverage);
        }
        gl_FragColor = vec4(color,1.0);
        #include <colorspace_fragment>
      }`
  });
  const sky = new T.Mesh(new T.SphereGeometry(320, 28, 16), material);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);
  return uniforms;
}

export function makeTerrainMaterial() {
  const random = randomSource(7163);
  const soil = texture(512, (ctx, size) => {
    ctx.fillStyle = '#718653';
    ctx.fillRect(0, 0, size, size);
    const patchColors = ['#4d714341','#a4a66761','#7d914d80','#404d2a33','#baa66c57'];
    for (let i = 0; i < 120; i++) {
      const x = random()*size, y = random()*size, radius = 11+random()*34;
      for (const u of [-size,0,size]) for (const v of [-size,0,size]) {
        const cx = x+u, cy = y+v;
        if (cx+radius < 0 || cy+radius < 0 || cx-radius > size || cy-radius > size) continue;
        const patch = ctx.createRadialGradient(cx,cy,0,cx,cy,radius);
        patch.addColorStop(0, patchColors[i%patchColors.length]);
        patch.addColorStop(1, '#657f4300');
        ctx.fillStyle = patch;
        ctx.fillRect(cx-radius,cy-radius,radius*2,radius*2);
      }
    }
    const blades = ['#253c2244','#adc47f60','#4b662855','#cfb67538','#6a8a4e77'];
    ctx.lineWidth = .8;
    for (let i = 0; i < 18000; i++) {
      const x = random()*size, y = random()*size;
      ctx.strokeStyle = blades[i%blades.length];
      ctx.beginPath();
      ctx.moveTo(x,y);
      ctx.lineTo(x+(random()-.46)*4,y-1-random()*5);
      ctx.stroke();
    }
  }, true);
  soil.repeat.set(14,14);
  return new T.MeshStandardMaterial({map:soil,roughness:1,envMapIntensity:.22});
}

function makeBark() {
  const random = randomSource(245);
  const map = texture(256, (ctx, size) => {
    ctx.fillStyle = '#66513c';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 460; i++) {
      const x = random()*size, y = random()*size, height=24+random()*115;
      ctx.strokeStyle = ['#382d2580','#89704d85','#a28b642e','#2e271931'][i%4];
      ctx.lineWidth = .4+random()*2.5;
      for (const offset of [-size,0,size]) {
        ctx.beginPath();
        ctx.moveTo(x,y+offset);
        ctx.bezierCurveTo(x-3,y+height*.3+offset,x+4,y+height*.65+offset,x-1,y+height+offset);
        ctx.stroke();
      }
    }
  }, true);
  return new T.MeshStandardMaterial({map,bumpMap:map,bumpScale:.035,roughness:.94,envMapIntensity:.12});
}

function makeLeaves(fillCanopy = false) {
  const random = randomSource(24);
  return texture(128, (ctx,size) => {
    if (fillCanopy) {
      ctx.fillStyle = '#496335';
      ctx.fillRect(0,0,size,size);
    }
    // One textured spray, reused on small cutout planes at each crown edge.
    for (let i = 0; i < 230; i++) {
      const angle=random()*Math.PI*2, radius=Math.sqrt(random())*size*.44;
      const x=size*.5+Math.cos(angle)*radius, y=size*.5+Math.sin(angle)*radius*.86;
      const tint=(random()*36)|0;
      ctx.save();
      ctx.translate(x,y);
      ctx.rotate(angle + (random()-.5)*1.6);
      ctx.fillStyle='rgb('+(65+tint)+','+(101+tint)+','+(37+Math.round(tint*.6))+')';
      ctx.beginPath();
      const length=3.5+random()*5, width=1.4+random()*2.2;
      ctx.moveTo(-length,0);
      ctx.quadraticCurveTo(0,width*2.2,length,0);
      ctx.quadraticCurveTo(0,-width*1.7,-length,0);
      ctx.fill();
      ctx.strokeStyle='#c4d59355';
      ctx.lineWidth=.5;
      ctx.beginPath();ctx.moveTo(-length*.8,0);ctx.lineTo(length*.6,0);ctx.stroke();
      ctx.restore();
    }
  });
}

export function makeVegetation(scene, destinations, hills) {
  const random = randomSource(126051);
  const treeTransforms = [];
  const crownTransforms = [];
  const sprayTransforms = [];
  const transform = new T.Object3D();
  const bark = makeBark();
  const leafMap = makeLeaves();
  const crownMaterial = new T.MeshStandardMaterial({
    color:0xffffff, map:makeLeaves(true), vertexColors:true, roughness:.98, envMapIntensity:.2
  });
  const sprayMaterial = new T.MeshStandardMaterial({
    map:leafMap, side:T.DoubleSide, alphaTest:.46, roughness:1, envMapIntensity:.18
  });
  const crownShape = new T.SphereGeometry(1, 12, 8);
  const positions = crownShape.attributes.position;
  const colors = [];
  const bottom = new T.Color(0x4a6241), top = new T.Color(0xe4edab);
  for (let i=0;i<positions.count;i++) {
    const x=positions.getX(i), y=positions.getY(i), z=positions.getZ(i);
    const scale=1+Math.sin(x*13+y*17)*Math.cos(z*13)*.15 + Math.sin(z*18+y*12)*.06;
    positions.setXYZ(i,x*scale,y*scale,z*scale);
    const shade=bottom.clone().lerp(top,(y*.5+.5)*(.78+.17*Math.sin(x*10+z*8)**2));
    colors.push(shade.r,shade.g,shade.b);
  }
  crownShape.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  crownShape.computeVertexNormals();
  const trunkShape = new T.CylinderGeometry(.56,1,1,8);
  const sprayShape = new T.PlaneGeometry(1,1);
  const treeTints = [0xf2f0d7, 0xe4edc6, 0xc8dba1, 0xeee4b0, 0xc2d9aa];
  const up = new T.Vector3(0,1,0);

  function branch(start, end, radius) {
    const axis = end.clone().sub(start);
    transform.position.copy(start).lerp(end,.5);
    transform.scale.set(radius,axis.length(),radius);
    transform.quaternion.setFromUnitVectors(up,axis.normalize());
    transform.updateMatrix();
    treeTransforms.push(transform.matrix.clone());
  }
  function crown(center, radius, tint) {
    transform.position.copy(center);
    transform.rotation.set(.1,random()*6.28,0);
    transform.scale.set(radius*1.12,radius*(.71+random()*.26),radius);
    transform.updateMatrix();
    crownTransforms.push({matrix:transform.matrix.clone(),tint});
    for (let i=0;i<7;i++) {
      const angle=(i/7+random()*.14)*Math.PI*2;
      const spread = radius*(.72+random()*.24);
      transform.position.set(center.x+Math.cos(angle)*spread,
        center.y+(random()-.35)*radius, center.z+Math.sin(angle)*spread);
      transform.rotation.set(-.3-random()*.9,angle + Math.PI*.5,(random()-.5)*.8);
      transform.scale.setScalar(radius*(.65+random()*.75));
      transform.updateMatrix();
      sprayTransforms.push({matrix:transform.matrix.clone(),tint});
    }
  }
  function tree(x,z,k=1) {
    const base = new T.Vector3(x,0,z);
    const yaw=random()*Math.PI*2;
    const elbow = new T.Vector3(x+.10*k,2.4*k,z-.12*k);
    const tip = new T.Vector3(x-.14*k,4.15*k,z+.18*k);
    const tint = new T.Color(treeTints[(random()*treeTints.length)|0]);
    branch(base,elbow,.29*k);
    branch(elbow,tip,.16*k);
    crown(tip.clone().add(new T.Vector3(0,.38*k,0)),1.27*k,tint);
    for (let i=0;i<5;i++) {
      const angle = yaw+i*2.399963, radius = (.72+random()*.47)*k;
      const end = new T.Vector3(x+Math.cos(angle)*radius,(2.98+i*.22)*k,z+Math.sin(angle)*radius);
      branch(i<3?elbow:elbow.clone().lerp(tip,.44),end,(.12-i*.011)*k);
      crown(end,(.91+random()*.31)*k,tint);
    }
  }

  function instances(geometry, material, placements, shadow) {
    const mesh = new T.InstancedMesh(geometry, material, placements.length);
    placements.forEach((placement,i) => {
      mesh.setMatrixAt(i,placement.matrix || placement);
      if (placement.tint) mesh.setColorAt(i,placement.tint);
    });
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    scene.add(mesh);
    return mesh;
  }

  function grassGeometry() {
    const geometry = new T.BufferGeometry();
    const vertices=[], colors=[];
    const dark = new T.Color(0x566c35), light = new T.Color(0xe2e9b8);
    for(let i=0;i<5;i++) {
      const angle=i*2.399963, dx=Math.cos(angle), dz=Math.sin(angle);
      const x=dx*.045, z=dz*.045, w=.015+random()*.012, height=.11+random()*.14;
      const left=[x+dz*w,0,z-dx*w], right=[x-dz*w,0,z+dx*w];
      const bend=[x+dx*.035,height*.55,z+dz*.035];
      const tip=[x+dx*.115,height,z+dz*.115];
      vertices.push(...left,...right,...bend, ...right,...tip,...bend);
      for(const c of [dark,dark,light,dark,light,light]) colors.push(c.r,c.g,c.b);
    }
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    geometry.computeVertexNormals();
    return geometry;
  }

  let sprays, grass;
  function finish() {
    instances(trunkShape,bark,treeTransforms,true);
    instances(crownShape,crownMaterial,crownTransforms,true);
    sprays=instances(sprayShape,sprayMaterial,sprayTransforms,false);
    const tufts = [];
    const shades = [0xb1c386,0x82995a,0xa6ac6d,0xc2cf91,0x8eaa6c].map(hex=>new T.Color(hex));
    const places = Object.values(destinations);
    for(let i=0;i<18000;i++) {
      const x=(random()-.5)*138, z=(random()-.5)*132;
      const onStreet=(Math.abs(z)<56 && [-30,0,30].some(road=>Math.abs(x-road)<4.55)) ||
        (Math.abs(x)<38 && [-24,3,30].some(road=>Math.abs(z-road)<4.55));
      if (onStreet || places.some(place=>Math.abs(x-place.x)<6.8 && Math.abs(z-place.z)<7.4) ||
          hills.some(([hx,hz])=>Math.abs(x-hx)<6.1 && Math.abs(z-hz)<6.1)) continue;
      addTuft(x,-.047,z);
    }
    const park = destinations.park;
    for(let i=0;i<750;i++) {
      const x=(random()-.5)*12.2,z=(random()-.5)*12.2;
      if(Math.abs(x)<1.72 || (Math.abs(z)<1.05 && Math.abs(x)<3.5)) continue;
      addTuft(x+park.x,.097,z+park.z);
    }
    function addTuft(x,y,z) {
      transform.position.set(x,y,z);
      transform.rotation.set(0,random()*Math.PI*2,0);
      const scale=.65+random()*.9;
      transform.scale.set(scale,scale,scale);
      transform.updateMatrix();
      tufts.push({matrix:transform.matrix.clone(),tint:shades[(random()*shades.length)|0]});
    }
    const material = new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,
      roughness:.98,envMapIntensity:.15});
    grass=instances(grassGeometry(),material,tufts,false);
  }

  function quality(preset) {
    if (!grass || !sprays) return;
    grass.count = preset==='low'?0:Math.floor((preset==='high'?1:.6)*grass.instanceMatrix.count);
    sprays.count = preset==='low'?0:sprays.instanceMatrix.count;
  }
  return {tree,finish,quality};
}
