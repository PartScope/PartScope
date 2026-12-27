import test from 'node:test'
import assert from 'node:assert/strict'
import {io,readGLB,normalizeGLB} from '../engine/stock/shape.mjs'
import {fanKits,standards,fansSolid} from '../engine/production/fans/index.mjs'

const kit=fanKits['sw4-pro']
const get=role=>standards.find(e=>e.id==='fan-sw4-pro-bl099-'+role)
async function tamper(role,mutate){
 const b=await get(role).make(),{doc,scene}=await readGLB(b.bytes)
 mutate(scene.listChildren()[0].getMesh().listPrimitives())
 return Buffer.from(await io().writeBinary(doc))
}
test('BL099 is the original 140 mm black radiator configuration',()=>{
 assert.equal(kit.sku,'BL099')
 assert.deepEqual([kit.width,kit.height,kit.total,kit.pitch],[140,140,25,124.5])
 assert.deepEqual(kit.parts.filter(p=>p.spin).map(p=>p.role),['impeller'])
 assert.equal(kit.selector.mode,'UHS')
 assert.deepEqual(kit.selector.stations.map(p=>p.maxRpm),[1100,1900,2400])
 assert.deepEqual(kit.selector.stations.map(p=>get('speed-switch').at[0]+p.moveMm[0]),[2,0,-2])
 for(const item of kit.selector.stations){
  const x=get('speed-switch').at[0]+item.moveMm[0]
  assert.ok(Math.abs(x)+get('speed-switch').size[0]/2<22.44/2)
 }
})
test('six normalized BL099 stock models retain actual ripple relief, switch recess and sleeve bores',async()=>{
 let rays=0
 const tests={}
 for(const p of kit.parts){
  const e=get(p.role)
  const b=await fansSolid({f:e,p:{design:'fan-'+p.role,fans:{product:'sw4-pro',part:p.role}}})
  const stored=await normalizeGLB(b.bytes)
  const result=await e.validate(stored.bytes)
  assert.deepEqual(result.checks,(await e.validate(b.bytes)).checks)
  assert.equal(result.contacts,null)
  assert.equal(result.mechanical,true)
  assert.equal(e.pins,null)
  rays+=result.rays
  tests[e.role]=result.checks
 }
 assert.ok(rays>=1989)
 assert.equal(tests.cushion.screwPitch,124.5)
 assert.equal(tests.cushion.bore,4.6)
 assert.ok(tests.impeller.rippleCycles>=6)
 assert.equal(tests.impeller.tipClearance,.95)
 assert.ok(tests.brace.radialMm[1]<tests.frame.duct)
 assert.equal(tests.hub.truncated,true)
 assert.equal(tests['speed-switch'].mode,'UHS')
})
test('flat rear sticker cannot hide the actual slider',async()=>{
 const b=await tamper('hub',([p])=>{
  const v=p.getAttribute('POSITION').getArray()
  for(let i=1;i<v.length;i+=3)if(v[i]>.01754)v[i]+=.002
 })
 await assert.rejects(get('hub').validate(b),/包围盒|铭牌/)
})
test('rotor print cannot be replaced with a mirrored or missing substrate',async()=>{
 const b=await tamper('impeller',primitives=>{
  const p=primitives.find(v=>v.getMaterial().getBaseColorTexture())
  const uv=p.getAttribute('TEXCOORD_0').getArray()
  for(let i=0;i<uv.length;i+=2)uv[i]=1-uv[i]
 })
 await assert.rejects(get('impeller').validate(b),/铭牌水平方向/)
})
test('a filled mounting bore is detected through both flange faces',async()=>{
 const b=await tamper('cushion',primitives=>{
  for(const p of primitives){
   const v=p.getAttribute('POSITION').getArray()
   for(let i=0;i<v.length;i+=3)if(Math.hypot(v[i]-.06225,v[i+1]-.06225)<.003){
    v[i]=.06225+.75*(v[i]-.06225)
    v[i+1]=.06225+.75*(v[i+1]-.06225)
   }
  }
 })
 await assert.rejects(get('cushion').validate(b),/孔径|衬套/)
})
