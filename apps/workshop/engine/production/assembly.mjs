import sharp from 'sharp'
import {Document,Logger} from '@gltf-transform/core'
import {copyToDocument,unpartition} from '@gltf-transform/functions'
import {Matrix4,Quaternion,Vector3,Euler,Matrix3} from 'three'
import {io,readGLB} from '../stock/shape.mjs'
import {verifyStock,placements} from '../stock/bindings.mjs'
import {hash,need,sha} from '../util.mjs'
import {assessModel,inspectModel} from '../glb.mjs'
import {checkFit} from '../samples/clearance.mjs'
import {verifyInterfaces} from './gauges.mjs'

// An assembled file contains one shared glTF mesh for each distinct
// library geometry. The only instance operations are translation and
// proper rotation. There is no synthetic fallback path or per-SKU builder.
const stamp=array=>sha(Buffer.from(array.buffer,array.byteOffset,array.byteLength))
function fingerprint(mesh){
 return hash(mesh.listPrimitives().map(prim=>{
  const m=prim.getMaterial()
  return {attributes:prim.listSemantics().sort().map(name=>[name,stamp(prim.getAttribute(name).getArray())]),
   indices:prim.getIndices()?hash(Array.from(prim.getIndices().getArray())):null,
   color:m.getBaseColorFactor(),metal:m.getMetallicFactor(),rough:m.getRoughnessFactor(),
   maps:[m.getBaseColorTexture(),m.getNormalTexture(),m.getMetallicRoughnessTexture(),m.getOcclusionTexture(),m.getEmissiveTexture()].map(v=>v?stamp(v.getImage()):null)}
 }))
}
export function transformOf(identity,at){
 const rotation=new Euler(at.side==='back'?Math.PI:0,0,-Math.PI*at.angle/180,'ZXY')
 return new Matrix4().compose(new Vector3((at.x-identity.width/2)*.001,(identity.height/2-at.y)*.001,at.z*.001),
  new Quaternion().setFromEuler(rotation),new Vector3(1,1,1))
}
export async function assemble(lib,doc,plan,{phase=plan.phases.length-1}={}){
 const dst=new Document().setLogger(new Logger(Logger.Verbosity.ERROR))
 const root=dst.getRoot(),scene=dst.createScene('PartScope')
 root.setDefaultScene(scene)
 const rows=new Map(placements(lib,doc).map(e=>[e.owner,e]))
 const stock=new Map(doc.stock.locks.map(q=>[q.key,q]))
 const meshes=new Map(),signatures=new Map()
 for(const p of plan.parts){
  if(p.phase>phase)continue
  const row=need(rows.get(p.id),'没有绑定库实例 '+p.id)
  const item=need(stock.get(row.key),'版本未锁定 '+row.key)
  if(!meshes.has(item.model)){
   const b=lib.get(item.model)
   const {doc:source,scene:s}=await readGLB(b)
   const base=s.listChildren()
   need(base.length===1&&base[0].getMesh()&&!base[0].listChildren().length,'模型未标准化 '+item.key)
   const old=base[0].getMesh()
   signatures.set(item.model,fingerprint(old))
   for(const ext of source.getRoot().listExtensionsUsed())dst.createExtension(ext.constructor).setRequired(ext.isRequired())
   const mesh=copyToDocument(dst,source,[old]).get(old)
   meshes.set(item.model,mesh)
  }
  const mesh=meshes.get(item.model)
  const node=dst.createNode(p.id).setMesh(mesh).setMatrix(transformOf(doc.identity,row).toArray())
  // Safe linkage only. No local paths, private notes or original images.
  node.setExtras({partscopeId:p.id,stockVersion:row.key,stockModel:item.model,area:p.area})
  scene.addChild(node)
 }
 need(scene.listChildren().length,'装配阶段没有可见实体')
 await dst.transform(unpartition())
 const data=Buffer.from(await io().writeBinary(dst))
 return {data,signatures}
}
export function worldGeometry(primitive,matrix){
 const a=primitive.getAttribute('POSITION'),source=a.getArray(),position=new Float32Array(source.length)
 const index=primitive.getIndices()?.getArray()||Uint32Array.from({length:a.getCount()},(_,i)=>i)
 const v=new Vector3()
 for(let i=0;i<position.length;i+=3)v.fromArray(source,i).applyMatrix4(matrix).toArray(position,i)
 const m=primitive.getMaterial()
 return {position,index,color:m.getBaseColorFactor(),metal:m.getMetallicFactor(),
   spans:[[0,position.length/3,0,index.length,m.getName()||'mesh']]}
}
// Read back the serialized asset. Bind the complete topology, normals,
// UVs, image bytes and PBR factors, independently of the preview scene.
export async function readAssembly(lib,doc,data,signatures){
 const {scene}=await readGLB(data)
 const rows=new Map(placements(lib,doc).map(q=>[q.owner,q]))
 const stock=new Map(doc.stock.locks.map(x=>[x.key,x]))
 const seen=new Set(),verified=new Map(),places=[],ranges=new Map()
 const roots=scene.listChildren()
 need(roots.length===rows.size,'导出节点与库件实例总数不同')
 for(const node of roots){
  const id=node.getName(),row=need(rows.get(id),'导出时发现未登记实体 '+id)
  const item=stock.get(row.key),mesh=node.getMesh()
  need(!seen.has(id)&&!node.listChildren().length&&mesh,'缺失或重复实体节点 '+id)
  seen.add(id)
  const x=node.getExtras()
  need(x.partscopeId===id&&x.stockVersion===item.key&&x.stockModel===item.model,'实体版本关联不一致 '+id)
  if(!verified.has(mesh))verified.set(mesh,fingerprint(mesh))
  need(verified.get(mesh)===signatures.get(item.model),'导出的网格、材质或纹理与锁定库件不同 '+id,409,'STOCK_MISMATCH')
  const mat=new Matrix4().fromArray(node.getWorldMatrix()),want=transformOf(doc.identity,row)
  need(mat.elements.every((v,k)=>Math.abs(v-want.elements[k])<1e-8),'装配坐标、方向或比例不符 '+id,409,'STOCK_POSE')
  const primitives=[]
  for(const p of mesh.listPrimitives()){
   const part=worldGeometry(p,mat)
   const map=p.getMaterial().getMetallicRoughnessTexture()
   if(map){
    if(!ranges.has(map)){
     const {channels}=await sharp(map.getImage()).toColourspace('srgb').removeAlpha().stats()
     const blue=need(channels[2],'金属粗糙贴图缺少蓝色通道')
     ranges.set(map,[blue.min/255,blue.max/255])
    }
    // glTF multiplies the material factor by the BLUE channel. A factor
    // of one on its own does not turn an entire solder mask into a contact.
    const [min,max]=ranges.get(map)
    part.maxMetal=part.metal*max
    part.metal*=min
   }
   primitives.push(part)
  }
  places.push({id,primitives})
 }
 return {places,size:[doc.identity.width,doc.identity.height,doc.identity.depth],bores:[],unique:verified.size}
}
export async function inspect(lib,doc,plan,offset,{data,signatures}){
 const result=await readAssembly(lib,doc,data,signatures)
 const stock=await verifyStock(lib,doc,data)
 const meta=await inspectModel(data)
 const audit=assessModel(doc,meta)
 need(!audit.errors.length,audit.errors.slice(0,4).map(x=>x.message).join(' / '),422,'GEOMETRY')
 const bom={...doc.bom,parts:doc.bom.parts.map(p=>p.angle%180===0?{...p,angle:0}:{...p,w:p.h,h:p.w,angle:0})}
 const fit=checkFit(result,bom)
 need(!fit.intersections.length,'器件穿插 '+fit.intersections.slice(0,6).map(q=>q.slice(0,2).join(' × ')).join('、'),422,'INTERFERENCE')
 const blocked=fit.passages.filter(z=>z.failed.length)
 need(!blocked.length,'孔位受阻 '+blocked.map(x=>x.zone+' · '+x.failed.map(y=>y[0]).join(',')).join('、'),422,'OBSTRUCTION')
 const tests=verifyInterfaces(result,plan,offset)
 const {meshNodes,...summary}=meta
 return {meta,summary:{...summary,nodes:meshNodes.length},stock,fit,tests,unique:result.unique,
  fingerprints:hash([...signatures.entries()].sort(([a],[b])=>a.localeCompare(b,'en')))}
}
