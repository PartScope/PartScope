// Read-only projection of the order journal. The feedback stream stays
// separate: a later task starting is not evidence that a remark was delivered.
import {hash,need,safeId} from '../util.mjs'
import {fourRole} from './plan.mjs'

const origin=(key,seq)=>'crew/feedback-origin/1/'+key+'/'+seq
const roleAt=(o,r)=>o.workflow===4||o.tasks?.collect?fourRole(r):r
const asRole=(o,item)=>{
 const role=roleAt(o,item.role)
 return role===item.role?item:{...item,role,legacyRole:item.role}
}
const matches=(o,f,e)=>f.at===e.at&&f.note===e.note&&
 (f.legacyRole?f.legacyRole===e.role:f.role===e.role||f.role===roleAt(o,e.role))
const credited=f=>typeof f.by==='string'&&!!f.by.trim()
const fingerprint=(o,event)=>hash({project:o.id,order:o.key,event})
const original=(store,key,seq)=>store.db.prepare(
 "SELECT seq,job,at,role,kind,note,detail FROM crew_events WHERE job=? AND seq=? AND kind='feedback'"
).get(key,seq)

// Local, explicit migration only. There is no route or agent tool for this.
// The separate stamp contains no message body, worker ID or delivery claim.
export function confirmFeedback(store,key,seq,expectedDigest){
 const o=store.load(safeId(key))
 need(o.key===key&&o.id&&Number.isSafeInteger(seq)&&seq>0,'需要原始工单及反馈序号')
 const event=need(original(store,key,seq),'原始反馈不存在')
 const digest=fingerprint(o,event)
 need(digest===expectedDigest,'当前工单或原始反馈指纹不符')
 const targets=(o.feedback||[]).filter(f=>matches(o,f,event))
 need(targets.length===1&&!credited(targets[0]),'仅可确认未署名且唯一的历史反馈')
 const address=origin(key,seq),prior=store.lib.cache(address)
 need(!prior||prior.by==='user'&&prior.digest===digest,'已有不同的归属记录')
 if(!prior)store.lib.cache(address,{digest,by:'user'})
 return {seq,digest}
}
export function feedbackForDisplay(store,o){
 const rows=o.feedback||[]
 const display=f=>asRole(o,{...f})
 if(rows.every(credited))return rows.map(display)
 const confirmed=new Set()
 const events=store.db.prepare("SELECT seq,job,at,role,kind,note,detail FROM crew_events WHERE job=? AND kind='feedback'").all(o.key)
 for(const event of events){
  const stamp=store.lib.cache(origin(o.key,event.seq))
  if(stamp?.by!=='user'||stamp.digest!==fingerprint(o,event))continue
  const targets=rows.filter(f=>matches(o,f,event))
  if(targets.length===1)confirmed.add(targets[0])
 }
 return rows.map(f=>display(credited(f)?f:{...f,by:confirmed.has(f)?'user':'legacy'}))
}

const short=(s,max=1800)=>typeof s==='string'&&s.length<=max&&s.trim()?s:''
function parse(s){
 try{
  const value=JSON.parse(s)
  if(value&&typeof value==='object'&&!Array.isArray(value))return value
 }catch{}
 return {}
}
function completion(o,e,d,last){
 const text=short(d.message)
 if(!text||!Object.hasOwn(o.tasks||{},e.role))return text
 const t=o.tasks[e.role],full=short(t.message)
 // The controller saves only the first 540 characters in the event and
 // keeps the current completion in the task. Never backfill a prior attempt.
 if(t.state!=='done'||!full.startsWith(text)||full.length<=text.length||last.get(e.role)!==e.seq)return text
 if(t.finished){
  const elapsed=Date.parse(e.at)-Date.parse(t.finished)
  if(!Number.isFinite(elapsed)||elapsed<0||elapsed>5000)return text
 }
 return full
}

