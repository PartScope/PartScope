// Disposable worker integration. Only the reply stream and public-site
// transport are simulated. The tools, assembly, frames and scheduler are real.
import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {Matrix4,Ray,Vector3} from 'three'
import {temporary} from './support.mjs'
import {Library} from '../engine/library.mjs'
import {inspectModel} from '../engine/glb.mjs'
import {readGLB} from '../engine/stock/shape.mjs'
import {worldGeometry} from '../engine/production/assembly.mjs'
import {Foreman} from '../engine/crew/controller.mjs'
import {Dialogue} from '../engine/crew/dialogue.mjs'
import {confirmStart,startPrompt,startPictures} from '../engine/crew/inbox.mjs'
import {recipeOf} from '../engine/crew/four/render.mjs'
import {readCheckpoint} from '../engine/crew/checkpoint.mjs'
import {annotations} from '../engine/crew/annotations.mjs'
import {pack} from '../engine/crew/stage-view.mjs'
import {unzipSync} from 'fflate'
import {timeline} from '../engine/crew/timeline.mjs'

const url='https://samples.publiccatalog.org/products/F4T-101A',photo=url+'/front.png',back=url+'/back.png'
const quote='Fixture dimensions 100 × 60 × 6 mm.'
const identity={name:'Offline fixture F4T-101A',sku:'F4T-101A',manufacturer:'Offline fixture',category:'ssd',
 variant:'Calibration specimen',batch:'',scopeNote:'Temporary synthetic unit-test data only.',url}
const spec=Buffer.from('<html><head><title>'+identity.name+'</title></head><body><h1>F4T-101A</h1><p>'+quote+'</p><img src="'+photo+'"><img src="'+back+'"></body></html>')
const marks=[[0,0],[100,0],[100,60],[0,60],[24,37]].map(([x,y],i)=>({px:[100+x*10,100+y*10],mm:[x,y],check:i===4}))
const sourceImage=()=>sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800">'+
 '<rect width="1200" height="800" fill="#ffffff"/><rect x="100" y="100" width="1000" height="600" fill="#172424"/>'+
 '<circle cx="340" cy="470" r="14" fill="#ffffff"/><rect x="587" y="393" width="26" height="14" fill="#d0b090"/></svg>')).png().toBuffer()
const label='仅为离线回归测试用的合成夹具'

