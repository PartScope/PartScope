import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as nap} from 'node:timers/promises'
import {temporary,demo} from './support.mjs'
import {Library} from '../engine/library.mjs'
import {Foreman} from '../engine/crew/controller.mjs'
import {Orders} from '../engine/crew/store.mjs'
import {historyFor,limits,summarizeHistory,noteResult} from '../engine/crew/history.mjs'
import {pinCheckpoint,readCheckpoint,checkpointSummary} from '../engine/crew/checkpoint.mjs'
import {showDraft} from '../engine/live.mjs'
import {sha} from '../engine/util.mjs'

function setup(t,execute,extra={}){
 const tmp=temporary(),lib=new Library(tmp.dir),errors=[]
 const fm=new Foreman(lib,{execute,width:1,backoff:0,limits:{idleMs:500,turnMs:2500,...extra},onError:e=>errors.push(e.message)})
 t.after(async()=>{await fm.stop();lib.close();tmp.dispose();assert.deepEqual(errors,[])})
 const o=fm.submit({query:'Model for controlled worker test'})
 async function settle(){
  fm.start()
  for(let i=0;i<250;i++){
   const v=fm.store.load(o.key)
   if(!['running','queued'].includes(v.state))return v
   fm.tick()
   await nap(10)
  }
  assert.fail('the order kept running')
 }
 return {lib,fm,o,settle}
}
test('a provider ignoring abort loses mutation rights, the second stall yields a stage record',async t=>{
 let late,calls=0
 const {lib,settle,fm}=setup(t,ctx=>{calls++;late=ctx;return new Promise(()=>{})},{idleMs:40})
 const job=await settle()
 assert.equal(calls,2)
 assert.equal(job.halt.kind,'idle')
 assert.equal(job.workers,0)
 assert.throws(late.valid)
 const head=checkpointSummary(lib,job),record=readCheckpoint(lib,job,head.token)
 assert.equal(record.asset,null)
 assert.equal(record.provisional,true)
 assert.equal(job.state,'blocked')
 assert.equal(record.pending.length,1)
 assert.equal(fm.pending.size,0)
 assert.equal(historyFor(lib.db,job.key).retries,1)
})
test('activity cannot keep a failed provider alive indefinitely',async t=>{
 const {settle}=setup(t,ctx=>new Promise(()=>{
  const timer=setInterval(()=>ctx.event({type:'work',ok:true,name:'imageView'}),15)
  ctx.signal.addEventListener('abort',()=>clearInterval(timer),{once:true})
 }),{idleMs:500,turnMs:95})
 const job=await settle()
 assert.equal(job.halt.kind,'duration')
 assert.equal(job.tasks.identify.attempts,2)
})
test('same substantive upstream failure stops on third occurrence, even across invalidation',async t=>{
 let i=0
 const {lib,settle,fm,o}=setup(t,({role})=>role==='model'?{ok:false,issues:['缺同版定位'],metrics:{rework:[
  {role:'annotate',part:'front',issue:'r'+(++i)+' 正面饰板缺定位点'},
  {role:'annotate',issue:'其他缺口 '+i}
 ]}}:{ok:true,issues:[],metrics:{}})
 for(const item of Object.values(o.tasks))if(!['model','visual','handoff','inspection'].includes(item.role))item.state='done'
 fm.store.save(o)
 const job=await settle()
 assert.equal(job.halt.kind,'repeat')
 assert.equal(job.halt.owner,'annotate')
 assert.equal(job.tasks.model.attempts,3)
 assert.equal(job.round,2)
 assert.equal(job.tasks.annotate.attempts,2)
 assert.equal(readCheckpoint(lib,job).pending.length,3)
 assert.equal(job.review,null)
 assert.equal(historyFor(lib.db,o.key).returns,2)
})
test('distinct upstream causes stop at the return budget without retrying the blocked model',async t=>{
 let i=0
 const {settle,fm,o}=setup(t,({role})=>role==='model'?{ok:false,issues:['待补'],metrics:{rework:[
  {role:'annotate',part:'header-'+i,issue:'当前排针 '+(i++)+' 缺定位点'}
 ]}}:{ok:true,issues:[],metrics:{}},{returns:2})
 for(const item of Object.values(o.tasks))if(!['model','visual','handoff','inspection'].includes(item.role))item.state='done'
 fm.store.save(o)
 const job=await settle()
 assert.equal(job.halt.kind,'returns')
 assert.equal(job.tasks.model.attempts,3)
 assert(job.delivery)
})
test('normal stage advances never count as failed work, still bounded in aggregate',async t=>{
 let i=0
 const {lib,settle}=setup(t,()=>({ok:false,issues:['继续下一阶段'],metrics:{advance:true,stage:++i}}),{starts:4})
 const job=await settle()
 assert.equal(job.budget.starts,4)
 assert.equal(job.halt.kind,'starts')
 const h=historyFor(lib.db,job.key)
 assert.deepEqual([h.starts,h.retries,h.advances],[4,0,4])
})
test('interruptions count across restarts and cannot reopen an unlimited retry budget',async t=>{
 const {fm,o,settle}=setup(t,()=>assert.fail('should not launch'))
 o.tasks.identify.state='running'
 o.state='running'
 o.budget={starts:7,recoveries:limits.recoveries-1,returns:1,series:{}}
 fm.store.save(o)
 const job=await settle()
 assert.equal(job.halt.kind,'recovery')
 assert.equal(job.delivery.scope,'取证记录')
 assert.equal(job.budget.starts,7)
})
test('history distinguishes a burst of administrative handoffs, a stage advance and actual retries',()=>{
 const events=['restore','restore','restore','start','retry','start','retry','start','retry'].map((kind,i)=>({
  kind,at:new Date(i*1000).toISOString(),role:'model',note:i===4?'几何建模准备重试 · 继续 零件':'几何建模准备重试 · 同一开孔'
 }))
 const h=summarizeHistory(events)
 assert.deepEqual([h.advances,h.retries,h.restoreBurst,h.repeated[0].count],[1,2,3,2])
 const o={},a=issue=>noteResult(o,'model',{ok:false,issues:[issue]}).repeat
 assert.deepEqual([a('r45 板卡中心偏差 4.2 mm'),a('r58 板卡中心偏差 4.5 mm'),a('板卡缺件')],[1,2,1])
})
test('saved stage survives preview eviction, stays job-scoped and never signs or mutates the project',async t=>{
 const r=await demo()
 t.after(()=>r.dispose())
 const {lib,id,doc}=r
 const header=lib.head(id),job={id,key:'run-123',tasks:{},feedback:[],query:'Preview'}
 new Orders(lib)
 const asset=doc.model.hash
 const a=pinCheckpoint(lib,job),first=readCheckpoint(lib,job,a.token)
 assert.equal(first.asset.hash,asset)
 assert.equal(first.provisional,true)
 assert.throws(()=>readCheckpoint(lib,{...job,key:'other'},a.token))
 assert.throws(()=>readCheckpoint(lib,job,'1'.repeat(64)))
 lib.cache('render/live/2/'+id,{})
 const b=pinCheckpoint(lib,job,'复测')
 assert.equal(readCheckpoint(lib,job,b.token).asset.hash,asset)
 assert.equal(sha(lib.get(readCheckpoint(lib,job,a.token).asset.hash)),asset)
 assert.deepEqual(lib.head(id),header)
 assert(!lib.read(id).doc.approval)
})

