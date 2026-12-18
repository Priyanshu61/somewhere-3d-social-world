import * as T from 'three';
import {Surface,tau,mix,shade} from './avatar-surface.js';

const smooth=T.MathUtils.smoothstep;
const cream=0xffefd2, ink=0x212e36, brass=0xf3bd72;
const signed=(n,p)=>Math.sign(n)*Math.abs(n)**p;
const sides=[-1,1];
const cloth=new T.MeshStandardMaterial({vertexColors:true,roughness:.82,side:T.DoubleSide});
const trunk=([,y])=>['hips','upperChest',smooth(y,1,1.48)];

// The shirts, sleeves, shoes and hair share the existing animated skeleton.
// Fit the clothes in standing space, after the arms have settled into their rest pose.
export function fitClothes(object,bones) {
  const names=['hips','upperChest','leftUpperArm','leftLowerArm','rightUpperArm',
    'rightLowerArm','leftFoot','rightFoot','leftLowerLeg','rightLowerLeg'];
  const indices=new Map(names.map((name,i)=>[name,i]));
  const skeleton=new T.Skeleton(names.map(name=>bones.get(name)));
  const parts=[];
  const scale=object.scale.y;
  function attach(geometry,material,name) {
    const mesh=new T.SkinnedMesh(geometry,material);
    mesh.name=name;
    mesh.rotation.y=Math.PI;
    mesh.scale.setScalar(1/scale);
    mesh.bind(skeleton,new T.Matrix4());
    mesh.castShadow=mesh.receiveShadow=true;
    mesh.boundingSphere=new T.Sphere(new T.Vector3(0,1,0),1.6);
    object.add(mesh);
    parts.push(mesh);
  }
  function clear() {
    for (const part of parts) {
      part.removeFromParent();
      part.geometry.dispose();
    }
    parts.length=0;
  }
  let last;
  return {
    dress(style) {
      const key=JSON.stringify(style);
      if (last===key) return;
      clear();
      const suit=new Surface(indices), art=new Surface(indices);
      makeTop(suit,art,style);
      for (const side of sides) {
        sleeve(suit,side,style);
        footwear(suit,side,style);
      }
      attach(suit.geometry(),cloth,'Tailored clothes');
      if (art.positions.length) attach(art.geometry(),printMaterial(),'Embroidery');
      last=key;
    },
    clear
  };
}

let prints;
function printMaterial() {
  if (prints) return prints;
  // A single small atlas for the sunset on the back and the stitched chest patches.
  const canvas=document.createElement('canvas');
  canvas.width=512;canvas.height=1024;
  const ctx=canvas.getContext('2d');
  ctx.textAlign='center';
  ctx.fillStyle='#fff1cf';
  ctx.beginPath();ctx.arc(256,252,192,0,tau);ctx.fill();
  ctx.save();
  ctx.beginPath();ctx.arc(256,252,179,0,tau);ctx.clip();
  ctx.fillStyle='#24444a';ctx.fillRect(0,0,512,512);
  const sunset=ctx.createLinearGradient(0,115,0,320);
  sunset.addColorStop(0,'#fff4b5');sunset.addColorStop(.67,'#fcad5e');sunset.addColorStop(1,'#e9674b');
  ctx.fillStyle=sunset;ctx.beginPath();ctx.arc(256,237,115,0,tau);ctx.fill();
  const path=(pts,c)=>{
    ctx.fillStyle=c;ctx.beginPath();
    for (const p of pts) ctx.lineTo(...p);
    ctx.closePath();ctx.fill();
  };
  for(const [x,y] of [[136,170],[175,136],[352,143],[378,188],[340,226]]) {
    path([[x,y-11],[x+3,y-2],[x+9,y],[x+3,y+2],[x,y+11],[x-3,y+2],[x-9,y],[x-3,y-2]],'#ffffdf');
  }
  path([[50,360],[50,283],[139,196],[239,281],[303,211],[370,285],[455,232],[460,360]],'#6d9d8e');
  path([[50,400],[50,304],[125,260],[190,294],[266,192],[332,258],[414,231],[455,295],[455,400]],'#19393d');
  path([[215,261],[266,192],[309,236],[268,220],[260,236],[253,227]],'#fff4cc');
  ctx.fillStyle='#f9e7b6';ctx.font='italic bold 64px Georgia';ctx.fillText('somewhere',256,340,325);
  ctx.fillStyle='#ec9c64';ctx.fillRect(189,361,134,6);
  ctx.restore();
  ctx.fillStyle='#203d42';ctx.beginPath();ctx.arc(256,717,166,0,tau);ctx.fill();
  ctx.lineWidth=16;ctx.strokeStyle='#fff1cf';ctx.stroke();
  ctx.fillStyle='#fff1cf';ctx.font='italic bold 275px Georgia';ctx.fillText('S',250,810);
  ctx.font='bold 87px Georgia';ctx.fillText('RAWH',256,1002);
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  texture.anisotropy=4;
  prints=new T.MeshStandardMaterial({map:texture,roughness:.94,alphaTest:.32,side:T.DoubleSide});
  return prints;
}

