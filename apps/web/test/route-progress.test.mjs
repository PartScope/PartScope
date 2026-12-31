// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import {routePlanner} from '../../../packages/renderer/src/assembly/route-planner.js'
import {createRouteProgress,progressText} from '../src/features/builder/route-progress.ts'

const lines=[
 ...[1,2].map(id=>({kind:'wire',family:'gpu',id:'gpu'+id,unavailable:'Missing port',missingPowerPort:true})),
 {kind:'wire',family:'storage',id:'storage',unavailable:'Missing geometry',missingDriveCount:11}
]
const pending={phase:'prepare',done:0,total:3,unavailable:3,missingPorts:2,missingDrives:11}
const event={data:{op:'progress',progress:pending}}
function fixture(){
 const jobs=[]
 const planner=routePlanner(()=>{
  const job={postMessage(){jobs.push(job)},terminate(){job.stopped=true}}
  return job
 })
 return {planner,jobs}
}

test('worker reports missing connectors and drives before the final result',async()=>{
 const output=[]
 globalThis.self={postMessage:data=>output.push(structuredClone(data))}
 try{
  await import('../../../packages/renderer/src/assembly/route-worker.js')
  self.onmessage({data:{lines,space:{installed:true,obstacles:[]}}})
  assert.deepEqual(output[0],event.data)
  assert.equal(output.at(-1).length,lines.length)
  self.onmessage({data:{lines:null,space:{}}})
  assert.deepEqual(output.at(-1),{op:'failed'})
 }finally{delete globalThis.self}
})

test('prepare and render share one solve. Undo to a cached build cancels stale notifications',async()=>{
 const {planner,jobs}=fixture()
 const seen=[]
 const a=planner.get(lines,{id:'a'},true,p=>seen.push(p))
 jobs[0].onmessage(event)
 const live=[]
 assert.equal(planner.get(lines,{id:'a'},false,p=>live.push(p)),a)
 assert.equal(jobs.length,1)
 assert.deepEqual(seen,[pending])
 assert.deepEqual(live,[pending])
 jobs[0].onmessage({data:lines.map(()=>({report:{ok:false}}))})
 assert.equal(await a.pending,true)
 assert.ok(planner.get(lines,{id:'a'}).solved)
 const b=planner.get(lines,{id:'b'},false,p=>live.push(p))
 assert.ok(planner.get(lines,{id:'a'}).solved)
 assert.equal(await b.pending,false)
 assert.equal(jobs[1].stopped,true)
 jobs[1].onmessage(event)
 assert.equal(live.length,1)
 assert.equal(jobs.length,2)
 planner.dispose()
})

test('worker errors settle once and do not automatically repeat a failed solver',async()=>{
 for(const fail of [w=>w.onmessage({data:{op:'failed'}}),w=>w.onmessageerror(),w=>w.onerror({})]){
  const {planner,jobs}=fixture()
  const a=planner.get(lines,{})
  jobs[0].onmessage(event)
  fail(jobs[0])
  assert.equal(await a.pending,true)
  assert.ok(planner.get(lines,{}).error)
  assert.equal(jobs.length,1)
  planner.retry()
  const b=planner.get(lines,{})
  assert.equal(jobs.length,2)
  planner.dispose()
  assert.equal(await b.pending,false)
 }
})

test('startup failure falls back once. Preparing alone never starts a synchronous solve',async()=>{
 const {planner,jobs}=fixture()
 const a=planner.get(lines,{},true)
 jobs[0].onerror({})
 assert.equal(await a.pending,true)
 assert.equal(planner.get(lines,{},true),undefined)
 const b=planner.get(lines,{})
 assert.ok(b.solved)
 assert.equal(planner.get(lines,{}),b)
 assert.equal(jobs.length,1)
 planner.dispose()
})

test('only silent startup times out. A long solve remains live after its first progress event',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const {planner,jobs}=fixture()
 const a=planner.get(lines,{})
 t.mock.timers.tick(30001)
 assert.equal(await a.pending,true)
 assert.ok(planner.get(lines,{}).error)
 planner.retry()
 const b=planner.get(lines,{})
 jobs[1].onmessage(event)
 t.mock.timers.tick(600000)
 assert.equal(planner.get(lines,{}),b)
 assert.equal(jobs.length,2)
 planner.dispose()
 assert.equal(await b.pending,false)
})

test('progress belongs to the current list. Retry counters never look like overall progress',()=>{
 const store=createRouteProgress(),a={},b={}
 let calls=0
 const stop=store.subscribe(()=>calls++)
 store.publish(a,pending)
 assert.equal(store.read(a),pending)
 assert.equal(store.read(b),null)
 stop()
 store.publish(b,pending)
 assert.equal(store.read(a),null)
 assert.equal(calls,1)
 assert.match(progressText(pending,false,true),/2 条显卡线.*11 块盘.*接头/)
 assert.match(progressText(pending,true,true),/2 GPU leads.*11 drive paths.*connector/)
 assert.match(progressText({...pending,phase:'route',done:1},true),/1 \/ 3/)
 assert.doesNotMatch(progressText({...pending,phase:'repair',done:1},true),/1 \/ 3/)
})