test('one CAS handoff refunds only an unconnected reservation, preserving previous failures',t=>{
 const {lib,fm,o}=setup(t,()=>assert.fail('inactive test'))
 o.plugin='workcell';o.state='running';o.workers=1
 o.budget={starts:16,returns:2,recoveries:1,series:{identify:{prior:1}}}
 const now=new Date().toISOString(),role='identify'
 Object.assign(o.tasks.identify,{state:'running',tries:2,attempts:5,session:'unused',started:now,activity:'启动独立线程',calls:0})
 fm.store.claim(o.key);fm.store.save(o)
 fm.store.log(o,role,'start','reservation',{session:'unused'})
 const next=new Orders(lib)
 assert.equal(next.transfer(o.key,fm.store.owner,o.version-1,true),false)
 assert.equal(next.transfer(o.key,fm.store.owner,o.version,false),false)
 assert.equal(next.transfer(o.key,fm.store.owner,o.version,true),true)
 const read=next.load(o.key)
 assert.equal(read.workers,0)
 assert.equal(read.tasks.identify.state,'queued')
 assert.equal(read.tasks.identify.tries,1)
 assert.equal(read.tasks.identify.attempts,4)
 assert.deepEqual(read.budget,{...o.budget,starts:15})
 assert.equal(fm.store.owns(o),false)
 assert.equal(fm.store.transfer(o.key,next.owner,read.version,true),false)
 const h=historyFor(lib.db,o.key)
 assert.deepEqual([h.starts,h.transfers,h.withdrawn,h.restores],[0,1,1,0])
})
test('a live worker cannot be handed off and old reservations do not expire into an upgrade',t=>{
 const {lib,fm,o}=setup(t,()=>assert.fail('inactive test'))
 o.plugin='workcell';o.state='running';o.workers=1
 fm.store.claim(o.key)
 const next=new Orders(lib)
 for(const props of [{thread:'real'},{reading:true},{calls:1},{started:new Date(Date.now()-1000).toISOString()}]){
  Object.assign(o.tasks.identify,{state:'running',thread:'',calls:0,reading:false,activity:'启动独立线程',started:new Date().toISOString()},props)
  fm.store.save(o)
  assert.equal(next.transfer(o.key,fm.store.owner,o.version,true),false)
 }
 assert(fm.store.owns(o))
})
test('a nested reader that hangs is evicted and all late mutation helpers are revoked',async t=>{
 let latest,modified=false
 const {fm,settle}=setup(t,ctx=>{
  latest=ctx
  return ctx.reading(()=>new Promise(()=>{}))
 },{idleMs:38})
 fm.width=2
 const o=await settle()
 assert.equal(o.halt.kind,'idle')
 assert.equal(fm.readers,0)
 assert.equal(o.workers,0)
 assert.equal(o.tasks.identify.reading,false)
 await assert.rejects(latest.serialize(()=>{modified=true}))
 assert.throws(()=>latest.attach('test','fake','url',0))
 assert.throws(()=>latest.confirmRemarks([]))
 assert.equal(modified,false)
})
test('a restored dependency with no executable successor terminates with a readable dossier',async t=>{
 const {lib,fm,o,settle}=setup(t,()=>assert.fail('impossible dependency'),{noReadyMs:28})
 o.tasks.identify.state='waiting'
 fm.store.save(o)
 const job=await settle()
 assert.equal(job.halt.kind,'deadlock')
 assert.equal(readCheckpoint(lib,job).scope,'取证记录')
 assert.equal(job.budget.starts,0)
})
test('full outstanding inbox carries over once in chronological order after an interrupted turn',async t=>{
 const {messagesForStage,confirmStart}=await import('../engine/crew/inbox.mjs')
 const {lib,o}=setup(t,()=>assert.fail('inactive test'))
 const insert=lib.db.prepare("INSERT INTO crew_messages (job,id,nonce,at,rev,note,mode,target,media,state,route,delivery,session) VALUES(?,?,?,'2026-12-01',1,?,'feedback','model','[]','done','model',?,'last')")
 for(let i=0;i<28;i++)insert.run(o.key,'msg'+i,'unique'+i,'issue '+i,i<24?'sent':'queued')
 const ctx={lib,order:o,role:'model',session:'new-turn',feedback:[],valid(){}}
 messagesForStage(ctx)
 assert.deepEqual(ctx.feedback.map(q=>q.note),Array.from({length:28},(_,i)=>'issue '+i))
 confirmStart(ctx)
 assert.equal(lib.db.prepare("SELECT count(*) count FROM crew_messages WHERE session='new-turn' AND delivery='sent'").get().count,28)
 assert.equal(ctx.inboxStart.length,0)
})
test('an actual draft remains downloadable when the rotating preview file has been discarded',async t=>{
 const {unlinkSync}=await import('node:fs')
 const {join}=await import('node:path')
 const r=await demo()
 t.after(()=>r.dispose())
 const {lib,id}=r,snap=lib.read(id),bytes=lib.get(snap.doc.model.hash)
 const tmp=temporary(),other=new Library(tmp.dir)
 t.after(()=>{other.close();tmp.dispose()})
 const doc=structuredClone(snap.doc)
 doc.model=null
 other.commit(doc,0,'uncommitted preview fixture')
 new Orders(other)
 const job={id,key:'run-live',tasks:{},feedback:[],query:id}
 const digest=sha(bytes)
 assert(!other.present(digest))
 await showDraft(other,id,bytes,'first preview')
 const h=pinCheckpoint(other,job)
 assert.equal(h.hash,digest)
 assert.equal(h.scope,'建模预览帧')
 assert.equal(readCheckpoint(other,job).asset.source,'live')
 unlinkSync(join(other.base,'previews',id,digest+'.glb'))
 other.cache('render/live/2/'+id,{})
 const next=pinCheckpoint(other,job,'after eviction')
 assert.equal(sha(other.get(next.hash)),digest)
 assert.equal(readCheckpoint(other,job,h.token).asset.hash,digest)
 assert.equal(other.read(id).doc.model,null)
})

