import test from 'node:test'
import assert from 'node:assert/strict'
import {readGLB,io,normalizeGLB} from '../engine/stock/shape.mjs'
import {standards,fanKits,fansSolid} from '../engine/production/fans/index.mjs'
import {plugins,gauges} from '../engine/production/extensions.mjs'
import {sha} from '../engine/util.mjs'

const stock=(key,role)=>standards.find(e=>e.id==='fan-'+key+'-'+role)
const noctua=role=>stock('nf-a12x25',role)
const arctic=role=>stock('p12-max',role)
async function changed(e,callback){
 const b=await e.make(),{scene,doc}=await readGLB(b.bytes)
 callback(scene.listChildren()[0].getMesh().listPrimitives())
 return Buffer.from(await io().writeBinary(doc))
}

test('fan module is registered. Rotor is isolated and versions share only observed exteriors',()=>{
 assert.equal(plugins.fans.standards,standards)
 assert.equal(typeof gauges.get('fan-mechanical'),'function')
 for(const id of ['fan','p12-max','p12-max-dbb']){
  const k=fanKits[id]
  assert.equal(k.parts.filter(p=>p.spin).length,1)
  assert.equal(k.parts.find(p=>p.spin).role,'impeller')
  assert.deepEqual(k.pivot,[0,0,0])
  assert.equal(k.parts.length,5)
  assert.equal(k.pitch,105)
 }
 assert.deepEqual(fanKits['p12-max'].parts,fanKits['p12-max-dbb'].parts)
 assert.notEqual(fanKits['p12-max'].bearing,fanKits['p12-max-dbb'].bearing)
 assert.notDeepEqual(fanKits.fan.parts,fanKits['p12-max'].parts)
})
test('both product families meet mechanical tests before and after stock normalization',async()=>{
 const results={}
 for(const e of standards.filter(e=>['arctic','noctua'].includes(e.shape))){
  const b=await e.make()
  const x=await e.validate(b.bytes)
  const stored=await normalizeGLB(b.bytes)
  const y=await e.validate(stored.bytes)
  assert.deepEqual(y.checks,x.checks)
  assert.equal(y.mechanical,true)
  assert.equal(y.contacts,null)
  assert.equal(y.pitch,null)
  assert.equal(e.group,'fan')
  assert.equal(e.mount,'other')
  assert.equal(e.pins,null)
  assert.ok(y.rays>=32)
  for(let i=0;i<3;i++)assert.ok(Math.abs(e.size[i]-b.size[i])<.01)
  const copy=await fansSolid({f:e,p:{design:'fan-'+e.role,fans:{product:e.shape==='arctic'?'p12-max':'fan',part:e.role}}})
  assert.equal(sha(copy.bytes),sha(b.bytes),'deterministic stock asset')
  results[e.id]=y.checks
 }
 assert.equal(results['fan-nf-a12x25-impeller'].tipClearance,.5)
 assert.equal(results['fan-p12-max-impeller'].tipClearance,1.07)
 assert.equal(results['fan-p12-max-impeller'].closedHoop,true)
 assert.equal(results['fan-nf-a12x25-impeller'].closedHoop,false)
 assert.deepEqual(results['fan-nf-a12x25-frame'].radialMm[0],55.55)
})
test('reject a fan-frame request with the wrong SKU envelope or pin metadata',async()=>{
 const p={design:'fan-frame',fans:{product:'fan',part:'frame'}}
 await assert.rejects(fansSolid({f:arctic('frame'),p}),/封装/)
 await assert.rejects(fansSolid({f:{...noctua('frame'),pins:4,pitch:2.54},p}),/封装/)
})
test('a bore blocked by a flange is not a through hole even when overall bounds match',async()=>{
 const entry=noctua('frame')
 const bytes=await changed(entry,([p])=>{
  const v=p.getAttribute('POSITION').getArray()
  for(let i=0;i<v.length;i+=3)if(Math.hypot(v[i]-.0525,v[i+1]-.0525)<.003&&v[i+2]>.008){
   v[i]=.0525+(v[i]-.0525)*.45
   v[i+1]=.0525+(v[i+1]-.0525)*.45
  }
 })
 await assert.rejects(entry.validate(bytes),/孔径|孔位/)
})
test('reject a mirrored rotor even with the right count and diameter',async()=>{
 const entry=arctic('impeller')
 const bytes=await changed(entry,primitives=>{
  const v=primitives[0].getAttribute('POSITION').getArray()
  for(let i=1;i<v.length;i+=3)v[i]=-v[i]
 })
 await assert.rejects(entry.validate(bytes),/叶片轮廓/)
})
test('a flat blade image cannot pass the axial section test',async()=>{
 const entry=noctua('impeller')
 const bytes=await changed(entry,primitives=>{
  for(const primitive of primitives){
   const v=primitive.getAttribute('POSITION').getArray()
   for(let i=0;i<v.length;i+=3)if(Math.hypot(v[i],v[i+1])>.026)v[i+2]*=.08
  }
 })
 await assert.rejects(entry.validate(bytes),/叶片缺少/)
})
test('missing substrate or reversed UVs cannot be sent to the printer',async()=>{
 const entry=noctua('hub')
 await assert.rejects(entry.validate(await changed(entry,([p])=>p.getMaterial().setBaseColorTexture(null))),/UV/)
 const bytes=await changed(entry,([p])=>{
  const uv=p.getAttribute('TEXCOORD_0').getArray()
  for(let i=0;i<uv.length;i+=2)uv[i]=1-uv[i]
 })
 await assert.rejects(entry.validate(bytes),/水平方向/)
})
