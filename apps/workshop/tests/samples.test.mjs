import {test} from 'node:test'
import assert from 'node:assert/strict'
import {temporary} from './support.mjs'
import {Library} from '../engine/library.mjs'
import {validFit,bindFit} from '../engine/fit-record.mjs'
import {placementChecks} from '../engine/assembly.mjs'
import {obstructs,verifyMate} from '../engine/samples/passages.mjs'
import {listSamples,sampleRecipe,renderRecipe,materials} from '../engine/samples/api.mjs'
import {products,lookup} from '../engine/samples/source.mjs'
import {prepare} from '../engine/samples/write.mjs'
import {inspectAssembly} from '../engine/samples/build.mjs'
import {buildSample,checkSample,initialize} from '../engine/samples/build.mjs'
import {liveSnapshot} from '../engine/live.mjs'
import {toolsFor} from '../engine/stock/tools.mjs'
import {sha} from '../engine/util.mjs'
function memory(t){
 const {dir,dispose}=temporary('recipes')
 const lib=new Library(dir)
 t.after(()=>{lib.close();dispose()})
 return lib
}
test('sample identity and evidence survive filtering and pagination',()=>{
 const page=q=>listSamples({q,limit:100})
 assert.equal(page('').total,products.length)
 const all=page('').items
 for(const r of all){
  assert.ok(r.sources>0,r.id)
  const recipe=sampleRecipe(r.id)
  assert.equal(recipe.features.length,r.parts)
  assert.ok(recipe.sources.every(v=>v.url.startsWith('https://')))
 }
 assert.equal(all.length,new Set(all.map(p=>p.id)).size)
 assert.ok(page('B47R').items.some(v=>v.id==='firecuda-530'))
 assert.equal(page('Samsung S4LV008').items[0].id,'ssd')
 assert.ok(page('K4RAH086VB').items.length>=2)
 assert.deepEqual(page('MX500').items.map(x=>x.controllerMark).length>=2,true)
 assert.notEqual(sampleRecipe('mx500-010').controller,sampleRecipe('mx500-033').controller)
 assert.ok(sampleRecipe('h10').extra.controller)
 assert.equal(sampleRecipe('lc9').packages,null)
 assert.equal(sampleRecipe('lc9').mediumMark,'')
 assert.equal(listSamples({category:'fan',page:2,limit:3}).items.length,3)
 assert.throws(()=>sampleRecipe('../arbitrary'))
})
test('keepout catches a thin chord, enclosed centre, displaced axis and oversize ferrule',()=>{
 const piece=(x,y,a,b,c,d)=>({a:0,b:3,left:0,right:3,x:-1,X:1,y:-1,Y:1,z:-1,Z:1,primitive:{
  index:[0,1,2],position:[x,y,0,a,b,0,c,d,0].map(q=>q*.001)}})
 const edge=piece(-1,.491,1,.491,1,.501)
 assert.ok(obstructs(edge,0,0,0,.5,2))
 assert.ok(!obstructs(edge,0,0,0,.49,2))
 assert.ok(!obstructs(edge,0,0,3,.5,1))
 const wall=piece(-1,-1,1,-1,0,1)
 assert.ok(obstructs(wall,0,0,0,.01,2))
 assert.equal(verifyMate(wall,0,0,0,1.4,2),false)
 assert.equal(verifyMate(wall,.03,0,0,1.5,2),false)
 assert.equal(verifyMate(wall,0,0,0,1.5,2.2),false)
 assert.ok(verifyMate(wall,0,0,0,1.45,2)>1.4)
})
test('historical draft can be inspected and never becomes evidence or a production revision',async t=>{
 const lib=memory(t),id='ssd',frames=[]
 await assert.rejects(buildSample(lib,id,{commit:true,rev:0}),e=>e.code==='ARCHIVE')
 assert.equal(lib.head(id),undefined)
 const created=await buildSample(lib,id,{commit:false,rev:0,notify:f=>{if(f.seq)frames.push(liveSnapshot(lib,id,f.seq))}})
 const {doc,rev}=lib.read(id)
 assert.equal(rev,1)
 assert.equal(created.checkedIn,false)
 assert.equal(doc.sources.length,0)
 assert.equal(doc.model==null,true)
 // Keep exercising the low-level collision certificate on a synthetic
 // in-memory fixture without writing a fabricated proof into the archive.
 const sample=await inspectAssembly(await prepare(lookup(id)))
 doc.bom=sample.bom
 Object.assign(doc.identity,sample.ident)
 doc.model={hash:created.hash,data:lib.putJSON(sample.detail),summary:sample.summary}
 bindFit(doc,sample.fit)
 assert.equal(doc.approval==null,true)
 assert.ok(doc.bom.parts.some(q=>q.marking==='K9DVGY8JRD-DCK0'&&q.level==='inferred'))
 assert.ok(doc.bom.zones.some(z=>z.kind==='bore'))
 assert.equal(doc.bom.exemptions.length,0)
 assert.ok(doc.bom.zones.every(q=>!q.allowed.length))
 assert.equal(validFit(doc).intersections.length,0)
 assert.ok(validFit(doc).passages.every(q=>!q.failed.length))
 const errors=placementChecks(doc).errors
 assert.ok(errors.some(x=>x.code==='unproven'))
 assert.ok(errors.some(x=>x.code==='zone_proof'))
 assert.deepEqual(errors.filter(x=>!['unproven','zone_proof'].includes(x.code)),[])
 assert.equal(frames.length,5)
 assert.ok(frames[0].model.components.length<frames.at(-1).model.components.length)
 assert.equal(frames.at(-1).model.components.length,doc.bom.parts.length)
 assert.equal(frames.at(-1).model.hash,created.hash)
 assert.equal(liveSnapshot(lib,id).saved,null)
 await assert.rejects(buildSample(lib,id,{commit:true,rev}),e=>e.code==='ARCHIVE')
 await assert.rejects(buildSample(lib,id,{commit:true,rev:0}),e=>e.code==='STALE')
 for(const edit of [q=>q.model.hash='0'.repeat(64),q=>q.bom.zones[0].x++,q=>q.bom.parts[0].z++,
    q=>q.bom.zones[0].r++,q=>q.model.clearance.report.separated.push(["unreported","part"])]){
  const other=structuredClone(doc);edit(other);assert.equal(validFit(other),null)
 }
 const p=doc.bom.parts.find(v=>v.role==='controller')
 p.x=doc.bom.zones[0].x;p.y=doc.bom.zones[0].y
 assert.ok(placementChecks(doc).errors.some(v=>v.code==='keepout'))
 lib.commit(doc,rev,'manually positioned IC')
 assert.equal(checkSample(lib,id).writable,false)
 await assert.rejects(buildSample(lib,id,{commit:true,rev:rev+1}))
})
test('agent preview is a real multi-node assembly and writes only a project-scoped draft',async t=>{
 const lib=memory(t),{rev}=initialize(lib,'ssd')
 const has=(h,n)=>h.declarations.some(d=>d.name===n)
 const ro=toolsFor(lib,{allowRemote:false,allowWrite:false,project:'ssd'})
 assert.ok(has(ro,'model_samples')&&has(ro,'model_sample_preview')&&!has(ro,'model_run_recipe'))
 const result=await ro.invoke('model_samples',{q:'K9DVGY8JRD'})
 assert.ok(result.ok&&result.data.items.some(v=>v.id==='ssd'))
 const cover=await ro.invoke('model_sample_preview',{id:'ssd',view:'top'})
 assert.equal(cover.ok,true,cover.data.error)
 const inside=await renderRecipe('ssd','inside-top')
 assert.ok(inside.info.visibleNodes<inside.info.nodes&&inside.info.visibleNodes>5)
 assert.equal(inside.info.sha256,cover.data.sha256)
 assert.notEqual(sha(inside.png),sha(cover.png))
 assert.equal(inside.png.readUInt32BE(),0x89504e47)
 const opts={project:'ssd',allowRecipe:true,recipeRev:rev,allowRemote:false}
 assert.ok(!has(toolsFor(lib,{...opts,allowedOwners:['base']}),'model_run_recipe'))
 const agent=toolsFor(lib,opts)
 for(const input of [{id:'ram',rev},{id:'ssd',rev:rev+1},{id:'ssd',rev,path:'other'}])
  assert.equal((await agent.invoke('model_run_recipe',input)).ok,false)
 const r=await agent.invoke('model_run_recipe',{id:'ssd',rev},'recipe1')
 assert.equal(r.ok,true,r.data.error)
 assert.equal(r.data.checkedIn,false)
 assert.equal(lib.head('ssd').rev,rev)
 assert.equal(liveSnapshot(lib,'ssd').saved,null)
 assert.equal((await agent.invoke('model_run_recipe',{id:'ssd',rev},'recipe1')).data.job,r.data.job)
 assert.equal(liveSnapshot(lib,'ssd').model.hash,cover.data.sha256)
})

