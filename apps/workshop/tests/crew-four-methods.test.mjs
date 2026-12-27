import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {methodsFor,formatOf} from '../engine/crew/four/methods.mjs'
import {ledger,workPlan,workbookTools} from '../engine/crew/four/workbook.mjs'
import {expectation} from '../engine/crew/four/requirements.mjs'
import {pinPattern} from '../engine/stock/lga.mjs'
import {author} from '../engine/stock/house.mjs'
import {inspectModel,readHeader} from '../engine/glb.mjs'
import {physicalIndex} from '../engine/crew/four/fitment.mjs'
import {assemble} from '../engine/crew/four/assembly.mjs'
import {printInput,finishInput,artInput} from '../engine/crew/four/optics.mjs'
const doc=(category,variant)=>({id:'sample',identity:{name:'unspecified sample',variant,width:90,height:60,depth:11},category,sources:[],facts:[],bom:{parts:[],zones:[]}})
const chip={id:'u1',name:'DRAM 内存颗粒',kind:'ic',physical:true,material:'resin',x:32,y:16,z:2,w:11,h:8,d:1.5,angle:0,side:'front',proof:'s1',level:'observed'}
const libOf=()=>{const data=new Map();return {cache(k,v){if(v!==undefined)data.set(k,v);return data.get(k)}}}
test('new collect orders get process instructions before annotations, keyed by variant and category',()=>{
 for(const [kind,variant,topics] of [['ssd','2.5 U.2',['interface','lettering','storage']],['ram','DDR5 RGB',['organization','interface','lighting']],['board','RGB 屏幕',['io-panel','socket-bed','fabric','power-banks','appearance']],['gpu','graphics',['interface','cooler']]]){
  const d=doc(kind,variant),rows=methodsFor(d)
  for(const key of topics){
   const row=rows.find(t=>t.key===key)
   assert.ok(row,key)
   assert.deepEqual(Object.keys(row.steps),['collect','layout','build','deliver'])
   assert.ok(Object.values(row.steps).every(x=>x.length>8))
  }
 }
 assert.equal(formatOf(doc('ssd','E1.S 25mm')),'E1.S')
 assert.equal(formatOf(doc('ssd','M.2 SATA')),'M.2')
 assert.match(methodsFor(doc('ssd','U.2')).find(t=>t.key==='interface').steps.build,/15\/7/)
 assert.match(methodsFor(doc('ssd','E3.L')).find(t=>t.key==='interface').steps.build,/1C/)
})
test('a partial marketing diagram does not certify any installed memory packages',()=>{
 const d=doc('ram','DDR5 RGB')
 d.bom.parts=Array.from({length:4},(_,i)=>({...chip,id:'u'+i,name:'DRAM 封装示意',level:'inferred'}))
 const t=workPlan(d).find(t=>t.key==='organization')
 assert.equal(t.measured,0)
 assert.ok(t.issues.some(i=>i.code==='concept'&&i.count===4))
 assert.equal(d.bom.parts.filter(expectation(d).rows.find(r=>r.key==='dram').test).length,0)
})
test('a body alone does not finish the lines and the material passes',()=>{
 const d=doc('ram','DDR5')
 d.bom.parts=[chip]
 const index=new Map([[chip.id,{meshes:5,source:'defined'}]])
 const plan=workPlan(d,{index})
 assert.deepEqual(plan.find(t=>t.key==='lettering').issues.map(i=>i.code),['read','print'])
 assert.ok(plan.find(t=>t.key==='surfaces').issues.some(i=>i.code==='plain'))
})
test('evidence is handed over only from an opened original with an explicit action',()=>{
 const d=doc('ram','DDR5'),lib=libOf(),run={}
 d.bom.parts=[chip]
 d.sources=[{id:'s1',format:'image',width:800,height:500}]
 const ctx={lib,id:d.id,role:'collect',tool:(n,tip,schema,fn)=>run[n]=p=>fn(schema.parse(p)),read:()=>({doc:d,rev:3}),valid(){},sawPhotos:new Set(),startImages:new Set()}
 workbookTools(ctx)
 const p={items:[{key:'lettering',state:'observed',sources:['s1'],owners:['u1'],crop:[0,0,200,100],reading:'MPS',observation:'可辨厂牌三字',next:'按已核文字重绘',handoff:'build'}]}
 assert.equal(run.crew_record(p).saved[0].state,'partial')
 assert.equal(ctx.handoffs,undefined)
 ctx.sawPhotos.add('s1')
 assert.equal(run.crew_record(p).saved[0].state,'observed')
 assert.equal(ctx.handoffs.get('lettering').role,'build')
 assert.equal(ledger(lib,d.id).items.lettering.collect[0].reading,'MPS')
 ctx.role='build'
 assert.deepEqual(run.crew_work({key:'lettering',detail:true}).items[0].history.collect[0].crop,[0,0,200,100])
 assert.equal(run.crew_record({items:[{...p.items[0],crop:[2,499,200,2]}]}).rejected.length,1)
})
test('stock LGA4710-2 has 4710 separately indexed contact springs, windows and opposing banks',async()=>{
 const {pins,windows}=pinPattern('LGA4710-2')
 assert.equal(pins.filter(p=>p.x<0).length,2391)
 assert.equal(pins.filter(p=>p.x>0).length,2319)
 assert.equal(new Set(pins.map(p=>[p.x,p.y].join())).size,4710)
 for(const [x,y,w,h] of windows)assert.ok(pins.every(p=>Math.abs(p.x-x)>=w/2||Math.abs(p.y-y)>=h/2))
 const {bytes}=await author({kind:'lga',format:'LGA4710-2'})
 const index=physicalIndex(await inspectModel(bytes),bytes)
 assert.equal([...index.values()][0].springSites,4710)
})
test('GLB contains the printed texture, surface maps, optical layers and light masks, not just recipe flags',async()=>{
 const d=doc('ram','DDR5'),lib=libOf()
 d.bom.parts=[chip]
 d.sources=[{id:'s1',format:'image',width:64,height:64,hash:'source'}]
 const img=await sharp({create:{width:64,height:64,channels:4,background:'#fff8'}}).png().toBuffer()
 lib.get=()=>img
 const base={owner:'u1',source:'s1',reason:'样本封装的图文分层',crop:[0,0,64,64],span:768}
 const a=[{...finishInput.parse({owner:'u1',source:'s1',reason:base.reason,preset:'epoxy',coat:.2}),kind:'finish'},
  {...printInput.parse({...base,lines:[{text:'SAMPLE',rect:[14,12,70,28]}]}),kind:'print'},
  {...artInput.parse({...base,slot:'indicator',size:[2,1],at:[1,2,.78],mode:'alpha',purpose:'light-mask',tint:'#ffaa66',emission:1.4}),kind:'artwork'}]
 const {bytes,warnings}=await assemble(lib,d,{appearance:a,groups:[{owner:'u1',segments:[{type:'box',size:[11,8,1.5],bevel:.085}]}]})
 assert.equal(warnings.length,0,JSON.stringify(warnings))
 const stats=physicalIndex(await inspectModel(bytes),bytes).get('u1')
 assert.equal(stats.print,1)
 assert.equal(stats.art,1)
 assert.equal(stats.coated,1)
 assert.equal(stats.emissive,1)
 assert.equal(stats.meshes,1)
 assert.ok(readHeader(bytes).desc.extensionsUsed.includes('KHR_materials_clearcoat'))
})