// Check the actual triangles of the saved GLB, not the annotation metadata.
function hit(node,x,y){
 const ray=new Ray(new Vector3((x-50)*.001,(30-y)*.001,.1),new Vector3(0,0,-1))
 const [a,b,c,p]=Array.from({length:4},()=>new Vector3())
 let found=false
 node.traverse(n=>{
  for(const primitive of n.getMesh()?.listPrimitives()||[]){
   const {position,index}=worldGeometry(primitive,new Matrix4().fromArray(n.getWorldMatrix()))
   for(let i=0;!found&&i<index.length;i+=3){
    found=!!ray.intersectTriangle(a.fromArray(position,3*index[i]),b.fromArray(position,3*index[i+1]),c.fromArray(position,3*index[i+2]),false,p)
   }
  }
 })
 return found
}
async function collect(call,state){
 await call('crew_identify',identity)
 const base={url,label:identity.sku,origin:identity.manufacturer,role:'spec',owner:'maker',note:label}
 const preview=await call('evidence_explore',{url:base.url})
 assert.ok(preview.snapshotSeconds>0)
 assert.ok(!('sha256' in preview))
 const page=await call('evidence_capture',base)
 assert.equal(page.fromPreview,true)
 assert.ok(!('sha256' in page.source))
 await call('evidence_dimensions',{source:page.source.id,width:100,height:60,depth:6,quote,note:label})
 const file=await call('evidence_capture',{...base,role:'photo',url:photo,view:'front',pageSource:page.source.id})
 state.source=file.source.id
}
async function layout(call,state){
 const {source}=state
 await call('ref_image',{source},true)
 const reg=await call('evidence_register',{source,side:'front',points:marks,commit:true})
 assert.equal(reg.committed,true,JSON.stringify(reg.issues))
 const row={source,detail:label}
 const board={...row,id:'PCB',name:'校验基板',kind:'base',material:'mask',box:[100,100,1000,600],z:-2.4,d:1.2,side:'both'}
 const cap={...row,id:'C1',name:'校验电容',kind:'passive',material:'ceramic',parent:'PCB',box:[587+(state.offset||0),393,26,14],z:-1.26,d:1.08}
 const hole={...row,id:'H1',name:'安装孔',kind:'bore',box:[326,456,28,28],allowed:['PCB'],z:0,d:6}
 const p=await call('geometry_project',{source,boxes:[board.box,cap.box]})
 assert.deepEqual(p.boxes.map(({w,h})=>[w,h]),[[100,60],[2.6,1.4]])
 await call('geometry_annotate',{parts:[board],zones:[hole]})
 const saved=await call('geometry_annotate',{parts:[cap]})
 assert.equal(saved.current.parts,2)
 assert.equal(saved.current.zones,1)
}
async function build(call,state){
 const id='fixture-cap-26'
 const initial=await call('model_search',{q:id,origin:'library'})
 if(!initial.total){
  const made=await call('model_generate',{id,params:{kind:'passive',family:'capacitor',width:2.6,depth:1.4,height:1.08}})
  await call('model_preview',{key:made.ticket,view:'hero'},true)
  await call('model_add',{ticket:made.ticket,review:'离线测试专用电容，尺寸取自合成夹具'})
 }
 const saved=await call('model_search',{q:id,origin:'library'})
 assert.equal(saved.total,1)
 state.stock=saved.results[0]
 const {key}=state.stock
 const candidates=await call('geometry_candidates',{ids:['C1']})
 assert.ok(candidates.items[0].matches.some(m=>m.key===key))
 await call('model_preview',{key,view:'hero'},true)
 const placed=await call('geometry_lock',{items:[{owner:'C1',mode:'library',key,turn:0,note:label}]})
 assert.deepEqual(placed.saved,['C1'])
 await call('geometry_define',{groups:[{owner:'PCB',note:label,segments:[
  {type:'plate',corner:1.25,bevel:.04,holes:[{kind:'zone',zone:'H1'}]}]}]})
 const pushed=await call('geometry_push',{label:'已开孔的校验基板和公共电容'},true)
 assert.equal(pushed.library,1)
 assert.equal(pushed.defined,1)
 assert.equal(pushed.estimated,0)
 const holes=await call('geometry_bores',{zones:['H1']})
 assert.equal(holes.items.length,1)
 assert.equal(holes.items[0].count,0)
}
async function deliver(call,state){
 await call('crew_preview',{},true)
 await call('ref_image',{source:state.source},true)
 state.report=await call('review_record',{sources:[state.source,'unobserved-image'],summary:'已核对正面安装孔和电容，背面待补。',findings:['没有背面参照']})
}

