import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 } from 'three'
import { inventory } from '@partscope/fit/inventory'
import { encode, decode, evaluate, replace, localKey } from '@partscope/fit/selection'
import { insertAt, selectCoolerModule } from '@partscope/fit/cooling'
import { coolerCableZones, fanLeadLines } from '../../../packages/fit/src/fan-leads.js'
import { coolerModuleKey, saveCoolerModule, storedCoolerModule } from '../src/features/atlas/cooler-module.js'

const block = { id:'head', min:[-42,-40,15], max:[42,40,70] }
const addOn = { id:'fan-box', min:[-46,-46,66], max:[46,46,99.5] }
const slots = {
  default:'cap',
  options:[
    { id:'cap', label:'Cap', ids:['badge'], height:70 },
    { id:'fan', label:'Fan', ids:['grille','rotor','cable'], height:99.5,
      size:[92,94,99.5], offset:[0,-1,49.75], zones:[addOn] },
  ],
}
const lead={id:'extra',only:'fan',at:[45,0,75],axis:[1,0,0],wireLength:550,
  pins:4,volts:12,usage:'chassis',location:'Fan',device:'Fan',radius:1.9}
const base={
  modules:slots, size:[89,93,70], offset:[0,-2.5,35], zones:[block], sockets:['AM5'],
  loopLeads:{version:1, fixed:[lead]},
  cableVolumes:{version:1, zone:'head', fixed:[{...block,id:'body'}],
    modules:{cap:[],fan:[{id:'outlet',min:[-44,-44,66],max:[45,44,99.5]}]}},
}
const product={type:8,id:'sample',name:'Sample',brand:'Test',rig:{info:base}}
const idx=inventory([product])
const solve=(insert)=>evaluate(idx,{cooler:product.id,insert})

test('optional fan changes only the selected cooler envelope and does not move its contact plane',()=>{
 const stock=solve()
 const fan=solve('fan')
 assert.equal(stock.fit.insert.id,'cap')
 assert.equal(stock.fit.air,70)
 assert.equal(fan.fit.air,99.5)
 assert.deepEqual(fan.v.cooler.zones,[block,addOn])
 assert.deepEqual(fan.v.cooler.size,[92,94,99.5])
 assert.deepEqual(fan.v.cooler.offset,[0,-1,49.75])
 assert.deepEqual(stock.v.cooler.zones,[block])
 assert.equal(solve('missing').fit.insert.id,'cap')
 assert.deepEqual(insertAt(slots,'fan').hidden,['badge'])
 assert.deepEqual(insertAt(slots,null).hidden,['grille','rotor','cable'])
 const legacy=selectCoolerModule({...base,zones:[{...block,role:'module'}],
   modules:{default:'cap',options:[{...slots.options[0],height:42}]}},'cap').info
 assert.equal(legacy.zones[0].max[2],42)
 assert.deepEqual(legacy.offset,[0,-2.5,21])
})

test('independent atlas memory, model changes, blocked storage and builder links',()=>{
 const area=new Map([[localKey,'leave alone']])
 const store={getItem:k=>area.get(k),setItem:(k,v)=>area.set(k,v),removeItem:k=>area.delete(k)}
 assert.equal(storedCoolerModule(product,slots,store),undefined)
 saveCoolerModule(product,slots,'fan',store)
 assert.equal(storedCoolerModule(product,slots,store),'fan')
 assert.equal(storedCoolerModule({...product,id:'different'},slots,store),undefined)
 assert.equal(storedCoolerModule(product,{...slots,options:slots.options.slice(0,1)},store),undefined)
 saveCoolerModule({...product,trial:true},slots,'cap',store)
 assert.equal(storedCoolerModule(product,slots,store),'fan')
 saveCoolerModule(product,slots,'cap',store)
 assert.equal(area.has(coolerModuleKey(product.id)),false)
 assert.equal(area.get(localKey),'leave alone')
 assert.doesNotThrow(()=>saveCoolerModule(product,slots,'fan',{}))
 assert.equal(storedCoolerModule(product,slots,{}),undefined)
 const config={cooler:product.id,insert:'fan'}
 const restored=decode(encode(config).split('/').at(-1))
 assert.equal(restored.insert,'fan')
 assert.equal(replace(config,'cooler','other',idx).insert,undefined)
})

test('only an installed fan requests its own PWM header and replaces its coarse routing volume',()=>{
 const frame={center:new Vector3(100,200,300),rot:new Quaternion().setFromAxisAngle(new Vector3(0,0,1),Math.PI)}
 const layout={b:{valid:true},plan:{cooler:[frame]},hidden:new Set()}
 const header={id:'SYS_FAN1',usage:'chassis',pins:4,volts:12,amps:1,
   seat:new Vector3(50,140,320),axis:new Vector3(0,0,1),up:new Vector3(0,1,0)}
 const run=(insert)=>{
   const r=solve(insert)
   r.fit.case={coolerZones:r.v.cooler.zones}
   r.v.board={}
   return r
 }
 for (const id of [undefined,'cap','invalid']){
   const r=run(id)
   assert.deepEqual(fanLeadLines(r,layout,{}, {insert:'fan'}, [header]),[])
   assert.deepEqual(coolerCableZones(r,layout).map(z=>z.id),['body'])
 }
 const mounted=run('fan')
 const [wire]=fanLeadLines(mounted,layout,{}, {}, [header])
 assert.equal(wire.header,header.id)
 assert.equal(wire.budget,550)
 assert.equal(wire.amps,null)
 assert.equal(wire.cores,4)
 assert.equal(wire.slot,'cooler/extra')
 assert.equal(wire.fromOwner,'cooler-lead/extra')
 assert.ok(new Vector3(...wire.from).distanceTo(new Vector3(55,200,375))<1e-6)
 const boxes=coolerCableZones(mounted,layout)
 assert.deepEqual(boxes.map(z=>z.id),['body','outlet'])
 assert.equal(boxes[1].port,wire.fromOwner)
 assert.ok(Math.abs(boxes[1].min[0]-wire.from[0])<1e-6)
 assert.ok(fanLeadLines(mounted,layout,{}, {}, [])[0].unavailable)
 mounted.v.cooler.loopLeads = {version:1,fixed:[{...lead,ratedAmps:.08}]}
 const [rated]=fanLeadLines(mounted,layout,{}, {}, [header])
 assert.equal(rated.amps,.08)
 assert.equal(rated.headerAmps,1)
 assert.ok(fanLeadLines(mounted,layout,{}, {}, [{...header,amps:.05}])[0].unavailable)
 assert.ok(fanLeadLines(mounted,layout,{}, {}, [{...header,volts:5}])[0].unavailable)
 mounted.unplaced.add('cooler')
 assert.deepEqual(fanLeadLines(mounted,layout,{}, {}, [header]),[])
})
