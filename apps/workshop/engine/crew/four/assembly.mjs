// One preview builder for the current work order. Positions are in mm
// relative to the front view, geometry and transforms in the GLB are metres.
import {Document,Logger,PropertyType} from '@gltf-transform/core'
import {copyToDocument,createDefaultPropertyResolver,dedup,unpartition} from '@gltf-transform/functions'
import {Matrix4,Vector3} from 'three'
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js'
import {readGLB} from '../../stock/shape.mjs'
import {transformOf} from '../../production/assembly.mjs'
import {localMatrix,makeSolid} from '../geometry/solids.mjs'
import {materials} from '../geometry/finish.mjs'
import {writeAssembly} from '../geometry/build.mjs'
import {contours,contactFit} from './contours.mjs'
import {printer,filmFor,finishFor,optics} from './optics.mjs'

const noBOM=()=>Object.assign(new Error('工单还没有可装配的实体清单'),{code:'NO_BOM'})
const faces=mesh=>mesh.listPrimitives().reduce((n,p)=>n+(p.getIndices()||p.getAttribute('POSITION')).getCount()/3,0)
const partId=node=>node.getExtras()?.partscopeId||node.getName()
const nodePose=q=>new Matrix4().fromArray(q.getWorldMatrix())
function local(s,i){
 const a=localMatrix(s,i)
 for(let k=12;k<15;k++)a.elements[k]*=.001
 return a
}
function transfer(dst,source){
 for(const e of source.getRoot().listExtensionsUsed())dst.createExtension(e.constructor).setRequired(e.isRequired())
 const resolve=createDefaultPropertyResolver(dst,source)
 return mesh=>copyToDocument(dst,source,[mesh],resolve).get(mesh)
}

// Only reuse the checked-in model of this very document. Older live
// frames, sample folders and models predating a renewal are never inputs.
async function archived(lib,doc,dst,warn){
 const previous=new Map()
 if(!doc.model?.hash||doc.model.workflow===4)return previous
 try{
  if(doc.renewalBase){
   const row=lib.db?.prepare("SELECT min(rev) AS rev FROM revisions WHERE id=? AND json_extract(content,'$.model.hash')=?").get(doc.id,doc.model.hash)
   if(!(row?.rev>doc.renewalBase.rev))return previous
  }
  const asset=await readGLB(lib.get(doc.model.hash)),copy=transfer(dst,asset.doc)
  const known=new Set(doc.bom.parts.map(p=>p.id))
  function visit(n,owner){
   if(n.getExtras()?.estimated||n.getExtras()?.preview==='estimated')return
   const id=known.has(partId(n))?partId(n):owner
   if(id&&n.getMesh()){
    if(!previous.has(id))previous.set(id,[])
    previous.get(id).push(()=>({mesh:copy(n.getMesh()),matrix:nodePose(n)}))
   }
   for(const child of n.listChildren())visit(child,id)
  }
  for(const n of asset.scene.listChildren())visit(n)
 }catch{warn('previous_unavailable','未能读取本工单已检入的实体，按当前清单装配')}
 return previous
}