async function rig(t,overrides={}){
 const tmp=temporary('four-offline'),lib=new Library(tmp.dir)
 let f
 t.after(async()=>{if(f)await f.stop();lib.close();tmp.dispose()})
 const image=await sourceImage()
 const state={image,turns:[],errors:[],calls:[],events:[],requests:[]}
 const workers={collect,layout,build,deliver,...overrides}
 const evidenceRequest=async u=>{
  state.requests.push(u)
  assert.ok([url,photo,back].includes(u),'Unexpected fixture URL '+u)
  const bytes=u===url?spec:u===photo?image:await sharp(image).flop().png().toBuffer()
  return {url:u,chain:[u],bytes,mime:u===url?'text/html':'image/png'}
 }
 const start=async({prompt},{catalog,inbox:ctx})=>{
  try{
   const input=startPrompt(ctx,prompt)
   const images=startPictures(ctx)
   state.turns.push({role:ctx.role,input,images})
   confirmStart(ctx)
   const call=async(tool,args={},hasImage=false)=>{
    state.calls.push(tool)
    const r=await catalog.reply({tool,arguments:args,callId:'four-test-'+state.calls.length})
    assert.equal(r.success,true,tool+' '+r.contentItems[0].text)
    if(hasImage)assert.ok(r.contentItems.some(c=>c.type==='inputImage'&&c.imageUrl?.length>150),tool+' missing picture')
    return JSON.parse(r.contentItems[0].text)
   }
   await workers[ctx.role](call,state,ctx)
   return '已处理 '+ctx.role
  }catch(e){if(!e.expectedFailure)state.errors.push(e);throw e}
 }
 f=new Foreman(lib,{width:1,driver:{start,evidenceRequest},onError:e=>state.errors.push(e),onEvent:e=>state.events.push(e)})
 const order=f.submit({query:identity.name}),key=order.key
 const chat=new Dialogue(f,{dialogue:async()=>assert.fail('Dialogue must remain offline')})
 chat.off=true
 async function drain(){
  // Drive the real queue without starting a server, timers, or an external agent.
  f.active=true
  try{
   f.tick()
   for(let i=0;f.pending.size;i++){
    assert.ok(i<14,'unexpected repeated production attempts')
    await Promise.all([...f.pending.values()])
   }
  }finally{f.active=false}
  if(state.errors.length)throw state.errors[0]
  const result=f.store.load(key)
  assert.equal(result.state,'review',JSON.stringify([result.last,result.tasks]))
  return result
 }
 return {lib,f,key,state,workers,drain,chat}
}

test('one photo goes through all four real stages, keeps a public part and a hole, and yields a provisional review',async t=>{
 const {lib,f,key,state,drain}=await rig(t)
 const o=await drain()
 assert.deepEqual(state.turns.map(x=>x.role),['collect','layout','build','deliver'])
 assert.deepEqual(state.requests,[url,photo])
 assert.deepEqual(state.calls.filter(c=>c.startsWith('model_')),['model_search','model_generate','model_preview','model_add','model_search','model_preview'])
 const {doc}=lib.read(o.id)
 assert.equal(doc.identity.sku,identity.sku)
 assert.equal(doc.identity.width,100)
 assert.equal(doc.align[state.source].side,'front')
 assert.equal(doc.bom.parts.length,2)
 assert.equal(doc.bom.zones[0].r,1.4)
 assert.equal(doc.bom.parts.find(p=>p.id==='C1').proof,state.source)
 assert.equal(doc.model.workflow,4)
 assert.equal(doc.model.assembly.library,1)
 assert.equal(doc.model.assembly.defined,1)
 const bytes=lib.get(doc.model.hash),meta=await inspectModel(bytes)
 assert.ok(meta.triangles>20)
 const nodes=(await readGLB(bytes)).scene.listChildren()
 const cap=nodes.find(q=>q.getName()==='C1'),board=nodes.find(q=>q.getName()==='PCB')
 assert.equal(cap.getExtras().stockVersion,state.stock.key)
 assert.equal(hit(board,24,37),false)
 assert.equal(hit(board,25.2,37),false)
 assert.equal(hit(board,25.6,37),true)
 assert.equal(hit(cap,50,30),true)
 assert.equal(hit(cap,51.6,30),false)
 assert.equal(recipeOf(lib,o.id).choices[0].item.key,state.stock.key)
 assert.ok(!doc.approval)
 assert.equal(o.delivery.hash,doc.model.hash)
 const pinned=readCheckpoint(lib,o,o.delivery.token)
 assert.equal(pinned.asset.components.length,2)
 const marks=annotations(lib,o.id)
 assert.equal(marks.workflow,4)
 assert.equal(marks.parts.length,2)
 assert.equal(marks.zones.length,1)
 const files=unzipSync(pack(pinned,new Uint8Array(bytes)))
 assert.deepEqual(Buffer.from(files['model.glb']),Buffer.from(bytes))
 assert.ok(files['index.html'].length>bytes.length)
 assert.ok(!files['checksums.sha256'])
 assert.deepEqual(JSON.parse(Buffer.from(files['record.json'])).stages.map(s=>s.role),['collect','layout','build','deliver'])
 assert.equal(pinned.provisional,true)
 assert.equal(o.review.compared,true)
 assert.deepEqual(o.review.report.sources,[state.source])
 assert.ok(o.review.warnings.some(w=>w.code==='back'))
 assert.ok(o.review.warnings.some(w=>w.code==='review'))
 assert.ok(o.review.level!=='L3')
 assert.ok(timeline(f.store,o).items.some(e=>e.kind==='frame'&&e.detail.hash===doc.model.hash))
 assert.equal(f.store.forProject(o.id),key)
})

