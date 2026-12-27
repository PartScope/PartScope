// Isolated board geometry. A port insertion gauge does not test the
// inside lip against hardware installed behind the PCB. Use the actual
// translated indexed triangles. Coordinates and output are in millimetres.
import {Box3,Plane,Vector3} from 'three'
import {readHeader} from '../../glb.mjs'
import {need} from '../../util.mjs'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'

const epsilon=.0001
const point=(a,b,t)=>a.clone().lerp(b,t)
function cut(tri,plane){
 const d=tri.map(p=>plane.distanceToPoint(p))
 // Coplanar contact and contact along one edge are allowed. Do not
 // inflate either surface by a halo or accept AABB overlap as a clash.
 if(Math.min(...d)>=-epsilon||Math.max(...d)<=epsilon)return
 const segment=[]
 for(let i=0;i<3;i++){
  const j=(i+1)%3
  if((d[i]>0)!==(d[j]>0))segment.push(point(tri[i],tri[j],d[i]/(d[i]-d[j])))
 }
 if(segment.length===2)return segment
}
export function throughFace(a,b){
 const onA=cut(a,new Plane().setFromCoplanarPoints(...b))
 if(!onA)return
 const onB=cut(b,new Plane().setFromCoplanarPoints(...a))
 if(!onB)return
 const delta=onA[1].clone().sub(onA[0]),length=delta.length()
 if(length<=epsilon)return
 const [x,y]=onB.map(v=>v.sub(onA[0]).dot(delta)/length)
 const lo=Math.max(0,Math.min(x,y)),hi=Math.min(length,Math.max(x,y))
 if(hi-lo>epsilon)return point(onA[0],onA[1],(lo+hi)/(2*length)).toArray().map(v=>+v.toFixed(5))
}
export function tree(faces){
 const box=new Box3()
 for(const f of faces)box.union(f.box)
 if(faces.length<12)return {box,faces}
 const d=box.getSize(new Vector3()).toArray(),axis=['x','y','z'][d.indexOf(Math.max(...d))]
 faces.sort((a,b)=>a.box.max[axis]+a.box.min[axis]-b.box.max[axis]-b.box.min[axis])
 const mid=faces.length>>1
 return {box,left:tree(faces.slice(0,mid)),right:tree(faces.slice(mid))}
}
export function visit(t,f,add){
 if(!t.box.intersectsBox(f.box))return
 if(t.faces){
  for(const a of t.faces){
   if(!a.box.intersectsBox(f.box))continue
   const at=throughFace(a.triangle,f.triangle)
   if(at)add(at)
  }
 }else{visit(t.left,f,add);visit(t.right,f,add)}
}
export function meshProbe(bytes,{width=0,height=0}={}){
 const {desc:g,bin}=readHeader(bytes)
 const nodes=new Map(g.nodes.map(n=>[n.extras?.partscopeId||n.name,n]))
 const read=(index,type,dim)=>{
  const a=g.accessors[index],v=g.bufferViews[a.bufferView]
  need(!v.byteStride&&a.count%1===0&&a.count*dim*type.BYTES_PER_ELEMENT+(a.byteOffset||0)<=v.byteLength,'挡板复测要求连续三角网格')
  return new type(bytes.buffer,bytes.byteOffset+bin+(v.byteOffset||0)+(a.byteOffset||0),a.count*dim)
 }
 function faces(part,volume,fn){
  const n=need(nodes.get(part.id),'装配网格缺件 '+part.id)
  need(n.translation?.length===3&&!n.matrix&&!n.rotation&&!n.scale&&!n.children?.length,'挡板检查要求单层静态装配')
  const [x,y,z]=n.translation
  for(const prim of g.meshes[n.mesh].primitives){
   const k=prim.attributes.POSITION,idx=prim.indices
   need(g.accessors[k].componentType===5126&&[5123,5125].includes(g.accessors[idx].componentType),'挡板检查要求带索引的三角网格')
   const p=read(k,Float32Array,3),ix=read(idx,g.accessors[idx].componentType===5123?Uint16Array:Uint32Array,1)
   const vertices=[]
   const get=i=>vertices[i]??=new Vector3(width*.5+(x+p[i*3])*1000,height*.5-(y+p[i*3+1])*1000,(z+p[i*3+2])*1000)
   for(let i=0;i<ix.length;i+=3){
    const triangle=[get(ix[i]),get(ix[i+1]),get(ix[i+2])]
    const box=new Box3().setFromPoints(triangle)
    if(!volume||volume.intersectsBox(box))fn({box,triangle})
   }
  }
 }
 return faces
}
export function shieldFit(bytes,bom,identity={}){
 const plate=bom.parts.find(p=>p.physical!==false&&(p.id==='IO_SHIELD'||p.role==='io-shield'))
 if(!plate)return
 const faces=meshProbe(bytes,identity)
 const sheet=[]
 faces(plate,null,f=>sheet.push(f))
 need(sheet.length,'没有可供核查的挡板表面')
 const surface=tree(sheet),conflicts=[]
 const hardware=bom.parts.filter(p=>p.physical!==false&&p.id!==plate.id&&(p.kind==='fastener'||/SCREWS?|RETAINERS?/.test(p.id)))
 for(const part of hardware){
  const samples=[]
  let crossings=0
  faces(part,surface.box,f=>visit(surface,f,at=>{
   if(++crossings<=4)samples.push(at)
  }))
  if(crossings)conflicts.push({part:part.id,crossings,samples})
 }
 return {method:'shield-fastener-surface/1',cover:plate.id,unit:'mm',hardware:hardware.length,conflicts}
}
export function requireShieldFit(bytes,bom,identity){
 const check=shieldFit(bytes,bom,identity)
 const hit=check?.conflicts[0]
 if(hit)need(false,'后窗挡板 '+check.cover+' 与紧固件 '+hit.part+' 表面相交，示例坐标 '+hit.samples[0].join(', ')+' mm，请核对实装净空和折边')
 return check
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const dir=resolve(process.argv[2]||'panel')
 const data=JSON.parse(readFileSync(resolve(dir,'bom.json'),'utf8'))
 const bytes=readFileSync(resolve(dir,'model.glb'))
 const identity=JSON.parse(readFileSync('cell-input.json','utf8')).identity
 const result=shieldFit(bytes,data,identity)
 console.log(JSON.stringify(result||{skipped:'无独立后窗挡板'}))
 if(result?.conflicts.length)process.exitCode=1
}
