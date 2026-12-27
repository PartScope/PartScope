import {need,hash,now,safeId} from '../util.mjs'
import {requested} from '../astra.mjs'
import {evidenceKey} from './geometry/evidence.mjs'

// A photo pass consumes existing layout data, never a chat screenshot.
const four=o=>o.workflow===4||!!o.tasks?.collect
export const viewOrder=o=>!!(o?.id&&['running','queued','blocked'].includes(o.state)&&
 (four(o)?o.tasks?.layout?.state==='done':o.plugin==='workcell'&&!o.prefab&&!o.donor&&o.model===requested&&
 o.tasks?.verify?.state==='done'&&o.tasks?.annotate?.state==='done'&&
 /^[a-f0-9]{64}$/.test(o.tasks.annotate.metrics?.digest||'')))

export function viewPermit(store,key){
 const order=store.load(key),{lib}=store,id=order.id
 need(viewOrder(order)&&store.forProject(id)===key,'工单没有可接续的复核点位',409,'PAUSED')
 const {doc,rev}=lib.read(id)
 need(order.rev===rev&&!doc.sandbox&&!doc.approval&&!doc.recipe&&!doc.optics,'工单不可继续实测',409,'STALE')
 if(four(order)){
  const check=()=>{
   const current=store.load(key)
   need(four(current)&&viewOrder(current)&&current.id===id&&current.rev===rev&&lib.head(id)?.rev===rev&&store.forProject(id)===key,
    '主工单已暂停、签核或更换版本',409,'PAUSED')
  }
  return {order,doc,rev,basis:key+'/'+rev,check}
 }
 const survey=lib.cache('crew/'+id+'/survey'),witness=lib.cache('crew/verification/1/'+id)
 need(survey?.digest===order.tasks.annotate.metrics.digest&&survey.gate===evidenceKey(doc)&&
  witness?.proof===survey.gate&&witness?.outcome==='continue','零件档案或资料见证已变更',409,'STALE')
 const basis=hash([key,id,rev,survey.gate,survey.digest,witness])
 const check=()=>{
  const current=store.load(key)
  need(viewOrder(current)&&current.id===id&&current.rev===rev&&lib.head(id)?.rev===rev&&store.forProject(id)===key&&
   current.tasks.annotate.metrics.digest===survey.digest,'主工单已暂停、签核或更换版本',409,'PAUSED')
  const q=lib.cache('crew/'+id+'/survey')
  need(hash([key,id,rev,q?.gate,q?.digest,lib.cache('crew/verification/1/'+id)])===basis,
   '多图标注的工单依据已变更',409,'STALE')
 }
 return {order,doc,rev,basis,check}
}

const path=(job,photo)=>'crew/views/follow-up/1/'+safeId(job)+'/'+safeId(photo)
export function viewFollowup(lib,job,s,basis){
 const v=lib.cache(path(job,s.id))
 if(!v)return
 const {seal,...raw}=v
 return v.photo===s.id&&v.hash===s.hash&&v.basis===basis&&v.job===job&&seal===hash(raw)?v:undefined
}
export function recordFollowup(lib,job,s,basis,{stage,why,draft=null,terminal=false}){
 const prev=viewFollowup(lib,job,s,basis)
 const tries=prev?.stage===stage&&prev.draft===draft?prev.tries+1:1
 const done=terminal||tries>=2
 const v={job,photo:s.id,hash:s.hash,basis,stage,draft,tries,at:now(),terminal:done,
  retry:done?0:Date.now()+900000,why:String(why).slice(0,320)}
 lib.cache(path(job,s.id),{...v,seal:hash(v)})
 return v
}
