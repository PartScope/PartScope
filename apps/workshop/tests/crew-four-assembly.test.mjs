import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Matrix4,Ray,Vector3} from 'three'
import {assemble} from '../engine/crew/four/assembly.mjs'
import {boreSamples} from '../engine/crew/four/bores.mjs'
import {inspectModel,readHeader} from '../engine/glb.mjs'
import {readGLB} from '../engine/stock/shape.mjs'

// Entirely in memory. No published model, library, service or queue.
const part=(id,a={})=>({id,name:id,kind:'base',material:'mask',side:'front',x:15,y:9,z:0,
 w:30,h:18,d:2,angle:0,level:'observed',physical:true,...a})
const order=(parts,zones=[])=>({id:'preview-fixture',identity:{width:30,height:18,depth:10},bom:{parts,zones}})
const record=(owner,segments,also)=>({owner,note:'mock',segments,also})
const bolt=(x,y,r,d=4,z=0)=>({id:'h'+r,kind:'bore',x,y,r,d,z,allowed:['board']})
async function surface(bytes){
 const {scene}=await readGLB(bytes),triangles=[]
 const a=new Vector3(),v=new Vector3(),ray=new Ray(a,new Vector3(0,0,-1))
 scene.traverse(node=>{
  const world=new Matrix4().fromArray(node.getWorldMatrix())
  for(const prim of node.getMesh()?.listPrimitives()||[]){
   const points=prim.getAttribute('POSITION').getArray(),idx=prim.getIndices()?.getArray()
   const p=i=>new Vector3().fromArray(points,3*(idx?idx[i]:i)).applyMatrix4(world).multiplyScalar(1000)
   for(let i=0;i<(idx?.length||points.length/3);i+=3)triangles.push([p(i),p(i+1),p(i+2)])
  }
 })
 return (x,y)=>{
  a.set(x-15,9-y,20)
  let top=-Infinity
  for(const t of triangles)if(ray.intersectTriangle(...t,false,v))top=Math.max(top,v.z)
  return top
 }
}
async function library(){
 const stockDoc=order([part('key',{w:6,h:4,d:2})])
 const stock=await assemble({},stockDoc,{groups:[record('key',[{type:'box',size:[2,2,1],at:[2,1,.5]}])]})
 const r={key:'local.standard-test-hole@1.0.0',model:'fixture-model',group:'connector',size:[6,4,2],footprint:'test-hole',license:'author'}
 const records=[r],loads=[]
 const lib={get:key=>{loads.push(key);assert.equal(key,r.model);return stock.bytes},
  db:{prepare(){return {get:k=>({record:JSON.stringify(records.find(q=>q.key===k))}),all:()=>records.map(q=>({record:JSON.stringify(q)}))}}}}
 return {lib,r,records,loads}
}
test('requires physical BOM, honours cancellation and never reads earlier workflow output',async()=>{
 await assert.rejects(assemble({},order([])),{code:'NO_BOM'})
 await assert.rejects(assemble({},order([part('note',{physical:false})])),{code:'NO_BOM'})
 const doc=order([part('a')])
 await assert.rejects(assemble({},doc,{signal:AbortSignal.abort()}),{name:'AbortError'})
 let calls=0
 const lib={get(){calls++},db:{prepare:()=>({get:()=>({rev:2})})}}
 doc.model={workflow:4,hash:'older'}
 assert.equal((await assemble(lib,doc)).estimated,1)
 delete doc.model.workflow
 doc.renewalBase={rev:2}
 assert.equal((await assemble(lib,doc)).estimated,1)
 assert.equal(calls,0)
})
test('real open through bore, partial-depth counterbore, calibrated edge notch, back face and rounded perimeter',async()=>{
 const board=part('board',{side:'back',angle:180})
 const doc=order([board,part('guide',{physical:false})],[bolt(8,6,1),bolt(8,6,2,.6,.7),
  {id:'key-gap',name:'key slot',kind:'keepout',allowed:['board'],x:14,y:16.5,w:2,h:3,d:4,z:0}])
 const snapshot=structuredClone(doc),r=await assemble({},doc),at=await surface(r.bytes)
 assert.equal(r.estimated,1)
 assert.equal(r.parts[0].level,'inferred')
 assert.equal(r.warnings[0].part,'board')
 assert.equal(r.warnings.length,1)
 assert.equal(at(8,6),-Infinity)
 assert.ok(Math.abs(at(9.5,6)-.4)<.001)
 assert.ok(Math.abs(at(10.5,6)-1)<.001)
 assert.equal(at(14,17),-Infinity)
 assert.equal(at(.01,.01),-Infinity)
 assert.ok(at(11,11)>0)
 assert.equal((await inspectModel(r.bytes)).triangles,r.triangles)
 assert.deepEqual(doc,snapshot)
})
test('an optional depth sample locates a thin overhanging film, distinguishes the owner and leaves the GLB usable',async()=>{
 const doc=order([part('board'),part('film',{x:15.85,y:9,w:.55,h:3,z:1.08,d:.055})],[bolt(15,9,1.2)])
 const r=await assemble({},doc,{groups:[record('film',[{type:'box',size:[.55,3,.055],at:[0,0,0]}])]})
 const {samplesPerBore,items}=await boreSamples(doc,r.bytes)
 assert.equal(items[0].id,'h1.2')
 assert.equal(items[0].count,1)
 const [hit]=items[0].hits
 assert.equal(hit.owner,'film')
 assert(hit.sampleCount>0&&hit.sampleCount<samplesPerBore)
 assert(hit.pointMM[0]>15.5&&hit.pointMM[2]>1.04)
 assert.equal((await boreSamples(doc,r.bytes,{owners:['board']})).items[0].count,0)
 assert.equal((await inspectModel(r.bytes)).triangles,r.triangles)
})
test('preserves fine grouped segments, local rotations, repeats and shared PBR despite obsolete draft stamps',async()=>{
 const d=order([part('one',{x:6,w:10}),part('two',{x:24,w:10})])
 const g=record('one',[{type:'box',size:[2,2,1],at:[-3,0,0],rotate:[0,0,45],
  repeat:{count:3,step:[3,0,0]},finish:{texture:'milled',roughness:.22,metalness:.8}}],['two'])
 g.pose='historical pose'
 const r=await assemble({},d,{groups:[g]})
 assert.deepEqual([r.defined,r.library,r.estimated],[2,0,0])
 const meta=await inspectModel(r.bytes),{desc}=readHeader(r.bytes)
 assert.equal(r.triangles,72)
 assert.equal(meta.triangles,r.triangles)
 assert.equal(desc.meshes.length,1)
 assert.equal(desc.materials.length,1)
 assert.equal(desc.materials[0].pbrMetallicRoughness.metallicFactor,.8)
 assert.equal(meta.meshNodes.length,6)
 assert.equal(meta.images,2)
 assert.equal(r.warnings.length,0)
 assert.ok(Math.abs(meta.meshNodes[0].min[0]-(-12-Math.SQRT2))<.001)
})
test('library placement retains named models, flip and turn with no dependence on cross-stage digests',async()=>{
 const {lib,r,loads}=await library()
 const d=order([part('socket',{kind:'socket',w:6,h:4})])
 d.stock={locks:[r],placements:'instances',digest:'old'}
 lib.data=key=>{
  assert.equal(key,'instances')
  return [{owner:'socket',key:r.key,x:15,y:9,z:0,side:'front',flip:true,angle:90}]
 }
 const q=await assemble(lib,d,{choices:[{item:{owner:'socket',mode:'library',key:r.key,turn:90},pose:'old'}]})
 assert.deepEqual([q.library,q.defined,q.estimated],[1,0,0])
 assert.deepEqual((await inspectModel(q.bytes)).center,[1,-2,-.5])
 assert.deepEqual(loads,[r.model])
 assert.equal(q.warnings.length,0)
})
test('identical envelopes never choose between connectors, explicit stock identity keeps BOM orientation',async()=>{
 const {lib,r,records}=await library()
 const p=part('socket',{kind:'socket',side:'back',angle:180,w:6,h:4})
 const doc=order([p])
 assert.equal((await assemble(lib,doc)).estimated,1)
 p.name='test-hole'
 const found=await assemble(lib,doc)
 assert.deepEqual(found.auto,[{owner:'socket',key:r.key,turn:0}])
 assert.equal(found.parts[0].level,'inferred')
 assert.deepEqual((await inspectModel(found.bytes)).center,[-2,-1,-.5])
 records.push({...r,key:'local.standard-test-hole@2.0.0'})
 assert.equal((await assemble(lib,doc)).estimated,1)
 p.role=r.key
 assert.equal((await assemble(lib,doc)).library,1)
 p.w=7.5
 assert.equal((await assemble(lib,doc)).estimated,1)
})
test('reuses an exact same-order entity, but a current segment replaces it and not vice versa',async()=>{
 const d=order([part('one'),part('two')])
 const original=await assemble({},d,{groups:[record('one',[{type:'box',size:[2,2,1],at:[-6,0,0]}]),
  record('two',[{type:'box',size:[3,2,1],at:[5,0,0]}])]})
 d.model={hash:'existing'}
 const q=await assemble({get:()=>original.bytes},d,{groups:[record('one',[{type:'box',size:[3,1,1],at:[-8,0,0]}])]})
 const meta=await inspectModel(q.bytes)
 assert.equal(q.defined,2)
 assert.equal(q.triangles,24)
 assert.equal(meta.meshNodes[0].min[0],-9.5)
 assert.equal(meta.meshNodes[1].min[0],3.5)
})
test('uses the observed open key and two plated sides to resolve a reversed edge, retaining the same physical pose after confirmation',async()=>{
 const owner='edge',key='local.standard-edge-fixture@1.0.0'
 const spec=part(owner,{kind:'contact',material:'gold',w:20,h:3,d:2})
 const strips=[-.96,.96].flatMap(z=>[
  {type:'box',size:[10,3,.08],at:[-5,0,z]},
  {type:'box',size:[6,3,.08],at:[7,0,z]}
 ])
 const libraryPart=await assemble({},order([spec]),{groups:[record(owner,strips)]})
 const lock={key,group:'connector',license:'author',model:'paired',size:[20,3,2]}
 const lib={get(){return libraryPart.bytes}}
 const doc=order([part('carrier'),{...spec,role:key,y:16.5,parent:'carrier'}],
  [{id:'key-gap',kind:'keepout',x:13,y:16,w:2,h:4,d:4,z:0,allowed:['carrier',owner]}])
 doc.stock={locks:[lock],placements:[]}
 const r=await assemble(lib,doc)
 assert.deepEqual(r.auto,[{owner,key,turn:180,flip:true}])
 const confirmed=await assemble(lib,doc,{choices:[{item:{mode:'library',...r.auto[0]}}]})
 for(const q of [r,confirmed]){
  const at=await surface(q.bytes)
  assert.equal(at(13,16),-Infinity)
  assert.ok(Math.abs(at(18,16)-1)<.001)
  assert.ok(Math.abs(at(15,9)-.92)<.001)
  assert.equal(q.estimated,1)
  assert.equal(q.library,1)
 }
 assert.equal(confirmed.auto.length,0)
})
test('one host can place multiple instances, retaining a shared mesh and all original positions',async()=>{
 const {lib,loads,r}=await library()
 const doc=order([part('host')])
 doc.stock={locks:[r],placements:[6,17].map(x=>({owner:'host',key:r.key,x,y:9,z:0,angle:0,side:'front'}))}
 const out=await assemble(lib,doc)
 assert.equal(out.library,1)
 assert.equal(out.triangles,24)
 assert.equal(loads.length,1)
 const meta=await inspectModel(out.bytes)
 assert.deepEqual(meta.meshNodes.map(n=>n.min[0]),[-8,3])
 const {desc}=readHeader(out.bytes)
 assert.equal(desc.meshes.length,1)
 assert.equal(desc.nodes[0].extras.stockInstances,2)
})
test('unknown fine segment or unavailable public model cannot hide the rest of the assembly',async()=>{
 const doc=order([part('plate'),part('lost'),part('known',{w:3,h:2,d:1})])
 const q=await assemble({},doc,{groups:[record('plate',[{type:'cylinder'},{type:'bad-form'}]),
  record('known',[{type:'box'}])],choices:[{item:{owner:'lost',key:'absent',mode:'library'}}]})
 assert.equal(q.defined,2)
 assert.equal(q.estimated,1)
 assert.ok(q.warnings.some(v=>v.code==='segment_unavailable'&&v.part==='plate'))
 assert.ok(q.warnings.some(v=>v.code==='stock_unavailable'&&v.part==='lost'))
 assert.equal((await inspectModel(q.bytes)).meshNodes.length,3)
})