const disconnected=async()=>{throw Object.assign(Error('离线测试中的本轮代理中断'),{expectedFailure:true})}
test('missing measurement, builder and reviewer keep a nominal preview, marked untested and outside the measured BOM',async t=>{
 const {lib,state,drain}=await rig(t,{layout:disconnected,build:disconnected,deliver:disconnected})
 const o=await drain(),{doc}=lib.read(o.id)
 assert.deepEqual(state.turns.map(x=>x.role),['collect','layout','build','deliver'])
 assert.equal(doc.bom.parts.length,0)
 assert.equal(doc.bom.zones.length,0)
 assert.equal(doc.model.assembly.estimated,1)
 assert.equal(o.delivery.level,'L1')
 assert.equal(o.delivery.hash,doc.model.hash)
 assert.equal(o.review.compared,false)
 assert.ok(!doc.approval)
 assert.ok((await inspectModel(lib.get(o.delivery.hash))).triangles>0)
 assert.ok(o.tasks.layout.metrics.warnings.some(w=>w.code==='agent'))
 for(const code of ['agent','envelope','visual'])assert.ok(o.review.warnings.some(w=>w.code===code),code)
})

test('operator layout correction moves only one part, reuses selected stock, then reopens only delivery for a final comment',async t=>{
 const {lib,f,key,state,drain,workers}=await rig(t)
 state.offset=-10
 const before=await drain()
 const first=lib.read(before.id).doc
 const center=doc=>doc.bom.parts.find(p=>p.id==='C1').x
 assert.equal(center(first),49)
 const fixed='请把 C1 移回原图深色区域正中'
 state.offset=0
 workers.build=async call=>{
  const {entries,groups}=await call('geometry_state',{recipe:true})
  assert.equal(entries.find(p=>p.id==='C1').choice.key,state.stock.key)
  assert.deepEqual(groups.map(g=>g.owner),['PCB'])
  const matches=await call('model_search',{q:'fixture-cap-26',origin:'library'})
  assert.equal(matches.total,1)
  assert.equal(matches.results[0].key,state.stock.key)
  await call('model_preview',{key:state.stock.key,view:'hero'},true)
 }
 const mid=f.control(key,'feedback',{role:'annotate',note:fixed,context:{id:before.id,seq:3,rev:1,point:[.5,.5],part:'C1'}},state.image)
 assert.equal(mid.tasks.collect.state,'done')
 assert.equal(mid.tasks.layout.state,'queued')
 assert.equal(mid.delivery.hash,before.delivery.hash)
 const o=await drain(),doc=lib.read(o.id).doc
 assert.deepEqual(state.turns.slice(4).map(x=>x.role),['layout','build','deliver'])
 assert.equal(center(doc),50)
 assert.equal(doc.bom.parts.length,2)
 assert.equal(doc.model.assembly.library,1)
 assert.equal(doc.model.assembly.defined,1)
 assert.equal(state.calls.filter(name=>name==='model_add').length,1)
 const cap=(await readGLB(lib.get(doc.model.hash))).scene.listChildren().find(n=>n.getName()==='C1')
 assert.equal(cap.getExtras().stockVersion,state.stock.key)
 assert.equal(hit(cap,51,30),true)
 assert.deepEqual(first.bom.zones,doc.bom.zones)
 assert.notEqual(o.delivery.hash,before.delivery.hash)
 assert.equal(readCheckpoint(lib,o,before.delivery.token).asset.hash,before.delivery.hash)
 assert.equal(o.feedback.length,1)
 const item=o.feedback[0]
 assert.equal(item.role,'layout')
 assert.equal(item.note,fixed)
 assert.ok(item.sentAt&&item.reworkedAt)
 assert.deepEqual(lib.get(item.context.image),state.image)
 assert.deepEqual(state.turns.filter(t=>t.input.includes(fixed)).map(q=>q.role),['layout'])
 assert.equal(state.turns[4].input.split(fixed).length-1,1,'one copy of the operator feedback in the layout turn')
 f.control(key,'feedback',{role:'handoff',note:'复核交付记录中的背面缺口'})
 const last=await drain()
 assert.deepEqual(state.turns.slice(7).map(q=>q.role),['deliver'])
 assert.equal(last.delivery.hash,o.delivery.hash)
 assert.equal(last.feedback.at(-1).role,'deliver')
 assert.equal(last.rev,o.rev)
})

