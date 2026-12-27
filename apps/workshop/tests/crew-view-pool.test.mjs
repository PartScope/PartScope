// Isolated in-process catalogue turns. These tests never connect to the
// model service, a real order, an operator's browser or the shared library.
import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {temporary} from './support.mjs'
import {Library} from '../engine/library.mjs'
import {attach,design,registration} from '../engine/project.mjs'
import {Foreman} from '../engine/crew/controller.mjs'
import {annotationsWithViews} from '../engine/crew/annotations.mjs'
import {evidenceKey} from '../engine/crew/geometry/evidence.mjs'
import {measureViews} from '../engine/crew/view-worker.mjs'
import {ViewPool,photoBatch,viewSettings} from '../engine/crew/view-pool.mjs'
import {viewPermit} from '../engine/crew/view-policy.mjs'
import {roomForViews,reserveView,externalActive} from '../engine/crew/view-capacity.mjs'
import {basisFor,draftFor,keepDraft,viewsFor,photoMarks,confirmView} from '../engine/crew/multiview.mjs'
import {records} from '../engine/crew/inbox.mjs'
import {boot} from '../server.mjs'
import {photoRecord} from '../engine/crew/view-history.mjs'
import {viewFollowup} from '../engine/crew/view-policy.mjs'
import {writeFileSync} from 'node:fs'

const marks=[{id:'U1',box:[40,64,30,22],note:'夹具中心的矩形'},
 {id:'aux-ring',box:[100,140,20,20],label:'测试固定圈',note:'附加固定圈仅此片可见'}]
const ctrls=[[1,1],[79,1],[79,49],[1,49],[32,24],[50,33],[25,32],[15,11]]
async function setup(t,options={}){
 const tmp=temporary('photo-cell'),lib=new Library(tmp.dir)
 const f=new Foreman(lib,options)
 // Exercise just the supplementary queue. No primary Foreman timer or
 // dynamic model launcher is needed for this fully simulated station.
 f.active=true
 const pools=[]
 function pool(opts={}){
  const p=new ViewPool(f,{start:async()=>{throw Error('unexpected turn')},workers:2,...opts})
  pools.push(p);return p.start()
 }
 t.after(async()=>{for(const p of pools)await p.stop();await f.stop();lib.close();tmp.dispose()})
 async function job(id='card',count=3){
  const doc=design({id,category:'gpu',identity:{manufacturer:'Workshop Test',name:'Optical gauge '+id,sku:'TEST-061',width:80,height:50,depth:8}})
  for(let i=0;i<=count;i++){
   const bytes=await sharp({create:{width:640,height:400,channels:3,background:{r:48+i*5,g:70,b:110}}})
    .composite([{input:{create:{width:30,height:22,channels:3,background:'#fafafa'}},left:40,top:64}]).png().toBuffer()
   const {s}=await attach(lib,doc,bytes,{owner:'measurement',role:i?'teardown':'photo',view:i?'detail':'front',
    label:'合成标尺 '+i,filename:id+'-'+i+'.png',terms:'隔离测试工位',origin:'自动回归'})
   if(!i)doc.align[s.id]=registration(doc,s,{side:'front',points:ctrls.map((mm,i)=>({mm,px:mm.map(n=>n*8),check:i>=4}))})
  }
  lib.commit(doc,0,'工位隔离夹具')
  const proof=evidenceKey(doc)
  const data={proof,parts:[{id:'U1',label:'测试方框',side:'front',source:doc.sources[0].id,px:[55,75],mm:[6.875,9.375]}],zones:[],missing:[]}
  const digest=lib.putJSON(data)
  lib.cache('crew/'+id+'/survey',{gate:proof,digest})
  lib.cache('crew/verification/1/'+id,{proof,outcome:'continue'})
  const o=f.store.enqueue({id,query:doc.identity.name,source:'resume',plugin:'workcell'})
  o.state='running'
  o.tasks.verify.state='done'
  Object.assign(o.tasks.annotate,{state:'done',metrics:{digest}})
  o.tasks.model.state='running'
  f.store.save(o,true)
  return {doc,key:o.key,id,basis:basisFor(lib,doc),o,targets:doc.sources.slice(1)}
 }
 return {lib,f,store:f.store,pool,job}
}
async function idle(p){
 await p.tick()
 await Promise.all([...p.running.values()].map(j=>j.work))
}
function driver(calls){
 return async({prompt},{catalog,signal,subscriptionOnly,inbox,webSearch})=>{
  assert.equal(inbox,undefined)
  assert.equal(subscriptionOnly,true)
  assert.equal(webSearch,false)
  signal.throwIfAborted()
  const {review,targets,sourceBasis}=JSON.parse(prompt)
  calls.push({review,targets:targets.map(t=>t.id)})
  let seq=0
  const names=catalog.declarations.map(d=>d.name)
  assert.deepEqual(names.sort(),['view_defer','view_parts','view_read',review?'view_confirm':'view_mark'].sort())
  async function call(tool,args,ok=true){
   const r=await catalog.reply({tool,arguments:args,callId:'turn-'+(++seq)})
   assert.equal(r.success,ok,JSON.stringify(r.contentItems[0]).slice(0,160))
   if(tool==='view_read'&&ok)assert.ok(r.contentItems[1].imageUrl.startsWith('data:image/'))
   return JSON.parse(r.contentItems[0].text)
  }
  const read=await call('view_parts',{query:'U1'})
  assert.equal(read.total,1)
  let anchored=false
  for(const {id:photo} of targets){
   const mark={photo,scope:'仅记录可辨认的轮廓',side:'detail',items:marks}
   if(!review)await call('view_mark',mark,false)
   await call('view_read',{photo})
   if(!anchored){
    if(!review)await call('view_mark',mark,false)
    await call('view_read',{photo:sourceBasis[0].id,overlay:'anchors',keys:['U1']})
    anchored=true
   }
   if(review){
    const {seal}=await call('view_parts',{photo})
    const q={photo,seal,accept:marks.map(m=>m.id),reason:'已沿可见轮廓复读相同对象'}
    await call('view_confirm',q,false)
    await call('view_read',{photo,overlay:'draft'})
    const check=await call('view_confirm',q)
    assert.equal(check.confirmed,2)
   }else{
    await call('view_mark',mark)
    await call('view_read',{photo,overlay:'draft'})
   }
  }
  return '工位执行完毕'
 }
}

