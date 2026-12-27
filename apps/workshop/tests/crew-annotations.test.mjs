// Disposable libraries and synthetic calibration images only. No running
// workshop, shared cache, cell path, agent or production order is consulted.
import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {demo,temporary} from './support.mjs'
import {harness,sites,pixelBox} from './fixtures/crew-geometry/bench.mjs'
import {specimen} from '../fixtures/sample.mjs'
import {annotations,annotationsWithViews} from '../engine/crew/annotations.mjs'
import {attach,registration} from '../engine/project.mjs'
import {basisFor,photoMarks,keepDraft,confirmView} from '../engine/crew/multiview.mjs'
import {Orders} from '../engine/crew/store.mjs'
import {taskFor} from '../engine/crew/plan.mjs'
// This fixture exercises archived, pre-four-step cell surveys only.
const table=()=>Object.fromEntries(['annotate','model','visual'].map(role=>[role,taskFor(role)]))
import {inspection} from '../engine/production/entry.mjs'
import {hash} from '../engine/util.mjs'
import {boot} from '../server.mjs'
import {prefabTools} from '../engine/crew/prefab/geometry.mjs'

function order(lib,id,fields){
 // Keep the synthetic order paused. It must never schedule a thread.
 new Orders(lib)
 const at='2026-01-01T00:00:00.000Z',state='paused',key='run-'+id
 const o={key,id,at,state,rev:lib.head(id).rev,tasks:table(),...fields}
 lib.db.prepare('INSERT INTO crew_orders(key,project,query,state,at,version,payload) VALUES(?,?,?,?,?,1,?)')
  .run(key,id,id,state,at,JSON.stringify(o))
 return o
}
function changeOrder(lib,o){
 lib.db.prepare('UPDATE crew_orders SET version=version+1,payload=? WHERE key=?').run(JSON.stringify(o),o.key)
}
const countWrites=lib=>lib.db.prepare('SELECT total_changes() n').get().n
async function fixture(t){
 const f=await demo()
 t.after(()=>f.dispose())
 return f
}
function workcell(lib,id){
 const {doc}=lib.read(id),proof=inspection(lib,doc).proof
 const make=(name,x,y,side='front')=>({id:name,label:'测量 '+name,side,source:doc.sources.find(s=>s.view===side).id,
  px:[(6+(side==='front'?x:88-x))*18,(5+y)*18],mm:[x,y],note:'工位实物位置，孔径未经量取'})
 const data={proof,parts:Array.from({length:8},(_,i)=>make('U'+i,11+3*i,15,i%2?'back':'front')),
  zones:[make('H1',5,6),make('H2',83,6,'back')],missing:['未拆护罩下的布线不可见']}
 const record={gate:proof,digest:lib.putJSON(data)}
 lib.cache('crew/'+id+'/survey',record)
 lib.cache('crew/verification/1/'+id,{proof,outcome:'continue'})
 const tasks=table()
 Object.assign(tasks.annotate,{state:'done',metrics:{digest:record.digest,parts:8,zones:2}})
 tasks.model.state='running'
 const job=order(lib,id,{tasks,plugin:'workcell',query:'not exported',privateNote:'test-workcell-private'})
 return {data,record,job,proof}
}
function stale(r){
 assert.equal(r.state,'stale')
 assert.ok(r.issues[0])
 assert.deepEqual([r.sources,r.parts,r.zones,r.missing],[[],[],[],[]])
 assert.deepEqual(r.observations,[])
}