test('match only evidence-backed identity fields across controllers, dies, memory and PMIC',async t=>{
 const all=materials()
 assert.ok(all.count>=16)
 for(const q of all.items){
  assert.notEqual(q.left,q.right)
  assert.equal(q.link,'#'+q.left+'/pair/'+q.right)
  assert.deepEqual(materials({id:q.right,other:q.left}).items[0].matches,q.matches)
  assert.ok(q.matches.every(m=>!/[?…]|未核|待核|自研|平台|未知/.test(m.value)))
 }
 const result=(id,other)=>materials({id,other}).items.flatMap(row=>row.matches.map(m=>m.key))
 assert.deepEqual(result('p5800x','p5801x'),['controller','technology'])
 assert.deepEqual(result('mx500-010','mx500-033'),['sku'])
 assert.deepEqual(result('mx500-033','kc600'),['controller','package'])
 assert.deepEqual(result('sam-udimm','z5-s36'),['package'])
 assert.deepEqual(result('z5-s36','z5-neo-48'),['pmic'])
 assert.deepEqual(result('lancer-8400','z5-neo-48'),['dram'])
 assert.deepEqual(result('z5-neo-48','expert-64'),[])
 assert.deepEqual(result('tiplus7100-2t','tiplus7100-1t'),['series'])
 assert.deepEqual(result('9550-pro','6600-ion'),[])
 assert.deepEqual(result('860-m2','860-pro-4t'),['controller'])
 assert.deepEqual(result('p5-plus','firecuda-530'),['technology'])
 assert.equal(sampleRecipe('p5520').packages,null)
 const agent=toolsFor(memory(t),{allowRemote:false,allowWrite:false})
 const response=await agent.invoke('model_material_pairs',{id:'renegade-g5',match:'technology'})
 assert.ok(response.ok);assert.equal(response.data.count,2)
 assert.ok(response.data.items.every(row=>row.left==='renegade-g5'&&row.matches.some(it=>it.value.includes('BiCS8'))))
 assert.equal((await agent.invoke('model_material_pairs',{id:'p5800x',match:'vendor'})).ok,false)
 assert.equal((await agent.invoke('model_material_pairs',{id:'not-a-recipe'})).ok,false)
})