test('two separate restricted turns release measured frames, preserving model and annotation inbox, survey, revision and manual BOM',async t=>{
 const {lib,store,pool,job}=await setup(t)
 const {key,id,targets}=await job()
 for(const role of ['model','annotate']){
  lib.db.prepare(`INSERT INTO crew_messages(job,id,nonce,at,rev,note,mode,target,media,route,delivery)
   VALUES (?,?,?,'test',1,'private operator remark','chat',?,'[]',?,'queued')`).run(key,role,'msg-'+role,role,role)
 }
 const call=[],errors=[]
 const p=pool({start:driver(call),onError:e=>errors.push(e)})
 const before=store.load(key),head=lib.read(id)
 await idle(p)
 assert.deepEqual(errors,[])
 assert.deepEqual(call.map(c=>c.review),[false,true])
 assert.equal(call[0].targets.length,3)
 assert.equal(externalActive(lib.db),0)
 assert.deepEqual(lib.read(id),head)
 assert.deepEqual(store.load(key),before)
 for(const role of ['model','annotate'])assert.equal(records(lib.db,key,role).length,1)
 const r=await annotationsWithViews(lib,id)
 assert.equal(r.parts.length,1)
 assert.equal(r.observations.length,6)
 assert.ok(r.observations.every(q=>q.verified&&q.level==='measured'))
 assert.equal(r.photoCounts.measured,4)
 for(const s of targets){
  const v=lib.cache('crew/views/1/'+id+'/'+s.id+'/verified')
  assert.notEqual(v.session,v.review.session)
 }
 assert.deepEqual((await photoBatch(store,key)).items,[])
})

test('recovery starts with an unfinished draft, skips verified originals, and never schedules a second measurement of that draft',async t=>{
 const {lib,store,job,pool}=await setup(t)
 const {doc,basis,key,targets:[prior,pending,fresh]}=await job()
 const record=s=>keepDraft(lib,doc,s,basis,photoMarks(basis,s,marks,'detail','只核验已给原件'),'earlier')
 const first=record(prior)
 confirmView(lib,doc,prior,basis,first.seal,'reader-a',['U1'],'通过')
 const saved=record(pending)
 const q=await photoBatch(store,key)
 assert.equal(q.stage,'review')
 assert.deepEqual(q.items.map(s=>s.id),[pending.id])
 const calls=[],errors=[],p=pool({start:driver(calls),onError:e=>errors.push(e)})
 await idle(p)
 assert.deepEqual(errors,[])
 assert.deepEqual(calls,[{review:true,targets:[pending.id]}])
 assert.equal(draftFor(lib,doc,pending,basis).seal,saved.seal)
 assert.deepEqual((await photoBatch(store,key)).items.map(s=>s.id),[fresh.id])
 assert.equal(viewsFor(lib,doc).length,2)
})

