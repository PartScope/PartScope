import {need,hash,exactKey,round} from '../util.mjs'
import {find,catalog,stored} from '../stock/registry.mjs'
import {validateBom} from '../assembly.mjs'
import {bindEntries} from '../stock/bindings.mjs'
import {bindingList} from './contract.mjs'

// Search may be fuzzy. Selection is intentionally exact, including part
// number, footprint, assembly side and number of physical contacts.
export function conflicts(f,m){
 const why=[]
 const refusal=f.exclude?.find(e=>e.key===m.key&&e.sha256===m.model)
 if(refusal)why.push('excluded: '+refusal.reason)
 for(const k of ['group','mount','pins'])if(f[k]!=null&&f[k]!==m[k])why.push(k)
 if(f.pitch!=null&&(!m.pitch||Math.abs(f.pitch-m.pitch)>.001))why.push('pitch')
 if(exactKey(f.footprint)!==exactKey(m.footprint))why.push('footprint')
 if(f.mpn&&!m.mpn?.some(a=>exactKey(a)===exactKey(f.mpn)))why.push('mpn')
 if(m.size?.length!==3||f.size.some((d,i)=>Math.abs(d-m.size[i])>f.tolerance[i]+.00001))why.push('dimensions')
 if(m.license==='needs-review')why.push('license')
 if(m.origin==='extract')why.push('unverified-extract')
 return why
}
const compact=r=>({key:r.key,title:r.title,footprint:r.footprint,mpn:r.mpn,sha256:r.model,license:r.license,source:r.source,size:r.size,pins:r.pins,pitch:r.pitch})
export function searchParts(lib,ctx){
 const records=catalog(lib)
 const rows=[]
 for(const f of ctx.family.values()){
  const matches=[],rejected=[]
  for(const asset of records){
   const problem=conflicts(f,asset)
   if(!problem.length)matches.push(compact(asset))
   else if(!problem.includes('footprint')||f.mpn&&asset.mpn?.includes(f.mpn))rejected.push({key:asset.key,why:problem})
  }
  let remote=[]
  if(!matches.length){
   const index=find(lib,{q:f.footprint,origin:'kicad',limit:5})
   remote=index.results.map(({candidate,title,footprint,pins,pitch})=>({candidate,title,footprint,pins,pitch}))
  }
  rows.push({family:f.id,scope:f.scope,name:f.name,footprint:f.footprint,mpn:f.mpn,size:f.size,instances:ctx.counts.get(f.id),
    matches,rejected:rejected.slice(0,4),remote,state:matches.length===1?'matched':matches.length>1?'choose':remote.length?'download':'missing'})
 }
 return {rows,total:ctx.parts.size,families:rows.length,library:records.length,missing:rows.filter(r=>!r.matches.length).length,
  suggested:rows.filter(r=>r.matches.length===1).map(r=>({family:r.family,key:r.matches[0].key,sha256:r.matches[0].sha256,reason:'封装、器件身份与测量包络匹配，引用公共库固定版本'}))}
}
export function resolveParts(lib,ctx,query,bindings,{blobs=true}={}){
 const locks=bindingList.parse(bindings)
 const selected=new Map(),checked=new Map()
 const results=new Map(query.rows.map(row=>[row.family,row]))
 for(const entry of locks){
  const f=need(ctx.family.get(entry.family),'清单未要求该器件 '+entry.family)
  need(!selected.has(f.id),'一个型号只能锁定一个版本 '+f.id)
  const got=results.get(f.id)?.matches.find(m=>m.key===entry.key&&m.sha256===entry.sha256)
  need(got,'未检索到指定版本。新入库的模型请先重新检索 '+f.name,409,'SEARCH_FIRST')
  let record=checked.get(entry.key)
  if(!record){record=stored(lib,entry.key,blobs);checked.set(entry.key,record)}
  need(record.model===entry.sha256,'内容指纹已变更 '+entry.key,409,'MODEL_CHANGED')
  const rejects=conflicts(f,record)
  need(!rejects.length,f.id+' 绑定不符 '+rejects.join(', '),409,'INCOMPATIBLE')
  selected.set(f.id,{record,entry})
 }
 const missing=[...ctx.family.keys()].filter(id=>!selected.has(id))
 need(!missing.length,'缺少已入库且通过选择的器件 '+missing.slice(0,10).join('、'),422,'UNRESOLVED')
 return selected
}

