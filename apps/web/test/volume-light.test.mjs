import test from 'node:test'
import assert from 'node:assert/strict'
import {readInstalled} from '@partscope/store'
import {MeshStandardMaterial,Texture} from 'three'
import products from '../src/platform/data.js'
import {guideLayout,bindGuide} from '@partscope/renderer/studio/volumeLight'

const kit=products.find(p=>p.id.startsWith('rog-ddr5-rgb-6000-'))
const buf=readInstalled(kit.modelUrl)
const end=20+buf.readUInt32LE(12)
const model=JSON.parse(buf.subarray(20,end))
const index=model.materials.findIndex(m=>m.extras?.partscopeDiffuser)
const def=model.materials[index].extras.partscopeDiffuser
function field(k,i){
 const a=model.accessors[k],b=model.bufferViews[a.bufferView]
 const bytes={5121:1,5123:2,5125:4,5126:4}[a.componentType]
 const offset=end+8+(b.byteOffset||0)+(a.byteOffset||0)+i*(b.byteStride||bytes)
 return a.componentType===5126?buf.readFloatLE(offset):buf.readUIntLE(offset,bytes)
}
test('幻刃图鉴 GLB 内只有一个封闭导光体，顶面、侧面与倒角共用长度坐标',()=>{
 const parts=model.meshes.flatMap(m=>m.primitives).filter(p=>p.material===index)
 assert.equal(parts.length,1)
 const {indices,attributes:{POSITION:positions,TEXCOORD_0:uv}}=parts[0]
 const edges=new Map(),count=model.accessors[indices].count
 for(let i=0;i<count;i+=3){
  const t=[0,1,2].map(j=>field(indices,i+j))
  for(let j=0;j<3;j++){
   const a=t[j],b=t[(j+1)%3],id=Math.min(a,b)+':'+Math.max(a,b)
   const row=edges.get(id)||[0,0]
   row[0]++;row[1]+=Math.sign(a-b);edges.set(id,row)
  }
 }
 for(const row of edges.values())assert.deepEqual(row,[2,0])
 const {min,max,count:vertices}=model.accessors[positions]
 assert.equal(vertices-edges.size+count/3,2)
 const u0=field(uv,0),u1=Array.from({length:vertices},(_,i)=>field(uv,i))
 assert.ok(Number.isFinite(u0)&&Math.max(...u1)-Math.min(...u1)>.95)
 const table=new Map()
 for(let i=0;i<vertices;i++){
  const x=field(positions,i)
  if(table.has(x))assert.ok(Math.abs(table.get(x)-u1[i])<.0001)
  table.set(x,u1[i])
 }
 assert.ok(table.size>=3&&table.size<vertices)
 assert.ok(min[0]<0&&max[0]>0)
 const sorted=[...table].sort((a,b)=>a[0]-b[0])
 for(let i=1;i<sorted.length;i++)assert.ok(sorted[i][1]+.0001>=sorted[i-1][1])
})
test('八个发光分区保持实际顺序，关灯后发光为零，重新点亮不丢设置',()=>{
 const c=new Map(def.zones.slice().reverse().map((zone,i)=>[zone,i]))
 const guide=guideLayout(def,c)
 assert.equal(c.size,8)
 assert.deepEqual(guide.indices,[7,6,5,4,3,2,1,0])
 for(const spec of [{sigma:0},{centers:[.5]},{zones:def.zones.map(()=>def.zones[0])},{colors:['transparent']}]){
  assert.equal(guideLayout({...def,...spec},c),undefined)
 }
 const m=new MeshStandardMaterial({emissiveMap:new Texture(),emissiveIntensity:1.7})
 m.userData={partscopeDiffuser:def}
 const update=bindGuide(m,c),shader={uniforms:{},fragmentShader:'#include <emissivemap_fragment>'}
 m.onBeforeCompile(shader,{})
 const {psLamps,psCentersU}=shader.uniforms
 assert.deepEqual(psCentersU.value,guide.centers)
 assert.match(shader.fragmentShader,/vEmissiveMapUv.x/)
 update(false)
 assert.ok(psLamps.value.every(rgb=>rgb.getHex()===0))
 assert.equal(m.emissiveIntensity,0)
 update(true,{sample(out,k,t,native,ix){out.setRGB(t,0,ix/7)}})
 assert.equal(m.emissiveIntensity,1.7)
 assert.equal(psLamps.value[0].r,1)
 assert.equal(psLamps.value[7].r,0)
 m.emissiveMap.dispose();m.dispose()
})
