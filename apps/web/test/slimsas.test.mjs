import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readInstalled} from '@partscope/store'
import products from '../src/platform/data.ts'
import {sessionFor} from '@partscope/renderer/boards/board'
import {planForView} from '@partscope/renderer/boards/trace-layout'
import {signalWidth,slimBank} from '@partscope/renderer/boards/connector-view'
import {cpuOverview} from '@partscope/renderer/boards/overview'

const rom=products.find(p=>p.id==='romed4id-2t')
const d=JSON.parse(readInstalled(rom.viewerUrl)).profile
const from=values=>sessionFor(d,{values})
const count=(p,pci)=>p.links.filter(l=>l.pcie===pci).reduce((n,l)=>n+l.paths.length,0)
const six=['slim1','slim2','slim3','slim4','slim5','slim6']
test('a dedicated group of native ports remains reachable next to a separate SlimSAS bank',()=>{
 const s=from()
 const native=['m1']
 const def={...s.def,routes:{...s.def.routes,sata:native}}
 const p=planForView({...s,def},'sata')
 assert.equal(p.slimSata,false)
 assert.deepEqual(p.links.map(l=>l.key),native)
 assert.equal(p.frameKeys,null)
 assert.equal(planForView(s,'sata').slimSata,true)
})
test('ROMED4ID-2T · 手册 1.7 的 G1、G2、G3 各连接两个不同的 8i 座',()=>{
 const s=from(),bank=slimBank(s),overview=planForView(s,'cpu')
 assert.deepEqual(bank.keys,six)
 assert.deepEqual(bank.dual,six.slice(0,2))
 assert.equal(overview.branch.value,'expansion')
 assert.deepEqual(overview.links.map(l=>l.key),['peg','m1',...six])
 assert.equal(count(overview,true),68)
 assert.equal(overview.tags.filter(t=>t.connector).length,6)
 assert.equal(count(planForView(s,'cpu',0,'peg'),true),16)
 assert.equal(count(planForView(s,'sata'),true),16)
 const lanes=['G3 [0–7]','G2 [0–7]','G2 [8–15]','G3 [8–15]','G1 [0–7]','G1 [8–15]']
 for(const [i,k] of six.entries()){
  assert.equal(s.edges[k].parent,'cpu')
  assert.equal(s.edges[k].part,k)
  assert.equal(s.edges[k].title,k.toUpperCase()+' · '+lanes[i])
  const end=d.parts.find(p=>p.id===k).anchor
  const paths=overview.links.find(l=>l.key===k).paths
  assert.equal(paths.length,8)
  // All eight must land on the corresponding connector, not just the first.
  for(const row of paths){
   const [x,y]=row.at(-1)
   assert.ok(Math.hypot(x-end[0],y-end[1])<4,k+' endpoint')
  }
 }
})
test('54 种模式逐口检查 · 空置、八路 SATA、PCIe ×8 的图和追踪线一致',()=>{
 assert.equal(d.variants.length,54)
 for(const {when} of d.variants){
  const s=from(when),bank=slimBank(s),o=planForView(s,'cpu')
  const total=32+8*[when.slim1,when.slim2].filter(a=>a==='pcie').length
  const sata=8*[when.slim1,when.slim2].filter(a=>a==='sata').length
  const gen4=16+total+(when.m1==='nvme'?4:0)
  assert.equal(count(o,true),gen4)
  assert.equal(count(o,false),sata+(when.m1==='sata'?1:0))
  assert.equal(cpuOverview(s).bars.reduce((n,[,w])=>n+w,0),gen4)
  assert.equal(bank.sata,sata);assert.equal(bank.pci,total)
  for(const p of [planForView(s,'slim'),planForView(s,'cpu',0,'slim')]){
   assert.equal(count(p,true),total)
   assert.equal(count(p,false),sata)
   assert.equal(p.tags.length,6-bank.empty)
   for(const k of six){
    const edge=s.edges[k],n=when[k]==='off'?0:8
    assert.equal(signalWidth(d,edge),n)
    assert.equal(p.links.find(l=>l.key===k)?.paths.length||0,n)
    const e=planForView(s,'cpu',0,k)
    assert.equal(e.branch.value,k)
    assert.equal(e.links[0]?.paths.length||0,n)
    assert.equal(planForView(s,k).links[0]?.paths.length||0,n)
    if(n)assert.equal(e.links[0].speed,when[k]==='sata'?'SATA':'G4')
   }
  }
 }
})
