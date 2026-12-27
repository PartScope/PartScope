// Draft mesh stream for the local interactive workspace. Frames are replaceable,
// do not enter revision history and cannot be published by calling this API.
import {existsSync,readFileSync,readdirSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {atomic,safeId,need,text,sha,uid,hash,now,Problem} from './util.mjs'
import {prefabSnapshot} from './crew/prefab/stream.mjs'
import {prefabKey} from './crew/prefab/gate.mjs'
import {coverage} from './crew/coverage.mjs'
import {projectStandard,synopsis} from './crew/four/standard.mjs'
import {requireEntry,entryStatus} from './production/entry.mjs'
import {displayView} from './production/display.mjs'
import {readHeader,inspectModel} from './glb.mjs'
import {mounting,poseText,seatingFor} from './mounted.mjs'
import {validExplodeWindow} from '../lib/motion-space.js'
const key=id=>'render/live/2/'+safeId(id)
const draftMode=workflow=>workflow===4||workflow==='skill'
const dir=(lib,id)=>join(lib.base,'previews',safeId(id))
const pathFor=(lib,id,h)=>join(dir(lib,id),need(/^[0-9a-f]{64}$/.test(h),'预览版本无效')&&h+'.glb')
const extents=(d,summary)=>Object.fromEntries(['width','height','depth'].map((k,i)=>[k,d[k]||summary?.size?.[i]||1]))
// Only pass public evidence fields. A revision and a draft can have the
// same identifier but different geometry and confidence.
const provenance=p=>['donor','donor-overlay'].includes(p.source?.kind)?
 {level:'inferred',source:{kind:p.source.kind,id:p.source.id,hash:p.source.hash,stockKey:p.source.stockKey,detail:String(p.source.detail||'').slice(0,420)}}:
 ['verified','corroborated','observed','inferred','unknown'].includes(p.level)?
 {level:p.level,detail:String(p.detail||'').slice(0,700),description:String(p.description||'').slice(0,520),proof:typeof p.proof==='string'?p.proof.slice(0,95):''}:{}
export const fromBOM=parts=>parts.filter(p=>p.physical!==false).map(p=>({id:p.id,label:p.name||p.label||p.id,kind:p.kind,role:p.role,parent:p.parent,material:p.material,side:p.side,marking:p.marking||'',
 center:p.center||[p.x,p.y,p.z],size:p.size||[p.w,p.h,p.d],hotspot:p.hotspot,explode:p.explode||[0,0,0],
 ...(validExplodeWindow(p.explodeWindow)?{explodeWindow:p.explodeWindow}:{}),
 ...(p.evidenceKind==='design'?{evidenceKind:'design'}:{}),...provenance(p)}))
const toFrame=(doc,info,parts)=>({id:doc.id,hash:info.hash,bytes:info.bytes,triangles:info.summary?.triangles,dimensions:extents(doc.identity,info.summary),components:fromBOM(parts)})
const hint=(value,fallback)=>text(value||fallback,'预览阶段',140,true)
export function beginStream(lib,id,label,{resume=false,workflow}={}){
 const gate=draftMode(workflow)?null:requireEntry(lib,id)
 const {doc,rev}=lib.read(id)
 const older=lib.cache(key(id)),job=uid('build')
 const state={job,rev,base:doc.model?.hash||'',id,at:now(),phase:'writing',label:hint(label,'开始建模'),seq:0}
 if(draftMode(workflow))state.workflow=workflow
 if(gate)state.proof=gate.proof
 if(older?.model&&(older.base===state.base||draftMode(workflow)&&draftMode(older.workflow))&&(!gate||gate.proof===older.proof)&&existsSync(pathFor(lib,id,older.model.hash))){
  state.model=older.model
  if(resume)Object.assign(state,{steps:older.steps||[],seq:older.seq||0,history:older.history||[]})
 }
 lib.tx(()=>{lib.cache(key(id),state);lib.cache('render/latest',id)})
 return state
}
function active(lib,id,job){
 const live=lib.cache(key(id))
 need(live&&job&&live.job===job&&live.phase==='writing','已有更新的预览任务，已忽略过期帧',409,'STALE')
 return live
}
export function setPhase(lib,id,job,label,phase='writing'){
 return lib.tx(()=>{
  const next={...active(lib,id,job),at:now(),phase,label:hint(label,'更新模型')}
  lib.cache(key(id),next)
  return next
 })
}
export function endStream(lib,id,job,aborted=false,label){
 return setPhase(lib,id,job,label||(aborted?'构建中止，保留上一帧':'已生成草稿'),aborted?'interrupted':'ready')
}
// A manually saved work-in-progress can be inspected from another window. It
// must not take over a stream currently written by the production process.
export async function showDraft(lib,id,bytes,label){
 const proof=requireEntry(lib,id)?.proof
 const desc=await inspectModel(bytes)
 const {job}=lib.tx(()=>{
  const old=lib.cache(key(id)),{doc,rev}=lib.read(id),at=now()
  need(!old||old.phase!=='writing'||Date.now()-Date.parse(old.at)>120000,'当前项目正在构建，请等待自动生成完成再送入草稿',409,'BUSY')
  const resume=old&&(!proof||old.proof===proof)&&(old.base===(doc.model?.hash||'')||old.model&&old.model.hash===doc.model?.hash)
  const state={...(resume?old:{}),
   rev,id,at,proof,base:doc.model?.hash||'',seq:resume?old.seq:0,job:uid('build'),label:hint(label,'手动预览'),phase:'writing'}
  lib.cache(key(id),state)
  return state
 })
 try{
  await liveFrame(lib,id,job,bytes,{label,summary:desc})
  return endStream(lib,id,job,false,label||'已送入预览')
 }catch(e){try{endStream(lib,id,job,true)}catch{}throw e}
}
export async function liveFrame(lib,id,job,bytes,{label,parts,internal=false,summary,guard,standard,skill}={}){
 const pending=active(lib,id,job)
 const gate=draftMode(pending.workflow)?null:requireEntry(lib,id)
 need(!gate||gate.proof===pending.proof,'本次装配依据已变化，请重建预览',409,'EVIDENCE_CHANGED')
 const {doc}=lib.read(id)
 const {desc:g}=readHeader(bytes)
 const detail=summary||(internal?{triangles:g.meshes.reduce((n,m)=>n+m.primitives.reduce((a,p)=>a+g.accessors[p.indices??p.attributes.POSITION].count/3,0),0)}:await inspectModel(bytes))
 const nodes=new Set(g.nodes.map(q=>q.extras?.partscopeId||q.name).filter(Boolean))
 const chosen=(parts||doc.bom.parts).filter(p=>p.physical!==false&&nodes.has(p.id))
 if(!chosen.length&&detail?.meshNodes){
  for(const v of detail.meshNodes){
   const name=v.chain?.at(-1)?.name
   if(!name||chosen.some(p=>p.id===name))continue
   const mid=v.min.map((x,i)=>(x+v.max[i])/2)
   chosen.push({id:name,label:name,center:[mid[0]+(doc.identity.width||detail.size[0])/2,(doc.identity.height||detail.size[1])/2-mid[1],mid[2]],size:v.min.map((x,i)=>v.max[i]-x),hotspot:true})
  }
 }
 need(chosen.length>0,'草稿没有命名实体，请保留部件编号或工单锚点')
 need(chosen.every(p=>p.explodeWindow===undefined||validExplodeWindow(p.explodeWindow)),'草稿分件的爆炸时间窗无效')
 const digest=sha(bytes),file=pathFor(lib,id,digest)
 const model=toFrame(doc,{hash:digest,bytes:bytes.length,summary:detail},chosen)
 if(pending.workflow==='skill'&&skill){
  model.dimensions=skill.dimensions
  model.skill=skill.view
 }
 if(standard)model.standard=standard
 need(model.components.length<=20000&&model.components.every(p=>typeof p.id==='string'&&p.id.length<=140&&[p.size,p.center,p.explode].every(v=>v.length===3&&v.every(n=>Number.isFinite(n)&&Math.abs(n)<100000))),'草稿缺少可用的坐标或尺寸')
 const state=lib.tx(()=>{
  guard?.()
  const old=active(lib,id,job)
  if(gate)need(lib.head(id)?.digest===gate.digest,'本次装配依据已变化，请重建预览',409,'EVIDENCE_CHANGED')
  need(old.seq===pending.seq,'丢弃过时的草稿帧',409,'STALE')
  if(!existsSync(file)||draftMode(pending.workflow)||sha(readFileSync(file))!==digest)atomic(file,bytes)
  const frame={label:hint(label,old.label),at:now(),rev:old.rev,seq:old.seq+1,model}
  const steps=[...old.steps||[],frame].slice(-20)
  while(steps.length>1&&steps.reduce((a,b)=>a+b.model.bytes,0)>384*1024*1024)steps.shift()
  const history=[...new Set(steps.map(s=>s.model.hash))]
  const v={...old,...frame,history,steps}
  lib.cache(key(id),v);lib.cache('render/latest',id)
  for(const f of readdirSync(dir(lib,id)))if(/^[0-9a-f]{64}\.glb$/.test(f)&&!history.includes(f.slice(0,-4))){
   try{unlinkSync(join(dir(lib,id),f))}catch{} // Only this stream's obsolete generated frames.
  }
  return v
 })
 return state
}
export function pickProject(lib,id){
 if(id!=='current')return id
 const latest=lib.cache('render/latest')
 if(latest&&lib.head(latest))return latest
 return lib.db.prepare("SELECT id FROM revisions WHERE json_extract(content,'$.model.hash') IS NOT NULL ORDER BY at DESC LIMIT 1").get()?.id||lib.ids()[0]
}
export function liveSnapshot(lib,id,step=null,includeDisplay=true){
 id=pickProject(lib,id)
 if(!id)return {id:'',name:'等待第一个项目',phase:'idle',label:'等待第一帧',rev:0,seq:0,steps:[],model:null,draft:false}
 const {doc,rev,at}=lib.read(id)
 const last=lib.cache(key(id)),four=draftMode(last?.workflow)||doc.model?.workflow===4
 const gate=four?null:entryStatus(lib,id)
 const saved=doc.model&&(!gate||!gate.blocked&&doc.model.proof===gate.proof)?toFrame(doc,doc.model,doc.model.workflow===4?doc.model.components||doc.bom.parts:doc.bom.parts):null
 const valid=last&&(draftMode(last.workflow)||!gate||!gate.blocked&&gate.proof===last.proof)&&(draftMode(last.workflow)||last.base===(doc.model?.hash||'')||last.model?.hash&&last.model.hash===doc.model?.hash)
 const ready=valid&&last.model&&existsSync(pathFor(lib,id,last.model.hash))
 const prefab=gate?.blocked&&!doc.model?prefabSnapshot(lib,id,step):undefined
 const frames=ready?last.steps||[]:[]
 // A worker may stream several isolated subassemblies in sequence. Index
 // only absent IDs, never graft older parts onto the current GLB or BOM.
 const partFrames=Object.create(null)
 if(ready&&last.model.hash!==saved?.hash){
  const have=new Set(last.model.components.map(p=>p.id))
  for(let i=frames.length-2;i>=0;i--){
   const {model,seq}=frames[i]
   if(!existsSync(pathFor(lib,id,model.hash)))continue
   for(const p of model.components)if(!have.has(p.id)){
    partFrames[p.id]=seq;have.add(p.id)
   }
  }
 }
 const selected=step?frames.find(t=>t.seq===+step):null
 if(step&&!prefab)need(selected,'该步骤已更新，回到当前构建',409,'STALE')
 const candidate=selected?selected.model:ready?last.model:saved
 // Earlier frames omit evidence fields. Reuse the admitted ledger only
 // when the exact same GLB is in the active revision.
 const current=saved&&candidate?.hash===saved.hash?saved:candidate
 let phase=valid?last.phase:'committed'
 let label=valid?last.label:current?'当前检入模型':'等待第一帧'
 if(valid&&last.model&&!ready){phase='interrupted';label='草稿缓存不可用，已回到检入版本'}
 if(phase==='writing'&&Date.now()-Date.parse(last.at)>120000){phase='interrupted';label='构建暂停，保留最近画面'}
 if(valid&&ready&&phase==='ready'&&current&&current.hash===saved?.hash){phase='committed';label='工坊检入版本'}
 if(gate&&!current){phase=gate.blocked?'review':'queued';label=gate.text}
 const standard=four&&current?(current.hash===saved?.hash?synopsis(projectStandard(lib,doc)):current.standard):undefined
 return {id,rev,gate,prefab,partFrames,standard,workflow:current?.skill?'skill':four?4:undefined,coverage:current&&!current.skill?coverage(doc,current.components.map(v=>v.id),four):undefined,name:doc.identity.name,model:current,saved,display:includeDisplay&&!current?.skill?displayView(lib,doc):undefined,at:valid?last.at:at,job:valid?last.job:'',seq:valid?last.seq:0,phase,label,
  steps:frames.map(({seq,label,at,model})=>({seq,label,at,hash:model.hash,parts:model.components.length})),
  draft:!!ready&&current.hash!==saved?.hash,source:ready?'live':'projects'}
}
// Presentation is deliberately separate from the production snapshot.
// A historical frame may be viewed while references are being corrected.
// It cannot satisfy a receipt, a release, a screenshot anchor on the new
// revision, a stock check, or a geometry feedback requirement.
export function livePresentation(lib,id,step=null){
 const s=liveSnapshot(lib,id,null)
 if(!s.id)return s
 const exact=()=>step?liveSnapshot(lib,s.id,step):s
 if(draftMode(lib.cache(key(s.id))?.workflow)||!seatingFor(s.id)||s.prefab)return exact()
 const last=lib.cache(key(s.id))
 if(!last?.steps?.length||last.id!==s.id||last.phase!=='ready')return exact()
 const historical=!s.model
 let original
 if(historical){
  const {doc}=lib.read(s.id)
  if(!last.proof||!doc.model||last.model?.hash!==doc.model.hash||doc.model.proof!==last.proof||
     doc.model.panel?.provenance?.rev!==last.rev||doc.approval||doc.sandbox)return exact()
  original=lib.read(s.id,last.rev+1).doc
  if(original.model?.hash!==last.model.hash||original.model.proof!==last.proof||
    original.identity.sku!==doc.identity.sku||['width','height','depth'].some(k=>original.identity[k]!==doc.identity[k]))return exact()
 }else if(last.job!==s.job||last.model?.hash!==s.model.hash)return exact()
 const frames=last.steps.filter(f=>f.model?.id===s.id&&last.history?.includes(f.model.hash)&&existsSync(pathFor(lib,s.id,f.model.hash)))
  .map(f=>({...f,pose:mounting(s.id,f.model.components)?.pose}))
 const def=frames.at(-1),assembled=frames.findLast(f=>f.pose==='mounted')
 if(!assembled||!def||def.model.hash!==last.model.hash)return exact()
 const pick=step?frames.find(f=>f.seq===+step):def.pose==='loose'||def.pose==='empty'?assembled:def
 if(!pick)return exact()
 const label=f=>poseText(f.pose)||f.label
 const steps=frames.map(f=>({seq:f.seq,label:label(f),at:f.at,hash:f.model.hash,parts:f.model.components.length,pose:f.pose}))
 if(!historical&&pick.model.hash===s.model.hash)return {...s,steps,pose:pick.pose,
  label:s.phase==='committed'?s.label:pick.pose==='mounted'&&/空槽|无附件|检修/.test(s.label)?label(pick):s.label}
 if(!historical&&step)return {...exact(),steps,pose:pick.pose}
 const version=historical?last.rev+1:undefined
 return {...s,model:pick.model,standard:pick.model.standard,job:last.job,seq:pick.seq,at:pick.at,steps,partFrames:{},coverage:null,
  source:'live',phase:historical?'historical':'ready',draft:true,pose:pick.pose,historical:version,
  label:label(pick)+(historical?' · 原工单 r'+version+' · 待复核':' · 装配待复核')}
}
export function livePath(lib,id,h){
 const cached=lib.cache(key(id))
 need(cached&&(cached.model?.hash===h||cached.history?.includes(h)),'该帧已被更新',409,'STALE')
 const file=pathFor(lib,id,h)
 need(existsSync(file),'此预览帧已经过期',409,'STALE')
 return file
}
export function liveBytes(lib,id,h){
 const b=readFileSync(livePath(lib,id,h))
 need(b.length,'草稿为空，已保留当前画面',409,'CORRUPT')
 return b
}
export function compactStatus(s){
 const {id,phase,at,label,rev,seq,job,draft,coverage}=s
 return {id,phase,at,label,rev,seq,job,draft,coverage,prefab:s.prefab&&{hash:s.prefab.model.hash,seq:s.prefab.seq},hash:s.model?.hash,parts:s.model?.components?.length}
}
export function watchLive(lib,id,res){
 const update=()=>{const q=compactStatus(liveSnapshot(lib,id,null,false));return JSON.stringify(q)}
 let last=update(),lastSent=Date.now()
 res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store','X-Accel-Buffering':'no'})
 res.write('retry: 1500\ndata: '+last+'\n\n')
 // Database and writer can be in different processes. Only read frame metadata on change.
 const probe=lib.db.prepare("SELECT (SELECT rev FROM revisions WHERE id=? ORDER BY rev DESC LIMIT 1) AS rev, (SELECT rowid FROM cached WHERE key=?) AS frame,(SELECT rowid FROM cached WHERE key=?) AS subframe")
 const run=lib.db.prepare('SELECT rowid,job FROM factory_runs WHERE project=? ORDER BY at DESC, rowid DESC LIMIT 1')
 const history=lib.db.prepare('SELECT data FROM factory_runs WHERE job=?')
 let token='',reported='',lineRow=0
 const line=lib.db.prepare("SELECT rowid,payload FROM cached WHERE key='production/active-line/1'")
 function publish(target){
  if(!target)return
  const batch=line.get()
  if(batch&&batch.rowid!==lineRow){
   lineRow=batch.rowid
   res.write('event: queue\ndata: '+batch.payload+'\n\n')
  }
  const row=run.get(target),next=target+'/'+(row?.rowid||0)
  if(next===reported)return
  reported=next
  if(!row)return
  const item=history.get(row.job)
  if(item)res.write('event: pipeline\ndata: '+item.data+'\n\n')
 }
 publish(pickProject(lib,id))
 const task=setInterval(()=>{
  if(res.destroyed)return
  try{
   const target=pickProject(lib,id)
   if(!target){
    if(Date.now()-lastSent>12000){res.write(': idle\n\n');lastSent=Date.now()}
    return
   }
   const v=probe.get(target,key(target),prefabKey(target))
   publish(target)
   const next=target+'/'+v.rev+'/'+v.frame+'/'+v.subframe
   if(next!==token||Date.now()-lastSent>12000){
    token=next
    const data=update()
    if(last!==data){res.write('data: '+data+'\n\n');last=data}
    else if(Date.now()-lastSent>12000)res.write(': alive\n\n')
    lastSent=Date.now()
   }
  }catch{res.end()}
 },260)
 task.unref()
 res.once('close',()=>clearInterval(task))
}