function patch(art,point,x,y,w,h,v0,v1) {
  const start=art.uv.length;
  art.panel(12,12,(u,v)=>point(x+(u-.5)*w,y+(v-.5)*h),0xffffff,trunk);
  for (let i=start+1;i<art.uv.length;i+=2) art.uv[i]=mix(v0,v1,art.uv[i]);
}

function makeTop(g,art,{woman,top,color,apron}) {
  const varsity=top==='casual'&&!apron, coat=top==='jacket'&&!apron;
  const formal=top==='formal'&&!apron;
  const base=woman?1.015:.988, height=woman?.576:.657;
  const dye=new T.Color(color), trim=shade(dye,.53), jet=shade(dye,.22);
  const body=apron?new T.Color(0xffefda):dye;
  const waist=woman?.174:.211;
  const chest=woman?.20:.236;
  const z=woman?-.037:-.005;
  // Width, front depth and back depth at each change in cut.
  const outline=[
    [0,waist+.014,.148,.139],[.054,waist+.027,.156,.15],
    [.13,waist+.033,.172,.163],[.285,waist+.013,.164,.142],
    [.417,waist+.017,.158,.144],[.60,chest,.172,.152],
    [.72,chest+.004,.153,.155],[.841,chest+.008,.128,.146],
    [.905,chest-.012,.106,.125],[.96,.133,.083,.107],[1,.082,.07,.074]
  ];
  function contour(a,v,extra=0) {
    const i=outline.findIndex(row=>row[0]>=v);
    const end=outline[i<0?outline.length-1:i],start=outline[Math.max(0,i-1)];
    const q=(v-start[0])/(end[0]-start[0]||1);
    const sin=Math.sin(a),cos=Math.cos(a);
    const d=cos>0?2:3;
    const roll=Math.sin(v*Math.PI);
    const fold=(roll*(.004*Math.sin(16*a+3*Math.cos(9*v))+.003*Math.cos(31*a+3*v))+
        Math.sin(58*v+sin*8)*.004*(1-smooth(v,.13,.52)))*(.15+.85*smooth(Math.abs(sin),.08,.62));
    const cut=mix(start[1],end[1],q)+extra+fold;
    const depth=mix(start[d],end[d],q)+extra+fold;
    const y=base+v*height-.035*Math.max(0,cos)*smooth(v,.83,1)+.006*Math.cos(a*4)*(1-v);
    return [signed(sin,.88)*cut, y,z+signed(cos,.89)*depth-(woman?.03:0)*smooth(v,.55,.99),
      .95+fold*7-.14*Math.pow(Math.abs(sin),5)-.09*Math.cos(v*16)];
  }
  // The chest and back details follow the surface of the garment as it bends.
  const front=(a,v,offset=.003)=>contour(a,v,offset);
  const back=(a,v)=>contour(Math.PI+a,v,.004);
  const plate=(left,right,lo,hi,offset,dye,fn=front)=>{
    const edge=(f,v)=>typeof f==='function'?f(v):f;
    g.panel(12,24,(u,t)=>{
      const v=mix(lo,hi,t);
      return fn(mix(edge(left,v),edge(right,v),u),v,offset);
    },dye,trunk);
  };
  g.panel(48,32,(u,v)=>contour(u*tau,v),body,trunk,true);
  g.panel(40,1,(u,v)=>{
    const p=contour(u*tau,0);
    return [p[0]*v,p[1]+.01*(1-v),z+(p[2]-z)*v];
  },trim,trunk,true);
  // Ribbed crew neck, with a seam just inside the lip.
  const collar=apron||formal?cream:trim;
  g.panel(44,8,(u,v)=>{
    const a=u*tau, r=Math.sin(v*Math.PI)*.012+.005;
    const p=contour(a,.952+.049*v,r);
    p[1]+=v*.017;
    return p;
  },(u,v)=>v>.58&&v<.82&&varsity?new T.Color(cream):new T.Color(collar),trunk,true);

  if (apron) {
    makeApron(g,art,front,plate,apron);
    return;
  }
  const opening=v=>formal?.035+.56*smooth(v,.24,.95):coat?.035+.28*smooth(v,.59,.99):.115+.27*smooth(v,.28,1);
  plate(v=>-opening(v),opening,.005,.968,.01,0xf7eddb);
  for (const side of sides) {
    const inner=v=>side*opening(v);
    const outer=v=>inner(v)+side*.082;
    plate(inner,outer,.016,.954,.014,trim);
    if (formal) {
      plate(inner,v=>inner(v)+side*(.25*Math.sin((v-.25)*4.5)),.25,.93,.019,shade(dye,1.33));
    }
    const seam=Array.from({length:12},(_,i)=>{
      const v=.025+i*.085;
      return front(inner(v)+side*.01,v,.018).slice(0,3);
    });
    g.cord(seam,coat?.0036:.0027,coat?0xbbab96:jet,trunk);
    // Inset welt pockets and shoulder stripes.
    const pocket=Array.from({length:6},(_,i)=>front(side*(.54+i*.049),.151+i*.032,.006));
    g.cord(pocket,.010,jet,trunk);
    g.cord(pocket.map(([x,y,z])=>[x,y+.004,z+.003]),.006,varsity?cream:dye,trunk);
    if (varsity) {
      g.cord(Array.from({length:13},(_,i)=>front(side*(1.09-i*.02),.48+i*.036,.004)),.004,cream,trunk);
    }
  }
  if (varsity||coat) {
    for (const [lo,hi,c] of [[0,.088,trim],[.025,.04,cream],[.059,.069,cream]]) {
      if (coat && c===cream) continue;
      g.panel(48,3,(u,v)=>contour(.14+u*(tau-.28),mix(lo,hi,v),c===cream?.007:.005),c,trunk);
    }
    patch(art,(a,v)=>front(a,v,.011),.631,.667,.43,.148,.116,.486);
  }
  if (varsity) {
    for (let i=0;i<6;i++) {
      const v=.12+i*.141;
      g.bead(front(opening(v)+.049,v,.019),.008,.008,.004,brass,trunk);
    }
    patch(art,back,0,.53,1.39,.54,.50,1);
  }
  if (coat) {
    const hood=(a,v)=>{
      const s=Math.sin(a), c=Math.cos(a);
      const lobes=.06*Math.sin(v*Math.PI);
      return [s*(.143+lobes),base+height-.19+.20*v+.005*c,z-.115+c*(.097+lobes),
        .86+.12*Math.cos(9*a+3*v)];
    };
    g.panel(36,14,(u,v)=>hood(u*tau,v),trim,trunk,true);
    g.cord(Array.from({length:19},(_,i)=>hood(i*tau/18,.94)),.014,dye,trunk);
    for (const side of sides) {
      const draw=Array.from({length:8},(_,i)=>front(side*(.4-.011*i),.91-i*.034,.012));
      g.cord(draw,.0033,cream,trunk);
      g.bead(draw.at(-1),.005,.012,.005,brass,trunk);
    }
  }
  if (formal) {
    for (const v of [.18,.3]) g.bead(front(-.09,v,.018),.009,.009,.005,brass,trunk);
    plate(.461,.805,.625,.643,.008,cream);
  }
}

