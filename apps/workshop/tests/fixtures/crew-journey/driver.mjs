// A deterministic stand-in for the app-server model's tool turns only.
// This module has no access to Library, edit, Foreman or any verifier.
import assert from 'node:assert/strict'
import {phases,roles} from '../../../engine/crew/plan.mjs'
import {article,views,size,measurements,fiducials} from './reference.mjs'
import {bindBoard} from './profile.mjs'
import {families,outline,segments,notes} from './design.mjs'
const discover=o=>Object.fromEntries(o.items.filter(x=>x.format==='image').map(x=>[x.view,x.id]))
const proofFor=v=>({inside:'bare',explode:'bare',clay:'front'}[v]||v)
const summary=x=>JSON.stringify(x).slice(0,700)
function roleOf(payload,catalog){
 const has=name=>catalog.declarations.some(d=>d.name===name)
 if(has('crew_identify'))return 'identify'
 if(has('crew_recheck'))return 'verify'
 return roles.find(role=>phases[role].work===payload.work)
}
async function perform(role,call,request,product){
 const {identity,query,sku,url,survey,imageUrl,facts,board}=product
 const count=board?9:7
 if(role==='identify'){
  assert.equal(request.product,query)
  const v=await call('crew_identify',identity)
  assert.equal(v.sku,sku)
  return
 }
 if(role==='verify'){
  const r=await call('crew_read_basis')
  assert.equal(r.fields.length,facts.length)
  assert.ok(r.fields.every(x=>x.match))
  assert.equal(r.point.mode,'absent')
  const selected=[...r.checkedText]
  for(const v of r.align){
   const seen=await call('crew_read_image',{source:v.source},true)
   assert.deepEqual(seen.issues,[])
   selected.push(v.source)
  }
  const checked=await call('crew_recheck',{outcome:'continue',sources:selected,
   observation:'独立校验两面方向、四角孔心和两处保留孔心，对应规格字段逐项核对。仅用于离线测试。',
   limitations:['静态样品没有同版布线文件，不提供网络或电气连接推断。'],rework:[]})
  assert.equal(checked.action,'continue')
  return
 }
 const overview=await call('ref_overview'),images=discover(overview)
 assert.equal(overview.identity.sku,sku)
 if(role==='official'){
  const page=await call('evidence_explore',{url,find:sku})
  assert.equal(page.skuOrName,true)
  const spec=await call('evidence_capture',{url,sha256:page.sha256,role:'spec',owner:'maker',origin:'PartScope synthetic maker fixture',
   label:sku+' · static envelope drawing',note:'Offline test transport. Static fixture sheet only.'})
  assert.equal(spec.source.format,'text')
 }else if(role==='teardown'){
  for(const view of views){
   const meta=await call('evidence_capture',{url:imageUrl(view),role:view==='bare'||view==='detail'?'teardown':'photo',
     view,owner:'review',origin:'PartScope synthetic optical fixture',label:sku+' · SYNTHETIC '+view,
     note:'Static calibration input for this offline journey. Not product evidence.'})
   assert.equal(meta.source.view,view)
   assert.equal(meta.source.width,1800)
  }
 }else if(role==='boardview'){
  const index=await call('evidence_explore',{url:survey,find:sku})
  assert.match(index.excerpt.text,/no boardview/)
  const check=await call('evidence_board_absent',{checks:[{url:survey,query:sku+' boardview',outcome:'Fixture index lists drawings only.'}],
   limitation:'此离线校验样件只有位置图，不提供电气网络。'})
  assert.equal(check.board.mode,'absent')
 }else if(role==='facts'){
  const source=overview.items.find(q=>q.role==='spec').id
  const doc=await call('ref_text',{source,page:1})
  assert.ok(JSON.stringify(doc).includes(measurements))
  await call('evidence_dimensions',{source,quote:measurements,width:size[0],height:size[1],depth:size[2],
    note:'图内注明成品包络，包含载板、标称顶面与侧边。'})
  for(const [field,value,quote] of facts){
   assert.ok(JSON.stringify(doc).includes(quote))
   const candidate=await call('evidence_nominate',{source,field,value,quote,page:1})
   const row=(await call('ref_facts',{candidate:candidate.candidate})).items[0]
   assert.equal(row.quote,quote)
   assert.equal(row.value,value)
   if(row.status==='candidate')await call('evidence_resolve',{candidate:row.id,quote,value,status:'accepted',
    reason:'逐字对应本版静态校验规格表第 1 页的 '+field})
  }
  const pending=await call('ref_facts',{status:'candidate'})
  for(const row of pending.items){
   await call('evidence_resolve',{candidate:row.id,quote:row.quote,value:row.value,status:'rejected',
    reason:'演练目录仅按列出的校验规格判读，其余规则提取结果不作为新结论。'})
  }
 }else if(role==='register'){
  for(const view of ['front','back','bare']){
   const source=images[view],back=view==='back'
   assert.ok(source,JSON.stringify(overview.items.map(s=>[s.id,s.format,s.view])))
   await call('ref_image',{source,maxEdge:960,grid:true},true)
   const q={source,side:back?'back':'front',points:fiducials(back)}
   const trial=await call('evidence_register',q)
   assert.equal(trial.pass,true,summary(trial))
   const entry=await call('evidence_register',{...q,commit:true})
   assert.ok(entry.committed&&entry.maxCheck<.001&&entry.mirrored===back,summary(entry))
  }
 }else if(role==='annotate'){
  const state=await call('geometry_state')
  const {parts,zones}=outline(images,board)
  const shot=await call('geometry_photo',{source:images.bare,pixels:1000},true)
  assert.deepEqual(shot.original,[1800,1152])
  const measured=await call('geometry_project',{source:images.bare,boxes:parts.filter(p=>p.source===images.bare).map(p=>p.box)})
  assert.equal(measured.boxes.length,count-1)
  const saved=await call('geometry_annotate',{expected:state.stamp,parts,zones})
  assert.ok(saved.ok,summary(saved.issues))
  assert.equal(saved.metrics.sourceBoxes,count)
  return
 }else if(role==='stock'){
  const state=await call('geometry_state')
  const part=await call('geometry_candidates')
  assert.equal(part.count,count)
  const {items:standards}=await call('model_standard_catalog')
  const items=[]
  for(const p of state.parts){
   const profile=families[p.id]
   if(!profile){items.push({owner:p.id,mode:'custom',note:'本校验件专用外形与实测开孔，仅限该件'});continue}
   const meta=standards.find(v=>v.id===profile)
   assert.ok(meta,profile)
   await call('model_search',{q:meta.footprint,origin:'library'})
   const built=await call('model_standard_generate',{id:profile})
   const record=await call('model_preview',{key:built.ticket||built.key,view:'sheet'},true)
   assert.equal(record.sha256,built.sha256)
   const stored=built.existing?built:await call('model_add',{ticket:built.ticket,expected:record.sha256,review:'核对合成校验样件四面尺寸、机械边界与独立量规。'})
   const verified=await call('model_standard_check',{key:stored.key,id:profile})
   assert.equal(verified.sha256,built.sha256)
   items.push({owner:p.id,key:stored.key,mode:'library',footprint:meta.footprint,note:'按独立封装机械量规和校验尺寸匹配版次',
    ...(meta.pins?{pins:meta.pins,pitch:meta.pitch}:{})})
  }
  const locked=await call('geometry_lock',{expected:state.stamp,items})
  assert.ok(locked.ok,summary(locked.issues))
  return
 }else if(role==='model'){
  const initial=await call('geometry_state')
  const [base,...other]=segments(images)
  const body=await call('geometry_define',{expected:initial.stamp,groups:[base]})
  const partial=await call('geometry_push',{expected:body.stamp,label:'装配底板与标准件'},true)
  assert.ok(!partial.full&&partial.frame.parts===count-2,summary(partial))
  const saved=await call('geometry_define',{expected:partial.stamp,groups:other})
  const check=await call('geometry_push',{expected:saved.stamp,label:'整套校验样件'},true)
  assert.ok(check.full&&check.frame.parts===count,summary(check))
  const committed=await call('geometry_commit',{expected:check.stamp})
  if(board)await bindBoard(call,committed,product)
  else assert.ok(committed.ok,summary(committed.issues))
  assert.equal(committed.asset,check.asset)
  return
 }else if(role==='inspection'){
  const q=await call('review_status')
  assert.equal(q.parts,count)
  const verified=await call('review_inspect')
  assert.ok(verified.ok,summary(verified))
  assert.equal(verified.metrics.checks.geometry.contacts,board?102:51)
  assert.equal(verified.metrics.checks.zones.holes,6)
  const readings=await call('review_probe',{binding:verified.metrics.binding,
   lines:[{from:[5,5,10],to:[5,5,-10]},{from:[44,27,10],to:[44,27,-10]}]})
  assert.equal(readings.measurements[0].hits.length,0)
  assert.equal(readings.measurements[1].hits[0].id,'HS1')
  return
 }else if(role==='visual'){
  const next=await call('review_status')
  const remaining=next.metrics.remaining
  assert.ok(remaining.length)
  for(const view of remaining){
   const shot=await call('review_frame',{view,source:images[proofFor(view)],...(view==='detail'?{part:'U1'}:{})},true)
   assert.equal(shot.view,view)
   assert.deepEqual(shot.issues,[],view+' '+summary(shot))
   const verdict={frame:shot.frame,verdict:'match',observations:notes[view]}
   if(shot.needsZoom){
    const box=view==='detail'?[14,16,55,56]:[23,20,54,60]
    const detail=await call('review_zoom',{frame:shot.frame,photo:box,model:box},true)
    assert.deepEqual(detail.issues,[],view+' '+summary(detail))
    verdict.zoom=detail.zoom
   }
   const decision=await call('review_decide',verdict)
   assert.ok(decision.ok,summary(decision))
  }
  return
 }else assert.fail('Unexpected agent role '+role)
 const done=await call('evidence_status')
 assert.ok(done.ok,summary(done))
}