test('an explicit model edit during review reaches only build with its screenshot, preserving the prior asset on failure',async t=>{
 const {lib,key,chat,state,workers,drain}=await rig(t)
 const before=await drain()
 workers.build=disconnected
 const note='请确认四周倒角尺寸'
 const request={nonce:'build-again',mode:'edit',target:'model',note,restart:true,lengths:[state.image.length],
  context:{id:before.id,source:'live',point:[.7,.9],seq:19,rev:1,part:'PCB'}}
 const sent=await chat.post(key,request,state.image)
 assert.equal(sent.route,'build')
 assert.equal(sent.delivery,'queued')
 assert.equal((await chat.post(key,request,state.image)).id,sent.id)
 const after=await drain()
 assert.deepEqual(state.turns.slice(4).map(q=>q.role),['build','deliver'])
 assert.deepEqual(state.turns.filter(q=>q.input.includes(note)).map(q=>q.role),['build'])
 assert.deepEqual(state.turns.at(-2).images,[chat.image(key,sent.id,0)])
 assert.equal(after.delivery.hash,before.delivery.hash)
 assert.equal(readCheckpoint(lib,after,before.delivery.token).asset.hash,before.delivery.hash)
 assert.equal(lib.read(after.id).doc.model.assembly.library,1)
 assert.ok(after.review.warnings.some(w=>w.code==='agent'))
 assert.equal(after.feedback.length,1)
 assert.equal(after.feedback[0].chatId,sent.id)
 assert.ok(chat.message(key,sent.id).receipt)
})

test('a single supplemental photo refreshes the gaps without losing registration, learned parts, stock or assembly',async t=>{
 const {lib,f,key,state,workers,drain}=await rig(t)
 const before=await drain(),first=lib.read(before.id).doc
 const prior=recipeOf(lib,before.id)
 assert.ok(before.review.warnings.some(w=>w.code==='back'))
 workers.collect=async call=>{
  const pageSource=first.identity.basis
  const result=await call('evidence_capture',{url:back,label:'合成夹具背面',origin:identity.manufacturer,owner:'maker',role:'photo',view:'back',pageSource,note:label})
  state.back=result.source.id
 }
 workers.deliver=async call=>{
  await call('crew_preview',{},true)
  await call('ref_image',{source:state.back},true)
  await call('review_record',{sources:[state.back],summary:'已补背面图，未配准。',findings:['缺背面配准']})
 }
 f.control(key,'feedback',{role:'teardown',note:'补上背面图，只复核已有外形'})
 const after=await drain(),doc=lib.read(after.id).doc
 assert.deepEqual(state.turns.slice(4).map(q=>q.role),['collect','deliver'])
 assert.deepEqual(state.requests,[url,photo,back])
 assert.deepEqual(after.review.report.sources,[state.back])
 assert.equal(after.delivery.hash,before.delivery.hash)
 assert.equal(after.delivery.modelRev,before.delivery.modelRev)
 assert.equal(doc.sources.length,first.sources.length+1)
 assert.deepEqual(doc.bom,first.bom)
 assert.deepEqual(doc.align,first.align)
 assert.deepEqual(recipeOf(lib,after.id),prior)
 assert.ok(after.review.warnings.some(w=>w.code==='registration'))
 assert.ok(!after.review.warnings.some(w=>w.code==='back'))
 assert.ok(!after.delivery.warnings.some(w=>w.code==='back'))
 assert.ok(readCheckpoint(lib,after,before.delivery.token).warnings.some(w=>w.code==='back'))
})

