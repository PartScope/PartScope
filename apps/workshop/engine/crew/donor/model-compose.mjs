// The target replay and this purpose-limited overlay are separate scenes
// until the final independent preview. No placement is sent to project.edit.
import {Document,Logger} from '@gltf-transform/core'
import {copyToDocument,unpartition} from '@gltf-transform/functions'
import {need,hash} from '../../util.mjs'
import {readGLB} from '../../stock/shape.mjs'
import {renderSheet} from '../../stock/preview.mjs'
import {inspectModel} from '../../glb.mjs'
import {build,writeAssembly} from '../geometry/build.mjs'
import {donorPlan} from './model-plan.mjs'
import {gaugeDonor} from './model-gauge.mjs'

async function layer(plan,signal){
 const {frame:{size:[width,height,depth]},raw,locks,rows,models}=plan
 const doc={identity:{width,height,depth},bom:{parts:raw,zones:[],exemptions:[]},stock:{locks,placements:'in-memory-reference-cells'}}
 const lib={data:key=>need(key===doc.stock.placements&&rows,'参照定位锁不一致'),get:k=>need(models.get(k),'参照模型文件缺失')}
 return build(lib,doc,plan,raw,signal)
}
async function join(original,overlay,plan){
 const out=new Document().setLogger(new Logger(Logger.Verbosity.ERROR))
 const root=out.getRoot(),scene=out.createScene('PartScope layout reference')
 root.setDefaultScene(scene)
 const replacement=new Set(plan.raw.map(p=>p.id))
 const added=new Map()
 for(const [isOverlay,buffer] of [[false,original],[true,overlay]]){
  const source=await readGLB(buffer)
  for(const ext of source.root.listExtensionsUsed())out.createExtension(ext.constructor).setRequired(ext.isRequired())
  const nodes=source.scene.listChildren().filter(n=>isOverlay||!replacement.has(n.getName()))
  const copies=copyToDocument(out,source.doc,nodes)
  for(const node of nodes){
   const id=node.getName(),copy=copies.get(node)
   need(copy&&!added.has(id)&&replacement.has(id)===isOverlay,'节点归属冲突 '+id)
   added.set(id,copy)
  }
 }
 scene.setExtras({schema:'PartScope/donor-scene/1',partial:true,scope:'inferred-layout-only',level:'inferred',
  annotation:plan.ref.annotation,stock:plan.ref.stock,hash:plan.ref.hash,source:plan.ref.id})
 for(const p of plan.parts){
  const n=need(added.get(p.id),'实体未装配 '+p.id)
  if(replacement.has(p.id))n.setExtras({...n.getExtras(),source:p.source,level:'inferred'})
  scene.addChild(n)
 }
 await out.transform(unpartition())
 const bytes=await writeAssembly(out)
 need(bytes.length<96*1024*1024,'参照帧超出预览容量')
 return bytes
}

export async function composeDonor(original,stock,gap=16,signal){
 signal?.throwIfAborted()
 const plan=donorPlan(original.bp,stock,gap)
 const extra=await layer(plan,signal)
 signal?.throwIfAborted()
 const bytes=await join(original.bytes,extra,plan)
 const summary=await inspectModel(bytes)
 signal?.throwIfAborted()
 const report=await gaugeDonor(bytes,original,plan,signal)
 const receipt={...report,scope:'inferred-layout-only',proof:hash(report),sources:[plan.ref.id],
  partsDigest:hash(plan.parts),bytes:bytes.length,triangles:summary.triangles}
 return {bytes,parts:plan.parts,receipt}
}

export async function donorPicture(assembly,view='back'){
 if(view==='back'||view==='front')return renderSheet(assembly.bytes,view==='back'?'bottom':'top',{assembly:true})
 need(view==='explode','参照工位只提供正面、背面和分离预览')
 const {doc,scene}=await readGLB(assembly.bytes),items=new Map(assembly.parts.map(p=>[p.id,p]))
 for(const node of scene.listChildren()){
  const t=node.getTranslation(),offset=items.get(node.getName()).explode
  node.setTranslation(t.map((v,i)=>v+offset[i]*(i===1?-.001:.001)))
 }
 const spread=await writeAssembly(doc)
 return renderSheet(spread,'rear',{assembly:true})
}