// Connector orientation must be supplied by the photographed component.
// The bounding box alone cannot distinguish variants or a 180° turn.
const matches=(p,r,turn=0)=>{
 const dims=turn%180?[p.h,p.w,p.d]:[p.w,p.h,p.d]
 return r?.size?.length===3&&dims.every((v,i)=>Math.abs(v-r.size[i])<=Math.max(.002,Math.min(.08,v*.02)))
}
function candidate(p,options){
 const tokens=new Set([p.footprint,p.role,p.name,p.detail].join(' ').toLowerCase()
  .match(/[a-z0-9][a-z0-9+_.@-]*/g)||[])
 const family=p.kind==='passive'&&({C:'capacitor',R:'resistor',L:'inductor',LED:'led'})[p.ref?.match(/^([A-Z]+)\d/iu)?.[1].toUpperCase()]
 const token=s=>!!s&&tokens.has(s.toLowerCase())
 const named=[],families=[],versions=[]
 for(const r of options){
  if(!matches(p,r)||!r.model||!r.license||['private','needs-review'].includes(r.license))continue
  if(token(r.key)){versions.push(r);continue}
  const id=r.key.split('@')[0].replace(/^local\.standard-/,'')
  if(token(r.footprint)||token(id)||r.aliases?.some(s=>s.length>=5&&token(s)))named.push(r)
  else if(family&&r.group===family)families.push(r)
 }
 const hits=versions.length?versions:named.length?named:families
 if(hits.length===1)return {owner:p.id,key:hits[0].key,turn:0}
}
function catalog(lib,doc,dst,warn){
 const locks=new Map((doc.stock?.locks||[]).map(r=>[r.key,r]))
 const rows=new Map(),cache=new Map()
 try{
  const all=doc.stock?.placements
  for(const p of (Array.isArray(all)?all:all?lib.data(all):[])){
   if(!rows.has(p.owner))rows.set(p.owner,[])
   rows.get(p.owner).push(p)
  }
 }catch{warn('placements_unavailable','公共件实例表不可用，按工位选择和实测位置装配')}
 const stock=async key=>{
  if(cache.has(key))return cache.get(key)
  const r=locks.get(key)||JSON.parse(lib.db?.prepare('SELECT record FROM stock WHERE key=?').get(key)?.record||'null')
  if(!r?.model)throw Error('版本未入库')
  const asset=await readGLB(lib.get(r.model)),copy=transfer(dst,asset.doc)
  const nodes=[]
  asset.scene.traverse(n=>{if(n.getMesh())nodes.push({mesh:copy(n.getMesh()),matrix:nodePose(n)})})
  if(!nodes.length)throw Error('版本缺少网格')
  cache.set(key,nodes)
  return nodes
 }
 let options
 const infer=p=>{
  if(!options){
   options=new Map(locks)
   try{
    for(const {record} of lib.db?.prepare('SELECT record FROM stock').all()||[]){
     const r=JSON.parse(record)
     options.set(r.key,r)
    }
   }catch{} // An offline copy can still reuse its locked components.
  }
  const seed=p.repeat?.seed
  if(seed&&rows.get(seed)?.length===1){
   const original=doc.bom.parts.find(q=>q.id===seed),r=rows.get(seed)[0]
   const turn=((r.angle-(original?.angle||0))%360+360)%360
   if(original?.kind===p.kind&&original.material===p.material&&[0,90,180,270].includes(turn)&&
    (r.flip??(r.side==='back'))===(original.side==='back')&&matches(p,options.get(r.key),turn))
    return {owner:p.id,key:r.key,turn}
  }
  if(['socket','contact','passive','power','ic'].includes(p.kind))return candidate(p,options.values())
 }
 return {stock,rows,infer}
}

// Reuse the same closed solids, text renderer and material palette as the
// interactive geometry editor. Arrays and repeated footprints share meshes.
// A collapsed UV triangle has no tangent direction. Three leaves a zero
// vector there. Preserve valid tangents and construct a local orthogonal
// basis only for degenerate vertices; the GLB validator remains unchanged.
export function finishTangents(geo){
 if(!geo.hasAttribute('tangent'))geo.computeTangents()
 const t=geo.getAttribute('tangent'),normal=geo.getAttribute('normal')
 if(!t||!normal)return
 const n=new Vector3(),a=new Vector3(),dir=new Vector3()
 for(let i=0;i<t.count;i++){
  dir.fromBufferAttribute(t,i)
  const l=dir.lengthSq(),sign=t.getW(i)
  if(Math.abs(l-1)<1e-5&&Math.abs(sign)===1)continue
  n.fromBufferAttribute(normal,i).normalize()
  if(!n.lengthSq())continue
  dir.addScaledVector(n,-dir.dot(n))
  if(!Number.isFinite(dir.lengthSq())||dir.lengthSq()<1e-12)
   dir.crossVectors(Math.abs(n.z)<.9?a.set(0,0,1):a.set(0,1,0),n)
  dir.normalize()
  t.setXYZW(i,dir.x,dir.y,dir.z,sign<0?-1:1)
 }
}
function shapes(dst,doc,lib){
 const buffer=dst.createBuffer(),finish=materials(dst),meshes=new Map()
 const film=printer(dst,lib,doc)
 const acc=(a,type)=>dst.createAccessor().setBuffer(buffer).setArray(a).setType(type)
 return async (p,s)=>{
  const {at,rotate,repeat,...form}=s
  const fixed=s.holes?.some(h=>h.kind==='zone')
  const key=JSON.stringify([p.material,p.w,p.h,p.d,form,fixed?[p.id,at,rotate]:null])
  if(meshes.has(key))return meshes.get(key)
  const g=makeSolid(doc,p,s)
  let geo
  try{
   const mat=s.film?await film(s):await finish(p,s)
   if(s.optical)optics(dst,mat,s.finish)
   geo=g.index?g:mergeVertices(g,.00001)
   geo.scale(.001,.001,.001)
   if(mat.getNormalTexture())finishTangents(geo)
   const prim=dst.createPrimitive().setMaterial(mat)
   for(const [name,field,type] of [['POSITION','position','VEC3'],['NORMAL','normal','VEC3'],['TEXCOORD_0','uv','VEC2'],['TANGENT','tangent','VEC4']]){
    const a=geo.getAttribute(field)
    if(a&&(field!=='uv'||mat.getBaseColorTexture()||mat.getNormalTexture()))prim.setAttribute(name,acc(a.array,type))
   }
   if(geo.index)prim.setIndices(acc(geo.index.array,'SCALAR'))
   const mesh=dst.createMesh().addPrimitive(prim)
   meshes.set(key,mesh)
   return mesh
  }finally{if(geo&&geo!==g)geo.dispose();g.dispose()}
 }
}