test('an early chat attachment and a last-moment layout comment reach the intended turns without jumping phases',async t=>{
 const {chat,key,state,workers,drain}=await rig(t)
 const early='检查公共电容两端金属方向'
 const late='确认孔位半径'
 const first=await chat.post(key,{target:'stock',mode:'edit',note:early,nonce:'before-id',lengths:[state.image.length]},state.image)
 assert.equal(first.delivery,'queued')
 let second
 workers.layout=async(call,state)=>{
  if(second){
   const live=await call('geometry_state')
   assert.equal(live.entries.length,2)
   return
  }
  await layout(call,state)
  second=await chat.post(key,{target:'annotate',mode:'edit',note:late,nonce:'last-second'})
  assert.equal(second.delivery,'queued')
  assert.equal(chat.message(key,first.id).receipt,null)
 }
 const result=await drain()
 assert.deepEqual(state.turns.map(v=>v.role),['collect','layout','layout','build','deliver'])
 for(const [msg,note,index] of [[first,early,3],[second,late,2]]){
  const row=chat.message(key,msg.id)
  assert.equal(row.delivery,'checked')
  assert.equal(row.session,result.tasks[msg.route].session)
  assert.deepEqual(state.turns.map((v,i)=>v.input.includes(note)?i:-1).filter(i=>i>=0),[index])
  assert.equal(state.turns[index].input.split(note).length,2)
 }
 assert.equal(state.turns[3].images.length,1)
 assert.equal(result.tasks.collect.attempts,1)
 assert.equal(result.tasks.layout.attempts,2)
 assert.equal(result.tasks.build.attempts,1)
 assert.equal(result.tasks.deliver.attempts,1)
})

test('one local correction batch preserves the first usable GLB and carries the photo and target into build',async t=>{
 const note='实拍电容端头方向需要调整'
 const {lib,state,drain}=await rig(t,{
  async deliver(call,s,ctx){
   await call('crew_preview',{},true)
   await call('ref_image',{source:s.source},true)
   await call('review_record',{sources:[s.source],summary:'已对照电容端头',findings:[],fixes:[
    {role:'build',part:'C1',source:s.source,issue:note},
    {role:'layout',part:'C1',source:'unseen',issue:'无图的估计值'},
    {role:'layout',part:'unlocated',source:s.source,issue:'未知位置'}
   ]})
  },
  async build(call,s,ctx){
   if(!ctx.order.round)return build(call,s)
   s.earlier=ctx.order.delivery.token
   assert.ok(ctx.feedback.some(f=>f.part==='C1'&&f.source===s.source&&f.note===note))
   await call('geometry_push',{label:'只检查电容端头'},true)
  }
 })
 const o=await drain()
 assert.deepEqual(state.turns.map(t=>t.role),['collect','layout','build','deliver','build','deliver'])
 assert.equal(o.round,1)
 assert.equal(o.budget.returns,1)
 assert.equal(o.feedback.length,1)
 assert.ok(o.feedback[0].reworkedAt)
 assert.equal(readCheckpoint(lib,o,state.earlier).asset.components.length,2)
 assert.equal(o.review.report.fixes.length,1)
 assert.ok(o.review.warnings.some(v=>v.message===note&&v.part==='C1'))
 assert.ok(o.review.warnings.some(v=>v.message==='无图的估计值'))
 assert.ok(o.review.warnings.some(v=>v.message==='未知位置'))
 assert.equal(o.review.compared,true)
})

test('a review note without seeing the actual model cannot schedule another turn',async t=>{
 const {state,drain}=await rig(t,{async deliver(call,s){
  await call('ref_image',{source:s.source},true)
  await call('review_record',{sources:[s.source],findings:[],summary:'未看模型',fixes:[
   {role:'build',part:'C1',source:s.source,issue:'估计电容朝向'}
  ]})
 }})
 const o=await drain()
 assert.deepEqual(state.turns.map(t=>t.role),['collect','layout','build','deliver'])
 assert.equal(o.review.compared,false)
 assert.equal(o.review.rework.length,0)
 assert.equal(o.review.report.findings[0],'估计电容朝向')
})