function investigation(store,o,e,d){
 // A possibly repeated investigation of the same topic can reuse the cache
 // key. Only a matching attempt may expand an abbreviated result.
 const text=short(e.note)
 if(e.kind!=='finding'||text.length!==800||!d.session||!short(d.feedback)||!short(d.goal))return text
 try{
  const snapshot=store.lib.cache('crew/lead/'+o.key+'/'+hash([d.feedback,d.goal]).slice(0,18))
  if(snapshot?.id===o.id&&snapshot.state==='done'&&snapshot.feedback===d.feedback&&snapshot.goal===d.goal&&
   snapshot.session===d.session&&short(snapshot.message,3000).startsWith(text))return snapshot.message
 }catch{}
 return text
}

function message(store,o,e,last){
 const {seq,at,role,kind}=e,d=parse(e.detail)
 let text=short(e.note),detail
 if(kind==='note')text=short(d.text,2600)
 else if(kind==='done')text=completion(o,e,d,last)
 else if(kind==='review'&&role==='deliver'&&short(d.message))text=d.message
 else if(kind==='frame'){
  detail={}
  if(Number.isSafeInteger(d.seq)&&d.seq>=0)detail.seq=d.seq
  if(Number.isSafeInteger(d.parts)&&d.parts>=0)detail.parts=d.parts
  if(typeof d.hash==='string'&&/^[a-f0-9]{64}$/.test(d.hash))detail.hash=d.hash
  if(short(d.label,420))detail.label=d.label
  if(typeof d.partial==='boolean')detail.partial=d.partial
  if(!text)text=detail.label
 }else if(kind==='issue'&&Array.isArray(d.issues)){
  const issues=d.issues.filter(s=>short(s,960)).slice(0,6)
  if(issues.length)detail={issues}
 }else if(kind==='rework'&&Array.isArray(d.fixes)){
  const fixes=d.fixes.filter(q=>short(q?.role,60)&&short(q?.issue||q?.detail,960))
   .map(q=>asRole(o,{role:q.role,issue:q.issue||q.detail}))
  if(fixes.length)detail={fixes}
 }else if(['research','finding','investigationError'].includes(kind)){
  text=investigation(store,o,e,d)
  detail={}
  if(short(d.goal,1100))detail.goal=d.goal
  if(short(d.feedback,60)&&o.feedback?.some(x=>x.at===d.feedback))detail.feedback=d.feedback
 }
 if(!text)return null
 const item={id:'event-'+seq,at,seq,role:role||'workflow',kind,text}
 if(detail&&Object.keys(detail).length)item.detail=detail
 return asRole(o,item)
}

export function timeline(store,o,before=0,limit=48){
 const key=safeId(o.key),db=store.db
 const cursor=Number.isSafeInteger(+before)&&+before>0?+before:Number.MAX_SAFE_INTEGER
 const n=Number.isSafeInteger(+limit)&&+limit>0?Math.min(120,+limit):48
 const last=new Map(db.prepare("SELECT role,max(seq) seq FROM crew_events WHERE job=? AND kind='done' GROUP BY role")
  .all(key).map(x=>[x.role,x.seq]))
 // Filter in SQLite first. A lengthy run of tool calls must neither empty
 // the visible page nor consume the pagination cursor. Use one visible row
 // of lookahead so older pages end precisely at the last real message.
 const rows=db.prepare(`SELECT seq,at,role,kind,note,
  CASE WHEN length(detail)<=24000 OR (kind='rework' AND length(detail)<=320000) THEN detail ELSE '{}' END detail
  FROM crew_events WHERE job=? AND seq<? AND kind IN
   ('note','done','issue','rework','advance','scopeDone','review','blocked','research','finding','investigationError','frame')
  ORDER BY seq DESC`).iterate(key,cursor)
 const items=[]
 let older=0
 for(const e of rows){
  const item=message(store,o,e,last)
  if(!item)continue
  if(items.length===n){older=items.at(-1).seq;break}
  items.push(item)
 }
 return {items:items.reverse(),before:older}
}
