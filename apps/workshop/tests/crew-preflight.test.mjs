import assert from 'node:assert/strict'
import {test} from 'node:test'
import {table,stageFeedback,dispatchReturns,changeScopes} from '../engine/crew/plan.mjs'
import {preflightTools,checklistFor} from '../engine/crew/preflight.mjs'
import {observations} from '../engine/crew/cert/preflight.mjs'

function sample(){
 const id='sample',events=[],session='current-session'
 const order={id,key:'sample-run',rev:7,feedback:[],tasks:table(),state:'running'}
 const frame={job:'local-job',seq:14,model:{hash:'current-frame'}}
 const data=new Map()
 const lib={head:()=>({rev:order.rev}),cache:k=>k==='render/live/2/sample'?frame:data.get(k),present:k=>data.has(k),data:k=>data.get(k)}
 const ctx={lib,id,order,session,role:'model',valid:()=>{},event:e=>events.push(e)}
 const task=order.tasks.model
 Object.assign(task,{session,state:'running'})
 let seq=0,monitored=0
 function tools(inspect){
  const checklist=checklistFor(ctx,{id})
  const {catalog}=preflightTools(ctx,{site:'static',panel:true,inspect,monitor:async()=>{monitored++},checklist})
  const call=async(tool,args={})=>{
   const q=await catalog.reply({tool,arguments:args,callId:String(++seq)})
   const value=JSON.parse(q.contentItems[0].text)
   return {success:q.success,...value}
  }
  return {catalog,checklist,check:args=>call('workshop_preflight',args),list:args=>call('workshop_checklist',args)}
 }
 return {id,ctx,data,frame,task,tools,events,order,monitored:()=>monitored}
}
test('the integrator retains every owner in a batch and audit callers keep their own permissions',async()=>{
 const {order:o}=sample()
 const items=Array.from({length:23},(_,i)=>({role:i%2?'facts':'register',issue:'原件和点位 '+i}))
 dispatchReturns(o,'inspection',items,'audit')
 const saved=JSON.parse(JSON.stringify(o)),task=saved.tasks.model
 const notes=stageFeedback(saved.feedback,'model',task).map(v=>v.note)
 assert.deepEqual(notes,items.map(q=>q.issue))
 assert(changeScopes.register.includes('frameNote'))
 assert(!changeScopes.register.includes('identity'))
 assert(!changeScopes.model.includes('frameNote'))
})
test('one receiver report + duplicate text + original survey produce one entry per actual gap',async()=>{
 const {data,task,tools,order,ctx}=sample()
 const missing=['实物拆解尚缺原片','待补正面完整图像']
 data.set('crew/sample/survey',{digest:'survey'})
 data.set('survey',{missing})
 const issue='待交接的实物缺口 0 · '+missing[0]
 const rework=[{role:'annotate',issue},{role:'model',issue:'外壳缺件',part:'rim'}]
 task.metrics={rework}
 task.issues=[issue,'外壳缺件']
 const {list}=tools()
 const v=await list()
 assert.equal(v.total,3)
 assert.deepEqual(v.byRole,{annotate:2,model:1})
 assert.equal(v.items[0].issue,missing[0])
 assert.equal(v.items[0].index,0)
 task.priorReceipt='receipt'
 data.set('receipt',{id:'sample',job:order.key,items:rework})
 dispatchReturns(order,'model',[{role:'annotate',issue}],'later')
 assert.equal(checklistFor(ctx,{id:'sample'}).total,3)
 data.get('receipt').job='another'
 assert.equal(checklistFor(ctx,{id:'sample'}).total,2)
})
test('the model can get all failures and independent observations on one frame without committing',async()=>{
 const {tools,events,monitored,order}=sample()
 let calls=0
 const rework=Array.from({length:43},(_,i)=>({role:'annotate',issue:'原片 '+i,kind:'missing-centre'}))
 const {check,catalog}=tools(async()=>{calls++;return {ok:false,issues:[],metrics:{rework},probes:{items:[{kind:'interface',owner:'model',issue:'孔位',from:'probe'}],summary:{groups:27}}}})
 assert.deepEqual(catalog.declarations.map(q=>q.name),['workshop_checklist','workshop_preflight'])
 const first=await check(),next=await check({offset:first.next}),last=await check({offset:next.next})
 assert.equal(first.total,44)
 assert.equal(first.receiverIssues,43)
 assert.equal(first.mechanical.groups,27)
 assert.equal(first.byKind.interface,1)
 assert.equal(first.items[0].issue,'孔位')
 assert.deepEqual([first.items.length,next.items.length,last.items.length,last.next],[20,20,4,null])
 assert(first.readOnly&&!first.ok)
 assert.equal(calls,1)
 assert.equal(monitored(),1)
 assert.equal(events.filter(e=>e.type==='note').length,1)
 assert.equal(order.rev,7)
 assert.equal(order.tasks.model.state,'running')
 assert.equal((await check({path:'/tmp/other'})).success,false)
})
test('a changed job, session, revision, frame, or owner invalidates a preview result',async()=>{
 for(const mutate of [
   s=>s.order.rev++,s=>s.task.session='next',s=>s.ctx.role='stock',s=>s.task.state='done',
   s=>s.frame.seq++,s=>s.frame.job='other',s=>s.frame.model={hash:'new'}
 ]){
  const s=sample()
  const {check}=s.tools(async()=>{mutate(s);return {ok:true,issues:[]}})
  assert.equal((await check()).success,false)
 }
 const s=sample(),{check}=s.tools(async()=>({ok:true,issues:[]}))
 assert.equal((await check({offset:1})).success,false)
 assert.equal((await check()).ok,true)
 s.frame.seq++
 assert.equal((await check({offset:1})).success,false)
})
test('mechanical probes keep scope distinct from receipt and report each adverse finding',()=>{
 const r=observations({parts:19,stock:7,axes:{count:4},ports:{blocked:'外壳穿入插接面'},sites:{bindings:6,missing:[{role:'annotate',part:'J1',issue:'缺照片'}]},
  holes:[{zone:'H5',failed:[['base','ring']]}],rotors:[{owner:'fan'},{blocked:'风扇碰线'}],interferences:[['shell','heat',8]]})
 assert.equal(r.summary.failedPassages,1)
 assert.equal(r.summary.interferencePairs,1)
 assert.equal(r.summary.contacts,null)
 assert.deepEqual(r.items.map(q=>q.kind),['interface','rotor','interference','passage','stock-location'])
 assert(r.items.every(q=>q.from==='probe'))
})
