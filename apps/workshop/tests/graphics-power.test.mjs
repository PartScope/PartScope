import test from 'node:test'
import assert from 'node:assert/strict'
import {Matrix4} from 'three'
import {readGLB,io,normalizeGLB} from '../engine/stock/shape.mjs'
import {inspectModel} from '../engine/glb.mjs'
import {verifyInterfaces} from '../engine/production/gauges.mjs'
import {worldGeometry} from '../engine/production/assembly.mjs'
import {graphicsSolid,standards,headerPlacement,powerFootprint,validatePower12v2x6} from '../engine/production/graphics/index.mjs'

const fixtures={}
for(const card of ['astral-5080','waterforce-5090']){
 const measure=headerPlacement(card)
 const {id,version,center}=measure
 const profile=standards.find(p=>p.id===id)
 const stock=await profile.make()
 fixtures[version]=stock
 test(id+' · reloaded GLB, registration and projected drill fit',async()=>{
  assert.equal(profile.footprint,powerFootprint(version))
  assert.equal(profile.mount,'tht')
  assert.deepEqual(stock.size,[18.85,15.79,14.43])
  assert.deepEqual(stock.datum,[0,-2.105,-4.035])
  assert.equal((await inspectModel(stock.bytes)).normalMissing,0)
  const glb=await normalizeGLB(stock.bytes)
  const r=await profile.validate(glb.bytes)
  assert.equal(r.profile,version)
  assert.equal(r.contacts,16)
  assert.ok(r.rays>490)
  assert.equal(r.keys.filter(k=>k.cut==='square')[0].pin,9)
  assert.deepEqual(r.keys.filter(k=>k.cut==='upper-right').map(k=>k.pin),[2,8])
  assert.ok(r.pins.filter(p=>p.width===.64).every(p=>p.engagement===4.45&&p.tip===2.15))
  assert.ok(r.pins.filter(p=>p.width===.30).every(p=>p.engagement===2.75&&p.tip===1.70))
  assert.equal(measure.tabs.length,2)
  for(const lead of [...measure.signals,...measure.power]){
   const measured=r.pins.find(p=>p.pin===lead.pin)
   assert.ok(Math.abs(measure.datum[0]+measured.x-lead.x)<.0001)
   assert.ok(Math.abs(measure.datum[1]+measured.tail-lead.y)<.0001)
   assert.ok(measured.width*Math.sqrt(2)<lead.bore)
  }
  const p={design:'power-12v2x6',graphics:{card,orientation:'inverted'}}
  const f={scope:'common',...profile}
  assert.ok((await graphicsSolid({f,p})).bytes.equals(stock.bytes))
  await assert.rejects(graphicsSolid({f,p:{...p,graphics:{card,version:version==='covered'?'open':'covered',orientation:'inverted'}}}),/不符/)
  const opposite=standards.find(other=>other.id!==id)
  await assert.rejects(opposite.validate(stock.bytes),/版型/)
 })
 test(id+' · offset assembly seat uses the same geometry gauge',async()=>{
  const {scene}=await readGLB(stock.bytes)
  const [x,y,z]=center
  const offset=1.4
  const mat=new Matrix4().makeTranslation((x-172)*.001,(75-y)*.001,(z-offset)*.001)
  const body={id:'header',primitives:scene.listChildren()[0].getMesh().listPrimitives().map(p=>worldGeometry(p,mat))}
  const model={size:[344,150,20],places:[body]}
  const part={x,y,z,id:'header',angle:'0',side:'front'}
  const plan={parts:[part],size:model.size,gauges:[{type:id,id:'g',owner:part.id,pitch:3,contacts:16}]}
  const r=verifyInterfaces(model,plan,offset)[0]
  assert.equal(r.profile,version)
  const shifted={...plan,parts:[{...part,x:x+.09}]}
  assert.throws(()=>verifyInterfaces(model,shifted,offset),/12V-2x6/)
 })
}
async function change(name,edit){
 const {doc,scene}=await readGLB(fixtures.open.bytes)
 const mesh=scene.listChildren()[0].getMesh()
 const prim=mesh.listPrimitives().find(p=>p.getMaterial().getName()===name)
 await edit(prim,mesh)
 return Buffer.from(await io().writeBinary(doc))
}
test('A legacy-length auxiliary contact, missing tab or exposed terminal fails inspection',async()=>{
 const protruding=await change('pin',p=>{
  const v=p.getAttribute('POSITION').getArray()
  for(let i=0;i<v.length;i+=3)if(v[i+2]>.004)v[i+1]+=.00074
 })
 await assert.rejects(validatePower12v2x6(protruding,'open'),/针尖/)
 const hollow=await change('steel',(p,m)=>m.removePrimitive(p))
 await assert.rejects(validatePower12v2x6(hollow,'open'),/固持脚/)
 const wrong=await change('pin',p=>p.getMaterial().setMetallicFactor(.12))
 await assert.rejects(validatePower12v2x6(wrong,'open'),/端子缺失/)
})