test('a verified cell survey overlays independently of the manual BOM and never writes',async t=>{
 const {lib,id}=await fixture(t)
 const {record,data,job,proof}=workcell(lib,id)
 const before=lib.read(id),writes=countWrites(lib)
 lib.db.exec('PRAGMA query_only=ON')
 const r=annotations(lib,id,before.rev)
 assert.equal(r.kind,'cell')
 assert.equal(r.state,'current')
 assert.equal(r.proof,proof)
 assert.equal(r.digest,record.digest)
 assert.equal(r.order.key,job.key)
 assert.equal(r.order.version,1)
 assert.equal(r.order.role,'model')
 assert.equal(r.order.label,'几何建模')
 assert.deepEqual(r.order.running,['model'])
 assert.deepEqual(r.sources.map(s=>s.side),['front','back'])
 assert.equal(r.parts.length,8)
 assert.equal(r.zones.length,2)
 assert.equal(r.parts[1].side,'back')
 assert.deepEqual(r.parts[1].mm,[14,15])
 assert.deepEqual(r.parts[1].px,[1440,360])
 assert.equal(r.parts[1].source,r.sources[1].id)
 assert.equal(r.zones[0].category,'zone')
 assert.deepEqual([r.zones[0].size,r.zones[0].box,r.zones[0].radius],[null,null,null])
 assert.deepEqual(r.missing,data.missing)
 assert.ok(!JSON.stringify(r).includes('test-workcell-private'))
 assert.deepEqual(annotations(lib,id),r)
 assert.deepEqual(lib.read(id),before)
 assert.equal(countWrites(lib),writes)
})

test('a cell view follows only this order, project, survey digest and evidence revision',async t=>{
 const {lib,id}=await fixture(t)
 const {job,record,proof}=workcell(lib,id)
 const first=annotations(lib,id)
 const other=await specimen(lib,'another-order')
 assert.equal(annotations(lib,other.doc.id).state,'empty')
 job.tasks.model.state='done'
 job.tasks.visual.state='running'
 changeOrder(lib,job)
 const current=annotations(lib,id)
 assert.notEqual(current.version,first.version)
 assert.equal(current.order.role,'visual')
 assert.equal(current.digest,first.digest)
 job.tasks.annotate.metrics.digest=hash('newer')
 changeOrder(lib,job)
 stale(annotations(lib,id))
 job.tasks.annotate.metrics.digest=record.digest
 changeOrder(lib,job)
 lib.cache('crew/verification/1/'+id,{proof,outcome:'repair'})
 stale(annotations(lib,id))
 lib.cache('crew/verification/1/'+id,{proof,outcome:'continue'})
 const previous=lib.read(id)
 previous.doc.align[first.sources[0].id].H[2]+=.05
 lib.commit(previous.doc,previous.rev,'配准已有新版本')
 stale(annotations(lib,id))
 assert.throws(()=>annotations(lib,id,previous.rev),e=>e.status===409&&e.code==='STALE')
 assert.throws(()=>annotations(lib,'../foreign'))
})

test('invalid measurements, mismatched owners and missing survey files never yield partial rows',async t=>{
 const {lib,id}=await fixture(t)
 const {job,record,data}=workcell(lib,id)
 const save=d=>{
  job.tasks.annotate.metrics.digest=d
  changeOrder(lib,job)
  lib.cache('crew/'+id+'/survey',{...record,digest:d})
 }
 for(const patch of [p=>p.parts[1].mm[0]+=1,p=>p.parts[1].side='front',p=>p.zones[0].px=[-1,2],
  p=>p.zones[1].source='s-foreign',p=>p.parts[2].id=p.parts[0].id,p=>p.proof=hash('changed')]){
  const copy=structuredClone(data)
  patch(copy)
  save(lib.putJSON(copy))
  stale(annotations(lib,id))
 }
 save(hash('missing'))
 stale(annotations(lib,id))
 save(record.digest)
 assert.equal(annotations(lib,id).state,'current')
 job.id='another-project'
 changeOrder(lib,job)
 stale(annotations(lib,id))
})

