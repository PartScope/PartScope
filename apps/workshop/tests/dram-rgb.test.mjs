import test from 'node:test'
import assert from 'node:assert/strict'
import {readGLB} from '../engine/stock/shape.mjs'
import {dramSolid} from '../engine/production/dram/index.mjs'
import {sideEmitter} from '../engine/production/dram/radiator.mjs'
import {carrierAsset,edgeAsset} from '../engine/production/dram/card.mjs'
import {verifyInterfaces} from '../engine/production/gauges.mjs'
const parts=async bytes=>(await readGLB(bytes)).scene.listChildren()[0].getMesh().listPrimitives()

test('real 44 mm spreader envelope preserves key, 288 contacts, variant bores and clips',async()=>{
 const type='d5-udimm'
 const zones=[1.75,131.60].map(x=>({kind:'bore',x,y:41.6,r:.75}))
 const board=await carrierAsset(type,{corner:'round',holes:zones.map(z=>({...z,y:z.y-12.75}))})
 const stock=await edgeAsset(type)
 const places=[]
 for(const [id,item,cy]of [['board',board,28.375],['fingers',stock,42.575]]){
  const primitives=(await parts(item.bytes)).map(p=>{
   const position=p.getAttribute('POSITION').getArray().slice()
   for(let i=1;i<position.length;i+=3)position[i]+=(22-cy)*.001
   return {position,index:p.getIndices().getArray(),color:p.getMaterial().getBaseColorFactor(),metal:p.getMaterial().getMetallicFactor()}
  })
  places.push({id,primitives})
 }
 const plan={size:[133.35,44],thickness:1.27,assemblyDatum:'envelope',zones,base:'board',parts:[{id:'board',x:66.675,y:28.375}],
  gauges:[{id:'edge',type,contacts:288,pitch:.85,owner:'fingers'}]}
 const check=()=>verifyInterfaces({size:[133.35,44,7.99],places},plan,0)[0]
 assert.equal(check().contacts,288)
 assert.equal(check().pins.length,288)
 plan.parts[0].y-=.2
 assert.throws(check,/下缘/)
 plan.parts[0].y+=.2
 plan.zones[0].y-=1.1
 assert.throws(check)
})
test('opposite side LED bodies are mirror assemblies with distinct solder, carrier and aperture',async()=>{
 for(const tilt of [0,11,56,-56]){
  const {bytes,size}=await sideEmitter(tilt)
  const prim=await parts(bytes)
  assert.deepEqual(prim.map(q=>q.getMaterial().getName()),['ceramic carrier','LED cathode finish','solder','leadframe','LED aperture'])
  assert.equal(prim.some(p=>p.getMaterial().getBaseColorTexture()),false)
  assert(Math.abs(size[2]-1.095)<1e-4)
  if(Math.abs(tilt)===56){
   assert(Math.abs(size[0]-3.516)<.005)
   assert(Math.abs(size[1]-4.574)<.005)
  }
  const bounds=m=>{
   const p=m.getAttribute('POSITION').getArray()
   return [0,1].map(j=>{const c=p.filter((_,i)=>i%3===j);return (Math.max(...c)+Math.min(...c))/2})
  }
  const a=bounds(prim[4]),b=bounds(prim[0])
  assert(a[1]>b[1])
  if(tilt)assert((a[0]-b[0])*tilt>0)
 }
 assert.throws(()=>sideEmitter(undefined))
 await assert.rejects(dramSolid({p:{design:'d5-flat-coil',dram:{tilt:15}},f:{}}),/倾斜角/)
})
test('light guide and blades use independent solids and reject unreviewed branding',async()=>{
 const ctx={plan:{assemblyDatum:'envelope',size:[133.35,44]}}
 const make=(design,kind,material,artwork=false)=>dramSolid({ctx,f:{scope:'product',kind,material},p:{design,artwork}})
 const shell=await make('d5-neo-shell','spreader','aluminium')
 const guide=await make('d5-neo-guide','guard','plastic')
 assert.deepEqual(shell.size.map(n=>+n.toFixed(3)),[128.82,39,1.687])
 assert.deepEqual(guide.size,[126.844,8.954,4.27])
 const materials=(await parts(shell.bytes)).map(p=>p.getMaterial().getName())
 assert.deepEqual(materials,['diamond cut','white anodized','black fascia'])
 assert.deepEqual((await parts(guide.bytes)).map(p=>p.getMaterial().getName()),['opal diffuser'])
 await assert.rejects(make('d5-neo-shell','spreader','aluminium',true),/专用印刷/)
 ctx.plan.size[1]=31.25
 await assert.rejects(make('d5-neo-guide','guard','plastic'),/44 mm/)
})
