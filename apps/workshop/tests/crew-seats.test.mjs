import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as breathe} from 'node:timers/promises'
import {temporary} from './support.mjs'
import {Library} from '../engine/library.mjs'
import {Orders} from '../engine/crew/store.mjs'
import {Foreman} from '../engine/crew/controller.mjs'
import {reserve,seatSettings} from '../engine/crew/reservations.mjs'
import {assignSeats,roster} from '../engine/crew/seats.mjs'

test('seats survive API and worker restarts, backoff and handoff; only one vacant seat is filled',async t=>{
 const tmp=temporary('fixed-desks'),lib=new Library(tmp.dir)
 const st=new Orders(lib)
 const two=new Library(tmp.dir),other=new Orders(two)
 t.after(()=>{two.close();lib.close();tmp.dispose()})
 const submitted=Array.from({length:15},(_,i)=>st.enqueue({query:'item '+i,prepare(o){
  o.renewal={priority:i===11?1:i===10?2:3}
 }}))
 const saved=assignSeats(st)
 assert.equal(saved.size,8)
 assert.equal(saved.get(submitted[11].key).slot,1)
 assert.equal(saved.get(submitted[10].key).slot,2)
 const held=submitted[0]
 held.tasks.identify.after=Date.now()+60000
 st.save(held)
 assert.deepEqual(assignSeats(other),saved)
 const arriving=other.enqueue({query:'another urgent item'})
 assert.deepEqual(assignSeats(st),saved)
 for(const s of ['blocked','review','sample','paused','cancelled','signed']){
  const k=[...saved.keys()].find(k=>k!==held.key)
  const prev=saved.get(k),q=other.load(k)
  q.state=s
  other.save(q)
  assert.equal(roster(st.db).size,7)
  const seated=assignSeats(st)
  assert.equal(seated.size,8)
  assert.ok(!seated.has(k))
  if(s==='blocked')assert.equal(seated.get(arriving.key).slot,prev.slot)
  saved.delete(k)
  for(const [k,seat]of saved)assert.deepEqual(seated.get(k),seat)
  assert.deepEqual(assignSeats(other),seated)
 }
})

test('named seats survive blocked evidence, retries and host replacement. Handoff waits for the last save',t=>{
 const tmp=temporary('pinned-seats'),lib=new Library(tmp.dir)
 const st=new Orders(lib),two=new Library(tmp.dir),other=new Orders(two)
 t.after(()=>{two.close();lib.close();tmp.dispose()})
 const batch=Array.from({length:11},(_,i)=>st.enqueue({query:'job '+i}))
 const [out,b,next]=[batch[0],batch[1],batch[8]]
 const slot=assignSeats(st).get(out.key).slot
 out.state='running';out.workers=1;st.save(out)
 assert.throws(()=>reserve(other,next.key,slot,b.key),/变更/)
 assert.throws(()=>reserve(other,b.key,slot),/已有工位/)
 assert.equal(reserve(other,next.key,slot,out.key).pending,true)
 assert.equal(seatSettings(st.db)(out.key).draining,true)
 assert.equal(assignSeats(st).get(out.key).slot,slot)
 st.save(out)
 assert.equal(roster(st.db).get(out.key).slot,slot)
 out.workers=0;st.save(out)
 assert.equal(roster(st.db).get(next.key).slot,slot)
 assert.equal(seatSettings(two.db)(next.key).pending,false)
 for(const state of ['blocked','queued','running','blocked']){
  next.state=state;st.save(next)
  assert.equal(assignSeats(other).size,8)
  assert.equal(assignSeats(other).get(next.key).slot,slot)
 }
 reserve(other,next.key,0)
 assert.equal(assignSeats(st).get(out.key).slot,slot)
 assert.equal(reserve(other,b.key,2,b.key).reserved,2)
 b.state='review';st.save(b)
 assert.ok(!seatSettings(st.db)(b.key).reserved)
 assert.equal(assignSeats(st).size,8)
})

test('a large queue advances a fixed product through stages before admitting later tickets',async t=>{
 const tmp=temporary('fixed-queue'),lib=new Library(tmp.dir)
 const pending=new Map(),history=[],errors=[]
 const engine=new Foreman(lib,{execute:async ctx=>{
  const gate=Promise.withResolvers()
  pending.set(ctx.order.key,gate);history.push([ctx.order.key,ctx.role])
  ctx.signal.addEventListener('abort',()=>gate.resolve({ok:false,issues:['aborted']}),{once:true})
  return gate.promise
 },onError:e=>errors.push(e)})
 t.after(async()=>{await engine.stop();lib.close();tmp.dispose()})
 const batch=Array.from({length:12},(_,i)=>engine.submit({query:'item '+i}))
 const first=batch[0].key
 engine.start()
 await breathe()
 assert.equal(history.length,8)
 const original=roster(lib.db)
 assert.equal(original.size,8)
 pending.get(first).resolve({ok:true,issues:[],message:'done'})
 await breathe();await breathe()
 assert.deepEqual(history.at(-1),[first,'official'])
 assert.equal(history.length,9)
 assert.deepEqual(roster(lib.db),original)
 assert.equal(engine.store.load(batch[8].key).tasks.identify.attempts,0)
 engine.control(first,'pause')
 await breathe();await breathe()
 assert.deepEqual(history.at(-1),[batch[8].key,'identify'])
 assert.equal(roster(lib.db).get(batch[8].key).slot,original.get(first).slot)
 assert.deepEqual(errors,[])
})
