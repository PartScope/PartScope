// Advisory inspection of the GLB actually delivered. All coordinates come from
// inspectModel in world mm. A label, stock choice or BOM box is not geometry.
import {Box3,Matrix4,Vector3,Quaternion} from 'three'
const size=g=>g.max.map((v,i)=>v-g.min[i])
const mid=(g,i)=>(g.min[i]+g.max[i])/2
function indexGLB(bytes){
 if(!bytes?.length||bytes.length<21)return
 try{
  const b=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes)
  if(b.readUInt32LE(0)!==0x46546c67||b.readUInt32LE(16)!==0x4e4f534a)return
  return JSON.parse(b.toString('utf8',20,b.readUInt32LE(12)+20))
 }catch{return}
}
// A library package often contains a single metallic primitive for several
// thousand terminals. Inspect its actual connected triangle islands, not
// its display name, triangle count, or the nominal pin count in the BOM.
export function electrodeIslands(g,b,primitive,weld=false){
 const at=(id,type)=>{
  const a=g.accessors?.[id],v=g.bufferViews?.[a?.bufferView]
  if(!a||!v||a.sparse||a.type!==type||v.buffer!==0||a.count>2_000_000)return
  const start=28+b.readUInt32LE(12)+(v.byteOffset||0)+(a.byteOffset||0)
  const size=({5121:1,5123:2,5125:4,5126:4})[a.componentType]
  const stride=v.byteStride||size*(type==='VEC3'?3:1)
  if(!size||start<28||start+(a.count-1)*stride+size*(type==='VEC3'?3:1)>b.length)return
  if(type==='VEC3'&&a.componentType!==5126)return
  return {n:a.count,get:(i,j=0)=>type==='VEC3'?b.readFloatLE(start+i*stride+j*4)*1000:b.readUIntLE(start+i*stride,size)}
 }
 if(!Buffer.isBuffer(b)||primitive.indices==null)return []
 const pos=at(primitive.attributes.POSITION,'VEC3'),ind=at(primitive.indices,'SCALAR')
 if(!pos||!ind||ind.n%3)return []
 const parent=Int32Array.from({length:pos.n},(_,i)=>i)
 const root=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i}
 if(weld){
  // Flat-shaded stamped contacts may have one distinct index per face.
  // Join coincident corners only. Adjacent contacts remain independent.
  const vertices=new Map()
  for(let i=0;i<pos.n;i++){
   const key=[0,1,2].map(j=>Math.round(pos.get(i,j)*10000)).join()
   if(vertices.has(key))parent[i]=vertices.get(key)
   else vertices.set(key,i)
  }
 }
 for(let i=0;i<ind.n;i+=3){
  const a=ind.get(i),c=ind.get(i+1),d=ind.get(i+2)
  if(Math.max(a,c,d)>=pos.n)return []
  const k=root(a)
  parent[root(c)]=k;parent[root(d)]=k
 }
 const bins=new Map()
 for(let i=0;i<pos.n;i++){
  const k=root(i)
  if(!bins.has(k))bins.set(k,{min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity],n:0})
  const t=bins.get(k);t.n++
  for(let j=0;j<3;j++){
   const x=pos.get(i,j)
   t.min[j]=Math.min(t.min[j],x);t.max[j]=Math.max(t.max[j],x)
  }
 }
 return [...bins.values()].filter(t=>t.n>=4)
}
export function physicalIndex(meta,bytes){
 const gltf=indexGLB(bytes),groups=new Map()
 const seen=new Map(),springs=new Map()
 for(const n of meta?.meshNodes||[]){
  const root=n.chain?.[0],node=gltf?.nodes?.[root?.idx],id=node?.extras?.partscopeId||root?.name
  if(!id||!n.min||!n.max)continue
  let group=groups.get(id)
  if(!group){
   group={min:n.min.slice(),max:n.max.slice(),source:node?.extras?.preview,meshes:0,metal:[],known:!!gltf,
    print:0,coated:0,art:0,springSites:0,emissive:0,polished:0,colors:new Set(),finish:new Set(),records:node?.extras?.process||[]}
   groups.set(id,group)
  }
  const m=gltf?.meshes?.[gltf?.nodes?.[n.index]?.mesh]
  const materials=m?.primitives.map(p=>gltf.materials?.[p.material]).filter(Boolean)||[]
  for(const mat of materials){
   const base=mat.pbrMetallicRoughness||{},name=mat.name||''
   group.finish.add(name)
   group.colors.add(JSON.stringify(base.baseColorFactor||[1,1,1,1]))
   if(/verified-print|type-ink|silkscreen/i.test(name)&&base.baseColorTexture)group.print++
   if(mat.normalTexture&&base.metallicRoughnessTexture)group.coated++
   if(/artwork|symbol/i.test(name)&&base.baseColorTexture)group.art++
   if(mat.emissiveFactor?.some(v=>v>.001))group.emissive++
   if((base.roughnessFactor??1)<.21||mat.extensions?.KHR_materials_clearcoat?.clearcoatFactor>.5)group.polished++
  }
  for(const prim of m?.primitives||[]){
   const mat=gltf.materials?.[prim.material]
   const pbr=mat?.pbrMetallicRoughness
   const [r=0,y=0,b=0]=pbr?.baseColorFactor||[]
   const num=gltf.accessors?.[prim.attributes.POSITION]?.count
   const yellow=(pbr?.metallicFactor??1)>.52&&r>.32&&y>b*1.36&&r>b*1.6
   if(yellow&&num<=40000){
    group.pads??=[]
    if(num<1000&&!m.primitives[1])group.pads.push({min:n.min,max:n.max})
    else{
     if(!seen.has(prim))seen.set(prim,electrodeIslands(gltf,bytes,prim,true))
     const matrix=new Matrix4()
     for(const component of n.chain){
      const t=gltf.nodes[component.idx]
      const local=t.matrix?new Matrix4().fromArray(t.matrix):new Matrix4().compose(
       new Vector3(...(t.translation||[0,0,0])),new Quaternion(...(t.rotation||[0,0,0,1])),new Vector3(...(t.scale||[1,1,1])))
      local.elements[12]*=1000;local.elements[13]*=1000;local.elements[14]*=1000
      matrix.multiply(local)
     }
     for(const c of seen.get(prim)){
      const box=new Box3(new Vector3(...c.min),new Vector3(...c.max)).applyMatrix4(matrix)
      group.pads.push({min:box.min.toArray(),max:box.max.toArray()})
     }
    }
   }
   if(!/^(gold|pin)\b/i.test(mat?.name||'')||gltf.accessors[prim.attributes.POSITION]?.count<5000)continue
   if(!springs.has(prim)){
    const contacts=electrodeIslands(gltf,bytes,prim).filter(s=>{
     const [x,y,z]=size(s)
     return s.n>=12&&z>.08&&z<2.5&&x>.03&&y>.03&&Math.max(x,y)<1.35
    })
    springs.set(prim,distinct(contacts,[0,1]))
   }
   group.springSites+=springs.get(prim)
  }
  if(materials.length&&materials.every(v=>/verified-print|decal|silkscreen|type-ink|artwork/i.test(v.name||'')))continue
  group.meshes++
  for(let i=0;i<3;i++){
   group.min[i]=Math.min(group.min[i],n.min[i])
   group.max[i]=Math.max(group.max[i],n.max[i])
  }
  if(materials.some(v=>/^(nickel|gold|copper|tin|brass|steel|silver)\b/i.test(v.name||'')||
    v.pbrMetallicRoughness?.metallicFactor>=.55)){
   group.metal.push({min:n.min,max:n.max})
  }
 }
 for(const g of groups.values())g.size=size(g)
 return groups
}
// Connector faces point outwards. The board can be rotated relative to ATX.
export function nearestEdge(g,identity){
 const dx=Math.abs(mid(g,0))/identity.width,dy=Math.abs(mid(g,1))/identity.height
 const axis=dx>=dy?0:1,sign=Math.sign(mid(g,axis))||1
 return {axis,sign,view:axis?(sign>0?'north':'front'):(sign>0?'side':'left')}
}
export function ioOrientation(doc,parts){
 const scores=new Map()
 for(const p of parts){
  if(!p.center)continue
  const label=[p.id,p.name,p.label,p.role].join(' ')
  const weight=/iopanel|I\/O.*挡板|IO_SHIELD/i.test(label)?5:
   p.kind==='socket'&&/RJ45|网口|GbE|S\/PDIF|后置|音频座|D-Sub|HDMI|^usb_/i.test(label)?1:0
  if(!weight)continue
  const view=nearestEdge({min:[p.center[0]-doc.identity.width/2,doc.identity.height/2-p.center[1]],max:[p.center[0]-doc.identity.width/2,doc.identity.height/2-p.center[1]]},doc.identity).view
  scores.set(view,(scores.get(view)||0)+weight)
 }
 return [...scores.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0]||'left'
}
function distinct(contacts,axes){
 // Split press-fit pins can have several mesh segments per physical site.
 // Collapse co-located segments. A stamped array in one solid remains unverified.
 return new Set(contacts.map(g=>axes.map(i=>Math.round(mid(g,i)*20)).join('/'))).size
}
export function pinSpec(doc){
 const cpu=(doc.facts||[]).filter(f=>f.status==='accepted'&&/CPU.*(座|接口)|processor socket/i.test(f.field)).map(f=>f.value).join(' ')
 const label=cpu.match(/LGA[\s-]*(\d{3,5})(-\d+)?/i)
 if(label)return {name:label[0],count:Number(label[1])}
 if(/\bAM5\b/i.test(cpu))return {name:'AM5',count:1718}
 return {name:cpu||'CPU',count:0}
}
export function contactAudit(doc,p,physical,mode,need=1){
 const group=physical.get(p.id)
 if(!group?.known)return {id:p.id,issue:'缺少对应实体或材质记录'}
 const {axis,sign}=nearestEdge(group,doc.identity),span=group.size[axis]
 const outer=sign>0?group.max[axis]:group.min[axis]
 const used=[group]
 for(const q of doc.model?.components||[]){
  if(q.parent===p.id&&q.kind==='contact'&&physical.has(q.id))used.push(physical.get(q.id))
 }
 const metal=used.flatMap(g=>g.metal)
 const upright=mode==='cpu'||mode==='power'||mode==='expansion'
 const rim=mode==='cpu'?1.35:mode==='power'?2:mode==='expansion'?1:1.9
 const candidates=metal.filter(g=>{
  const s=size(g)
  if(upright){
   if(mode==='expansion')return Math.min(s[0],s[1])<rim&&Math.max(s[0],s[1])<7&&s[2]>.04
   return s[0]<rim&&s[1]<rim&&s[2]>.04&&mid(g,2)>group.min[2]+.15
  }
  // Exclude rear solder tails and the bulk shield. A tongue should carry
  // contacts within the front part of the body, above its board-facing floor.
  const front=sign>0?g.max[axis]:g.min[axis]
  return Math.abs(outer-front)<span*.71&&s[1-axis]<rim&&s[2]<Math.min(4.4,group.size[2]*.8)
    &&s[axis]>.12&&g.max[2]>group.min[2]+.4
 })
 const axes=upright?[0,1]:[1-axis,2]
 const sites=mode==='cpu'?Math.max(distinct(candidates,axes),used.reduce((n,g)=>n+(g.springSites||0),0)):distinct(candidates,axes)
 const issues=[]
 if(!upright&&span<({rj45:8,usb:5,mcio:5,sata:5,header:4}[mode]||0))issues.push('座体纵深仅 '+span.toFixed(2)+' mm，复查笼体及板端')
 if(sites<need)issues.push((sites?'仅辨出 '+sites+' 处':'未辨出')+(mode==='cpu'?'针床触点':'插合端子')+'，应核 '+need+' 位')
 if(mode==='cpu'&&need>1&&sites>need)issues.push('检测到 '+sites+' 处候选，需核对 '+need+' 个针位和避空')
 return {id:p.id,mode,need,sites,issue:issues.join('；')}
}
export function shieldAudit(doc,g){
 if(!g)return '缺少挡板实体'
 const {axis}=nearestEdge(g,doc.identity),[depth,length]=[g.size[axis],g.size[1-axis]]
 if(length<75||g.size[2]<16)return '未辨出完整直立挡板'
 if(depth>8)return '挡板法向包络偏大，请从板边核对折弯、倾斜和垂直度'
 if(g.meshes<2)return '挡板孔窗及折边须从接口侧复查'
 return ''
}
