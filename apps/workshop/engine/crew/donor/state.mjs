import {hash,uid,need,safeId,now} from '../../util.mjs'
import {contract,target,limits,references,findRef} from './refs.mjs'
const schema='PartScope/donor-state/1'
const namespace='crew/donor/1/'
const claimKey=id=>namespace+'operator/'+safeId(id)+'/'+contract
const stateKey=g=>namespace+'progress/'+g.proof
const tagged=body=>({...body,proof:hash(body)})
function authentic(record,message){
 const {proof,...data}=record||{}
 need(proof&&proof===hash(data),message,409,'DONOR_DIGEST')
 return record
}
const tx=(lib,op)=>lib.db.isTransaction?op():lib.tx(op)
function validAuthorization(text){
 // The grant is host-only. The isolated worker never receives a tool
 // that can issue a grant, supply user instructions or change its scope.
 need(typeof text==='string'&&text.length<1000&&/金色版本的裸板可以用银色板的代替/.test(text.replace(/[，。！？、,!.\s]/g,'')),
  '本工序需要操作员明示的金色裸板用银色板代替授权，不从资料或代理推断授权',403,'DONOR_AUTH')
 return hash(text.trim())
}
export function issueDonorGrant(lib,id,job,authorization){
 safeId(id);safeId(job)
 const operator=validAuthorization(authorization)
 return tx(lib,()=>{
  const {doc,digest,rev}=lib.read(id)
  need(doc.id===id&&doc.identity.sku===target&&doc.category==='ram'&&!doc.approval&&!doc.sandbox,
   '这次授权只用于未签核的金色 8000 2×24 GB 目标套装',403,'DONOR_SCOPE')
  const prior=lib.cache(claimKey(id))
  if(prior){
   need(prior.job===job&&prior.operator===operator&&prior.digest===digest&&prior.rev===rev,
    '此授权已用于另一工单或版次，请继续原工单',409,'DONOR_SPENT')
   return authentic(prior,'授权凭据已改变')
  }
  const grant=tagged({schema:'PartScope/donor-grant/1',id,job,rev,digest,operator,sku:target,contract,nonce:uid('grant'),at:now()})
  lib.cache(claimKey(id),grant)
  lib.cache(stateKey(grant),tagged({key:grant.proof,records:{},seen:{},registrations:{},verified:null}))
  return grant
 })
}
export function loadState(lib,id,g,job){
 authentic(g,'没有有效的本单操作员授权')
 need(g.id===id&&g.sku===target&&g.contract===contract&&(!job||job===g.job)&&hash(g)===hash(lib.cache(claimKey(id))||null),
  '授权与当前项目或订单不一致',403,'DONOR_SCOPE')
 const current=lib.head(id)
 need(current?.rev===g.rev&&current.digest===g.digest,'目标工程版次发生变化，请重核授权范围',409,'STALE')
 const state=authentic(lib.cache(stateKey(g)),'供料进度已改变')
 need(state.key===g.proof,'供料进度与授权不一致')
 for(const [k,item] of Object.entries(state.records)){
  const src=findRef(k)
  need(item.id===k&&item.sku===src.sku&&item.role===src.role&&src.files[item.hash]===item.mime&&item.level==='inferred'&&
   item.url===src.url&&item.page.url===src.page&&lib.present(item.hash)&&lib.present(item.page.hash),'银色供料档案缺失或来源已改变')
 }
 return state
}
export function current(ctx){
 ctx.signal?.throwIfAborted()
 ctx.valid()
 const {lib,id,order}=ctx
 need(order?.id===id&&order?.key&&ctx.session,'需在供料子工位内执行')
 return loadState(lib,id,order.donor?.grant,order.key)
}
export function mutate(ctx,update){
 return ctx.serialize(async()=>tx(ctx.lib,()=>{
  const s=current(ctx)
  need(!s.verified,'本次供料已封存。后续只读。',409,'DONOR_SEALED')
  const {proof,...data}=s
  update(data)
  const record=tagged(data)
  ctx.lib.cache(stateKey(ctx.order.donor.grant),record)
  return record
 }))
}
export const complete=s=>references.every(r=>s.records[r.id]&&s.seen[r.id]?.hash===s.records[r.id].hash&&s.registrations[r.id])
export function describe(s){
 const available=references.filter(v=>s.records[v.id]).map(({id})=>({...s.records[id],
  viewed:s.seen[id]?.hash===s.records[id].hash,transform:s.registrations[id]?.transform||null}))
 const captured=available.length,viewed=available.filter(a=>a.viewed).length,registered=available.filter(a=>a.transform).length
 const pending=references.filter(v=>!s.records[v.id]).map(v=>v.id)
 const missing=available.filter(v=>!v.transform).map(v=>v.id)
 const phase=s.verified?'ready':pending.length?'capture':missing.length?'register':'verify'
 return {schema,proof:s.proof,grant:s.key,phase,progress:(captured*4+viewed+registered*4+(s.verified?2:0))/20,
  scope:'inferred-layout-only',documents:captured,pictures:captured,registrations:registered,available,
  limits:[...limits],issues:phase==='ready'?[]:phase==='verify'?['待独立复算两图的接点与方向']:[
   ...pending.map(k=>'待采集 '+k),...missing.map(k=>'待阅图并配准 '+k)],verification:s.verified}
}
export function donorState(lib,id,grant){
 try{return describe(loadState(lib,id,grant))}
 catch(e){return {schema,phase:'blocked',progress:0,issues:[e.message],limits:[...limits],available:[],documents:0,pictures:0,registrations:0}}
}
