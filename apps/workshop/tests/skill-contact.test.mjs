import test from 'node:test'
import assert from 'node:assert/strict'
import {readContactField,contactPoses} from '../tools/ps/contacts.mjs'
import {socketPlans} from '../tools/ps/socket-view.mjs'
import {partPlan,overviewView} from '../../web/src/features/live/LivePartView.js'
import {packageFinish} from '../lib/surface.js'

const tri=(x,y,z,s=.5)=>[x,y,z,x+s,y,z,x,y+s,z]
const mesh=(id,mat,a)=>({id,mat,a,idx:Array.from({length:a.length/3},(_,i)=>i)})
const field=mesh('pins','contact',[...tri(-.9,0,0),...tri(1,0,0)])
const lid=mesh('cap','polymer',tri(-2,-2,5,8))
const cross=mesh('clamp','steel',tri(-1,0,-1,.98))
const part=(id,explode=[0,0,0])=>({id,center:[10,10,0],size:[5,3,1],explode})
const model={components:[part('pins'),part('cap',[0,0,25]),part('sticker',[0,0,25]),part('clamp',[0,0,4])],skill:{explodeSpace:'world'}}
const spec={owner:'pins',material:'contact',faces:1,count:2,covers:['cap','sticker']}
const poses=socketPlans(model,{arrays:[spec],def:{views:{explode:{view:'explode',direction:[-.3,-.2,1],amount:.9}}}})
test('socket: keep protective cap in the closed pose and shift attached label as one',()=>{
 const {explode}=poses
 assert.deepEqual(explode.offset.cap,explode.offset.sticker)
 assert.ok(explode.offset.cap[0]>0)
 const run=readContactField([lid,field],model,spec,contactPoses(spec,explode))
 assert.equal(run.ok,true)
 assert.deepEqual(run.checks.map(q=>q.hits),[0,2,2,2,2])
})
test('socket: count exact first hits on the GLB and catch a frame crossing a needle only in motion',()=>{
 const run=readContactField([cross,lid,field],model,spec,contactPoses(spec,poses.explode))
 assert.equal(run.ok,false)
 assert.deepEqual(run.checks.map(q=>q.hits),[0,2,1,1,1])
 assert.equal(run.checks[2].blockers['clamp/steel'],1)
 assert.equal(run.checks[2].examples[0].ordinal,1)
 assert.throws(()=>readContactField([field],model,{...spec,count:3},[]))
 assert.throws(()=>readContactField([field],model,spec,[{hidden:['pins']}]))
})
test('socket: keep the loading mechanism in close-up and separate the cover in the live overview',()=>{
 const current={...model,skill:{boardPoses:poses}}
 const [p]=current.components
 assert.deepEqual([...partPlan(current,p,'detail').hidden],spec.covers)
 assert.equal(partPlan(current,p,'covered').hidden.size,0)
 assert.equal(partPlan(current,p,'lift').offset.cap[0],poses.explode.offset.cap[0])
 let plan
 assert.ok(overviewView({arrange:v=>plan=v},current,'explode'))
 assert.ok(plan.amount>0&&plan.resetMuted&&plan.offset.cap)
 assert.ok(!overviewView({},model,'explode'))
})
test('stock size goes to resin grain, leaving metal and unmarked materials unchanged',()=>{
 const lib={apply:(m,type,o)=>({type,...o})}
 const material={isMeshStandardMaterial:true,userData:{partscopeSurface:'mould',partscopeStockMM:[3,4]},metalness:.02,roughness:.53}
 const finish=packageFinish(lib,material)
 assert.deepEqual([finish.type,finish.width,finish.height],['mould',3,4])
 const metal={...material,metalness:1}
 assert.equal(packageFinish(lib,metal),metal)
 material.userData.partscopeStockMM=[0,'4']
 assert.equal(packageFinish(lib,material).width,undefined)
})
