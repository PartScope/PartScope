import {z} from 'zod'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import sharp from 'sharp'
import {coatPackages,checkCoatings} from './coating.mjs'
import {artType,redraw,upsample} from './press.mjs'
import {sha,hash,need} from '../util.mjs'
import {object,ident,sha256} from './contract.mjs'
import {readGLB,io} from '../stock/shape.mjs'
import {inspectModel} from '../glb.mjs'

export const printOrder=object({
 format:z.literal('PartScope/print/1'),project:ident,assembly:sha256,
 sheets:z.array(artType).min(1).max(160)
})
function images(plan,scene){
 const families=new Map(plan.parts.map(q=>[q.id,q.family])),out=new Map()
 scene.traverse(node=>{
  const mesh=node.getMesh(),owner=node.getExtras().partscopeId
  if(!mesh||!families.has(owner))return
  const family=families.get(owner)
  if(out.has(family))return
  const textures=mesh.listPrimitives().map(q=>q.getMaterial().getBaseColorTexture()).filter(Boolean)
  out.set(family,[...new Set(textures)])
 })
 return out
}
// Draw only onto existing UVs. Reread the result and compare the complete
// transform tree, index and vertex buffers (including UVs) with the receipt.
function shapeStamp(scene){
 const items=[],seen=new Map()
 scene.traverse(n=>{
  const mesh=n.getMesh()
  if(!mesh)return
  if(!seen.has(mesh))seen.set(mesh,hash(mesh.listPrimitives().map(p=>{
   const a=[p.getIndices(),...p.listSemantics().sort().map(k=>p.getAttribute(k))]
   return a.map(v=>v?sha(Buffer.from(v.getArray().buffer,v.getArray().byteOffset,v.getArray().byteLength)):null)
  })))
  items.push([n.getExtras(),n.getWorldMatrix(),seen.get(mesh)])
 })
 return hash(items)
}
async function context(lib,id,rev){
 const {doc}=lib.read(id)
 lib.compare(id,rev)
 const asset=doc.factory?.receipt?.asset
 need(asset&&doc.model?.hash===asset,'请在已检入的装配版本上重绘丝印')
 const p=lib.data(doc.factory.plan)
 const {scene,doc:g}=await readGLB(lib.get(asset))
 return {doc,g,asset,p,scene,maps:images(p,scene)}
}
// Deposit an independently filtered metallic/roughness layer only where
// the layout specifies a metal foil separation. Unprinted areas and colour
// inks retain their own reflection, including around antialiased glyphs.
async function foilFinish(g,scene,texture,image,spec){
 const {data,info}=await sharp(image).removeAlpha().resize(2048,2048,{fit:'inside',withoutEnlargement:true}).raw().toBuffer({resolveWithObject:true})
 const metal=[1,3,5].map(i=>parseInt(spec.foil.slice(i,i+2),16))
 const control=Buffer.alloc(info.width*info.height*3)
 let count=0
 for(let i=0;i<control.length;i+=3){
  const dist=Math.hypot(data[i]-metal[0],data[i+1]-metal[1],data[i+2]-metal[2])
  const mask=Math.max(0,Math.min(1,1.031-dist/230))
  if(mask>.95)count++
  control[i]=255;control[i+1]=Math.round(116-42*mask);control[i+2]=Math.round(9+208*mask)
 }
 need(count>info.width*info.height*.001&&count<info.width*info.height*.98,'需核实局部烫印分色 '+spec.family)
 const bytes=await sharp(control,{raw:{width:info.width,height:info.height,channels:3}}).png().toBuffer()
 const map=g.createTexture('foil response').setImage(bytes).setMimeType('image/png')
 const seen=new Set()
 scene.traverse(o=>{
  for(const p of o.getMesh()?.listPrimitives()||[]){
   const m=p.getMaterial()
   if(m.getBaseColorTexture()!==texture||seen.has(m))continue
   need(!m.getMetallicRoughnessTexture(),'不可覆盖已有的光学测量贴图')
   m.setName('PartScope.brushedFoil').setMetallicRoughnessTexture(map).setRoughnessFactor(1).setMetallicFactor(1)
   seen.add(m)
  }
 })
 need(seen.size>0,'烫印分色没有匹配表面')
 return sha(bytes)
}
export async function printCatalog(lib,id,rev){
 const {asset,p,maps}=await context(lib,id,rev)
 const catalog=[]
 for(const [family,textures]of maps)for(const [map,t]of textures.entries()){
  const {width,height}=await sharp(t.getImage()).metadata()
  const f=p.families.find(f=>f.id===family)
  catalog.push({family,map,sha256:sha(t.getImage()),width,height,evidence:f.evidence})
 }
 return {project:id,rev,assembly:asset,catalog}
}
export async function buildPrint(lib,rev,order,{directory,write=false,expected,onTexture}={}){
 const input=printOrder.parse(order),id=input.project
 const {doc,g,asset,p,scene,maps}=await context(lib,id,rev)
 need(asset===input.assembly,'装配版本已变化，需重核字位',409,'VERSION')
 need(!write||!doc.approval,'签核后不能修改贴图')
 if(directory)mkdirSync(directory,{recursive:true})
 const original=shapeStamp(scene),work=new Map(),register=[]
 for(const t of input.sheets){
  const texture=maps.get(t.family)?.[t.map]
  need(texture&&sha(texture.getImage())===t.sha256,'丝印与原材质不匹配 '+t.family,409,'VERSION')
  const fact=p.families.find(f=>f.id===t.family).evidence[t.proof]
  const ref=fact&&p.sources.find(s=>s.id===fact.source)
  need(fact?.box&&ref&&doc.sources.some(x=>x.hash===ref.hash&&x.format==='image'&&!x.quarantine),'需引用同批次照片与字位 '+t.family)
  need(!work.has(texture),'同一表面不能重复绘制')
  work.set(texture,t)
 }
 let px=0
 for(const [family,textures] of maps)for(const [map,t]of textures.entries()){
  const source=t.getImage(),digest=sha(source)
  const spec=work.get(t)
  const {width,height}=await sharp(source).metadata()
  const edge=Math.max(width,height)
  const budget=spec?.span||Math.min(4096,Math.max(512,edge*2))
  px+=Math.floor(Math.min(width,height)/edge*budget*budget)
  need(px<=84000000,'贴图总量超过本批次预算，请缩小没有文本的底图')
  const image=spec?(await redraw(source,spec)).bytes:await upsample(source,{max:4096,goal:Math.max(2,512/edge)})
  const size=await sharp(image).metadata()
  if(directory)writeFileSync(join(directory,family+'-'+map+'.png'),image)
  if(onTexture)await onTexture(family,map,image)
  t.setImage(image).setMimeType('image/png')
  let foil
  if(spec?.foil){
   need(!spec.wrap&&p.families.find(f=>f.id===family)?.kind==='label','局部金属箔仅用于标签')
   foil=await foilFinish(g,scene,t,image,spec)
  }
  register.push({family,map,foil,reference:digest,sha256:sha(image),from:[width,height],to:[size.width,size.height],
    lettering:spec?.marks.filter(t=>t.type==='legend').map(t=>t.label)||[],redrawn:!!spec})
 }
 const coatings=coatPackages(lib,doc,p,scene,work)
 const bytes=Buffer.from(await io().writeBinary(g))
 const after=await readGLB(bytes)
 need(shapeStamp(after.scene)===original,'丝印合成改变装配坐标或网格，停止登记')
 checkCoatings(after.scene,coatings)
 await inspectModel(bytes)
 const report={id,rev,asset,geometry:original,model:sha(bytes),bytes:bytes.length,textures:register,coatings,recipe:hash(input)}
 if(directory)writeFileSync(join(directory,'report.json'),JSON.stringify(report,null,2))
 if(expected)need(report.model===expected,'排印成品与已核验的预览不一致',409,'MISMATCH')
 if(write){
  const old=doc.factory.imprint
  if(old?.asset===asset&&old.model===report.model&&old.recipe===report.recipe)return {...report,unchanged:true}
  doc.factory.imprint={asset,geometry:original,model:lib.put(bytes),order:lib.putJSON(input),recipe:report.recipe,textures:register,coatings}
  report.rev=lib.commit(doc,rev,'复核装配网格不变，登记矢量丝印及升采样材质').rev
 }
 return report
}
export async function runPrint(lib,args,flags){
 const rev=Number(flags.rev)
 if(args[0]==='print-catalog')return printCatalog(lib,args[1],rev)
 const order=JSON.parse(readFileSync(args[1],'utf8').replace(/^\uFEFF/,''))
 return buildPrint(lib,rev,order,{directory:flags.out,write:flags.checkin,expected:flags.expected})
}
