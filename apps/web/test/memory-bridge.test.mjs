import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PointLight, Vector3 } from 'three'
import { inventory } from '@partscope/fit/inventory'
import { decode, encode, evaluate, replace, sanitize } from '@partscope/fit/selection'
import { plan } from '@partscope/fit/placement'
import { routingSpace } from '@partscope/fit/routing'
import { bindShafts, motorSet, visibleBounds } from '@partscope/renderer/assembly/flow'
import { memorySection } from '@partscope/renderer/assembly/memory'

const names = ['DIMMA1','DIMMA2','DIMMB1','DIMMB2']
const kit = {
  type:'DDR5',kind:'UDIMM',gb:24,height:47.3,length:145.2,thickness:8.5,kit:2,edgeTurn:2,
  modules:[{ids:['a'],edge:[1,-36,8.5]},{ids:['b'],edge:[1,-36,-1]}],
  bridge:{
    center:[1,-36,3.75],top:71.97,size:[145.17,24.67,47.04],pitch:[8.62,28.08],
    ids:['frame','blade','badge','loose'],fasteners:[{module:0,ids:['screw-a']},{module:1,ids:['screw-b']}],
    options:[
      {pitch:[8.62,12.08],offset:0,slots:[3,2]},
      {pitch:[14.92,19.08],offset:4.5,slots:[3,1]},
      {pitch:[14.92,19.08],offset:-4.5,slots:[4,2]},
      {pitch:[23.92,28.08],offset:0,slots:[4,1]},
    ],
    holes:[-69,71].flatMap(x=>[-13.5,-4.5,4.5,13.5].map(z=>[x,11.3,z+3.75])),
    slotSize:[2.61,5.36],shaft:2.1,
  },
  fitHidden:['loose'],
  rotors:[{ids:['blade','badge'],axis:[0,1,0],center:[1,23,3.75],sign:1}],
}
const config = {board:'board',memory:'kit'}
const vec = a => new Vector3(...a)
const near = (a,b) => assert.ok(a.distanceTo(b)<1e-6, a.toArray()+' vs '+b.toArray())
function fixture({step=9,turns=0,reverse=false,info=kit,lazy=false,obstacle,fan}={}) {
  const positions = names.map((_,i)=>[151+(reverse?3-i:i)*step,80,3])
  const seats = Object.fromEntries(names.map((key,i)=>[key,{at:positions[i],axis:[0,1,0]}]))
  const fields = {socket:'AM5',type:'DDR5',w:244,h:244,shape:'mATX',positions:4,maxGB:128,
    slots:[],one:[names[1]],two:[names[1],names[3]],four:names,
    mount:{cpu:{min:[80,-100,2],max:[120,-60,6]},outliers:obstacle?[obstacle]:[]},
    extension:obstacle?{members:[obstacle.id],name:'竖卡',slots:[]}:undefined,
    rules:{frame:{turns,seats:lazy?undefined:seats,coolerHoles:{maskOffset:0}}},
  }
  const board = {data:{dimensions:{width:244,height:244},components:[
    {id:'PCB',center:[122,122,-.8],size:[244,244,1.6]},
    ...names.map((id,i)=>({id,center:positions[i],size:[7,144,10]})),
  ]}}
  if(fan) {
    const members = ['guard','rotor']
    board.profile = {parts:[{label:'主板内存风罩',members}],
      shots:Object.fromEntries(names.map(name=>[name,{main:{hidden:members}}]))}
    board.data.components.push(...members.map(id=>({id,kind:id,center:[160,80,57],size:[46,120,8]})))
  }
  const index = inventory([{id:'board',name:'board',type:0,rig:{info:fields},...(!lazy?board:{})},
    {id:'kit',name:'kit',type:3,rig:{info}}])
  return (options={},measurements)=>{
    const c={...config,...options}
    const result=evaluate(index,c,measurements)
    const layout=plan(result,{board,memory:{}},c)
    return {result,layout,places:layout.plan.memory,state:result.fit.memoryBridge,board}
  }
}

