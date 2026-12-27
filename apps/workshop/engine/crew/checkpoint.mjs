// Provisional deliverables live outside the publication, audit, approval,
// import and live-frame namespaces. A checkout cannot promote a draft.
import {readFileSync} from 'node:fs'
import {fromBOM,liveBytes} from '../live.mjs'
import {prefabSnapshot,prefabPath} from './prefab/stream.mjs'
import {readHeader} from '../glb.mjs'
import {currentDefects} from './review/state.mjs'
import {coverage} from './coverage.mjs'
import {projectStandard,synopsis} from './four/standard.mjs'
import {historyFor} from './history.mjs'
import {need,safeId,now} from '../util.mjs'
import {phases} from './plan.mjs'

const key=o=>'crew/checkpoint/1/'+safeId(o.key)
const clean=(s,n=600)=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,' ').trim().slice(0,n)
function publicSource(v){
 try{
  const u=new URL(v)
  if(!['https:','http:'].includes(u.protocol)||u.username||u.password)return ''
  u.hash=''
  for(const k of [...u.searchParams.keys()])if(/key|token|credential|sign|expires|session|auth|cookie/i.test(k))u.searchParams.delete(k)
  return u.href.slice(0,1100)
 }catch{return ''}
}
function previousBuild(o,asset){
 const prepared=o.renewal?.prepared
 return !!(prepared&&asset&&(asset.rev||0)<prepared)
}
function candidates(lib,o,state){
 const {doc,rev}=state,id=o.id,all=[]
 const add=(source,r,model,at,seq,label,load,scope=[])=>{
  if(previousBuild(o,{rev:r})||r<=state.doc.renewalBase?.rev||model?.id!==id||!model.components?.length||!r||r>rev||!/^[a-f0-9]{64}$/.test(model.hash))return
  const plan=coverage(doc,model.components.map(t=>t.id),o.workflow===4)
  const full=plan?plan.remaining===0:source==='project'||source==='sample'
  const rank=model.workflow===4?5:source==='live'&&o.workflow===4?4:full?3:source==='prefab'?1:2
  all.push({source,rev:r,at,seq,label,scope,model,rank,plan,load})
 }
 if(doc.model?.workflow===4){
  const m=doc.model
  add('project',m.revision||rev,{id,workflow:4,hash:m.hash,bytes:m.bytes,triangles:m.summary?.triangles,components:m.components},
   m.assembly?.at,m.assembly?.seq,'四步装配与预览',()=>lib.get(m.hash))
 }else if(doc.model){
  const m=doc.model
  const record=lib.db.prepare(`SELECT rev,at FROM revisions WHERE id=? AND json_extract(content,'$.model.hash')=?
   AND json_extract(content,'$.model.proof') IS ? AND json_extract(content,'$.model.panel.digest') IS ?
   ORDER BY rev ASC LIMIT 1`).get(id,m.hash,m.proof??null,m.panel?.digest??null)
  if(record)add('project',record.rev,{id,hash:m.hash,bytes:m.bytes,triangles:m.summary?.triangles,components:fromBOM(doc.bom.parts)},
   record.at,null,'已检入的装配版本',()=>lib.get(m.hash))
 }
 const frames=lib.cache('render/live/2/'+id)
 if(frames?.id===id&&frames.model){
  for(const f of [frames,...(frames.steps||[]).slice().reverse()]){
   if(f.model?.hash===doc.model?.hash||all.some(v=>v.model.hash===f.model?.hash))continue
   // Only actual frames from this job can outrank its admitted assembly.
   if(!f.seq||!frames.history?.includes(f.model.hash))continue
   add('live',f.rev||frames.rev,f.model,f.at,f.seq,f.label,()=>liveBytes(lib,id,f.model.hash))
  }
 }
 let p
 try{if(o.workflow!==4)p=prefabSnapshot(lib,id)}catch{}
 if(p){
  const t=o.tasks.finishInspect
  const checked=t?.state==='done'&&t.metrics?.asset===p.model.hash
  const scope=[o.donor?.scope,...p.limits||[],...t?.metrics?.limitations||[]].filter(Boolean)
  add(checked?'sample':'prefab',p.rev,p.model,p.at,p.seq,p.label,()=>readFileSync(prefabPath(lib,id,p.model.hash)),scope)
 }
 return all.sort((a,b)=>b.rank-a.rank||(b.plan?.done||0)-(a.plan?.done||0)||b.rev-a.rev||String(b.at).localeCompare(String(a.at))||b.model.components.length-a.model.components.length)
}
function checkedAsset(lib,best,same){
 const {model}=best
 const bytes=same&&lib.present(model.hash)?lib.get(model.hash):best.load()
 need(bytes.length>0,'阶段模型文件为空')
 const {desc}=readHeader(bytes)
 need(desc.scenes?.length&&desc.meshes?.length&&!desc.buffers?.some(v=>v.uri)&&
  !desc.images?.some(v=>v.uri&&!v.uri.startsWith('data:')),'阶段模型必须包含场景、网格及内置资源')
 if(!lib.present(model.hash))lib.put(bytes)
 return model.hash
}
export function checkpointSummary(lib,o){
 const h=lib.cache(key(o))?.head
 return h&&h.id===o.id&&h.job===o.key&&!(h.hash&&previousBuild(o,{rev:h.modelRev}))?h:null
}
export function stageVersions(lib,o){
 const index=lib.cache(key(o))
 if(!index?.versions)return []
 const items=[]
 for(const token of index.versions){
  try{
   const r=lib.data(token)
   if(r.job!==o.key||r.id!==o.id||!r.provisional||previousBuild(o,r.asset))continue
   items.push({token,at:r.at,scope:r.scope,rev:r.rev,modelRev:r.asset?.rev,seq:r.asset?.seq,
    level:r.level,parts:r.asset?.components.length||0,pending:r.pending.length,reason:r.reason})
  }catch{} // An unreadable older entry must not hide a newer valid one.
 }
 return items
}
export function readCheckpoint(lib,o,token){
 const index=lib.cache(key(o))
 const digest=token||index?.head?.token
 need(digest&&index?.versions?.includes(digest),'没有这份阶段交付',404)
 const record=lib.data(digest)
 need(!previousBuild(o,record.asset),'返工前的版本仅保留在原始修订中',409,'STALE')
 need(record.job===o.key&&record.id===o.id&&record.provisional===true,'阶段交付归属不符',409)
 return record
}
function openFindings(lib,o,state,asset){
 const seen=new Set(),issues=[]
 function add(role,issue,part,from){
  const message=clean(issue,1000)
  if(!message)return
  const k=JSON.stringify([role,part||'',message])
  if(seen.has(k))return
  seen.add(k)
  issues.push({role,phase:phases[role]?.label||'工单',part:part||'',message,from})
 }
 const optional=(fn,what)=>{try{fn()}catch{add('inspection',what+'读取异常，需重取记录后复查。',null,'归档检查')}}
 if(state&&o.workflow!==4)optional(()=>{
  for(const q of currentDefects(lib,state.doc))add(q.role,q.issue,q.part,q.blocked?'检验退回':'改后待复测')
 },'检验退回记录')
 for(const q of o.budget?.heldEvidence||[])add(q.role,q.issue,q.part,'重复缺证 · 暂停派单')
 for(const t of Object.values(o.tasks)){
  for(const q of t.metrics?.responses||[]){
   if(q.observation)add(t.role,q.observation,q.part,({candidate:'找到候选 · 待独立确认',partial:'局部补证',missing:'缺少实物证据'})[q.status]||'待核实')
  }
  if(t.state==='done')continue
  for(const q of t.metrics?.rework||[])add(q.role,q.issue,q.part,'检入预检')
  const probes=t.metrics?.preflight
  if(asset&&probes?.asset===asset.hash&&(probes.frame==null||probes.frame===asset.seq)){
   for(const q of probes.items||[])add(q.owner,q.issue,q.part,'几何排查 · 未作验收')
  }
  if(!t.metrics?.rework?.length&&t.priorReceipt&&lib.present(t.priorReceipt)){
   optional(()=>{
    const prior=lib.data(t.priorReceipt)
    if(prior.job===o.key&&prior.id===o.id)for(const q of prior.items||[])add(q.role,q.issue,q.part,'上轮退回 · 待复测')
   },'上轮交接')
  }
  for(const issue of t.issues||[])if(!t.metrics?.rework?.some(q=>q.issue?.startsWith(issue)))add(t.role,issue,null,'工序交接')
 }
 if(o.prefab)for(const s of o.prefab.missing||[])add('teardown',s,null,'原版资料')
 if(state&&o.workflow!==4&&!o.prefab)optional(()=>{
  const c=lib.cache('crew/'+o.id+'/survey')
  if(c?.digest&&lib.present(c.digest))for(const m of lib.data(c.digest).missing||[]){
   if(!issues.some(q=>q.message.includes(m.slice(0,160))))add('annotate',m,null,'标注记录 · 尚需核对')
  }
 },'工位标注')
 return issues
}
const scopeNames={live:'建模预览帧',project:'已检入装配',prefab:'可见分件',sample:'授权参照合装',evidence:'取证记录'}
export function pinCheckpoint(lib,o,reason='阶段保存'){
 const state=o.id&&lib.head(o.id)?lib.read(o.id):null
 const index=lib.cache(key(o)),previous=checkpointSummary(lib,o)
 let old,best,revision,why=''
 try{if(previous)old=readCheckpoint(lib,o,previous.token)}catch{}
 if(state){
  let options=[]
  try{options=candidates(lib,o,state)}catch(e){why=clean(e.message)}
  for(const option of options){
   try{
    const basis=lib.read(o.id,option.rev)
    if(basis.doc.category!==state.doc.category||basis.doc.identity.sku!==state.doc.identity.sku)continue
    checkedAsset(lib,option,old?.asset?.hash===option.model.hash)
    best=option;revision=basis;break
   }catch(e){why=clean(e.message)}
  }
 }
 if(old?.asset&&(!best||best.rank<old.asset.rank||best.rank===old.asset.rank&&best.rev<old.asset.rev)&&
  state?.doc.identity.sku===old.sku&&lib.present(old.asset.hash)){
  try{
   lib.get(old.asset.hash)
   revision=lib.read(o.id,old.asset.rev)
   best={...old.asset,model:old.asset}
  }catch{}
 }
 const doc=state?.doc,at=now(),asset=best?{hash:best.model.hash,bytes:best.model.bytes,triangles:best.model.triangles,
  components:best.model.components,source:best.source,rank:best.rank,rev:best.rev,at:best.at,seq:best.seq,
  label:clean(best.label,200),plan:best.plan,scope:best.scope.map(v=>clean(v))}:null
 const facts=(doc?.facts||[]).filter(f=>f.status==='accepted').map(({field,value,source,page})=>({field,value,source,page}))
 const sources=(doc?.sources||[]).filter(s=>!s.quarantine&&!(doc.renewalBase&&s.owner==='own'&&s.role==='other')).map(s=>({id:s.id,label:clean(s.label),view:s.view,role:s.role,format:s.format,width:s.width,height:s.height,url:publicSource(s.url),hash:s.hash}))
 const pending=openFindings(lib,o,state,asset)
 const probes=o.tasks.model?.metrics?.preflight
 const quality=asset?(o.review&&o.tasks.deliver?.state==='done'?o.review:doc?.model?.assembly)||{}:{}
 const warnings=quality.warnings||[]
 const level=asset?quality.level||'L1':undefined
 const title=({L1:'基础外形',L2:'分件装配',L3:'分件与实拍已对照'})[level]
 const inspection=o.workflow===4&&asset&&asset.hash===doc?.model?.hash?projectStandard(lib,doc,quality.report):undefined
 const status=asset?{level,title,standard:synopsis(inspection),triangles:asset.triangles,warnings,reviewRequired:o.state==='review',compared:!!quality.compared}:{}
 for(const row of inspection?.rows||[]){
  if(!['missing','draft','mismatch'].includes(row.state))continue
  pending.push({role:row.role,phase:phases[row.role].label,part:row.checks.find(c=>c.issue)?.id||row.annotated[0]||'',
   message:row.label+' · '+row.reason,from:'拆件核对'})
 }
 for(const w of warnings){
  if(pending.some(q=>q.message===w.message&&q.part===(w.part||'')))continue
  const role=['visual','review'].includes(w.code)?'deliver':['facts','back','bare','routing','size'].includes(w.code)?'collect':w.code==='registration'?'layout':'build'
  pending.push({role,phase:phases[role].label,message:clean(w.message),part:w.part||'',from:w.code==='review'?'实拍复核':'交付提示'})
 }
 const info={...status,inspection,workflow:o.workflow,report:quality.report,format:'PartScope / stage / 1',provisional:true,job:o.key,id:o.id,name:doc?.identity.name||o.name||o.query,
  sku:doc?.identity.sku||'',rev:state?.rev||0,at,asset,scope:scopeNames[asset?.source||'evidence'],reason:clean(reason),
  sourceRevision:revision?.digest,modelIdentity:revision?.doc.identity,history:historyFor(lib.db,o.key),
  alignment:Object.entries(doc?.align||{}).map(([id,q])=>({id,side:q.side,rms:q.rms,maxCheck:q.maxCheck,mirrored:q.mirrored})),
  mechanical:asset&&probes?.asset===asset.hash&&(probes.frame==null||probes.frame===asset.seq)?probes.mechanical:undefined,
  facts,sources,pending,stages:Object.values(o.tasks).map(t=>({role:t.role,label:phases[t.role]?.label||t.role,state:t.state,attempts:t.attempts})),
  limitations:[asset?'阶段模型仅供复核，未获正式签核。':'暂无可核对的三维成果，保留已有资料和工序记录。',
   ...(quality.report?.summary?[quality.report.summary]:[]),
   ...(asset&&asset.rev!==state.rev?['模型来自 r'+asset.rev+'，当前证据已到 r'+state.rev+'，两者独立列示。']:[]),
   ...new Set([...(asset?.scope||[]),...(o.donor?.scope?[o.donor.scope]:[]),...o.tasks.verify?.metrics?.limitations||o.tasks.verify?.metrics?.limits||[]].filter(Boolean).map(v=>clean(v))),
   ...(!asset&&why?['模型暂不可读 · '+why]:[])]}
 const token=lib.putJSON(info)
 const head={...status,id:o.id,job:o.key,token,at,rev:info.rev,modelRev:asset?.rev,seq:asset?.seq,hash:asset?.hash,scope:info.scope,
  reason:info.reason,parts:asset?.components.length||0,pending:pending.length,facts:facts.length,sources:sources.length,
  bytes:asset?.bytes,provisional:true}
 lib.cache(key(o),{head,versions:[...new Set([token,...(index?.versions||[])])]})
 return head
}