test('rephrased installed evidence is held while unrelated geometry gets a final measured pass',async t=>{
 const observations=['r148 仍需补两张挡板双面和装机实照','r151 没有同型号照片，请补挡板正反和就位实证','r157 请补铁片正背、侧边、就位尺寸']
 let seen=0
 const {lib,settle,fm,o}=setup(t,({role,order})=>{
  if(role==='inspection'&&seen<3){
   const n=seen++
   return {ok:false,issues:[observations[n]],metrics:{rework:[
    {part:'IO_SHIELD',role:'teardown',issue:observations[n]},
    {part:'OTHER'+n,role:'model',kind:'pin',issue:'缺少接地脚',ticket:'ticket'+n}
   ]}}
  }
  if(role==='model'&&order.budget.heldEvidence){
   assert.equal(order.budget.heldEvidence[0].part,'IO_SHIELD')
   const c=order.feedback.find(q=>q.part==='OTHER2')
   assert.equal(c.ticket,'ticket2')
  }
  return {ok:true,issues:[],metrics:{}}
 })
 for(const x of Object.values(o.tasks))if(!['inspection','visual','handoff'].includes(x.role))x.state='done'
 fm.store.save(o)
 const job=await settle()
 assert.equal(job.state,'blocked')
 assert.equal(job.halt.kind,'repeat')
 assert.equal(job.tasks.teardown.attempts,2)
 assert.equal(job.tasks.model.attempts,3)
 assert.equal(job.tasks.inspection.attempts,4)
 assert.equal(job.tasks.visual.attempts,0)
 assert(readCheckpoint(lib,job).pending.some(x=>x.part==='IO_SHIELD'))
 assert.equal(job.review,null)
})
test('a new location, a different view or a different owner is not the old evidence requirement',()=>{
 const o={},one=q=>noteResult(o,'inspection',{metrics:{rework:[{role:'teardown',part:'shield',issue:'请补实物正反两面及装机实照',...q}]}}).repeat
 assert.deepEqual([one({}),one({issue:'需双面和就位照片'}),one({part:'antenna'}),one({view:'inside'}),one({role:'model'}),one({issue:'请补实物正面型号字样'})],[1,2,1,1,1,1])
})