test('两条各用自己的插入边，跨架居中或偏置，螺钉按模块跟随并且不受槽位顺序影响',()=>{
  for(const turns of [0,1,2,3]) for(const reverse of [true,false]){
    const run=fixture({turns,reverse})
    for(const index of [1,2]){
      const {places,state,layout,result}=run({memoryBridge:index})
      assert.equal(state.active,true)
      assert.equal(state.pitch,18)
      assert.deepEqual(state.options.map(o=>o.index),[1,2])
      assert.equal(places.length,3)
      const [a,b,rack]=places
      assert.equal(new Set(places.flatMap(x=>x.memoryIds)).size,7)
      assert.ok(!rack.memoryIds.includes('loose'))
      const positive=vec([0,0,1]).applyQuaternion(rack.rot)
      near(rack.center,a.center.clone().lerp(b.center,.5).addScaledVector(positive,index===1?4.5:-4.5))
      assert.ok(rack.shift.z>Math.max(a.shift.z,b.shift.z))
      for(const m of [a,b]){
        const seat=layout.b.memory(m.slot)
        near(m.center,seat.center.clone().add(layout.center))
        near(m.datum,vec(kit.modules[m.module].edge))
        near(vec([1,0,0]).applyQuaternion(m.rot),vec([-1,0,0]).applyQuaternion(seat.rot))
        near(vec([0,1,0]).applyQuaternion(m.rot),vec([0,0,1]))
        assert.deepEqual(m.memoryIds,m.module===0?['a','screw-a']:['b','screw-b'])
        for(const row of [0,4]){
          const hole=kit.bridge.holes[row+state.selected.slots[m.module]-1]
          const axis=vec(hole).sub(rack.datum).applyQuaternion(rack.rot).add(rack.center)
          const screw=vec([hole[0],hole[1],m.datum.z]).sub(m.datum).applyQuaternion(m.rot).add(m.center)
          near(axis,screw)
        }
      }
      assert.equal(result.fit.dimmHeight,74.97)
    }
  }
})

test('切换槽位重算长孔，拒绝档位之间的间距及错开的孔，自动选孔避让竖卡',()=>{
  const run=fixture()
  const adjacent=run({dimmPair:[names[1],names[2]]})
  assert.equal(adjacent.state.pitch,9)
  assert.equal(adjacent.result.fit.otherSlot,true)
  assert.deepEqual(adjacent.state.selected.slots,[3,2])
  assert.deepEqual(run({dimmPair:[names[0],names[3]]}).state.selected.slots,[4,1])
  assert.equal(run({dimmPair:[names[0],names[3]],memoryBridge:1}).places.length,2)
  assert.equal(fixture({step:6.5})().state.active,false)
  assert.equal(fixture({step:9.54})().state.active,true)
  assert.equal(fixture({step:9.55})().state.active,false)
  const shifted=structuredClone(kit)
  shifted.bridge.holes[6][2]+=3
  assert.deepEqual(fixture({info:shifted})().state.options.map(q=>q.index),[2])
  const collision=fixture({obstacle:{id:'card',min:[192,-95,52],max:[197,-50,66]}})
  assert.equal(collision().state.selected.offset,-4.5)
  assert.equal(collision({omitCard:true}).state.selected.offset,4.5)
  assert.deepEqual(collision({memoryBridge:1}).state.selected.hits,['竖卡'])
})

test('主板内存风罩随跨架拆装，保持板载非内存零件可见',()=>{
  const run=fixture({fan:true})
  assert.deepEqual([...run().layout.hidden],['guard','rotor'])
  assert.deepEqual([...run({memoryBridge:'off'}).layout.hidden],[])
  assert.deepEqual([...run({count:1}).layout.hidden],[])
})

