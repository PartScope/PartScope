import test from 'node:test'
import assert from 'node:assert/strict'
import {readInstalled} from '@partscope/store'
import * as T from 'three'
import products from '../src/platform/data.ts'
import {inventory,names,presets} from '@partscope/fit/inventory'
import {decode,encode,evaluate,replace,sanitize} from '@partscope/fit/selection'
import {plan,boardFrame} from '@partscope/fit/placement'
import {radiatorKit} from '@partscope/renderer/assembly/radiator'
import {testDrives} from './fixtures/drives.mjs'
import {geometry} from '../src/platform/model.js'

const index=inventory([...products,...testDrives]),group=index.groups
const run=c=>evaluate(index,c)
const standard=presets[0].config
const read=path=>JSON.parse(readInstalled(path))
const boards=group.board.map(({id,product:p,info})=>{
 const model=p.viewerUrl?read(p.viewerUrl):p

 const profile=model.profile||null
 const board={p,data:model.data,profile}
 return {id,info,board,frame:boardFrame(board,info)}
})
const vector=v=>assert.ok(v&&v.toArray().every(Number.isFinite),'missing or invalid anchor')
test('四套参考配置保留需要核实的项目，插槽冲突不会自动改动用户选件',()=>{
 for(const {config}of presets){
  const r=run(config)
  assert.deepEqual(r.missing,[])
  assert.equal(r.counts.bad,0)
  assert.ok(r.counts.check)
  assert.equal(r.unplaced.size,0)
  assert.equal(new Set(r.fit.dimm).size,r.fit.count)
 }
 for(const {id:board,info:b}of boards)for(const {id:cpu,info:c}of group.cpu){
  const {rows,unplaced,fit}=run({board,cpu})
  assert.equal(unplaced.has('cpu'),b.socket!==c.socket,board+' / '+cpu)
  assert.equal(rows.cpu.id,cpu)
  if(c.socket===b.socket)assert.equal(fit.bios,b.cpu[rows.cpu.name])
 }
 assert.equal(run({board:'unify-x',cpu:names.x3d}).fit.bios,'7E73v1A1')
 assert.equal(run({board:names.edge,cpu:'285k'}).fit.bios,'7E33v1A0')
 assert.equal(run({board:names.rom,cpu:'7302p'}).counts.check,1)
})
test('套条、RDIMM、代际和安装数量分别检查',()=>{
 for(const {id:board,info}of boards)for(const {id:memory,info:m}of group.memory)for(const count of [1,2,4,8]){
  const r=run({board,memory,count})
  const bad=info.type!==m.type||!!m.buffered!==!!info.buffered||count>(info.positions??Infinity)||m.gb*count>(info.maxGB??Infinity)
  assert.equal(r.unplaced.has('memory'),bad,[board,memory,count].join('/'))
  if(!bad&&r.fit.dimm)assert.equal(r.fit.dimm.length,count)
 }
 assert.deepEqual(run(presets[2].config).fit.dimm,['C1','D1'])
 assert.deepEqual(run(presets[3].config).fit.dimm,['A1','G1'])
 assert.deepEqual(run({...presets[2].config,count:4}).fit.dimm,['C1','D1','G1','H1'])
 assert.deepEqual(run({...presets[3].config,count:4}).fit.dimm,['A1','C1','E1','G1'])
 assert.equal(new Set(run({...presets[3].config,count:8}).fit.dimm).size,8)
 assert.equal(decode(encode({...standard,count:4}).split('/').pop()).count,4)
 assert.ok(run({board:names.rom,memory:names.arc}).unplaced.has('memory'))
})
test('各主板 M.2 固定点、协议与竖卡限制，非 M.2 必须说明线束或背板',()=>{
 for(const {id:board,info:b}of boards)for(const {id:drive,info:d}of group.drive){
  const result=run({board,drive})
  if(d.form!=='M.2'||d.optaneHybrid){
   assert.ok(result.unplaced.has('drive'))
   assert.ok(result.issues.some(i=>i.level==='check'&&i.keys.includes('drive')))
   continue
  }
  const accept=x=>x.formats.includes(d.format)&&(!d.sata||x.sata)&&(!d.dual||!x.singleOnly)&&(!d.heatsink||!x.noSink)
  assert.equal(!!result.fit.drive,b.slots.some(accept),board+'/'+drive)
  for(const s of b.slots){
   const adapter=b.extensions?.find(e=>e.defaultOff&&e.slots.includes(s.name))
   if(adapter)assert.equal(run({board,drive,driveSlot:s.name}).fit.drive,undefined)
   const candidate=run({board,drive,driveSlot:s.name,...(adapter?{boardCards:{[adapter.id]:true}}:{})})
   assert.equal(!!candidate.fit.drive,!!accept(s),[board,drive,s.name].join('/'))
   if(accept(s))assert.equal(candidate.fit.drive.slot,s)
  }
 }
 assert.equal(run({board:names.edge,drive:'mock-m2-sata'}).fit.drive.slot.name,'M2_3')
 assert.ok(run({board:names.edge,drive:'mock-m2-tall',driveSlot:'M2_4'}).unplaced.has('drive'))
 assert.match(run({board:names.rom,drive:'mock-sata'}).issues[0].label,/SlimSAS/)
})
test('双盘分配避开已占插槽，USB4、显卡、共享上联随设置变化',()=>{
 const c={...standard,driveSlot:'M.2_2',second:'s990-2tb-bare'}
 assert.equal(run(c).fit.drive.link,'Gen4 ×2')
 assert.equal(run({...c,fullM2:true}).fit.drive.link,'Gen4 ×4')
 assert.notEqual(run(c).fit.second.slot.name,c.driveSlot)
 assert.ok(run({...c,secondSlot:c.driveSlot}).unplaced.has('second'))
 assert.ok(run({...c,driveSlot:'M.2_4',secondSlot:'M.2_5'}).issues.some(x=>x.text.includes('ASM58012')))
 assert.ok(run({board:names.rom,drive:'s990-2tb-bare',second:'s990-2tb-bare'}).unplaced.has('second'))
 const fixture=structuredClone(index.lookup.get('edition-20').product)
 fixture.rig.info.gpuShare=['M.2_2']
 const shared=inventory([fixture,index.lookup.get('s990-2tb-bare').product])
 assert.equal(evaluate(shared,{board:fixture.id,drive:'s990-2tb-bare',driveSlot:'M.2_2'}).fit.pegWidth,8)
 assert.equal(run(c).fit.pegWidth,16)
 assert.equal(run({board:names.max,drive:'s990-2tb-bare',driveSlot:'M2_4'}).fit.drive.link,'Gen4 ×2')
 const next=replace({...c,fullM2:true},'board',names.rom)
 assert.ok(!next.driveSlot&&!next.fullM2&&next.drive&&next.second)
})
test('机箱、风扇、散热和电源尺寸冲突会阻止对应实体装入',()=>{
 const r=run({...standard,singleFan:false})
 // An installed G2 uses 1 mm clip increments, the legacy reference has continuous lift.
 if(r.v.cooler.frontFan){
  assert.equal(r.v.cooler.frontFan.step,1)
  assert.ok(Math.abs(r.v.cooler.frontFit.need-19.8)<1e-6)
  assert.equal(r.fit.raise,20)
  assert.equal(r.fit.airMargin,-3)
 }else{
  assert.equal(r.fit.raise,19.8)
  assert.equal(r.fit.airMargin,-2.8)
 }
 assert.ok(r.unplaced.has('cooler'))
 assert.equal(run(standard).fit.airMargin,17)
 assert.equal(run(standard).fit.budget,732)
 const small=run({...standard,chassis:'nr200',fan:'sw4-pro'})
 for(const k of ['cooler','chassis','psu','gpu','fan'])assert.ok(small.unplaced.has(k),k)
 assert.ok(run({...presets[1].config,gpu:'waterforce'}).unplaced.has('gpu'))
})
test('分享只接受白名单内型号和设置，在接收端重新检查',()=>{
 for(const {config}of presets)assert.deepEqual(decode(encode(config).split('/').pop()),config)
 assert.equal(decode('%zz'),null)
 assert.equal(decode(encodeURIComponent('[]')),null)
 assert.deepEqual(sanitize({board:'https://bad.invalid',proven:true,part:33,fan:'fan',count:99,driveSlot:'<b>'}),{fan:'fan'})
 const r=run({board:'unknown',cpu:'s990-2tb-bare'})
 assert.deepEqual(r.rows,{})
 assert.equal(r.counts.check,2)
})
test('装配坐标与实际主板同步，背面、垂直插槽、共用盖板与无定位记录分开处理',()=>{
 let sockets=0
 for(const {id,frame:f,info}of boards){
  assert.ok(f.valid,id)
  const dimm=info.eight||info.four||info.two
  assert.equal(dimm.length,info.positions)
  for(const v of [f.slotCenter,f.socketCenter,...dimm.map(name=>f.memory(name)?.center)]){
   vector(v)
   assert.ok(Math.abs(v.x)<=f.w/2&&Math.abs(v.y)<=f.h/2,id)
  }
  for(const s of info.slots){
   const a=f.drive(s.name)
   assert.ok(a,id+'/'+s.name)
   sockets++
   vector(a.center)
   assert.ok(Math.abs(a.rot.length()-1)<1e-6)
   assert.ok(a.normal.distanceTo(new T.Vector3(0,0,1).applyQuaternion(a.rot))<1e-5)
   if(id===names.edge&&s.name==='M2_4')assert.equal(a.normal.x,-1)
   if(id===names.edge&&s.name==='M2_3')assert.equal(a.normal.z,-1)
  }
 }
 assert.equal(sockets,boards.reduce((n,b)=>n+b.info.slots.length,0))
 assert.ok(boards.length>0&&sockets>0)
})
test('安装 SSD 只移除对应的盖板，兼容独立装甲和共用装甲',()=>{
 const {board,frame}=boards.find(b=>b.id==='edition-20')
 const covers=board.profile.drives.map(d=>frame.drive(d.name).cover)
 assert.equal(covers.length,5)
 assert.notEqual(covers[0],covers[1])
 assert.equal(covers[3],covers[4])
 for(const [i,slot] of board.profile.drives.entries()){
  const c={board:'edition-20',drive:'s990-2tb-bare',driveSlot:slot.name}
  const {hidden}=plan(run(c),{board},c)
  for(const id of new Set(covers))assert.equal(hidden.has(id),id===covers[i])
 }
})
test('5090 一体水冷保持双管原长、避开另一根管并坐落在顶部',t=>{
 globalThis.window={}
 globalThis.document={createElement:()=>({getContext:()=>new Proxy({},{get:()=>()=>{}})})}
 t.mock.method(T.TextureLoader.prototype,'load',()=>new T.Texture())
 t.after(()=>{delete globalThis.window;delete globalThis.document})
 const scene=geometry(index.lookup.get('waterforce').product,()=>{},{workshop:true})
 const parts=new Map()
 scene.group.traverse(o=>{if(o.name)parts.set(o.name.toLowerCase(),o)})
 const anchor=new T.Box3().setFromObject(parts.get('x16'),true).getCenter(new T.Vector3())
 const gpu={fitLoop:radiatorKit(parts,anchor)}
 let seated=0
 for(const {id,board,info}of boards){
  const config={board:id,chassis:'northxl',gpu:'waterforce'}
  const result=run(config)
  const positions=plan(result,{board,gpu},config).plan
  // North XL only accepts a conventional front slot. A rear-direct board
  // must leave both parts unseated instead of inventing a radiator pose.
  if(info.pegMount?.kind==='rear-direct'){
   assert.ok(result.unplaced.has('board')&&result.unplaced.has('gpu'),id)
   assert.ok(result.issues.some(i=>i.level==='bad'&&i.keys.includes('chassis')&&i.keys.includes('board')&&i.keys.includes('gpu')),id)
   assert.ok(!positions.board?.length&&!positions.gpu?.length,id)
   continue
  }
  const pose=positions.gpu[0]
  seated++
  gpu.fitLoop(pose)
  const at=v=>v.sub(anchor).applyQuaternion(pose.rot).add(pose.center)
  const rad=new T.Box3().setFromObject(parts.get('radiator'),true)
  assert.ok(Math.abs(at(rad.min).y-pose.roof.y)<.02)
  const tubes=[1,2].map(n=>parts.get('fep '+n).geometry.parameters)
  const [a,b]=tubes.map(({path},i)=>{
   assert.ok(Math.abs(path.getLength()-460)<.1,id)
   return path.getSpacedPoints(320).map(p=>at(p.add(parts.get('fep '+(i+1)).position)))
  })
  const clearance=tubes[0].radius+tubes[1].radius+.5
  for(const pt of a)assert.ok(b.every(other=>pt.distanceToSquared(other)>clearance**2),id)
 }
 assert.ok(seated>0,'check at least one physically seated radiator')
 scene.dispose()
})