test('manual records alone are not reclassified as agent annotations. Geometry retains photo boxes, side and real bores',async t=>{
 const lab=await fixture(t),{lib,id,doc}=lab
 const count=countWrites(lib),initial=annotations(lib,id)
 assert.equal(initial.state,'empty')
 assert.equal(initial.order,null)
 assert.equal(countWrites(lib),count)
 const h=harness(lab,'annotate')
 await h.geometry_annotate({expected:(await h.geometry_state()).stamp,...sites(doc)})
 const writes=countWrites(lib),r=annotations(lib,id)
 assert.equal(r.kind,'geometry')
 assert.equal(r.state,'draft')
 assert.equal(r.parts.length,18)
 assert.equal(r.zones.length,4)
 assert.equal(r.zones[0].radius,2.75)
 assert.equal(r.zones[0].size,null)
 const original=doc.bom.parts.find(p=>p.side==='back')
 const back=r.parts.find(p=>p.id===original.id)
 assert.equal(back.side,'back')
 assert.deepEqual(back.mm,[original.x,original.y])
 assert.deepEqual(back.box,pixelBox(original))
 assert.deepEqual(back.size,[original.w,original.h])
 assert.equal(countWrites(lib),writes)
 const draft=lib.cache('crew/geometry/1/'+id)
 draft.zones[0].digest=hash('older')
 lib.cache('crew/geometry/1/'+id,draft)
 assert.deepEqual(annotations(lib,id).zones,r.zones,'a display-only digest cannot invalidate physical measurements')
})

test('a scoped prefab is read as a limited draft without copying it to the BOM',async t=>{
 const {lib,id}=await fixture(t)
 const head=lib.read(id),doc=head.doc
 doc.bom={parts:[],zones:[],exemptions:[]}
 doc.model=null
 doc.category='ram'
 lib.commit(doc,head.rev,'仅限外表的合成夹具')
 const source=doc.sources.find(s=>s.view==='front').id
 const proof=hash('approved exterior'),limits=['未见背面'],allowed=[source]
 const scope={proof,allowed,limits}
 const tools={}
 prefabTools({id,lib,role:'annotate',read:()=>lib.read(id),prefab:scope,
  tool:(name,desc,schema,fn)=>{tools[name]=a=>fn(schema.parse(a||{}))}})
 const part={id:'lid',name:'饰盖',source,box:[288,270,180,90],kind:'guard',material:'glass',z:1,d:.8,detail:'只见表面，厚度按可见边估计'}
 await tools.prefab_annotate({expected:(await tools.prefab_state()).stamp,parts:[part]})
 const job=order(lib,id,{prefab:{proof,missing:['缺少拆解']}})
 const review={proof,approved:true,allowed,limits}
 lib.cache('crew/prefab/witness/1/'+id,review)
 const writes=countWrites(lib)
 const r=annotations(lib,id)
 assert.equal(r.state,'draft')
 assert.equal(r.kind,'prefab')
 assert.equal(r.proof,proof)
 assert.deepEqual(r.missing,['未见背面','缺少拆解'])
 assert.deepEqual(r.parts[0].mm,[15,12.5])
 assert.deepEqual(r.parts[0].px,[378,315])
 assert.deepEqual(r.parts[0].box,part.box)
 assert.equal(r.parts[0].level,'inferred')
 assert.equal(lib.read(id).doc.bom.parts.length,0)
 assert.equal(writes,countWrites(lib))
 lib.cache('crew/prefab/witness/1/'+id,{...review,allowed:[]})
 stale(annotations(lib,id))
 lib.cache('crew/prefab/witness/1/'+id,review)
 job.prefab.proof=hash('new scope')
 changeOrder(lib,job)
 stale(annotations(lib,id))
})