test('leases share the main and reader limit across connections, expire safely and leave a slot available',async t=>{
 const {f,lib,job,store}=await setup(t,{width:4})
 const a=await job('one'),b=await job('two'),c=await job('three')
 assert.equal(externalActive(lib.db),0)
 assert.equal(roomForViews(f,2),2)
 f.pending.set('regular',Promise.resolve())
 f.readers=1
 assert.equal(roomForViews(f,2),1)
 const take=(w,x)=>reserveView(w,2,x.o,viewPermit(store,x.key).check)
 const r=take(f,a)
 assert.equal(roomForViews(f,2),0)
 assert.equal(take(f,b),undefined)
 f.readers=0
 const second=new Library(lib.base)
 try{
  const sibling=new Foreman(second,{width:4})
  assert.equal(externalActive(second.db),1)
  assert.equal(take(sibling,a),undefined)
  const z=take(sibling,b)
  assert.ok(z)
  assert.equal(externalActive(lib.db),2)
  assert.equal(take(f,c),undefined)
  z.renew()
  lib.db.prepare('UPDATE crew_view_leases SET expires=0 WHERE project=?').run(a.id)
  assert.throws(()=>r.assert(),/接管/)
  assert.throws(()=>r.renew(),/失效/)
  const renewed=take(sibling,a)
  r.release()
  renewed.assert()
  renewed.release();z.release()
  await sibling.stop()
 }finally{second.close()}
 assert.equal(externalActive(lib.db),0)
})

test('paused, closed, unapproved, stale, non-workcell and superseded projects cannot authorize a session',async t=>{
 const {lib,store,job}=await setup(t)
 const {id,key,o,doc,targets}=await job()
 let starts=0
 const run=()=>measureViews(store,key,[targets[0].id],'test',{start:async()=>{starts++}})
 for(const state of ['paused','cancelled','signed','review']){
  o.state=state;store.save(o,true)
  await assert.rejects(run,/复核点位/)
 }
 o.state='running';o.plugin='';store.save(o,true)
 await assert.rejects(run,/复核点位/)
 o.plugin='workcell';o.tasks.annotate.state='queued';store.save(o,true)
 await assert.rejects(run,/复核点位/)
 o.tasks.annotate.state='done';store.save(o,true)
 const witness=lib.cache('crew/verification/1/'+id)
 lib.cache('crew/verification/1/'+id,{...witness,outcome:'repair'})
 await assert.rejects(run,/见证/)
 lib.cache('crew/verification/1/'+id,witness)
 const old=viewPermit(store,key)
 const next=lib.commit({...doc,approval:{digest:'manual'}},1,'签核')
 assert.throws(()=>old.check(),/暂停/)
 o.rev=next.rev;store.save(o,true)
 await assert.rejects(run,/不可继续/)
 assert.equal(starts,0)
})

test('changing the job during an active turn aborts it and releases the slot without consuming a retry',async t=>{
 const {lib,f,pool,job}=await setup(t)
 const {doc,key}=await job()
 let wake
 const started=new Promise(resolve=>{wake=resolve})
 const p=pool({start:(_,o)=>new Promise((resolve,reject)=>{
  o.signal.addEventListener('abort',()=>reject(o.signal.reason),{once:true})
  wake()
 })})
 await p.tick();await started
 assert.equal(externalActive(lib.db),1)
 f.control(key,'pause')
 await Promise.allSettled([...p.running.values()].map(q=>q.work))
 assert.equal(externalActive(lib.db),0)
 assert.equal(f.store.load(key).state,'paused')
 assert.equal(viewsFor(lib,doc).length,0)
 assert.equal(lib.db.prepare("SELECT count(*) n FROM cached WHERE key LIKE 'crew/views/follow-up/%'").get().n,0)
})