// No mesh is made in this step. It freezes the instance list, lowers the
// observed positions to a millimetre BOM and creates the ordinary stock lock.
export function place(lib,doc,ctx,selected){
 const {plan,origin,align,areas}=ctx
 const [width,height]=plan.size
 const parts=[],rows=[]
 let floor=Infinity,ceiling=-Infinity
 for(const e of plan.parts){
  const f=ctx.family.get(e.family),a=areas.get(e.area),s=origin.get(e.proof)
  const {record:m,entry}=selected.get(f.id)
  const [w,h,d]=m.size
  const sign=e.side==='front'?1:-1
  const z=e.z??(e.id===plan.base?0:sign*((plan.thickness+d)/2+e.lift))
  const angle=Number(e.angle)
  if(e.id===plan.base){
   need(Math.abs(plan.thickness-d)<=.085&&Math.abs(z)<.0001,'基体厚度或基准面不符')
   if(plan.assemblyDatum!=='envelope')need(Math.abs(w-width)<=.05&&Math.abs(h-height)<=.05,'基体与产品坐标系不匹配')
  }
  const common={x:round(e.x,6),y:round(e.y,6),z:round(z,6),angle,side:e.side}
  parts.push({id:e.id,name:f.name,kind:f.kind,material:f.material,proof:s.id,sourceBox:e.box,
   detail:[e.detail||s.label,f.limitations].filter(Boolean).join(' · ').slice(0,396),level:'observed',...common,w,h,d,
   ref:e.ref||'',parent:e.parent||'',marking:e.marking||'',role:a.id,explode:e.explode||a.explode,
   ...(e.explodeWindow||a.explodeWindow?{explodeWindow:e.explodeWindow||a.explodeWindow}:{}),
   hotspot:a.part===e.id,physical:true,description:a.description})
  rows.push({owner:e.id,instance:e.id,key:m.key,note:entry.reason.slice(0,295),...common})
  floor=Math.min(floor,z-d/2);ceiling=Math.max(ceiling,z+d/2)
 }
 if(plan.assemblyDatum==='envelope'){
  // A removable connector may extend past the chassis. Check all four
  // asymmetric extremities against the drawing, including rolled parts.
  let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity
  for(const p of parts){
   const w=(p.angle%180?p.h:p.w)/2,h=(p.angle%180?p.w:p.h)/2
   l=Math.min(l,p.x-w);r=Math.max(r,p.x+w)
   t=Math.min(t,p.y-h);b=Math.max(b,p.y+h)
  }
  const drift=[l,t,r-width,b-height]
  need(drift.every(v=>Math.abs(v)<=.050001),'外形四边与机械图偏差过大，左上右下分别为 '+drift.map(n=>round(n,4)).join(' / ')+' mm',422,'ENVELOPE')
 }
 const offset=round((ceiling+floor)/2,6)
 for(const p of [...rows,...parts])p.z=round(p.z-offset,6)
 const depth=round(ceiling-floor,5)
 Object.assign(doc.identity,{width,height,depth,basis:origin.get(plan.basis.source).id,
  dimensionNote:(plan.basis.detail.replace(/[。.]$/,'')+'。总厚度按锁定的器件外形计算，未代替实物测量。').slice(0,570)})
 doc.align={...doc.align,...align}
 const zones=plan.zones.map(z=>({...z,z:round(z.z-offset,6),proof:origin.get(z.proof).id}))
 doc.bom=validateBom({parts,zones,exemptions:[]})
 bindEntries(lib,doc,rows)
 return {offset,depth,lock:doc.stock.digest,instances:rows.length,versions:doc.stock.locks.length,
   catalog:hash(doc.bom),restrictions:doc.stock.locks.filter(r=>r.license==='private').map(r=>r.key)}
}
