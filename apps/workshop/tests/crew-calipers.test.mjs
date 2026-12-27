import test from 'node:test'
import assert from 'node:assert/strict'
import {projectedEnvelope} from '../engine/crew/evidence/photogrammetry.mjs'

function pose(yaw,pitch,depth,parallel=false){
 const C=Math.cos(yaw),S=Math.sin(yaw),c=Math.cos(pitch),s=Math.sin(pitch)
 function snap(x,y,z=0){
  const X=C*x+S*z,Y=s*S*x+c*y-s*C*z,Z=-c*S*x+s*y+c*C*z
  const scale=parallel?9:2460/(260+Z)
  return [800+scale*X,700+scale*Y]
 }
 return {size:[1600,1400],match:[[-64,-22],[64,-22],[64,22],[-64,22],[25,3],[3,14]].map(([x,y])=>[[800+9*x,700+9*y],snap(x,y)]),
  rays:[-22,22].map(y=>[snap(64,y),snap(64,y,depth)])}
}
const params={reference:120,span:[[260,801],[1340,801]],outline:[[224,502],[1376,898]]}
for(const parallel of [true,false]){
 test('exterior caliper with two '+(parallel?'orthographic':'perspective')+' views and multiple rays',()=>{
  const r=projectedEnvelope({...params,views:[pose(.6,-.38,7.8,parallel),pose(-.75,-.28,7.8,parallel)]})
  assert.equal(r.consistent,true)
  assert.equal(r.depth,7.8)
  assert.deepEqual([r.width,r.height],[128,44])
  assert.equal(r.checks[1].method,parallel?'parallel':'perspective')
 })
}
test('conflicting depth samples cannot provide envelope thickness',()=>{
 const a=pose(.82,.31,7.8),b=pose(-.55,.27,10)
 assert.equal(projectedEnvelope({...params,views:[a,b]}).depth,null)
 b.rays[0].reverse()
 assert.equal(projectedEnvelope({...params,views:[a,b]}).checks[1].usable,false)
 assert.throws(()=>projectedEnvelope({...params,span:[[777,99],[838,109]],views:[a,b]}))
})
