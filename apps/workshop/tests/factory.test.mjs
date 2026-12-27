// All records below live in a temporary test database. Generated calibration
// fixtures never enter the product registry and must not be used for a SKU.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {Matrix4} from 'three'
import {temporary} from './support.mjs'
import {Library} from '../engine/library.mjs'
import {design} from '../engine/project.mjs'
import {collect} from '../engine/collect.mjs'
import {toolsFor} from '../engine/stock/tools.mjs'
import {moduleCard} from '../engine/production/solids.mjs'
import {verifyInterfaces} from '../engine/production/gauges.mjs'
import {worldGeometry,assemble,readAssembly,transformOf} from '../engine/production/assembly.mjs'
import {verifyLock,distributionIssues} from '../engine/production/flow.mjs'
import {liveSnapshot} from '../engine/live.mjs'
import {readGLB,io} from '../engine/stock/shape.mjs'
import {policy} from '../rules/contract.mjs'

const gauge={id:'card',type:'m2-m',owner:'board',pitch:.5,contacts:67,basis:{source:'drawing',detail:'test-only calibration frame'}}
const id='calibration-case',batch='TEST-DO-NOT-RELEASE',sku='fixture-2'
const card=async (length,key)=>{
 const {scene}=await readGLB((await moduleCard(length,key)).bytes)
 return {size:[length,22,.8],places:[{id:'board',primitives:scene.listChildren()[0].getMesh().listPrimitives().map(p=>worldGeometry(p,new Matrix4()))}]}
}
test('identical M.2 stock contacts are byte-stable across carrier length and solder mask',async()=>{
 for(const key of ['M','BM']){
  const reference=await moduleCard(30,key,'black',{separate:true})
  assert.deepEqual(reference.contacts.size,[2.23,18.85,.8])
  assert.deepEqual(reference.contacts.datum,[-28.615,11,0])
  for(const length of [42,60,80,110]){
   const item=await moduleCard(length,key,'green',{separate:true})
   assert.equal(item.contacts.bytes.equals(reference.contacts.bytes),true)
   assert.equal(item.board.bytes.equals(reference.board.bytes),false)
  }
 }
})
test('a single pair of contact arrays fits both 2230 and 2280 on the same board-edge datum',async()=>{
 const shared=await moduleCard(30,'M','black',{separate:true})
 for(const L of [30,80]){
  const identity={width:L,height:22}
  const place=async(id,body,x)=>{
   const {scene}=await readGLB(body.bytes)
   const matrix=transformOf(identity,{x,y:11,z:0,side:'front',angle:0})
   const mesh=scene.listChildren()[0].getMesh()
   return {id,primitives:mesh.listPrimitives().map(p=>worldGeometry(p,matrix))}
  }
  const {board}=await moduleCard(L,'M','black',{separate:true})
  const places=[await place('board',board,L/2),await place('fingers',shared.contacts,L-1.385)]
  const plan={base:'board',size:[L,22],gauges:[{...gauge,owner:'fingers'}]}
  const [result]=verifyInterfaces({size:[L,22,.8],places},plan,0)
  assert.equal(result.pins.length,67)
  assert.ok(result.pins.every(p=>p.leading===.27&&p.depth===(p.face>0?2:2.5)))
  assert.ok(result.pins.every(p=>p.visibleLength===(p.face>0?1.73:2.23)))
 }
})
test('edge metrology is derived from reloaded triangles, including negative fixtures',async()=>{
 for(const [L,key,count] of [[30,'M',67],[42,'M',67],[80,'BM',59],[110,'BM',59]]){
  const model=await card(L,key)
  const check=input=>verifyInterfaces(input,{gauges:[{...gauge,type:key==='M'?'m2-m':'m2-bm',contacts:count}],size:[L,22]},0)[0]
  const r=check(model)
  assert.equal(r.pins.length,count)
  assert.equal(r.thickness,.8)
  assert.equal(r.bevel,20)
  assert.ok(r.pins.every(p=>p.width===.35&&p.leading===.27))
  assert.ok(r.pins.every(p=>p.depth===(p.face>0?2:2.5)))
  assert.ok(r.pins.every(p=>p.visibleLength===(p.face>0?1.73:2.23)&&p.length===p.visibleLength))
  assert.equal(r.radius,1.75)
  assert.deepEqual(r.land,[2.75,4])
  assert.equal(r.edge,19.85)
  if(L!==30)continue
  const copper=model.places[0].primitives.find(p=>p.metal>.8)
  const backup=copper.position.slice()
  // Recreate the superseded pad shape independently on each face. It
  // starts at the same toe but adds that setback again at the inner root.
  for(const face of [1,-1]){
   const legacy=structuredClone(model)
   for(const {position:p,metal} of legacy.places[0].primitives){
    if(metal<.8)continue
    for(let i=0;i<p.length;i+=3){
     const d=L/2-p[i]*1000
     if(face*p[i+2]>0&&d>1.8&&d<2.6)p[i]-=.00027
    }
   }
   assert.throws(()=>check(legacy),e=>e.code==='GAUGE'&&/前缘至内端/.test(e.message))
  }
  for(let i=0;i<copper.position.length;i+=3)if(copper.position[i+1]>.009&&copper.position[i+2]>0)copper.position[i+1]-=.00012
  assert.throws(()=>check(model),/偏位|触点|边界/)
  copper.position=backup
  const block=structuredClone(copper)
  for(let i=0;i<block.position.length;i+=3){block.position[i+2]+=.002;block.position[i+1]-=.00024}
  model.places[0].primitives.push(block)
  assert.throws(()=>check(model),e=>e.code==='GAUGE')
  model.places[0].primitives.pop()
  const copy=structuredClone(model)
  for(const {position:p} of copy.places[0].primitives)for(let i=0;i<p.length;i+=3)if(p[i]<-.012&&Math.abs(p[i+1])<.0031)p[i]+=.00037
  assert.throws(()=>check(copy),e=>e.code==='GAUGE')
  copper.metal=.1
  assert.throws(()=>check(model),/触点/)
 }
})
async function fixture(t){
 const {dir,dispose}=temporary('workflow')
 const lib=new Library(dir)
 t.after(()=>{lib.close();dispose()})
 const doc=design({id,category:'ssd',identity:{sku,batch,manufacturer:'TEST',name:'Calibration only'}})
 const sources=[]
 for(const [i,side] of ['front','back','drawing'].entries()){
  const bytes=await sharp({create:{width:1500,height:1100,channels:3,background:{r:60+i*10,g:80,b:16}}}).png().toBuffer()
  const s=await collect(lib,bytes,{label:'test-'+side,filename:side+'.png',role:i===2?'drawing':'photo',owner:'measurement',view:side,batch,origin:'Unit test fixture in transient DB'})
  doc.sources.push(s)
  const points=[[0,0],[30,0],[30,22],[0,22],[14,10],[28,19]].map(([x,y],k)=>({mm:[x,y],px:[(i===1?30-x:x)*40+100,y*40+100],check:k>=4}))
  sources.push({id:side,hash:s.hash,role:side,note:'Automated fixture only',registration:i===2?undefined:{side,points}})
 }
 const basis=gauge.basis,box=[100,100,1200,880],chip=[380,340,200,160]
 const plan={id,sku,variant:batch,format:'PartScope/assembly/2',scope:'calibration fixtures only',size:[30,22],thickness:.8,base:'board',
  frontPhoto:'front',backPhoto:'back',basis,sources,phases:['carrier','packages'],gauges:[gauge],
  families:[
   {id:'board',name:'M.2 calibration only',footprint:'TEST_22x30_M',group:'other',mount:'other',kind:'base',material:'mask',size:[30,22,.8],pitch:.5,pins:67,evidence:[basis]},
   {id:'chip',name:'TEST Q',footprint:'TEST_Q',group:'semiconductor',mount:'smd',kind:'ic',material:'resin',size:[5,4,.94],evidence:[{source:'front',box:chip,detail:'calibration face only'}]},
   {id:'cap',name:'0201',footprint:'C_0201_0603Metric',group:'capacitor',mount:'smd',kind:'passive',material:'ceramic',size:[.6,.3,.3],pins:2,evidence:[basis]}],
  parts:[
   {id:'board',family:'board',side:'front',x:15,y:11,area:'board',phase:0,proof:'front',box},
   {id:'chip',family:'chip',side:'front',x:9.5,y:8,area:'chip',phase:1,proof:'front',box:chip},
   ...[12,14].map((x,k)=>({id:'cap'+k,family:'cap',side:'front',x,y:17,angle:k?'90':'0',area:'board',phase:1,proof:'front',box:[100+x*40-(k?6:12),780-(k?12:6),k?12:24,k?24:12]}))],
  areas:['board','chip'].map(part=>({id:part,part,name:part,subtitle:'reference target',description:'test dimension record'}))}
 const {rev}=lib.commit(doc,0,'temporary')
 const host=toolsFor(lib,{project:id,allowWrite:true,allowFactory:true,allowCheckin:true,allowRemote:false,recipeRev:rev})
 const run=async (cmd,p={})=>{
  const r=await host.invoke('model_'+cmd,p)
  assert.ok(r.ok,cmd+' '+JSON.stringify(r.data).slice(0,650))
  return r.data
 }
 return {lib,plan,rev,host,run}
}
test('project-scoped harness catches evidence, library, transform and stale revision failures',async t=>{
 const {lib,plan,rev,host,run}=await fixture(t)
 const invalid=async (edit,code)=>{
  const q=structuredClone(plan);edit(q)
  const result=await host.invoke('model_assembly_check',{rev,plan:q})
  assert.equal(result.ok,false)
  assert.equal(result.data.code,code)
 }
 await invalid(q=>q.sources[0].hash='1'.repeat(64),'MISSING_SOURCE')
 await invalid(q=>q.variant='another-batch','SAMPLE_CHANGED')
 const limit=policy.maxCenterErrorMM
 for(const shift of [1.2,-limit,limit]){
  const q=structuredClone(plan)
  q.parts[1].x+=shift
  const {report}=await run('assembly_check',{rev,plan:q})
  assert.equal(report.maxError,Math.abs(shift))
 }
 for(const sign of [-1,1])await invalid(q=>q.parts[1].x+=sign*(limit+1e-7),'MOVED_SITE')
 await invalid(q=>{q.parts[1].x+=limit*.8;q.parts[1].y+=limit*.8},'MOVED_SITE')
 await invalid(q=>delete q.sources[1].registration,'INPUT')
 await invalid(q=>q.sources[1].registration.points=q.sources[0].registration.points,'ALIGNMENT')
 await invalid(q=>q.gauges=[],'INPUT')
 const check=await run('assembly_check',{rev,plan})
 assert.equal(check.inventory.missing,2)
 const s=await run('assembly_submit',{rev,plan})
 assert.equal(s.inventory.suggested[0].key,'kicad.c-0201@1.0.0')
 const reason='isolated harness regression fixture'
 const reuse=await host.invoke('model_assembly_generate',{family:'cap',design:'ceramic',reason,rev:s.rev})
 assert.equal(reuse.data.code,'REUSE')
 for(const [family,design] of [['board','m2-m'],['chip','fbga']]){
  const d=await run('assembly_generate',{family,design,reason,rev:s.rev,...(family==='chip'?{print:{evidence:0}}:{})})
  assert.equal((await host.invoke('model_add',{ticket:d.ticket,expected:d.sha256,review:reason})).ok,false)
  const q=await run('preview',{key:d.ticket,view:'sheet'})
  const key=await run('add',{ticket:d.ticket,expected:q.sha256,review:reason})
  assert.equal(key.sha256,d.sha256)
 }
 const ready=await run('assembly_rescan',{rev:s.rev})
 const bindings=ready.inventory.suggested
 assert.equal(bindings.length,3)
 assert.equal((await host.invoke('model_assembly_lock',{rev:ready.rev,bindings:bindings.slice(1)})).ok,false)
 const fixed=await run('assembly_lock',{rev:ready.rev,bindings})
 assert.equal(fixed.freeze.instances,4)
 const dry=await run('assembly_preview',{rev:fixed.rev})
 assert.equal(dry.contacts,67);assert.equal(dry.checkedIn,false)
 assert.equal(lib.read(id).doc.model,null)
 assert.equal(liveSnapshot(lib,id).steps.length,2)
 const result=await run('assembly_checkin',{rev:fixed.rev})
 assert.equal(result.hash,dry.hash)
 assert.equal(result.unique,3)
 const {doc}=lib.read(id)
 assert.deepEqual(distributionIssues(lib,doc),[])
 const ctx=verifyLock(lib,doc)
 const {data,signatures}=await assemble(lib,doc,ctx.plan)
 const {doc:scene,scene:tree}=await readGLB(data)
 tree.listChildren()[0].setScale([1,1,.9])
 await assert.rejects(readAssembly(lib,doc,await io().writeBinary(scene),signatures))
 doc.bom.parts[1].x+=.03
 assert.ok(distributionIssues(lib,doc).length>0)
 assert.throws(()=>verifyLock(lib,doc))
})