test('all eligible photographs remain available. Only a second reader may release additional measurements and auxiliary image details',async t=>{
 const {lib,id}=await fixture(t)
 const {doc,rev}=lib.read(id)
 const select=v=>doc.sources.find(s=>s.view===v)
 const detail=select('detail'),angle=select('angle'),side=select('side'),bare=select('bare')
 detail.role='teardown';angle.role='photo';bare.role='teardown';side.role='photo'
 angle.quarantine='另一版，两种外壳不可混用'
 side.batch='unrelated-batch'
 lib.commit(doc,rev,'独立观测夹具')
 workcell(lib,id)
 const initial=annotations(lib,id)
 assert.deepEqual(initial.sources.map(s=>s.view),['front','back','bare','detail'])
 assert.equal(initial.sources.find(s=>s.id===detail.id).registered,false)
 assert.equal(initial.sources.find(s=>s.id===bare.id).registered,true)
 assert.equal(initial.sources.find(s=>s.id===bare.id).mode,'reference')
 assert.equal(initial.observations.length,0)
 for(const p of [...initial.parts,...initial.zones]){
  assert.equal(p.mode,'native')
  assert.equal(p.sourceHash,initial.sources.find(s=>s.id===p.source).hash)
 }
 const basis=basisFor(lib,doc),marks=[
  {id:'U0',box:[122,97,30,32],note:'器件的独立像素实测'},
  {id:'aux-ring',label:'上层铝框螺丝',box:[208,94,18,16],note:'仅此照片的独立螺丝'},
  {id:'H1',box:[240,120,14,16],note:'仅此照片的工位孔位'},
  {id:'aux-disputed',label:'未复核观察',box:[72,90,14,14],note:'暂不采用此标注'}]
 const view=photoMarks(basis,detail,marks,'detail','外壳装配框的局部像素区域')
 const draft=keepDraft(lib,doc,detail,basis,view,'operator-a')
 const awaiting=annotations(lib,id)
 assert.notEqual(awaiting.version,initial.version)
 assert.equal(awaiting.sources.find(q=>q.id===detail.id).photoState,'review')
 assert.deepEqual(awaiting.observations,[])
 const accepted=['U0','aux-ring','H1']
 assert.throws(()=>confirmView(lib,doc,detail,basis,draft.seal,'operator-a',accepted,'自己复核'))
 const approval=confirmView(lib,doc,detail,basis,draft.seal,'operator-b',accepted,'核实各自实测框，剔除未见细节')
 const writes=countWrites(lib)
 const result=await annotationsWithViews(lib,id)
 assert.notEqual(result.version,initial.version)
 assert.equal(result.rev,initial.rev)
 assert.deepEqual(result.parts,initial.parts)
 assert.deepEqual(result.zones,initial.zones)
 const photo=result.sources.find(s=>s.id===detail.id)
 assert.equal(photo.mode,'measurement')
 assert.equal(photo.canProject,false)
 assert.equal(photo.registered,false)
 assert.deepEqual(result.observations.map(p=>[p.id,p.type]),[['U0','parts'],['aux-ring','aux'],['H1','zones']])
 assert.ok(result.observations.every(p=>p.proof===approval.proof&&p.level==='measured'&&p.verified&&
  p.mode==='measurement'&&p.source===detail.id&&p.sourceHash===detail.hash&&!('mm' in p)))
 assert.deepEqual(result.observations[1].px,[217,102])
 assert.deepEqual(result.observations[1].box,[208,94,18,16])
 assert.equal(countWrites(lib),writes)
 const cache='crew/views/1/'+id+'/'+detail.id+'/verified'
 const stored=lib.cache(cache)
 stored.view.points[0].px[0]++
 lib.cache(cache,stored)
 const bad=annotations(lib,id)
 assert.deepEqual(bad.observations,[])
 assert.equal(bad.sources.find(s=>s.id===detail.id).mode,'reference')
 assert.equal(bad.parts.length,8)
})

