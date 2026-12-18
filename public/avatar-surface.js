import * as T from 'three';

export const tau = Math.PI*2;
export const mix = T.MathUtils.lerp;
export const shade = (color,strength) => new T.Color(color).multiplyScalar(strength);

// Bake the panels and trim into one indexed mesh. Rows can share a bone or
// carry a continuous blend across a joint. All distances are in world units.
export class Surface {
  constructor(bones=null) {
    this.bones=bones;
    this.positions=[];
    this.colors=[];
    this.triangles=[];
    this.joints=[];
    this.weights=[];
    this.uv=[];
  }
  panel(cols,rows,sample,color,skin,closed=false) {
    const base=this.positions.length/3;
    const stride=closed ? cols : cols+1;
    const tint=typeof color==='function' ? null : new T.Color(color);
    for (let j=0;j<=rows;j++) {
      for (let i=0;i<stride;i++) {
        const u=i/cols, v=j/rows, point=sample(u,v,j);
        const c=tint || color(u,v,j,point);
        const m=point[3] ?? 1;
        this.positions.push(point[0],point[1],point[2]);
        this.colors.push(c.r*m,c.g*m,c.b*m);
        this.uv.push(u,v);
        if (this.bones) {
          const weights=typeof skin==='function' ? skin(point,u,v) : skin;
          const [a,b,w=0]=typeof weights==='string' ? [weights] : weights;
          this.joints.push(this.bones.get(a),b?this.bones.get(b):0,0,0);
          this.weights.push(1-w,w,0,0);
        }
        if (j===rows || (!closed && i===cols)) continue;
        const left=base+j*stride+i,right=base+j*stride+(i+1)%stride;
        this.triangles.push(left,right,left+stride, right,right+stride,left+stride);
      }
    }
  }
  // A closed tube follows a curve with a continuous frame, even around tight turns.
  cord(points,radius,color,skin,sides=6,steps=points.length*2) {
    const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
    path.arcLengthDivisions=steps*2;
    const frames=path.computeFrenetFrames(steps,false);
    const centers=path.getSpacedPoints(steps);
    this.panel(sides,steps,(u,v,j)=>{
      const r=typeof radius==='number' ? radius : radius(v);
      const n=frames.normals[j], b=frames.binormals[j], p=centers[j];
      const x=Math.cos(u*tau)*r, y=Math.sin(u*tau)*r;
      return [p.x+x*n.x+y*b.x,p.y+x*n.y+y*b.y,p.z+x*n.z+y*b.z];
    },color,skin,true);
  }
  bead([x,y,z],rx,ry,rz,color,skin,steps=9) {
    this.panel(steps,6,(u,v)=>{
      const a=u*tau,b=(v-.5)*Math.PI;
      return [x+rx*Math.sin(a)*Math.cos(b),y+ry*Math.sin(b),z+rz*Math.cos(a)*Math.cos(b)];
    },color,skin,true);
  }
  geometry() {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.positions,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.colors,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2));
    if (this.bones) {
      g.setAttribute('skinIndex',new T.Uint16BufferAttribute(this.joints,4));
      g.setAttribute('skinWeight',new T.Float32BufferAttribute(this.weights,4));
    }
    g.setIndex(this.triangles);
    g.computeVertexNormals();
    return g;
  }
}