function makeApron(g,art,front,plate,apron) {
  const body=new T.Color(apron);
  const leather=0x824126;
  plate(v=>-.59-.68*(1-smooth(v,.32,.55)),v=>.59+.68*(1-smooth(v,.32,.55)),0,.72,.01,body);
  for (const side of sides) {
    const start=v=>side*(.37+.28*smooth(v,.61,.92));
    plate(start,v=>start(v)+side*.119,.646,.966,.014,leather);
    g.bead(front(start(.67)+side*.046,.67,.023),.01,.01,.006,brass,trunk);
  }
  plate(-1.41,1.41,.298,.359,.017,leather);
  plate(-.53,.53,.055,.235,.016,shade(body,1.33));
  const label=(a,v)=>front(a,v,.021);
  if (apron===0x23564d) patch(art,label,0,.55,.73,.065,0,.105);
  else patch(art,label,0,.55,.44,.14,.116,.486);
  for (const v of [.215,.079]) g.cord(Array.from({length:11},(_,i)=>label(-.51+i*.102,v)),.0018,brass,trunk);
}

function sleeve(g,side,{woman,top,color,apron}) {
  const joint=side<0?'right':'left';
  const sleeveBones=([,y])=>[joint+'LowerArm',joint+'UpperArm',smooth(y,1.174,1.313)];
  const varsity=top==='casual'&&!apron;
  const height=woman?.62:.684, bottom=woman?.947:.93;
  const segments=[
    [0,.044],[.105,.051],[.139,.068],[.233,.071],[.345,.077],
    [.456,.077],[.534,.079],[.719,.09],[.858,.091],[.915,.078],[.965,.055],[1,.006]
  ];
  const surface=(u,v,offset=0)=>{
    const angle=u*tau;
    const i=segments.findIndex(s=>s[0]>=v);
    const [end,to]=segments[i], [start,from]=segments[Math.max(i-1,0)];
    let r=mix(from,to,(v-start)/(end-start||1))*(woman?.91:1)+offset;
    const fold=Math.sin(v*72+2*Math.cos(angle*2+v*9))*.004*Math.sin(v*Math.PI);
    r+=fold;
    const wrist=woman?.24:.283;
    const cx=side*(wrist-.017*v-.06*smooth(v,.35,.96));
    const cz=(woman?-.054:-.014)-.015*smooth(v,0,.44);
    return [cx+Math.sin(angle)*r,bottom+height*v,cz+Math.cos(angle)*r*1.09,
      .93+fold*14-.22*Math.max(0,-side*Math.sin(angle))];
  };
  const sleeveColor=varsity||apron?new T.Color(cream):new T.Color(color);
  const seam=apron?new T.Color(0xd6ad83):shade(color,.45);
  g.panel(22,32,(u,v)=>surface(u,v),sleeveColor,sleeveBones,true);
  const band=(start,end,c,r=.003)=>g.panel(24,3,(u,v)=>surface(u,mix(start,end,v),r),c,sleeveBones,true);
  band(0,.103,seam);
  if (varsity) {
    for (const x of [.022,.063]) band(x,x+.016,cream,.004);
    band(.639,.687,color);band(.702,.722,color);
  }
  if (top==='jacket') {
    band(.609,.646,seam);
    for (const v of [.16,.268,.373,.769]) band(v,v+.008,seam,.002);
  }
  if (top==='formal' || apron) band(0,.032,cream,.004);
}