test('evidence and inspection workers can read an earlier workcell report without borrowing a different job or losing late items',async()=>{
 const {handoffIndex}=await import('../engine/crew/handoffs.mjs')
 const {toolbox}=await import('../engine/crew/host.mjs')
 const record={id:'board-a',job:'job-1',role:'model',rev:56,ok:false,message:'measurements and uncertainties',issues:Array.from({length:67},(_,i)=>'IC '+i)}
 for(const role of ['teardown','inspection']){
  let valid=true
  const ctx={role,id:'board-a',order:{key:'job-1'},valid(){assert(valid)},handoffs:[record,{...record,job:'job-2',role:'annotate'},{...record,id:'other',role:'teardown'}]}
  Object.assign(ctx,toolbox(ctx))
  const summary=handoffIndex(ctx)
  assert.deepEqual(summary.map(q=>[q.role,q.items]),[['model',67]])
  const read=(role,offset=0,callId='read'+offset)=>ctx.catalog.reply({tool:'workshop_read_handoff',arguments:{role,offset},callId})
  const parts=[]
  let next=0
  while(next!=null){
   const data=JSON.parse((await read('model',next)).contentItems[0].text)
   if(!next)assert.equal(data.message,record.message)
   next=data.next;parts.push(...data.issues)
  }
  assert.deepEqual(parts,record.issues)
  assert.equal((await read('annotate',0,'other')).success,false)
  valid=false
  assert.equal((await read('model',0,'after')).success,false)
 }
})
test('a deterministic module version mismatch is retained on first failure, without launching another worker',async t=>{
 let count=0
 const {lib,settle}=setup(t,()=>{count++;throw new SyntaxError("The requested module './frame.mjs' does not provide an export named 'referenceFrame'")})
 const o=await settle()
 assert.equal(count,1)
 assert.equal(o.tasks.identify.metrics.code,'WORKER_BUILD')
 assert.equal(o.state,'blocked')
 assert(readCheckpoint(lib,o).pending.some(q=>q.message.includes('工具版本不一致')))
})
test('a corrupt advisory record cannot eliminate the stage or attach stale probes to a different mesh',async t=>{
 const r=await demo()
 t.after(()=>r.dispose())
 const {lib,id,doc}=r
 new Orders(lib)
 lib.cache('PartScope/crew/review/1/'+id+'/queue',{item:[],check:'wrong'})
 const job={id,key:'test-broken-note',query:id,tasks:{model:{role:'model',state:'blocked',metrics:{preflight:{
  asset:'f'.repeat(64),items:[{owner:'model',issue:'stale-measurement'}],mechanical:{bores:998}}}}}}
 const stage=pinCheckpoint(lib,job),record=readCheckpoint(lib,job)
 assert.equal(stage.hash,doc.model.hash)
 assert(record.pending.some(q=>q.message.includes('记录读取异常')))
 assert(!record.pending.some(q=>q.message.includes('stale-measurement')))
 assert.equal(record.mechanical,undefined)
})

