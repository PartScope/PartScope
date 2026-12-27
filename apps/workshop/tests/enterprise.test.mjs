import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readGLB} from '../engine/stock/shape.mjs'
import {edge1C,sata22,sff8639} from '../engine/production/enterprise/connectors.mjs'
import {enterpriseSolid} from '../engine/production/enterprise/index.mjs'
import {transformOf,worldGeometry} from '../engine/production/assembly.mjs'
import {verifyInterfaces} from '../engine/production/gauges.mjs'

const setups=[
 ['sff-ta-1002-1c',edge1C,56,.60,118.75,33.75,9.5,'front',12.415,0],
 ['sff-ta-1002-1c',edge1C,56,.60,118.75,33.75,15,'front',12.415,2.75],
 ['sff-ta-1002-1c',edge1C,56,.60,118.75,33.75,25,'front',12.415,7.75],
 ['sff-ta-1002-1c',edge1C,56,.60,318.75,38.4,9.5,'front',12.415,0],
 ['sff-ta-1002-1c',edge1C,56,.60,318.75,38.4,18,'front',12.415,0],
 ['sff-ta-1002-1c',edge1C,56,.60,112.75,76,7.5,'back',48.3,0],
 ['sff-ta-1002-1c',edge1C,56,.60,142.20,76,7.5,'back',48.3,0],
 ['sff-8639',sff8639,68,1.27,100.5,69.85,15,'back',39.725,-4.58],
 ['sata-22',sata22,22,1.27,100.3,69.85,7,'back',39.725,-.58]
]
async function read(row){
 const [type,make,contacts,pitch,width,height,thickness,side,y,z]=row
 const {bytes,size}=await make()
 const {scene}=await readGLB(bytes),mesh=scene.listChildren()[0].getMesh()
 const offset=.023
 const plan={size:[width,height],thickness,gauges:[{id:'g',owner:'blade',type,contacts,pitch}]}
 const matrix=transformOf({width,height},{side,angle:'0',x:width-size[0]/2,y,z:z-offset})
 const primitives=mesh.listPrimitives().map(p=>worldGeometry(p,matrix))
 const model={size:plan.size,places:[{id:'blade',primitives}]}
 return {plan,model,offset,gold:primitives.find(p=>p.metal>.8),verify:()=>verifyInterfaces(model,plan,offset)[0]}
}
for(const row of setups)test('设备端 GLB · '+row[0]+' · '+row.slice(4,7).join('×'),async()=>{
 const {verify,gold}=await read(row)
 const report=verify()
 assert.equal(report.contacts,row[2])
 assert.equal(report.pins.length,row[2])
 assert.equal(report.pins.filter(p=>p.level===1).length,row[2]===56?18:row[2]===68?24:11)
 assert.ok(report.rays>=row[2]*6)
 const z=gold.position
 for(let j=1;j<z.length;j+=3)z[j]+=.00019
 assert.throws(verify,/触点错位/)
})
test('SATA 不能冒充 U.2，且不允许以错误针数复用',async()=>{
 const {plan,verify}=await read(setups.at(-1))
 plan.gauges[0].type='sff-8639'
 assert.throws(verify,/触点数/)
 plan.gauges[0].contacts=68
 assert.throws(verify,/导体数量/)
 const ctx={plan,parts:new Map([['blade',{family:'A'}]])}
 await assert.rejects(enterpriseSolid({ctx,f:{id:'A',kind:'socket',scope:'common',group:'connector',pins:22,pitch:1.27},p:{design:'sff-8639'}}),/公用库/)
})
test('EDSFF 触点桥接导致连通域数量错误',async()=>{
 const {verify,gold}=await read(setups[0])
 const count=gold.index.length/56
 gold.index=new Uint32Array([...gold.index,0,gold.index[count],gold.index[count+1]])
 assert.throws(verify,/导体数量/)
})
test('SATA 缺口遭异物阻塞',async()=>{
 const {verify,model}=await read(setups.at(-1))
 const pts=[.048,.001,-.003,.048,.001,.002,.048,-.001,-.003]
 const position=Float32Array.from(pts,(x,i)=>i%3===1?x+.00028:x)
 model.places.push({id:'debris',primitives:[{position,index:Uint16Array.of(0,1,2),metal:.1,color:[0,0,0]}]})
 assert.throws(verify,/SATA 两舌间隙/)
})
