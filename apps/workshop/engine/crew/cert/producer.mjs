// Run from the private cell root only. The host never imports this file.
// node --max-old-space-size=9200 bench/engine/crew/cert/producer.mjs <id>
import fs from 'node:fs'
import {resolve,join} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import * as T from 'three'
import sharp from 'sharp'
import {atomic,sha,hash,need} from '../../util.mjs'
import {requireEntry} from '../../production/entry.mjs'
import {Library} from '../../library.mjs'
import {beginStream,liveFrame,endStream} from '../../live.mjs'
import {readHeader} from '../../glb.mjs'
import {pack} from './pack.mjs'
import {geometrySets} from '../../samples/mesh.mjs'
import {materialBook} from '../../samples/shading.mjs'
import {ledgerSchema,mapSchema,format,spec,surveyKey,supplySchema} from './contract.mjs'

const read=p=>fs.readFileSync(p)
const json=p=>JSON.parse(read(p).toString('utf8').replace(/^\uFEFF/,''))
const arr=n=>Array.isArray(n)?n:[n]
const stamp=a=>sha(Buffer.from(a.buffer,a.byteOffset,a.byteLength))
const shift=(v,origin)=>v.map((a,i)=>a+origin[i])

// Preserve the actual ink, including alpha. A custom real-time shader on
// a memory package has no portable GLB equivalent. Bake only its measured
// atlas window into a registered transparency layer on the mould surface.
async function labels(ctx,book,data){
 need(sha(data)===book.image,'丝印位图和转印表不是同一版本')
 const atlas=await sharp(data).ensureAlpha().png().toBuffer()
 const image={width:book.width,height:book.height,toBuffer:()=>atlas}
 const atlasMap=new T.Texture(image);atlasMap.colorSpace=T.SRGBColorSpace
 const seen=new Set()
 ctx.group.traverse(obj=>{
  if(!obj.isMesh)return
  const tag=obj.userData.ink
  if(!tag||tag.kind==='ddr')return
  need(obj.material.map&&!seen.has(tag.index),'转印面没有纹理或重复 '+tag.index)
  obj.material.map.image=image
  obj.name='PSI/'+tag.index
  seen.add(tag.index)
 })
 const ink=[]
 for(const r of ctx.settings.printed){
  const {index,x,y,z,w,h,key,angle,back,part,method}=r
  if(method==='laser'){
   const art=need(book.table.find(t=>t.key===key),'缺少激光转印 '+key)
   const carrier=need(ctx.parts.find(p=>p.name===part),'转印宿主不存在 '+part)
   const turn=angle%180!==0
   const geo=new T.PlaneGeometry(turn?h:w,turn?w:h)
   const uv=geo.getAttribute('uv')
   for(let j=0;j<uv.count;j++)uv.setXY(j,
    (art.x+.5+uv.getX(j)*(art.w-1))/book.width,
    1-(art.y+.5+(1-uv.getY(j))*(art.h-1))/book.height)
   const mat=new T.MeshStandardMaterial({map:atlasMap,transparent:true,alphaTest:.018,roughness:.68,depthWrite:false})
   const film=new T.Mesh(geo,mat)
   film.name='PSI/'+index
   film.rotation.set(0,back?Math.PI:0,-angle*Math.PI/180,'YXZ')
   film.position.set(x-ctx.W/2,ctx.H/2-y,z+(back?-.006:.006))
   carrier.add(film);seen.add(index)
  }
  need(seen.has(index),'转印定位和实体未对应 '+index)
  ink.push({index,part,at:[x,y,z+(method==='laser'?(back?-.006:.006):0)],size:[w,h],mode:method})
 }
 need(seen.size===book.placements.length&&ink.length===seen.size,'缺少转印或存在重复字层')
 return ink
}
function stockLabels(ctx,packets){
 const records=ctx.settings.standardParts.map((q,j)=>{
  const pk=packets.get(q.id),p=pk?.proof
  need(p&&p.key===q.key&&p.sha256===q.sha256&&p.validation===q.validation,'库件和实装版本不一致 '+q.id)
  return {id:q.id,instance:'ps-'+j,key:q.key,owner:q.owner,model:q.sha256,packet:pk.digest,at:q.at,validation:q.validation}
 })
 const serial=new Map()
 ctx.group.updateMatrixWorld(true)
 const tmp=new T.Matrix4(),m=new T.Matrix4()
 let n=0
 for(const p of ctx.parts)p.traverse(obj=>{
  if(!obj.isMesh||!obj.userData.stockVersion)return
  const pk=need(packets.get(obj.userData.profile),'未登记的标准件网格')
  const a=stamp(obj.geometry.attributes.position.array),i=stamp(obj.geometry.index.array)
  const tags=[]
  for(let j=0;j<(obj.isInstancedMesh?obj.count:1);j++){
   if(obj.isInstancedMesh){obj.getMatrixAt(j,tmp);m.multiplyMatrices(obj.matrixWorld,tmp)}
   else m.copy(obj.matrixWorld)
   const e=m.elements
   const [x,y,z]=[e[12]+ctx.W/2,ctx.H/2-e[13],e[14]]
   const matches=records.filter(q=>q.owner===p.name&&q.key===pk.proof.key&&Math.hypot(q.at[0]-x,q.at[1]-y,q.at[2]-z)<.0005)
   need(matches.length===1,'公共件实装位姿不唯一 '+p.name+' '+pk.proof.id)
   const q=matches[0],flip=e[10]<0,angle=-Math.atan2(e[1],e[0])*180/Math.PI
   const part=pk.mesh.findIndex((s,k)=>s.a===a&&s.i===i&&!q.used?.includes(k))
   need(part>=0,'替换或丢失公共件的网格 '+q.instance)
   if(q.used)need(Math.abs(q.angle-angle)<.0001&&q.flip===flip,'公共件内部分离 '+q.instance)
   else Object.assign(q,{used:[],angle,flip})
   q.used.push(part)
   tags.push('PSC/'+q.instance+'/'+part)
  }
  obj.name='PSBatch/'+(n++)
  serial.set(obj.name,{tags,at:0})
 })
 for(const q of records){
  need(q.used?.length===packets.get(q.id).mesh.length,'公共件缺少实际分件 '+q.instance)
  delete q.used
 }
 return {records,tag(label){
  const found=serial.get(label)
  return found?need(found.tags[found.at++],'公共件重复计入'):label
 }}
}
function drills(raw,mapping,survey,origin){
 const used=new Set(),rows=[]
 for(const [j,b] of raw.entries()){
  const id=b.name||'H'+(j+1),link=mapping.bores[id]||{}
  const point=link.point||[id,'keep-front-'+id,'front-hole-'+j].find(p=>survey.zones.some(s=>s.id===p))
  const mark=survey.zones.find(s=>s.id===point)
  need(mark&&!used.has(point),'安装孔需要独立标定点 cert-map.json · bores.'+id+'.point')
  used.add(point)
  // Same physical gauge as samples/passages: allow the 0.11 mm plated lip.
  const q={id,point,kind:'bore',at:shift([b.x,b.y,(b.lo+b.hi)*.5],origin),r:(b.hole??b.r)-.11,d:b.hi-b.lo,
   reason:mark.note.slice(0,200),mate:link.mate}
  rows.push(q)
 }
 for(const q of mapping.zones){
  need(q.kind!=='bore','请直接提取 PCB 实体孔位，不可增补假孔')
  rows.push({...q,at:shift(q.at,origin)})
 }
 return rows
}
export async function produce(id){
 const rule=spec(id),site=fs.realpathSync(process.cwd())
 need(fileURLToPath(import.meta.url)===join(site,'bench','engine','crew','cert','producer.mjs'),'只在工坊独立副本根目录运行')
 const at=(...p)=>join(site,...p),module=(...p)=>import(pathToFileURL(at(...p)).href)
 const input=json(at('cell-input.json')),cell=json(at('cell.json')),survey=json(at('survey.json')),supply=json(at('supply.json'))
 need(input.id===id&&cell.id===id&&input.identity.sku===rule.sku&&input.proof===cell.gate&&survey.proof===input.proof&&supply.proof===input.proof,'车间项目、版次或资料已变化')
 const mapping=mapSchema.parse(fs.existsSync(at('cert-map.json'))?json(at('cert-map.json')):{})
 const library=fs.realpathSync(at(id,'library'))
 need(library===at(id,'library'),'仅使用独立工单库')
 const lib=new Library(library)
 try{
  const gate=need(requireEntry(lib,id),'副本没有证据锁')
  need(!gate.pending&&!gate.blocked&&gate.proof===input.proof,'副本的规格或实物证据未通过验收')
 }finally{lib.close()}
 const {binary}=await import('../../samples/write.mjs')
 const mod=await module('station','src','parts',id+'-data.js'),product=mod[id]
 need(product.id===id&&product.sku===input.identity.sku,'装配 SKU 与车间不符')
 const atlas=read(at('station','src','parts','ink',id+'.json')),book=JSON.parse(atlas)
 const webp=read(at('station','public','assets',id+'-ink-'+book.image.slice(0,14)+'.webp'))
 const packets=new Map()
 for(const k of mod[id+'Stock']){
  need(/^[a-z0-9-]+$/.test(k),'库件名称无效')
  const data=read(at(id,'stock',k+'.json')),{proof,mesh}=JSON.parse(data)
  need(proof.id===k&&supply.bindings.some(b=>b.key===proof.key&&b.hash===proof.sha256),'请先检索预览并核对公共件 '+k)
  packets.set(k,{proof,digest:sha(data),mesh:mesh.map(s=>({a:sha(Buffer.from(s.v,'base64')),i:sha(Buffer.from(s.i,'base64'))}))})
 }
 const {ownership}=await module(id,'ownership.mjs')
 const {ctx}=await module(id,'assemble.mjs')
 try{
  const ink=await labels(ctx,book,webp),inventory=stockLabels(ctx,packets)
  const material=materialBook(),assembly=geometrySets(ctx,material)
  await material.prepare()
  const {places,center}=assembly
  const origin=[(input.identity.width-ctx.W)/2-center.x,(input.identity.height-ctx.H)/2+center.y,-center.z]
  const groups=places.map(q=>{
   const trace=need(ownership[q.id],'未交接实物出处和作用 '+q.id)
   const detail=(trace.part===null?null:product.parts[trace.part])?.[2]
   const spans=q.primitives.map(p=>p.spans.map(([a,b,c,d,t])=>[a,b,c,d,inventory.tag(t)]))
   return {id:q.id,trace,description:detail||trace.detail,spans,explode:[q.meta.dx||0,-(q.meta.dy||0),q.meta.lift||0]}
  })
  const stock=inventory.records.map(q=>({...q,at:shift(q.at,origin)}))
  const locate=v=>shift([ctx.W/2+v.x,ctx.H/2-v.y,v.z],origin)
  const pins=ctx.pins.map(({detail:d,p,pos})=>({owner:p.name,at:locate(pos),center:locate(d.center||pos),width:d.width,height:d.height,angles:d.angles,hide:d.hide||[]}))
  let rotorXY,bores
  if(id==='pro6000'){
   const {proMetric}=await module('station','src','parts','pro6000-metric.js')
   const {foil}=await module('station','src','parts','pro6000-foil.js')
   const {front,rear}=await module('station','src','parts','pro6000-pcb.js')
   bores=proMetric.holes.map(([x,y,r])=>({x,y,r,lo:rear,hi:front}))
   rotorXY=foil.centres.map(x=>[x,foil.fanY])
  }else{
   bores=ctx.settings.bores
   rotorXY=(await module('station','src','parts','noctua4080-drawing.js')).drawing.axes
  }
  const rotors=rotorXY.map((v,i)=>({owner:'axial-'+i,at:shift(v,origin)}))
  const zones=drills(bores,mapping,survey,origin)
  const {data:raw,triangles}=binary({...assembly,book:material,product,recipe:input.proof},places)
  const data=pack(raw)
  console.log('静态图形',JSON.stringify({bytes:data.length,triangles,vertices:places.flatMap(p=>p.primitives).reduce((a,p)=>a+p.position.length/3,0)}))
  readHeader(data)
  const ledger=ledgerSchema.parse({format,sku:rule.sku,id,proof:input.proof,rev:input.rev,source:cell.source,asset:sha(data),
   survey:surveyKey(survey),supply:hash(supplySchema.parse(supply)),origin,groups,stock,ink,atlas:sha(atlas),pins,rotors,zones,mapping})
  const parts=groups.map((q,i)=>{
   const {box}=places[i],[x,y,z]=box.getCenter(new T.Vector3()).toArray(),{trace}=q
   const registered=survey.parts.find(a=>a.id===(mapping.parts[q.id]?.point||q.id))
   return {id:q.id,name:trace.name,kind:trace.kind,material:trace.material,hotspot:trace.part!==null,
    side:registered?.side,center:[input.identity.width/2+x,input.identity.height/2-y,z],
    size:box.getSize(new T.Vector3()).toArray(),explode:q.explode}
  })
  const out=new Library(library),label='静态装配候选 · 证据和实体待复验'
  let job
  try{
   job=beginStream(out,id,label,{resume:true}).job
   await liveFrame(out,id,job,data,{parts,label,internal:true})
   endStream(out,id,job,false,label)
  }catch(e){if(job)endStream(out,id,job,true);throw e}finally{out.close()}
  atomic(at('cert','assembly.glb'),data)
  atomic(at('cert','ledger.json'),Buffer.from(JSON.stringify(ledger)))
  return {id,rev:input.rev,asset:ledger.asset,bytes:data.length,triangles,stock:stock.length,parts:groups.length,zones:zones.length,prints:ink.length,pins:pins.length}
 }finally{ctx.dispose?.()}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{console.log(JSON.stringify(await produce(process.argv[2])))}
 catch(e){console.error(e.message);process.exitCode=1}
}
