import test from 'node:test'
import assert from 'node:assert/strict'
import {Matrix4} from 'three'
import {readGLB,io,normalizeGLB} from '../engine/stock/shape.mjs'
import {inspectModel} from '../engine/glb.mjs'
import {verifyInterfaces} from '../engine/production/gauges.mjs'
import {worldGeometry} from '../engine/production/assembly.mjs'
import {graphicsSolid,graphicsDesigns,graphicsGauges,standards} from '../engine/production/graphics/index.mjs'
import {packageStandards} from '../engine/production/graphics/package-standards.mjs'

const items=new Map()
for(const standard of packageStandards){
 const {id,footprint,pins,pitch,make,size,validate}=standard
 const stock=await make(),choke=id==='choke-window-951-734'
 items.set(id,{...stock,validate})
 test(id+' · public library and normalized fixture roundtrip',async()=>{
  assert.ok(standards.includes(standard)&&graphicsDesigns.includes(id)&&graphicsGauges.includes(id))
  const f={scope:'common',footprint,pins,pitch},p={design:id}
  const generated=await graphicsSolid({p,f})
  assert.ok(generated.bytes.equals(stock.bytes))
  assert.deepEqual(generated.size,size)
  for(const fault of [{scope:'product'},{pins:(pins??0)+1},{pitch:.01},{footprint:footprint+'-rev'}]){
   await assert.rejects(graphicsSolid({p,f:{...f,...fault}}),/公共封装/)
  }
  const info=await inspectModel(stock.bytes)
  assert.equal(info.normalMissing,0)
  assert.equal(info.noPBR,0)
  const normalized=await normalizeGLB(stock.bytes)
  const result=await validate(normalized.bytes)
  assert.deepEqual([result.type,result.contacts,result.pitch,result.thickness],[id,pins,pitch,size[2]])
  assert.equal(result.checks,pins??(choke?22:32))
  assert.equal(result.rays,choke?58:({48:538,3:35,12:126,null:99})[pins])
  assert.equal(!!result.mechanical,!!standard.mechanical)
 })
 test(id+' · physical inspection also holds after a clockwise assembly rotation',async()=>{
  const {scene}=await readGLB(stock.bytes)
  const [x,y,z]=[55.45,27.94,2.33],offset=.75,part={x,y,z,side:'front',angle:'90',id:'fitted'}
  const mat=new Matrix4().makeRotationZ(-Math.PI/2)
  mat.setPosition((x-70)*.001,(38-y)*.001,(z-offset)*.001)
  const primitives=scene.listChildren()[0].getMesh().listPrimitives().map(p=>worldGeometry(p,mat))
  const model={size:[140,76,20],places:[{id:part.id,primitives}]}
  const plan={size:model.size,parts:[part],gauges:[{type:id,id:'fixture',owner:part.id,contacts:pins,pitch}]}
  const r=verifyInterfaces(model,plan,offset)[0]
  assert.equal(r.checks,pins??(choke?22:32))
  for(const fault of [{x:x+.45},{side:'back'},{angle:'0'}]){
   assert.throws(()=>verifyInterfaces(model,{...plan,parts:[{...part,...fault}]},offset),new RegExp(id))
  }
 })
}
async function damage(id,name,transform,match){
 const {bytes,validate}=items.get(id)
 const {doc,scene}=await readGLB(bytes)
 const mesh=scene.listChildren()[0].getMesh()
 const prim=mesh.listPrimitives().find(q=>q.getMaterial().getName()===name)
 assert.ok(prim,name)
 const v=prim.getAttribute('POSITION').getArray()
 let changed=0
 for(let i=0;i<v.length;i+=3){
  const delta=transform(v[i]*1000,v[i+1]*1000,v[i+2]*1000)
  if(!delta)continue
  for(let j=0;j<3;j++)v[i+j]+=delta[j]*.001
  changed++
 }
 assert.ok(changed>0)
 await assert.rejects(validate(Buffer.from(await io().writeBinary(doc))),match)
}
test('A shifted gull-wing foot and displaced rolled lip are not hidden by correct metadata',async()=>{
 await damage('lqfp48-7x7-p050','tin terminal',(x,y)=>x>3.52&&Math.abs(y-.25)<.118&&[0,.15,0],/焊趾|趾宽|节距/)
 await damage('can-smd-d63-h71','aluminium',(x,y,z)=>Math.abs(z+2.05)<.061&&[x*.074,y*.074,0],/滚槽|外径/)
})
test('A bent tab detached from its upper shoulder fails the socket-free mechanical gauge',async()=>{
 const p=packageStandards.find(s=>s.id==='choke-window-951-734')
 assert.deepEqual(p.fit.bodyCenter,[-.325,0])
 const f={...p,scope:'common'}
 assert.ok((await graphicsSolid({f,p:{design:'gpu-choke'}})).bytes.equals(items.get(p.id).bytes))
 await damage(p.id,'copper',(x,y,z)=>x>4.47&&z>.18&&[0,0,-.174],/弯折上肩/)
})
test('Broken guidance contacts fail inspection even if the outside walls still fit',async()=>{
 for(const id of ['header-3p-p20-window','header-2x6-p20-keyed']){
  await damage(id,'pin',(x,y,z)=>x>.5&&z>1.8&&[.524,0,0],/针尖/)
 }
})