test('unsupported photos remain visible without invented marks and failed turns are bounded',async t=>{
 const {lib,pool,job,store}=await setup(t)
 const {key,id,targets}=await job('gap',2)
 const calls=[]
 const p=pool({start:async({prompt},{catalog})=>{
  const {targets:[{id:photo}]}=JSON.parse(prompt)
  const ask=(tool,args)=>catalog.reply({tool,arguments:args,callId:tool})
  assert.ok((await ask('view_read',{photo})).success)
  assert.ok((await ask('view_defer',{photo,reason:'夹具只保留色块，缺少定位边界'})).success)
  calls.push(photo)
  return '说明缺口'
 }})
 await idle(p)
 const q=await photoBatch(store,key)
 assert.equal(q.items.length,0)
 assert.equal(q.next>Date.now(),true)
 const r=await annotationsWithViews(lib,id)
 assert.deepEqual(calls,[targets[0].id])
 assert.equal(r.photoCounts.deferred,1)
 assert.equal(r.photoCounts.pending,1)
 assert.deepEqual(r.observations,[])
 assert.equal(r.sources.find(m=>m.id===targets[0].id).mode,'reference')
})

test('disabled installation or a host that disallows annotation does not claim a slot or even create a lease table',async t=>{
 const {lib,f,job}=await setup(t,{allowed:[]})
 await job()
 assert.deepEqual(viewSettings(undefined,{}),{workers:2,batch:4})
 assert.deepEqual(viewSettings(undefined,{PARTSCOPE_VIEW_WORKERS:'0'}),{workers:0,batch:4})
 assert.deepEqual(viewSettings({workers:99,batch:20}),{workers:2,batch:4})
 assert.equal(viewSettings(false).workers,0)
 const p=new ViewPool(f).start()
 await p.tick()
 assert.equal(lib.db.prepare("SELECT count(*) n FROM sqlite_master WHERE name='crew_view_leases'").get().n,0)
 await p.stop()
})

