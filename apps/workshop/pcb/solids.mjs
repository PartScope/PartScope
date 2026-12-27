// One factory instance per board. No project shares geometry, material atlases or stock placements.
import {Vector2,ShapeUtils} from 'three'
import {project} from '../lib/spatial.js'
import {readFileSync} from 'node:fs'
// An inset on the short side of a fillet can run backwards, even at a
// radius smaller than half the extrusion height. Bound its travel against
// every corresponding segment before triangulating the faces and bevels.
export function insetLimit(outline,offset) {
 let gain=1
 for(let i=0;i<outline.length;i++){
  const j=(i+1)%outline.length,x=outline[j][0]-outline[i][0],y=outline[j][1]-outline[i][1]
  const q=(offset[j][0]-offset[i][0])*x+(offset[j][1]-offset[i][1])*y
  const sq=x*x+y*y
  if(sq>0&&q<sq*.1)gain=Math.min(gain,.90*sq/(sq-q))
 }
 return gain
}
export function drawingSpace(dimensions,surfaces,survey){
 // Local dimensions in millimetres. X right, Y down from PCB top edge, Z out of component face.
 // The writer reflects Y and reverses winding once to produce right-handed, metre-based glTF.
 const {L,T,zShift,ww,hh}=dimensions
 const {swatch,texcoord,letter}=surfaces
 const PI=Math.PI,TAU=2*PI,deg=x=>x*PI/180
 const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]]
 const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
 const mul=(a,r)=>[a[0]*r,a[1]*r,a[2]*r]
 const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
 const unit=a=>mul(a,1/(Math.sqrt(dot(a,a))||1))
 const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
 const up=[0,0,1],down=[0,0,-1]
 const rot2=([x,y],a,cx=0,cy=0)=>[cx+x*Math.cos(a)-y*Math.sin(a),cy+x*Math.sin(a)+y*Math.cos(a)]
 const round=(v,n=4)=>+v.toFixed(n)
 const arc=(x,y,r,n=24,from=0,to=TAU,closed=true)=>Array.from({length:n+(closed?0:1)},(_,i)=>[x+Math.cos(from+(to-from)*i/n)*r,y+Math.sin(from+(to-from)*i/n)*r])
 const rect=(x,y,w,h,r=0,n=3,a=0)=>{
  r=Math.min(w*.498,h*.498,r)
  const points=[]
  for(let i=0;i<4;i++){
   const p=i===0||i===3?1:-1,q=i<2?1:-1
   const u=p*(w*.5-r),v=q*(h*.5-r)
   if(r>0)points.push(...arc(u,v,r,n,i*PI/2,(i+1)*PI/2,false));else points.push([u,v])
  }
  return points.map(pt=>rot2(pt,a,x,y))
 }
 const frame=(o,a,b,c)=>({
  p:([u,v,w])=>[o[0]+a[0]*u+b[0]*v+c[0]*w,o[1]+a[1]*u+b[1]*v+c[1]*w,o[2]+a[2]*u+b[2]*v+c[2]*w],
  n:([u,v,w])=>[a[0]*u+b[0]*v+c[0]*w,a[1]*u+b[1]*v+c[1]*w,a[2]*u+b[2]*v+c[2]*w]
 })
 const plane=(x,y,z=0,a=0,back=false)=>frame([x,y,z],[Math.cos(a),Math.sin(a),0],[Math.sin(a)*(back?1:-1),Math.cos(a)*(back?-1:1),0],back?down:up)
 const left=(x,y,z)=>frame([x,y,z],[0,1,0],[0,0,-1],[-1,0,0])
 const right=(x,y,z)=>frame([x,y,z],[0,-1,0],[0,0,-1],[1,0,0])
 const join=(a,b)=>!b?a:!a?b:{p:v=>a.p(b.p(v)),n:v=>a.n(b.n(v))}
 const signed=P=>P.reduce((r,[x,y],i)=>{const [u,v]=P[(i+1)%P.length];return r+x*v-y*u},0)
 const reduce=(pts,reverse)=>{
  let a=pts.filter(([x,y],i)=>{const q=pts[(i+1)%pts.length];return Math.abs(x-q[0])+Math.abs(y-q[1])>1e-7})
  if((signed(a)<0)!==reverse)a=a.slice().reverse()
  return a
 }
 const normals2=P=>P.map(([x,y],i)=>{
  const [u,v]=P[(i+1)%P.length],dx=u-x,dy=v-y,d=Math.hypot(dx,dy)||1
  return [dy/d,-dx/d,0]
 })
 const inset=(P,N,d)=>P.map(([x,y],i)=>{
  const a=N[(i+P.length-1)%P.length],b=N[i],s=d/Math.max(.12,1+dot(a,b))
  return [x-(a[0]+b[0])*s,y-(a[1]+b[1])*s]
 })
 const refs=survey?.refs??JSON.parse(readFileSync('aux/refs.json'))
 const reg=survey?.reg??JSON.parse(readFileSync('aux/registration.json'))
 const units=[],unitMap=new Map()
 class Faces{
  constructor(own,m){
   this.own=own;this.m=m;this.pos=[];this.nor=[];this.idx=[];this.uv=[];this.uvUsed=false
   if(!swatch[m])throw Error('Missing material '+m)
  }
  v(p,n,uv){
   const o=this.own,f=o.f
   if(f){p=f.p(p);n=f.n(n)}
   const j=this.pos.length/3
   this.pos.push(...p);this.nor.push(...n)
   const t=uv||texcoord(this.m,p,n)
   if(t){this.uvUsed=true;this.uv.push(...t)}
   for(let k=0;k<3;k++){
    if(p[k]<o.low[k])o.low[k]=p[k]
    if(p[k]>o.high[k])o.high[k]=p[k]
   }
   return j
  }
  quad(a,b,c,d,normal,adjusted,uv){
   const q=cross(sub(b,a),sub(d,a))
   if(dot(q,q)<1e-22)return
   const n=normal||unit(q),k=this.pos.length/3
   this.v(a,adjusted?.[0]||n,uv?.[0]);this.v(b,adjusted?.[1]||n,uv?.[1])
   this.v(c,adjusted?.[2]||n,uv?.[2]);this.v(d,adjusted?.[3]||n,uv?.[3])
   if(normal&&dot(n,q)<0)this.idx.push(k,k+2,k+1,k,k+3,k+2)
   else this.idx.push(k,k+1,k+2,k,k+2,k+3)
  }
 }
 class Part{
  constructor(id,name,kind,material,ref,detail,options={}){
   if(unitMap.has(id))throw Error('Duplicate '+id)
   this.id=id;this.name=name;this.kind=kind;this.material=material;this.ref=ref;this.detail=detail
   this.base={id,name,kind,material,proof:refs[ref],detail,level:options.level||'observed',side:'front',parent:id==='PCB'?'':'PCB',explode:[0,0,0],hotspot:!!options.description,description:'',physical:true,...options}
   this.low=[Infinity,Infinity,Infinity];this.high=[-Infinity,-Infinity,-Infinity];this.faces=new Map()
   if(!refs[ref])throw Error(id+' unknown evidence '+ref)
   unitMap.set(id,this);units.push(this)
  }
  at(f,task){const old=this.f;this.f=join(old,f);try{return task(this)}finally{this.f=old}}
  mesh(m){if(!this.faces.has(m))this.faces.set(m,new Faces(this,m));return this.faces.get(m)}
  // Local geometry in this authoring layer has Y down. Reflect the library's
  // Y-up coordinates here and reverse winding once. write.mjs converts back.
  stock(key,groups,finish){
   for(const g of groups){
    const m=finish[g.key]
    if(!m)throw Error('Unspecified material for '+key+' / '+g.key)
    const face=this.mesh(m),base=face.pos.length/3
    for(let j=0;j<g.p.length;j+=3)face.v([g.p[j],-g.p[j+1],g.p[j+2]],[g.n[j],-g.n[j+1],g.n[j+2]])
    for(let j=0;j<g.i.length;j+=3)face.idx.push(base+g.i[j],base+g.i[j+2],base+g.i[j+1])
   }
   return this
  }
  // Contoured stock with real apertures, bevelled top/bottom and face-weighted side shading.
  plate(m,outline,z,d,r=0,holes=[],options={}){
   const paths=[outline,...holes].map((p,i)=>reduce(p,i>0))
   if(!paths.every(P=>P.length>=3)||d<=0)throw Error('invalid profile '+this.id)
   r=Math.min(d*.48,r)
   const N=paths.map(normals2)
   let inner=r>0?paths.map((p,i)=>inset(p,N[i],r)):paths
   if(r>0){
    const limit=paths.reduce((v,p,i)=>Math.min(v,insetLimit(p,inner[i])),1)
    if(limit<1){
     r*=limit
     inner=paths.map((p,i)=>inset(p,N[i],r))
    }
   }
   const [h,...rings]=inner.map(p=>p.map(v=>new Vector2(v[0],v[1])))
   const triangles=ShapeUtils.triangulateShape(h,rings)
   const ps=inner.flat(),zz=z+d
   for(const side of [1,-1]){
    const face=this.mesh(side>0?options.top||m:options.bottom||m)
    const off=face.pos.length/3
    for(const p of ps)face.v([p[0],p[1],side>0?zz:z],side>0?up:down)
    for(const [a,b,c]of triangles){
     if(side>0)face.idx.push(off+a,off+b,off+c)
     else face.idx.push(off+a,off+c,off+b)
    }
   }
   const face=this.mesh(m),edge=this.mesh(options.edge||m)
   paths.forEach((P,l)=>{
    const A=inner[l],n=N[l],count=P.length
    const smooth=(i,j)=>dot(n[i],n[j])>.6?unit(add(n[i],n[j])):n[i]
    for(let i=0;i<count;i++){
     const j=(i+1)%count,x=smooth(i,(i+count-1)%count),y=smooth(i,j)
     const a=[...P[i],z+r],b=[...P[j],z+r],c=[...P[j],zz-r],e=[...P[i],zz-r]
     face.quad(a,b,c,e,n[i],[x,y,y,x])
     if(r>0){
      edge.quad(e,c,[...A[j],zz],[...A[i],zz],unit(add(n[i],up)),[x,y,up,up])
      edge.quad([...A[i],z],[...A[j],z],b,a,unit(add(n[i],down)),[down,down,y,x])
     }
    }
   })
   return this
  }
  box(m,x,y,z,w,h,d,r=0,a=0){
   if(!(w>0&&h>0&&d>0))throw Error('bad box '+this.id+' '+[x,y,z,w,h,d])
   r=Math.min(w*.45,h*.45,d*.45,r)
   const b=this.mesh(m)
   const outer=rect(x,y,w,h,0,0,a)
   const edges=normals2(outer)
   const bottom=outer.map(p=>[...p,z]),top=outer.map(p=>[...p,z+d])
   if(!r){
    b.quad(...bottom,down);b.quad(...top,up)
    for(let i=0;i<4;i++){
     const j=(i+1)%4
     b.quad(bottom[i],bottom[j],top[j],top[i],edges[i])
    }
    return this
   }
   // Three vertices at each corner, with the normal of the nearest large planar face.
   const c=rect(x,y,w-r*2,h-r*2,0,0,a)
   const ids=[[],[]]
   for(let v=0;v<2;v++)for(let i=0;i<4;i++){
    const n=edges[i],p=edges[(i+3)%4],height=v?z+d-r:z+r
    const og=[...c[i],height]
    const group=[b.v([...c[i],v?z+d:z],v?up:down),b.v(add(og,mul(p,r)),p),b.v(add(og,mul(n,r)),n)]
    ids[v].push(group)
   }
   const tri=(a,b1,c)=>{
    b.idx.push(a,b1,c)
   }
   const quad=(a,b,c,d)=>{tri(a,b,c);tri(a,c,d)}
   quad(...ids[0].map(g=>g[0]).reverse());quad(...ids[1].map(g=>g[0]))
   for(let i=0;i<4;i++){
    const j=(i+1)%4,A=ids[0][i],B=ids[0][j],C=ids[1][j],D=ids[1][i]
    quad(A[2],B[1],C[1],D[2])
    quad(A[1],A[2],D[2],D[1])
    quad(A[0],B[0],B[1],A[2])
    quad(D[2],C[1],C[0],D[0])
    tri(A[0],A[2],A[1]);tri(D[0],D[1],D[2])
   }
   return this
  }
  // Revolve a machined profile. The profile proceeds outside-up, then inside-down.
  turn(m,x,y,profile,n=24,start=0){
   const bucket=this.mesh(m)
   const angles=Array.from({length:n},(_,i)=>[Math.cos(TAU*i/n+start),Math.sin(TAU*i/n+start)])
   for(let a=1;a<profile.length;a++){
    const [ra,ha]=profile[a-1],[rb,hb]=profile[a]
    const d=unit([hb-ha,0,ra-rb])
    if((!ra&&!rb)||!(d[0]||d[2]))continue
    const first=[],second=[]
    for(const [c,s] of angles){
     const axis=[d[0]*c,d[0]*s,d[2]]
     first.push(!ra&&first.length?first[0]:bucket.v([x+ra*c,y+ra*s,ha],axis))
     second.push(!rb&&second.length?second[0]:bucket.v([x+rb*c,y+rb*s,hb],axis))
    }
    for(let i=0;i<n;i++){
     const j=(i+1)%n
     if(ra)bucket.idx.push(first[i],first[j],second[j])
     if(rb)bucket.idx.push(first[i],second[j],second[i])
    }
   }
   return this
  }
  cyl(m,x,y,z,r,d,n=20,e=0,inner=0){
   e=Math.min(e,d*.43,(r-inner)*.42)
   if(!(r>inner&&d>0))throw Error('bad cylinder '+this.id)
   return this.turn(m,x,y,[[inner,z],[r-e,z],[r,z+e],[r,z+d-e],[r-e,z+d],[inner,z+d],[inner,z]],n)
  }
  // Sweep a cross-section with continuous shading across bends.
  tube(m,path,r,seg=8){
   const F=this.mesh(m),p=path.filter((a,i)=>!i||Math.hypot(...sub(a,path[i-1]))>1e-6)
   let basis,prev=[]
   for(let i=0;i<p.length;i++){
    const dir=unit(sub(p[Math.min(i+1,p.length-1)],p[Math.max(0,i-1)]))
    if(!basis||Math.abs(dot(basis,dir))>.995)basis=Math.abs(dir[2])<.98?[0,0,1]:[1,0,0]
    const B=unit(cross(dir,basis));basis=unit(cross(B,dir))
    const cur=[]
    for(let j=0;j<seg;j++){
     const t=TAU*j/seg,n=add(mul(basis,Math.cos(t)),mul(B,Math.sin(t)))
     cur.push(F.v(add(p[i],mul(n,r)),n))
    }
    if(i===0||i===p.length-1){
     const center=F.v(p[i],mul(dir,i?1:-1))
     for(let a=0;a<seg;a++){
      const b=(a+1)%seg
      F.idx.push(center,cur[i?a:b],cur[i?b:a])
     }
    }
    if(i)for(let a=0;a<seg;a++){
     const b=(a+1)%seg
     F.idx.push(prev[a],prev[b],cur[b],prev[a],cur[b],cur[a])
    }
    prev=cur
   }
   return this
  }
  strip(m,x1,y1,x2,y2,z,w,t=.04,r=0){
   return this.box(m,(x1+x2)/2,(y1+y2)/2,z,Math.hypot(x2-x1,y2-y1),w,t,r,Math.atan2(y2-y1,x2-x1))
  }
  screw(x,y,z,r=1.85,t=.89,m='steel',drive='cross',angle=.21){
   const bit=drive==='hex'?arc(x,y,r*.41,6,angle,angle+TAU):[[1,.26],[.26,.26],[.26,1],[-.26,1],[-.26,.26],[-1,.26],[-1,-.26],[-.26,-.26],[-.26,-1],[.26,-1],[.26,-.26],[1,-.26]].map(([u,v])=>rot2([u*r*.57,v*r*.57],angle,x,y))
   this.cyl('shadow',x,y,z,r*.95,t*.45,16)
   this.plate(m,arc(x,y,r,24),z+t*.35,t*.65,Math.min(.11,r*.07),[bit])
   this.cyl(m,x,y,z+.04,r*1.055,t*.28,24,.05,r*.85)
   return this
  }
  graphic(m,quad,uv=[[0,0],[1,0],[1,1],[0,1]]){
   const [a,b,c,d]=quad
   this.mesh(m).quad(a,b,c,d,unit(cross(sub(b,a),sub(d,a))),null,uv);return this
  }
  print(text,x,y,z,w,h,opt={}){
   const {m,uv}=letter(text,opt)
   const path=rect(x,y,w,h,0,0,opt.angle||0).map(a=>[...a,z])
   this.graphic(m,[path[2],path[3],path[0],path[1]],uv)
   return this
  }
  item(){
   const [x,y,z]=mul(add(this.low,this.high),.5)
   const [w,h,d]=sub(this.high,this.low)
   if(![w,h,d,x,y,z].every(Number.isFinite)||Math.min(w,h,d)<=.00099)throw Error('bad part '+this.id)
   const out={...this.base,x:round(x+L),y:round(y+T),z:round(z+zShift),w:round(w),h:round(h),d:round(d),angle:0}
   // Project the measured footprint back to the original evidence plane for an editable crop.
   if(reg[this.ref]){
    const G=reg[this.ref].inverse
    const [a,b]=project(G,[out.x,out.y])
    const cornerPairs=[[1,1],[1,-1],[-1,1],[-1,-1]].map(([wx,wy])=>project(G,[out.x+wx*w*.5,out.y+wy*h*.5]))
    const rx=Math.max(...cornerPairs.map(v=>Math.abs(v[0]-a))),ry=Math.max(...cornerPairs.map(v=>Math.abs(v[1]-b)))
    const limit=reg[this.ref].size||dimensions.referenceSize?.[this.ref]||dimensions.referenceSize?.default
    if(!limit)throw Error('Source image dimensions missing for '+this.ref)
    let box=[a-rx,b-ry,2*rx,2*ry]
    // Keep the evidence centred on the projected part even for mild perspective.
    for(let k=0;k<4;k++){
     const [x0,y0,dx,dy]=box
     const mid=mul([...project(reg[this.ref].H,[x0,y0]),0],.25)
     for(const q of [[x0+dx,y0],[x0,y0+dy],[x0+dx,y0+dy]]){
      const pt=project(reg[this.ref].H,q)
      mid[0]+=pt[0]*.25;mid[1]+=pt[1]*.25
     }
     const t=project(G,[out.x*2-mid[0],out.y*2-mid[1]])
     box[0]+=t[0]-a;box[1]+=t[1]-b
    }
    // The axis-aligned box can include an extra pixel at an oblique corner.
    // Clip just that sub-pixel border to the recorded photograph. A missing
    // piece of the product still fails here or at the registration gate.
    for(let k=0;k<2;k++){
     const edge=box[k]+box[k+2]
     if(edge>limit[k]&&edge-limit[k]<1)box[k+2]=limit[k]-box[k]-.0001
     if(box[k]<0&&box[k]>-1){box[k+2]+=box[k];box[k]=0}
    }
    if(box[0]+box[2]>limit[0]||box[1]+box[3]>limit[1]||box[0]<0||box[1]<0)throw Error('crop '+this.id+' '+box)
    out.sourceBox=box.map(v=>round(v))
   }
   return out
  }
 }
 const create=(id,name,kind,material,proof,note,description='',more={})=>new Part(id,name,kind,material,proof,note,{description,...more})
 function holesList(xs){return xs.map(([x,y,r,n=28])=>arc(x,y,r,n))}
 function clean(){
  for(const u of units){for(const g of u.faces.values()){
   if(g.uvUsed&&g.uv.length*3!==g.pos.length*2)throw Error('UV count '+u.id+' '+g.m)
   if(!g.pos.length||!g.idx.length)continue
   if(!g.pos.every(Number.isFinite)||!g.nor.every(Number.isFinite))throw Error('mesh values '+u.id+' '+g.m)
  }}
 }
 return {PI,TAU,deg,add,sub,mul,dot,unit,cross,rot2,round,arc,rect,frame,plane,left,right,units,unitMap,Part,create,holesList,clean}
}