function footwear(g,side,{woman,shoes,color}) {
  const foot=(side<0?'right':'left')+'Foot';
  const sneaker=shoes==='sneakers', boot=shoes==='boots';
  const leather=sneaker?0xfff7e5:boot?0x734734:0x312d31;
  const trim=sneaker?color:boot?0x42281e:0x1b1b22;
  const x=side*(woman?.13:.127),z=woman?-.069:-.016;
  function pos(dx,y,dz) {
    return [x+dx+side*.127*dz,y,z+dz-side*.127*dx];
  }
  const h=boot?.224:.148;
  // Separate tread, rubber midsole, toe box and raised ankle.
  const layers=[
    [0,.002,.069,.178,.075],[.008,.071,.074,.204,.078],[.035,.072,.074,.205,.077],
    [.046,.071,.072,.201,.076],[.064,.069,.071,.192,.075],
    [.08,.068,.07,.176,.074],[.096,.066,.068,.127,.074],
    [.118,.066,.068,.096,.073],[.142,.066,.067,.078,.071],[h+.017,boot?.084:.061,boot?.084:.061,boot?.089:.067,boot?.089:.069],
    [h+.019,.003,.003,.003,.003]
  ];
  g.panel(24,layers.length-1,(u,v,j)=>{
    const [y,w1,w2,f,b]=layers[j];
    const a=u*tau,s=Math.sin(a),c=Math.cos(a);
    return pos(signed(s,.77)*(c>0?w1:w2),y,signed(c,.73)*(c>0?f:b));
  },(u,v,j)=>new T.Color(j<=1?ink:j<4?sneaker?0xe0d9c8:0x403b39:leather),foot,true);
  if (sneaker || boot) {
    for (const flank of sides) {
      g.cord([pos(flank*.068,.056,.077),pos(flank*.067,.073,.034),
        pos(flank*.064,.113,-.034),pos(flank*.043,.111,-.066)],.009,trim,foot);
    }
    for(let i=0;i<4;i++){
      const y=.085+i*.013,dz=.143-i*.019;
      g.cord([pos(-.041,y,dz),pos(0,y+.012,dz+.012),pos(.041,y,dz)],.0037,sneaker?0xeddfce:0xc38d58,foot);
    }
    g.cord([pos(-.043,.105,-.059),pos(0,.106,-.075),pos(.043,.105,-.059)],.011,trim,foot);
  }
}