async function archivedJob(t){
 const lab=await setup(t),{lib,store}=lab
 const a=await lab.job('revisit',1)
 const {id,doc,key,o,basis,targets:[photo]}=a
 const first=photoMarks(basis,photo,[...marks,{id:'aux-uncertain',label:'不可确认的框',box:[160,180,9,9],note:'首轮未通过核验'}],'detail','局部亮片与方框')
 const d=keepDraft(lib,doc,photo,basis,first,'initial-measure')
 confirmView(lib,doc,photo,basis,d.seal,'initial-review',marks.map(q=>q.id),'仅保留可确认的观测')
 const save=b=>{
  const path='crew/'+id+'/survey-history/'+b.proof
  const record={job:key,rev:o.rev,digest:b.digest,gate:b.gate}
  lib.cache(path,record)
  return {path,record}
 }
 const prior=save(basis)
 const cycle=(edit=()=>{})=>{
  const original=lib.cache('crew/'+id+'/survey')
  const data=lib.data(original.digest)
  data.parts[0].px[0]+=4
  data.parts[0].mm[0]+=.5
  edit(data)
  const digest=lib.putJSON(data)
  lib.cache('crew/'+id+'/survey',{...original,digest})
  Object.assign(o.tasks.annotate,{state:'done',metrics:{digest}})
  store.save(o,true)
  return basisFor(lib,doc)
 }
 return {...lab,...a,photo,prior,cycle,save}
}
test('survey replacement keeps the gallery, hides all obsolete overlays, and independently reviews only previously accepted candidates',async t=>{
 const {lib,store,doc,id,key,o,photo,cycle,save,prior,pool}=await archivedJob(t)
 const base='crew/views/1/'+id+'/'+photo.id+'/'
 const oldDraft=lib.cache(base+'measure'),oldView=lib.cache(base+'verified')
 assert.equal(oldView.view.points.length,2)
 assert.equal(oldDraft.view.points.length,3)
 const initial=await annotationsWithViews(lib,id)
 o.tasks.annotate.state='running'
 store.save(o,true)
 const gap=await annotationsWithViews(lib,id)
 assert.equal(gap.rebasing,true)
 assert.equal(gap.kind,'cell')
 assert.equal(gap.state,'draft')
 assert.equal(gap.sources.length,2)
 assert.equal(gap.photoCounts.recheck,2)
 assert.ok(gap.sources.every(s=>s.mode==='reference'&&!s.canProject))
 assert.deepEqual([gap.parts,gap.zones,gap.observations],[[],[],[]])
 assert.notEqual(gap.version,initial.version)
 assert.ok(!JSON.stringify(gap).includes('仅此片可见'))
 const next=cycle()
 const writes=()=>lib.db.prepare('SELECT total_changes() AS n').get().n
 const before=writes()
 const waiting=await annotationsWithViews(lib,id)
 assert.equal(waiting.parts.length,1)
 assert.equal(waiting.observations.length,0)
 assert.equal(waiting.photoCounts.review,1)
 assert.equal(waiting.sources.find(q=>q.id===photo.id).recheckCount,2)
 assert.ok(!JSON.stringify(waiting).includes('仅此片可见'))
 assert.deepEqual(viewsFor(lib,doc),[])
 const pending=await photoBatch(store,key)
 assert.equal(pending.stage,'review')
 const d=draftFor(lib,doc,photo,next)
 assert.equal(d.history.survey,prior.record.digest)
 assert.deepEqual(d.history.moved,['U1'])
 assert.deepEqual(d.view.points.map(p=>p.id),['U1','aux-ring'])
 assert.equal(writes(),before)
 for(const who of ['initial-measure','initial-review'])
  assert.throws(()=>confirmView(lib,doc,photo,next,d.seal,who,['U1'],'同一人不得复核'),/另一工位/)
 const calls=[],errors=[]
 const p=pool({start:driver(calls),onError:e=>errors.push(e)})
 await idle(p)
 assert.deepEqual(errors,[])
 assert.deepEqual(calls,[{review:true,targets:[photo.id]}])
 const renewed=await annotationsWithViews(lib,id)
 assert.equal(renewed.observations.length,2)
 assert.notEqual(renewed.version,waiting.version)
 assert.equal(renewed.sources.find(q=>q.id===photo.id).rechecked,true)
 const approved=photoRecord(lib,id,photo.id,'verified')
 assert.equal(approved.review.history.prior,oldView.stamp)
 assert.equal(approved.basis,next.proof)
 assert.notEqual(approved.stamp,oldView.stamp)
 assert.deepEqual(lib.cache(base+'measure'),oldDraft)
 assert.deepEqual(lib.cache(base+'verified'),oldView)
 assert.deepEqual(lib.cache(prior.path),prior.record)
 assert.deepEqual((await photoBatch(store,key)).items,[])
 // Subsequent changes use the last reviewed generation. Never resurrect
 // a previously declined point from the very first measurement session.
 save(next)
 const third=cycle(data=>{data.parts[0].label='改作另一种零件'})
 const subset=draftFor(lib,doc,photo,third)
 assert.equal(subset.history.prior,approved.stamp)
 assert.equal(subset.history.excluded,1)
 assert.deepEqual(subset.view.points.map(q=>q.id),['aux-ring'])
})

test('stale provenance, cross-job, changed batch, identity, face or missing image cannot supply historical measurements',async t=>{
 const {lib,doc,prior,photo,cycle}=await archivedJob(t)
 const basis=cycle()
 const candidate=(d=doc,s=photo)=>draftFor(lib,d,s,basisFor(lib,d))
 const first=candidate()
 assert.ok(first?.history)
 for(const change of [{job:'other'},{rev:99},{digest:basis.digest},{gate:'x'.repeat(64)}]){
  lib.cache(prior.path,{...prior.record,...change})
  assert.equal(candidate(),null)
 }
 assert.throws(()=>confirmView(lib,doc,photo,basis,first.seal,'next-review',['U1'],'历史索引已失效'))
 lib.cache(prior.path,prior.record)
 for(const change of [{batch:'old'},{sku:'TEST-062'},{variant:'alternate'}]){
  const d=structuredClone(doc)
  Object.assign(d.identity,change)
  assert.equal(candidate(d),null)
 }
 for(const change of [{view:'back'},{quarantine:true},{productionLog:true},{hash:basis.digest},{batch:'other'}]){
  const d=structuredClone(doc),s=d.sources.find(q=>q.id===photo.id)
  Object.assign(s,change)
  assert.equal(candidate(d,s),null)
 }
 // Object corruption after a warm candidate cache must revoke that draft.
 assert.ok(candidate()?.history)
 writeFileSync(lib.path(photo.hash),Buffer.from('lost original'))
 assert.equal(candidate(),null)
 assert.deepEqual(viewsFor(lib,doc),[])
})