test('拆架后清除风扇、螺钉和走线障碍，散热限高恢复单条尺寸',()=>{
  const run=fixture()
  for(const options of [{},{memoryBridge:'off'},{count:1},{count:4}]){
    const {state,places,layout,result,board}=run({...options,cooler:'d15'})
    const installed=!Object.keys(options).length
    assert.equal(state.active,installed)
    assert.equal(result.unplaced.has('cooler'),installed)
    assert.equal(places.length,(options.count||2)+Number(installed))
    if (!installed) assert.ok(places.every(p=>p.memoryIds.length===1))
    assert.equal(result.fit.dimmHeight,installed?74.97:50.3)
    result.fit.case={fans:[]}
    const space=routingSpace(result,layout,{board})
    const rack=space.obstacles.filter(o=>o.label==='内存散热架')
    assert.equal(rack.length,Number(installed))
    if(installed)assert.ok(Math.abs(rack[0].max[2]-layout.center.z-74.97)<1e-6)
  }
  const tooNarrow=fixture({step:8.31})({dimmPair:[names[0],names[1]]})
  assert.equal(tooNarrow.state.active,false)
  assert.ok(tooNarrow.result.issues.some(o=>o.label.includes('0.19 mm')))
})

test('分享后只恢复槽位和孔组，按收件方的主板定位重新检查',()=>{
  const choice={...config,dimmPair:[names[0],names[2]],memoryBridge:2}
  assert.deepEqual(decode(encode(choice).split('/').at(-1)),choice)
  assert.equal(replace(choice,'memory','other').memoryBridge,undefined)
  assert.equal(replace(choice,'board','other').dimmPair,undefined)
  assert.equal(replace({...choice,memoryBridge:'off'},'board','new').memoryBridge,'off')
  assert.deepEqual(sanitize({...choice,memoryBridge:99,dimmPair:['<a>',names[1]]}),config)
  const run=fixture({lazy:true})
  const initial=run()
  assert.ok(initial.state.pending)
  const ready=run({},JSON.parse(initial.layout.memorySeats))
  assert.equal(ready.state.pitch,18)
  assert.equal(ready.state.active,true)
  assert.equal(ready.layout.memorySeats,initial.layout.memorySeats)
  const broken=structuredClone(kit)
  broken.bridge.ids.push('a')
  assert.equal(fixture({info:broken})().places,undefined)
})

test('只复制已装分件，保留米制父变换、灯光和转轴，拆架无幽灵转子',()=>{
  const group=new Group(),parent=new Group()
  group.scale.setScalar(1000)
  group.add(parent)
  parent.position.set(.001,.023,.00375)
  const ids=['a','b','screw-a','screw-b','frame','blade','badge','loose']
  const asset={group,parts:new Map(),data:{components:ids.map(id=>({id}))}}
  const geo=new BoxGeometry(.001,.001,.001),mat=new MeshBasicMaterial()
  for(const [i,id] of ids.entries()){
    const node=new Mesh(geo,mat)
    node.name=id
    node.position.x=(i+1)*.001
    parent.add(node)
    asset.parts.set(id,node)
  }
  asset.parts.get('a').add(new PointLight())
  bindShafts(kit,asset.parts,group)
  const run=fixture()
  for(const off of [false,true,false]){
    const motors=[],mirrors=[],seen=[]
    let count=0
    for(const p of run({memoryBridge:off?'off':undefined}).places){
      const root=memorySection(asset,p.memoryIds,[],mirrors)
      root.updateMatrixWorld(true)
      root.traverseVisible(n=>{if(n.isMesh)seen.push(n.name)})
      count+=motorSet(root,motors)
      if(!p.memoryBridge)assert.ok(visibleBounds(root).getSize(new Vector3()).x<4)
      else{
        const frame=root.getObjectByName('frame'), blade=root.getObjectByName('blade')
        const fixed=frame.getWorldPosition(new Vector3())
        const initial=blade.getWorldPosition(new Vector3())
        for(const m of motors)m.node.rotateOnAxis(m.axis,Math.PI/2)
        near(frame.getWorldPosition(new Vector3()),fixed)
        near(blade.getWorldPosition(new Vector3()),vec([1,23,-2.25]))
        assert.ok(initial.distanceTo(blade.getWorldPosition(new Vector3()))>8)
      }
    }
    assert.equal(count,off?0:1)
    assert.equal(motors.length,off?0:2)
    assert.equal(mirrors.length,1)
    assert.equal(seen.length,off?2:7)
    assert.equal(seen.length,new Set(seen).size)
  }
  geo.dispose()
  mat.dispose()
})