test('a role-limited process saves its work once and yields without stealing back the next stage',async t=>{
 const runs=[]
 const execute=({role})=>{runs.push(role);return {ok:true,issues:[],metrics:{}}}
 const {lib,fm,o}=setup(t,execute,{noReadyMs:28})
 fm.opts.allowed=fm.allowed=['identify']
 fm.start()
 for(let i=0;i<100&&!checkpointSummary(lib,o);i++){fm.tick();await nap(10)}
 const saved=fm.store.load(o.key)
 assert.equal(saved.state,'queued')
 assert.equal(saved.budget.starts,1)
 assert.equal(saved.workers,0)
 assert.equal(readCheckpoint(lib,saved).scope,'取证记录')
 for(let i=0;i<40;i++)fm.tick()
 assert.equal(fm.store.owns(saved),false)
 const successor=new Foreman(lib,{width:1,limits:{starts:2},execute})
 try{
  successor.start()
  for(let i=0;i<100&&fm.store.load(o.key).state!=='blocked';i++){
   fm.tick();successor.tick()
   await nap(10)
  }
  const final=successor.store.load(o.key)
  assert.deepEqual(runs,['identify','official'])
  assert.equal(final.halt.kind,'starts')
  assert.equal(final.budget.starts,2)
  assert.equal(fm.store.events(o.key).filter(e=>e.kind==='yield').length,1)
  assert.equal(historyFor(lib.db,o.key).restores,0)
  assert.equal(readCheckpoint(lib,final,saved.delivery.token).job,o.key)
 }finally{await successor.stop()}
})
test('an apparently ready registration without a usable image cannot hold the queue forever',async t=>{
 const {lib,settle,fm,o}=setup(t,()=>assert.fail('no eligible role'),{noReadyMs:24})
 for(const item of Object.values(o.tasks))if(['identify','official','facts','boardview'].includes(item.role))item.state='done'
 o.tasks.teardown.state='waiting'
 fm.store.save(o)
 const eligible=fm.ready.bind(fm)
 fm.ready=(s,r,check)=>r!=='register'&&eligible(s,r,check)
 const final=await settle()
 assert.equal(final.halt.kind,'deadlock')
 assert.equal(final.halt.role,'register')
 assert.equal(final.budget.starts,0)
 assert.equal(readCheckpoint(lib,final).scope,'取证记录')
})
test('a future retry is respected even when it is longer than the empty-queue grace period',async t=>{
 const {fm,o,settle}=setup(t,()=>({ok:false,issues:['已保留资料'],metrics:{code:'BLOCKED'}}),{noReadyMs:22})
 o.tasks.identify.after=Date.now()+110
 fm.store.save(o)
 const job=await settle()
 assert.equal(job.halt.kind,'blocked')
 assert.equal(job.budget.starts,1)
})


