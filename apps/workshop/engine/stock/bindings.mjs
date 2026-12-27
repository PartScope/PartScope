// Locked instances live in project revisions, never in the replaceable model cache.
// XYZ are glTF bounding box centres in work-order mm, clockwise around front +Z.
// A back-side package is flipped around local X before its clockwise turn.
import {Matrix4,Vector3,Quaternion} from 'three'
import {hash,need,num,oneOf,round,text} from '../util.mjs'
import {stored,compatibleSize} from './registry.mjs'
import {arrays} from './shape.mjs'
import {readHeader} from '../glb.mjs'
const stamp=({id,x,y,z,w,h,d,angle,side,physical,ref,parent})=>hash({id,x,y,z,w,h,d,angle,side,physical,ref,parent})
const coords=q=>[q.x,q.y,q.z]
const wrap=a=>round((a%360+360)%360,5)
const rot=q=>{const a=q.angle*Math.PI/180;return [Math.cos(a),Math.sin(a),(q.flip??(q.side==='back'))?-1:1]}
function checkRef(doc,lib,part,r){
 if(!part.ref||doc.board.mode!=='bound')return
 const source=doc.sources.find(s=>s.id===doc.board.source)
 need(source?.board&&!source.quarantine,'请先核对点位图')
 const pt=lib.board(source).parts.find(v=>v.ref===part.ref)
 need(pt&&!pt.dnp,'找不到实体位号，或此位置禁止装配')
 need(pt.side===part.side,'装配面与点位不符')
 if(r.pins&&pt.pins?.length)need(pt.pins.length===r.pins,'针数与点位图不符')
}
function lock(r){
 const {key,footprint,license,size,datum,model,original,credit,url,source,revision,origin,pins,pitch}=r
 return {key,footprint,license,size,datum,model,original,credit,url,source,revision,origin,pins,pitch}
}
export function placements(lib,doc){return doc.stock?lib.data(doc.stock.placements):[]}
export function bindEntries(lib,doc,input){
 need(Array.isArray(input)&&input.length<=30000,'清单需为实例数组，最多 30000 项')
 if(!input.length){delete doc.stock;return}
 const parts=new Map(doc.bom.parts.filter(p=>p.physical).map(p=>[p.id,p]))
 const locks=new Map(),owners=new Map(),ids=new Set(),locations=new Set()
 const rows=input.map(entry=>{
  const {owner,key}=entry
  const p=need(parts.get(owner),'没有对应实体 '+owner)
  const instance=text(entry.instance||owner,'模型实例编号',112,true)
  need(/^[A-Za-z0-9_#.\-+]+$/.test(instance)&&!ids.has(instance),'实例编号不可重复或包含路径 '+instance)
  ids.add(instance)
  need(typeof key==='string'&&key.length<190,'缺少模型版本')
  if(!locks.has(key))locks.set(key,lock(stored(lib,key)))
  const r=locks.get(key)
  if(!owners.has(owner))owners.set(owner,{id:owner,pose:stamp(p)})
  checkRef(doc,lib,p,r)
  const side=oneOf(entry.side||p.side,['front','back'],'安装面')
  need(side===p.side,'安装面与宿主不符 '+owner)
  need(entry.flip===undefined||typeof entry.flip==='boolean','局部 X 轴翻转标记必须为布尔值')
  const angle=wrap(num(entry.angle??p.angle,'朝向'))
  const [x,y,z]=coords(entry).map((v,i)=>round(num(v,'模型坐标'),6))
  const position=[side,x,y,z].join('/')
  need(!locations.has(position),'存在中心重合的器件 '+owner)
  locations.add(position)
  const [cx,sx]=rot(p),da=(angle-p.angle)*Math.PI/180
  const w=Math.abs(Math.cos(da)),h=Math.abs(Math.sin(da))
  const dx=(x-p.x)*cx+(y-p.y)*sx,dy=(y-p.y)*cx-(x-p.x)*sx
  need(Math.abs(dx)*2+w*r.size[0]+h*r.size[1]<=p.w+.10&&Math.abs(dy)*2+h*r.size[0]+w*r.size[1]<=p.h+.10&&Math.abs(z-p.z)*2+r.size[2]<=p.d+.10,'所选封装超出零件包络 '+owner,422,'STOCK_FIT')
  return {owner,instance,key,x,y,z,side,angle,...(entry.flip!==undefined?{flip:entry.flip}:{}),note:text(entry.note,'装配依据',300,true)}
 }).sort((a,b)=>a.instance.localeCompare(b.instance,'en'))
 const byId=(a,b)=>a.id.localeCompare(b.id,'en')
 const refs={format:'PartScope/stock-lock/1',placements:lib.putJSON(rows),count:rows.length,owners:[...owners.values()].sort(byId),locks:[...locks.values()].sort((a,b)=>a.key.localeCompare(b.key,'en'))}
 doc.stock={...refs,digest:hash(refs)}
}
export function bindOne(lib,doc,p){
 const part=need(doc.bom.parts.find(q=>q.id===p.owner&&q.physical),'请指定存在的实体')
 const entries=placements(lib,doc)
 need(!entries.some(e=>e.owner===part.id),'此零件已经有关联。请先在工坊核对原版本。',409,'ALREADY_BOUND')
 const q=stored(lib,p.key)
 const turn=oneOf(p.turn??0,[0,90,180,270],'旋转角')
 need(compatibleSize(part,q,turn).ok,'模型尺寸和零件不匹配，不自动缩放或更改零件位置',422,'STOCK_FIT')
 bindEntries(lib,doc,[...entries,{owner:part.id,instance:part.id,key:q.key,x:part.x,y:part.y,z:part.z,side:part.side,angle:part.angle+turn,note:p.note}])
}
export function unbind(lib,doc,p){
 const rows=placements(lib,doc)
 const keep=rows.filter(q=>q.owner!==p.owner)
 need(keep.length!==rows.length,'尚未关联模型')
 bindEntries(lib,doc,keep)
}
export function stockProblems(lib,doc){
 if(!doc.stock)return []
 const {digest,...refs}=doc.stock
 const list=[]
 if(hash(refs)!==digest)return ['公共模型锁定清单校验失败']
 const parts=new Map(doc.bom.parts.filter(p=>p.physical).map(p=>[p.id,p]))
 for(const o of refs.owners){
  const p=parts.get(o.id)
  if(!p||stamp(p)!==o.pose)list.push(o.id+' 的尺寸、位置或装配面已更改')
 }
 for(const item of refs.locks){
  try{
   const r=stored(lib,item.key,false)
   if(hash(lock(r))!==hash(item))list.push(item.key+' 与锁定记录不同')
  }catch{list.push(item.key+' 库记录缺失或损坏')}
 }
 return list
}
// Sample triangles from every material of every instance. This is an independent
// geometric witness, not a check on the filenames or a comparison of two AABBs.
export async function verifyStock(lib,doc,bytes){
 const problems=stockProblems(lib,doc)
 need(!problems.length,problems[0],409,'STALE')
 const expected=new Map(),sets=new Map()
 const rows=placements(lib,doc)
 const {width,height}=doc.identity
 for(const item of doc.stock.locks){
  const groups=await arrays(lib.get(item.model))
  const samples=[]
  for(const g of groups){
   const n=g.i.length/3,take=Math.min(16,n)
   for(let j=0;j<take;j++){
    const face=Math.floor((n-1)*j/Math.max(1,take-1))*3
    for(let k=0;k<3;k++){
     const a=g.i[face+k]*3
     samples.push([g.p[a],g.p[a+1],g.p[a+2]])
    }
   }
  }
  sets.set(item.key,samples)
 }
 const cell=(x,y,z)=>[Math.round(x*100),Math.round(y*100),Math.round(z*100)].join('/')
 let samples=0
 for(const q of rows){
  if(!expected.has(q.owner))expected.set(q.owner,new Map())
  const group=expected.get(q.owner)
  const [c,s,b]=rot(q)
  for(const [u,v,w]of sets.get(q.key)){
   const x=q.x-width/2+u*c+v*b*s,y=height/2-q.y-u*s+v*b*c,z=q.z+b*w
   const k=cell(x,y,z)
   if(!group.has(k)){group.set(k,{x,y,z,instance:q.instance});samples++}
  }
 }
 const {desc:g,bin}=readHeader(bytes)
 const owners=new Set(doc.bom.parts.filter(v=>v.physical).map(p=>p.id))
 const v=new Vector3()
 const seen=new Map()
 function walk(idx,world,scope=''){
  const node=g.nodes[idx],name=node.extras?.partscopeId||node.name
  const owner=owners.has(name)?name:scope
  const local=node.matrix?new Matrix4().fromArray(node.matrix):new Matrix4().compose(new Vector3(...(node.translation||[0,0,0])),new Quaternion(...(node.rotation||[0,0,0,1])),new Vector3(...(node.scale||[1,1,1])))
  const xf=world.clone().multiply(local)
  const group=expected.get(owner)
  if(group&&node.mesh!=null){
   if(!seen.has(owner))seen.set(owner,new Map())
   const points=seen.get(owner)
   for(const prim of g.meshes[node.mesh].primitives){
    const a=g.accessors[prim.attributes.POSITION],view=g.bufferViews[a.bufferView]
    const start=bin+(view.byteOffset||0)+(a.byteOffset||0),stride=view.byteStride||12
    for(let j=0;j<a.count;j++){
     const m=start+j*stride
     v.set(bytes.readFloatLE(m),bytes.readFloatLE(m+4),bytes.readFloatLE(m+8)).applyMatrix4(xf).multiplyScalar(1000)
     const k=cell(v.x,v.y,v.z)
     if(!points.has(k))points.set(k,[v.x,v.y,v.z])
    }
   }
  }
  for(const i of node.children||[])walk(i,xf,owner)
 }
 for(const i of g.scenes[g.scene??0].nodes)walk(i,new Matrix4())
 const failures=new Set()
 for(const [owner,group]of expected){
  const points=seen.get(owner)
  need(points,'模型未包含公共件宿主 '+owner,422,'STOCK_MISSING')
  for(const [k,q]of group){
   if(points.has(k))continue
   const close=(dx,dy,dz)=>{
    const p=points.get(cell(q.x+dx,q.y+dy,q.z+dz))
    return !!p&&Math.hypot(p[0]-q.x,p[1]-q.y,p[2]-q.z)<.014
   }
   if(![-.01,0,.01].some(x=>[-.01,0,.01].some(y=>[-.01,0,.01].some(z=>close(x,y,z)))))failures.add(q.instance)
  }
 }
 need(!failures.size,'公共件实际几何与锁定版本或位置不一致 '+[...failures].slice(0,6).join('、'),422,'STOCK_MISMATCH')
 return {digest:doc.stock.digest,samples,instances:rows.length,method:'material-vertices/1'}
}