export function offlineDriver(request,onFailure,product=article()){
 const log={sessions:[],calls:[],images:[],errors:[],conflicts:[],peak:0}
 let active=0
 const start=async(req,options)=>{
  active++;log.peak=Math.max(active,log.peak)
  const stage=log.sessions.length+1
  const {catalog,signal}=options
  const payload=JSON.parse(req.prompt),role=roleOf(payload,catalog)
  log.sessions.push(role)
  try{
   assert.ok(role&&role!=='handoff')
   assert.equal(options.subscriptionOnly,true)
   assert.equal(req.mode,'stock')
   const declared=new Map(catalog.declarations.map(d=>[d.name,d]))
   assert.equal(declared.size,catalog.declarations.length)
   assert.ok(![...declared.keys()].some(k=>/sign|approve|publish/.test(k)))
   options.event({type:'thread',thread:'journey-'+stage+'-'+role})
   const call=async(tool,args={},image=false,attempt=0)=>{
    signal.throwIfAborted()
    assert.ok(declared.has(tool),'Tool missing '+role+' / '+tool)
    const n=log.calls.push({role,tool})
    const response=await catalog.reply({tool,arguments:args,callId:'fixture-'+n})
    const body=response.contentItems[0]
    assert.equal(body.type,'inputText')
    const json=JSON.parse(body.text)
    if(!response.success&&json.code==='STALE'&&tool.startsWith('evidence_')&&attempt<6){
     log.conflicts.push({role,tool})
     const fresh=await call('ref_overview')
     assert.equal(fresh.identity.sku,product.sku)
     if(tool==='evidence_board_absent')assert.notEqual(fresh.board.mode,'bound')
     if(args.source){
      const current=fresh.items.find(q=>q.id===args.source)
      assert.ok(current&&!current.quarantine)
      if(args.quote){
       const page=await call('ref_text',{source:args.source,page:1})
       assert.ok(JSON.stringify(page).includes(args.quote))
      }
     }
     if(args.candidate){
      const row=(await call('ref_facts',{candidate:args.candidate})).items[0]
      assert.equal(row.quote,args.quote)
      assert.equal(row.value,args.value)
      assert.equal(row.status,'candidate')
     }
     return call(tool,args,image,attempt+1)
    }
    assert.equal(response.success,true,role+' / '+tool+' '+summary(json))
    assert.ok(!json.truncated,'Truncated result '+tool)
    if(image){
     const item=response.contentItems[1]
     assert.equal(item?.type,'inputImage',tool)
     assert.match(item.imageUrl,/^data:image\/(png|jpeg|webp);base64,/)
     assert.ok(item.imageUrl.length>550,tool)
     log.images.push(tool)
    }
    return json
   }
   await perform(role,call,payload,product)
   return '本地隔离夹具工序已通过真实工具执行 '+role
  }catch(err){
   log.errors.push({role,message:err.message,stack:err.stack?.slice(0,620)})
   onFailure(err)
   throw err
  }finally{active--}
 }
 return {driver:{start,evidenceRequest:request},log}
}
