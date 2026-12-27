import test from 'node:test'
import assert from 'node:assert/strict'
import {standards} from '../engine/production/enterprise/index.mjs'
import {moduleCard} from '../engine/production/solids.mjs'

const profiles=standards.filter(s=>s.id.startsWith('m2-'))
test('paired M.2 stock v2 binds to the production contacts for all five board lengths',async()=>{
 assert.deepEqual(profiles.map(p=>p.id),['m2-m-67-v2','m2-bm-59-v2'])
 for(const profile of profiles){
  const {bytes}=await profile.make(),{key}=profile.fit
  for(const L of [30,42,60,80,110]){
   const card=await moduleCard(L,key,'green',{separate:true})
   assert.ok(Buffer.from(card.contacts.bytes).equals(Buffer.from(bytes)),profile.id+' length '+L)
  }
  const result=await profile.validate(bytes)
  assert.equal(result.contacts,key==='BM'?59:67)
  assert.equal(result.rays>5000,true)
  assert.equal(result.bevel,20)
  assert.equal(result.thickness,.8)
  assert.deepEqual(result.keys.map(k=>k.y),profile.fit.slots)
  for(const t of result.pins){
   const depth=t.face>0?2:2.5
   assert.equal(t.leading,.27)
   assert.equal(t.depth,depth)
   assert.equal(t.visibleLength,depth-.27)
  }
 }
})
test('M and B+M profiles reject each other and reject a whole board as a contact array',async()=>{
 const [m,bm]=profiles
 await assert.rejects(m.validate((await bm.make()).bytes),{code:'GAUGE'})
 await assert.rejects(bm.validate((await m.make()).bytes),{code:'GAUGE'})
 await assert.rejects(m.validate((await moduleCard(30,'M')).bytes),{code:'GAUGE'})
})