export async function assemble(lib,doc,{choices=[],groups=[],appearance=[],signal}={}){
 signal?.throwIfAborted()
 const parts=(doc.bom?.parts||[]).filter(p=>p.physical!==false).map(p=>({...p,angle:p.angle||0}))
 if(!parts.length)throw noBOM()
 const warnings=[],warn=(code,message,part)=>warnings.push({code,message,...(part&&{part})})
 const dst=new Document().setLogger(new Logger(Logger.Verbosity.ERROR)),scene=dst.createScene('PartScope')
 dst.getRoot().setDefaultScene(scene)
 const size={...doc.identity}
 for(const [dim,x,w] of [['width','x','w'],['height','y','h']])if(!(size[dim]>0)){
  size[dim]=Math.max(...parts.map(p=>p[x]+p[w]/2))+Math.min(...parts.map(p=>p[x]-p[w]/2))
  warn('estimated_extent','未登记整件外廓，采用已测实体范围居中')
 }
 const definitions=new Map(),decisions=new Map()
 for(const q of choices){const v=q.item||q;decisions.set(v.owner,v)}
 for(const g of groups)for(const id of g.also||[])definitions.set(id,g)
 for(const g of groups)definitions.set(g.owner,g)
 const {stock,rows,infer}=catalog(lib,doc,dst,warn),previous=await archived(lib,doc,dst,warn),auto=[]
 const surface=new Map()
 for(const a of appearance){
  if(!surface.has(a.owner))surface.set(a.owner,[])
  surface.get(a.owner).push(a)
 }
 const make=shapes(dst,doc,lib),count={library:0,defined:0,estimated:0,triangles:0}
 const inferred=new Map(),coreDepth=new Map()
 for(const p of parts){
  signal?.throwIfAborted()
  const item=decisions.get(p.id),locked=rows.get(p.id)
  if(previous.has(p.id)||definitions.get(p.id)?.segments.some(s=>s.type!=='text')||item?.mode==='custom')continue
  const match=!item&&!locked&&infer(p)
  const key=item?.key||match?.key||locked?.[0]?.key
  if(key&&p.kind==='contact'&&p.material==='gold'&&p.parent){
   let fit
   try{fit=contactFit(doc,p,await stock(key))}catch{ /* report missing model on placement */ }
   if(fit?.blocked&&match){
    warn('contact_gap','标准触片与实测缺口不符，保留估计外廓',p.id)
    continue
   }
   if(fit?.reverse&&match){
    match.turn=p.w>p.h?180:0
    match.flip=p.side!=='back'
   }
   const carrier=parts.find(q=>q.id===p.parent&&q.kind==='base'&&q.material==='mask')
   if(fit&&carrier&&Math.abs(carrier.z-p.z)<.01&&Math.abs(carrier.d-p.d)<.01)
    coreDepth.set(carrier.id,fit.thickness)
  }
  if(match)inferred.set(p.id,match)
 }
 for(const p of parts){
  signal?.throwIfAborted()
  const id=p.id,item=decisions.get(id),layers=surface.get(id)||[]
  const segments=(definitions.get(id)?.segments||[]).map((s,i)=>finishFor(s,layers,i))
  const selected=rows.get(id)||[],pose=transformOf(size,p)
  const objects=[],extras={partscopeId:id}
  let body='',labelPose=pose
  const draw=async(s,basis)=>{
   const mesh=await make(p,s)
   for(let i=0;i<(s.repeat?.count||1);i++)objects.push({mesh,matrix:basis.clone().multiply(local(s,i))})
  }
  // A named solid recipe takes priority over a generic silhouette.
  for(const s of segments)if(s.type!=='text'){
   try{await draw(s,pose);body='defined'}
   catch(e){warn('segment_unavailable','截面 '+s.type+' 无法生成，'+e.message,id)}
  }
  if(!body&&!item&&!segments.length&&previous.has(id)){
   objects.push(...previous.get(id).map(f=>f()))
   body=selected.length?'library':'defined'
   extras.reused=true
   if(selected.length)extras.stockInstances=selected.length
  }
  if(!body&&item?.mode!=='custom'){
   let refs=selected
   const found=inferred.get(id)
   if(found)refs=[{...p,key:found.key,angle:p.angle+found.turn,flip:found.flip}]
   if(item?.key&&(!refs.length||refs.length===1&&!refs.some(q=>q.key===item.key)))
    refs=[{...p,key:item.key,angle:p.angle+(item.turn||0)}]
   for(const ref of refs){
    signal?.throwIfAborted()
    try{
     const nodes=await stock(ref.key)
     const angle=refs.length===1&&item?.turn!=null?p.angle+item.turn:ref.angle??p.angle
     const flip=item?.flip??ref.flip
     const side=flip===undefined?ref.side||p.side:flip?'back':'front'
     const basis=transformOf(size,{...p,...ref,angle,side})
     for(const n of nodes)objects.push({mesh:n.mesh,matrix:basis.clone().multiply(n.matrix)})
     if(refs.length===1){labelPose=basis;extras.stockVersion=ref.key}
     if(found){
      auto.push(found)
      extras.automatic=true
      p.level='inferred'
      const message='已匹配 '+found.key+'，请核对实物版本、装配面与朝向'
      p.detail=[message,p.detail].filter(Boolean).join('。').slice(0,400)
      warn('automatic_stock',message,id)
     }
     extras.stockInstances=(extras.stockInstances||0)+1
     body='library'
    }catch(e){warn('stock_unavailable','公共件 '+ref.key+' 无法读取，'+e.message,id)}
   }
  }
  if(!body&&previous.has(id)){
   objects.push(...previous.get(id).map(f=>f()))
   body='defined';extras.reused=true
  }
  if(!body){
   const start=objects.length
   try{
    const carrier=coreDepth.has(id)?{...p,d:coreDepth.get(id)}:p
    for(const s of await contours(doc,carrier,warn))await draw(s,pose)
   }catch(e){
    objects.length=start
    warn('contour_unavailable','截面需要补测，'+e.message,id)
   }
   if(!objects.length)await draw({type:'box'},pose)
   body='estimated'
   const message='L1 估计外形，内部与细节未核实'
   p.level='inferred'
   p.detail=[message,p.detail].filter(Boolean).join('。').slice(0,400)
   warn('estimated_shape',message,id)
  }
  for(const s of segments)if(s.type==='text'){
   try{await draw(s,labelPose)}
   catch(e){warn('print_unavailable','丝印待复核，'+e.message,id)}
  }
  const applied=[]
  for(const a of layers){
   if(a.kind==='finish'){
    if(body==='defined'&&segments.some(s=>s.optical))applied.push({kind:a.kind,preset:a.preset,slot:a.slot})
    continue
   }
   try{
    await draw(filmFor(p,a),pose)
    applied.push({kind:a.kind,slot:a.slot,source:a.source,crop:a.crop,...(a.lines?{labels:a.lines.map(l=>l.text)}:{})})
   }catch(e){warn('print_unavailable','光学图层 '+a.slot+' · '+e.message,id)}
  }
  if(applied.length)extras.process=applied
  count[body]++
  const owner=dst.createNode(id).setExtras({...extras,preview:body})
  if(objects.length>1)owner.setMatrix(pose.toArray())
  scene.addChild(owner)
  for(const [j,{mesh,matrix}] of objects.entries()){
   const node=objects.length===1?owner:dst.createNode(id+' / '+(j+1))
   if(node!==owner)owner.addChild(node)
   node.setMesh(mesh).setMatrix((node===owner?matrix:pose.clone().invert().multiply(matrix)).toArray())
   count.triangles+=faces(mesh)
  }
 }
 signal?.throwIfAborted()
 await dst.transform(unpartition(),dedup({propertyTypes:[PropertyType.MATERIAL,PropertyType.TEXTURE]}))
 const bytes=await writeAssembly(dst)
 signal?.throwIfAborted()
 return {bytes,parts,warnings,auto,...count}
}