test('a provider deadline with progress and pending repairs still gets at most one repeat',async t=>{
 let calls=0
 const {lib,settle,fm,o}=setup(t,({role})=>{
  assert.equal(role,'model')
  return {ok:false,issues:['工位时限'],metrics:{code:'TIMEOUT',progress:++calls/10,
   rework:[{role:'annotate',part:'J9',issue:'另一位工序员已看到的定位问题'}]}}
 })
 for(const item of Object.values(o.tasks))if(!['model','visual','handoff','inspection'].includes(item.role))item.state='done'
 fm.store.save(o)
 const final=await settle()
 assert.equal(final.halt.kind,'duration')
 assert.equal(calls,2)
 assert.equal(final.round,0)
 assert.equal(historyFor(lib.db,o.key).retries,1)
 assert(readCheckpoint(lib,final).pending.some(q=>q.part==='J9'))
})
test('a direct studio timeout and the outside watchdog use the same retry allowance',async t=>{
 let calls=0
 const {settle,fm,o}=setup(t,()=>{
  if(++calls===1)throw Object.assign(new Error('工作线程自身时限'),{code:'TIMEOUT'})
  return new Promise(()=>{})
 },{idleMs:45})
 for(const item of Object.values(o.tasks))if(!['model','visual','handoff','inspection'].includes(item.role))item.state='done'
 fm.store.save(o)
 const job=await settle()
 assert.equal(job.halt.kind,'idle')
 assert.equal(job.tasks.model.tries,2)
 assert.equal(calls,2)
})
test('a long source report survives the queue summary and can be read past the last ticket',async t=>{
 const {handoffIndex}=await import('../engine/crew/handoffs.mjs')
 const {toolbox,isolated}=await import('../engine/crew/host.mjs')
 const report='测'.repeat(5999)+'🔧'+'前次测量及未核实原因\n'.repeat(2350)+'末尾证据缺口'
 const ctx={id:'board',role:'inspection',order:{key:'job'},valid(){}}
 Object.assign(ctx,toolbox(ctx))
 ctx.tool('read_a_piece','test', (await import('zod')).z.strictObject({}),()=>true)
 const written=await isolated(ctx,'test','test',{start:async()=>report})
 assert.equal(written.message,report)
 const dir=temporary(),r={id:'test-report',lib:new Library(dir.dir),dispose(){this.lib.close();dir.dispose()}}
 const {newProject}=await import('../engine/project.mjs')
 newProject(r.lib,{category:'ram',id:r.id,identity:{name:'Historical report fixture',sku:'ABC-TEST',manufacturer:'Fixture',variant:'16 GB',scopeNote:'Scope for transfer tests'}})
 const f=new Foreman(r.lib,{width:1,execute:async()=>({ok:false,issues:['只保留记录'],message:written.message,metrics:{code:'BLOCKED'}})})
 t.after(async()=>{await f.stop();r.dispose()})
 const order=f.store.enqueue({query:'Historical report fixture',id:r.id})
 f.start()
 for(let i=0;i<100&&!f.store.load(order.key).tasks.identify.handoff;i++){f.tick();await nap(10)}
 const task=f.store.load(order.key).tasks.identify
 assert(task.message.length<=1550)
 const saved=r.lib.data(task.handoff)
 assert.equal(saved.message,report)
 ctx.handoffs=[{...saved,job:'job',id:'board',role:'model',issues:[]}]
 handoffIndex(ctx)
 let cursor=0,seen=''
 do{
  const data=await ctx.catalog.reply({tool:'workshop_read_handoff',callId:'page-'+cursor,arguments:{role:'model',offset:cursor}})
  const page=JSON.parse(data.contentItems[0].text)
  assert(data.success&&!page.truncated)
  assert.equal(page.issues.length,0)
  assert(!page.message.includes('\ufffd'))
  seen+=page.message
  assert(page.next==null||page.next>cursor)
  cursor=page.next
 }while(cursor!=null)
 assert.equal(seen,report)
})