test('historical attempts require the new identity lookup and each changed source anchor before a fresh decision',async t=>{
 const {lib,doc,key,store,photo,cycle}=await archivedJob(t)
 const basis=cycle(),d=draftFor(lib,doc,photo,basis)
 const result=await measureViews(store,key,[photo.id],'重新核对',{start:async(payload,{catalog})=>{
  const request=JSON.parse(payload.prompt)
  assert.ok(request.review&&request.targets[0].recheck)
  let seq=0
  const call=async(tool,args,ok=true)=>{
   const r=await catalog.reply({tool,arguments:args,callId:'review-'+(++seq)})
   assert.equal(r.success,ok)
   return JSON.parse(r.contentItems[0].text)
  }
  const q={photo:photo.id,seal:d.seal,accept:['U1'],reason:'已按当前底图重新核验'}
  await call('view_read',{photo:photo.id})
  await call('view_read',{photo:photo.id,overlay:'draft'})
  await call('view_confirm',q,false)
  const detail=await call('view_parts',{photo:photo.id})
  assert.deepEqual(detail.recheck.current[0].center,[59,75])
  assert.deepEqual(detail.recheck.moved,['U1'])
  await call('view_confirm',q,false)
  await call('view_read',{photo:doc.sources[0].id,overlay:'anchors',keys:['U1']})
  await call('view_confirm',q)
  return '复审通过一项'
 }})
 assert.equal(result.count,1)
 assert.deepEqual(viewsFor(lib,doc)[0].points.map(q=>q.id),['U1'])
})

test('a failed historical read waits for cooldown and stops after the second unsuccessful attempt without publishing stale points',async t=>{
 const {lib,doc,key,store,photo,cycle,pool}=await archivedJob(t)
 const basis=cycle()
 let stamp=Date.now(),turns=0
 t.mock.method(Date,'now',()=>stamp)
 const p=pool({start:async()=>{turns++;throw Error('simulated unavailable reader')}})
 await idle(p)
 assert.equal(turns,1)
 const initial=viewFollowup(lib,key,photo,basis.proof)
 assert.equal(initial.terminal,false)
 assert.ok(initial.retry>stamp)
 stamp+=60000
 await idle(p)
 assert.equal(turns,1)
 stamp=initial.retry+1000
 await idle(p)
 assert.equal(turns,2)
 const stop=viewFollowup(lib,key,photo,basis.proof)
 assert.equal(stop.terminal,true)
 assert.equal(stop.tries,2)
 stamp+=86400000
 await idle(p)
 assert.equal(turns,2)
 assert.deepEqual((await photoBatch(store,key)).items,[])
 const r=await annotationsWithViews(lib,doc.id)
 assert.equal(r.photoCounts.deferred,1)
 assert.deepEqual(r.observations,[])
})

test('an isolated server starts the photo pool, publishes only the independently reviewed result over HTTP and shuts down cleanly',{timeout:22000},async t=>{
 const {lib,store,job}=await setup(t)
 const {o,id,key}=await job('http-cell',1)
 o.state='blocked';o.tasks.model.state='blocked'
 store.save(o,true)
 const before=store.load(key),head=lib.read(id)
 const calls=[],errors=[]
 const app=await boot({dir:lib.base,loadExamples:false,port:0,crewOptions:{allowed:['annotate'],
  views:{workers:1,projects:[id],start:driver(calls),onError:e=>errors.push(e)}}})
 try{
  const read=async()=>{
   const result=await fetch(app.url+'/api/annotations/'+id+'?rev='+head.rev)
   assert.equal(result.status,200)
   return result.json()
  }
  const initial=await read()
  assert.equal(initial.photoCounts.pending,1)
  const end=Date.now()+14500
  while(Date.now()<end&&!errors.length&&(!calls.length||externalActive(lib.db)))
   await new Promise(resolve=>setTimeout(resolve,90))
  assert.deepEqual(errors,[])
  assert.deepEqual(calls.map(c=>c.review),[false,true])
  const ready=await read()
  assert.equal(ready.photoCounts.measured,2)
  assert.equal(ready.observations.length,2)
  assert.notEqual(ready.version,initial.version)
  assert.deepEqual(store.load(key),before)
  assert.deepEqual(lib.read(id),head)
 }finally{await app.close()}
 assert.equal(externalActive(lib.db),0)
})