test('only independently registered alternate copies of one visible plane receive projected markers, never covers, other owners or expired maps',async t=>{
 const {lib,id}=await fixture(t)
 const {doc,rev}=lib.read(id)
 const src=doc.sources.find(q=>q.view==='front')
 Object.assign(src,{role:'teardown',url:'https://example.test/image/original.png'})
 const frame=doc.align[src.id]
 async function extra(label,width,change={}){
  let file=sharp(lib.get(src.hash)).resize({width})
  if(change.mask)file=file.composite([{input:{create:{width:32,height:32,channels:3,background:'#fd00ff'}},
   left:Math.round(306*width/src.width)-16,top:Math.round(360*width/src.width)-16}])
  if(change.lid)file=file.negate({alpha:false})
  const {s}=await attach(lib,doc,await file.png().toBuffer(),{owner:'fixture',filename:label+'.png',label,
   view:'front',role:change.role||'teardown',origin:'演练样本',terms:'仅供工具链演练',url:'https://'+(change.host||'example.test')+'/'+label+'.png'})
  if(!change.unregistered)doc.align[s.id]=registration(doc,s,{side:'front',
   points:frame.points.map(p=>({...p,px:[p.px[0]*s.width/src.width,p.px[1]*s.height/src.height]}))})
  if(change.stale)doc.align[s.id].hash=hash('stale')
  return s
 }
 const duplicate=await extra('alternate',900),partial=await extra('partially-covered',1000,{mask:true})
 const excluded=[await extra('exterior',830,{role:'photo'}),await extra('other-origin',829,{host:'another.test'}),
  await extra('lid',828,{lid:true}),await extra('old',827,{stale:true}),await extra('uncalibrated',826,{unregistered:true})]
 lib.commit(doc,rev,'同一机位不同尺寸夹具')
 workcell(lib,id)
 const writes=countWrites(lib)
 const legacy=annotations(lib,id)
 assert.equal(legacy.observations.length,0)
 const result=await annotationsWithViews(lib,id)
 assert.equal(result.state,'current')
 assert.notEqual(result.version,legacy.version)
 assert.deepEqual(result.parts,legacy.parts)
 assert.equal(result.sources.length,9)
 const markers=s=>result.observations.filter(p=>p.source===s.id)
 assert.deepEqual(markers(duplicate).map(p=>p.id),['U0','U2','U4','U6','H1'])
 const position=markers(duplicate)[0]
 assert.deepEqual(position.px,[153,180])
 assert.equal(position.fromHash,src.hash)
 assert.equal(position.sourceHash,duplicate.hash)
 assert.equal(position.box,null)
 assert.ok(markers(partial).length>0)
 assert.ok(!markers(partial).some(p=>p.id==='U0'))
 assert.ok(result.observations.every(p=>p.verified&&p.mode==='projection'&&p.level==='projected'&&p.side==='front'))
 for(const s of excluded){
  const v=result.sources.find(q=>q.id===s.id)
  assert.equal(v.canProject,false)
  assert.equal(v.mode,'reference')
  assert.equal(markers(s).length,0)
 }
 assert.deepEqual(await annotationsWithViews(lib,id),result)
 assert.equal(countWrites(lib),writes)
})

test('GET only: isolated loopback endpoint enforces current revision and project boundaries',async t=>{
 const tmp=temporary('annotations')
 const app=await boot({dir:tmp.dir,port:0,loadExamples:false,crewOptions:{allowed:[]}})
 t.after(async()=>{await app.close();tmp.dispose()})
 const id='http-demo'
 await specimen(app.lib,id)
 const {job}=workcell(app.lib,id)
 job.tasks.model.state='queued'
 changeOrder(app.lib,job)
 const url=app.url+'/api/annotations/'+id
 const before=app.lib.read(id),writes=countWrites(app.lib)
 const r=await fetch(url+'?rev='+before.rev)
 assert.equal(r.status,200)
 assert.equal(r.headers.get('cache-control'),'no-store')
 const data=await r.json()
 assert.equal(data.id,id)
 assert.equal(data.parts.length,8)
 const source=data.sources[0],u=new URL(source.thumb,app.url)
 const thumbs=await Promise.all(Array.from({length:5},async()=>fetch(u)))
 const images=await Promise.all(thumbs.map(async r=>{
  assert.equal(r.status,200)
  assert.equal(r.headers.get('content-type'),'image/webp')
  assert.equal(r.headers.get('cache-control'),'private, no-cache')
  return Buffer.from(await r.arrayBuffer())
 }))
 assert.ok(images.every(b=>b.equals(images[0])))
 const info=await sharp(images[0]).metadata()
 assert.ok(info.width<=288&&info.height<=192)
 assert.equal((await fetch(u,{headers:{'If-None-Match':thumbs[0].headers.get('etag')}})).status,304)
 for(const key of ['hash','original','thumb']){
  const bad=new URL(u)
  bad.searchParams.set(key,hash('wrong'))
  assert.equal((await fetch(bad)).status,409)
 }
 const noHash=new URL(u)
 noHash.searchParams.delete('hash')
 assert.equal((await fetch(noHash)).status,409)
 assert.equal((await fetch(url+'?rev=999')).status,409)
 assert.equal((await fetch(app.url+'/api/annotations/absent')).status,404)
 assert.equal((await fetch(url,{method:'POST'})).ok,false)
 assert.deepEqual(app.lib.read(id),before)
 assert.equal(countWrites(app.lib),writes)
})
