import test from 'node:test'
import assert from 'node:assert/strict'
import {io,readGLB,normalizeGLB} from '../engine/stock/shape.mjs'
import {standards,fanKits,fansSolid,opticalLayout} from '../engine/production/fans/index.mjs'

const kit=fanKits['sl-inf']
const get=role=>standards.find(e=>e.id==='fan-sl-inf-r120b-'+role)
async function modify(role,fn){
 const e=get(role),asset=await e.make()
 const {scene,doc}=await readGLB(asset.bytes)
 fn(scene.listChildren()[0].getMesh().listPrimitives())
 return Buffer.from(await io().writeBinary(doc))
}
test('wired reverse family keeps optical and mechanical systems separate',()=>{
 assert.equal(kit.sku,'UF-RSLIN120-1B')
 assert.equal(kit.parts.length,8)
 assert.deepEqual(kit.parts.filter(p=>p.spin).map(p=>p.role),['impeller','center-mirror'])
 assert.deepEqual(kit.flow,[0,0,1])
 assert.deepEqual(kit.pivot,[0,0,0])
 assert.equal(opticalLayout.packageCount,40)
 assert.equal(opticalLayout.packageLayout,null)
 assert.deepEqual(opticalLayout.zones.map(z=>[z.id,z.logicalCount]),[['inner',8],['outer',12]])
 assert.deepEqual([kit.width,kit.height,kit.total],[120,122,25])
})
test('stock normalization preserves the reverse rotor phase, eight independent pieces and lens primitive indices',async()=>{
 let rays=0
 const checks={}
 for(const part of kit.parts){
  const role=part.role,e=get(role)
  assert.equal(e.pins,null)
  assert.equal(e.pitch,null)
  const raw=await fansSolid({f:e,p:{design:'fan-'+role,fans:{product:'sl-inf',part:role}}})
  const b=await normalizeGLB(raw.bytes)
  const outcome=await e.validate(b.bytes)
  assert.equal(outcome.mechanical,true)
  assert.equal(outcome.contacts,null)
  assert.equal(outcome.pitch,null)
  assert.deepEqual(outcome.checks,(await e.validate(raw.bytes)).checks)
  rays+=outcome.rays
  checks[role]=outcome.checks
  const {scene}=await readGLB(b.bytes)
  const faces=scene.listChildren()[0].getMesh().listPrimitives()
  for(const {primitive,surface} of opticalLayout.zones.flatMap(x=>x.objects).filter(x=>x.role===role)){
   const m=faces[primitive]?.getMaterial()
   assert.ok(m,role+' / '+surface)
   assert.equal(m.getMetallicFactor()>0,surface==='center-mirror'||surface==='side-mirrors')
  }
 }
 assert.ok(rays>=2064)
 assert.equal(checks.frame.visualGoldLands,6)
 assert.equal(checks.frame.mount.nominalScrewSpacing,105)
 assert.equal(checks.cushion.mount.shape,'slot')
 assert.equal(checks.impeller.airflow,'positive-Z')
 assert.equal(checks.impeller.tipClearance,.66)
 assert.equal(checks.impeller.blades,9)
 assert.equal(checks.brace.curvedBraces,4)
 assert.equal(checks['center-mirror'].opticalLayers,3)
 assert.equal(checks['frame-strips'].lightGuides,4)
 assert.deepEqual(checks['side-mirrors'].facing,['positive-Y','negative-Y'])
})
test('missing contact metallization fails even if the envelope still matches',async()=>{
 const bad=await modify('frame',p=>p[2].getMaterial().setMetallicFactor(0).setBaseColorFactor([.08,.08,.08,1]))
 await assert.rejects(get('frame').validate(bad),/接触条/)
})
test('lens backing cannot be substituted by an opaque plastic disk or mirror painted on the frame',async()=>{
 for(const [role,j] of [['center-mirror',0],['side-mirrors',1]]){
  const bad=await modify(role,p=>p[j].getMaterial().setMetallicFactor(0))
  await assert.rejects(get(role).validate(bad),/反射/)
 }
})
test('reverse impeller cannot be mirrored or interchanged with a forward design',async()=>{
 const bad=await modify('impeller',([p])=>{
  const a=p.getAttribute('POSITION').getArray()
  for(let i=1;i<a.length;i+=3)a[i]=-a[i]
 })
 await assert.rejects(get('impeller').validate(bad),/反叶|转子外半径/)
 await assert.rejects(fansSolid({f:get('impeller'),p:{design:'fan-impeller',fans:{product:'fan',part:'impeller'}}}),/封装/)
})
