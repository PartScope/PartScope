import test from 'node:test'
import assert from 'node:assert/strict'
import { diagrams, reading } from '../src/features/atlas/power/library.js'
import { unitDiagram, phoneLayout, routePath, highlightRoute, examplesFor } from '../src/features/atlas/power/routes.js'
import { readInstalled } from '@partscope/store'
import products from '../src/platform/data.js'

function collisions(g){
 const issues=[]
 for(const l of g.links){
 const pts=Array.from(routePath(g,l).matchAll(/([ML])(-?[\d.]+) (-?[\d.]+)/g),([,,x,y])=>[+x,+y])
 assert.ok(pts.length>=2, '连线缺端点 '+l.from+' → '+l.to)
 for(let i=1;i<pts.length;i++){
   let [x,y]=pts[i-1], [u,v]=pts[i]
   if(x!==u&&y!==v)issues.push(l.from+'-'+l.to+':diagonal')
   for(const n of g.nodes){
    if(Math.max(x,u)>n.x-72&&Math.max(y,v)>n.y-42&&Math.min(x,u)<n.x+72&&Math.min(y,v)<n.y+42)issues.push(l.from+'-'+l.to+':'+n.id)
   }
 }
 }
 return issues
}
const check=g=>{
 const ids=g.nodes.map(n=>n.id)
 assert.equal(ids.length,new Set(ids).size,g.id)
 for(const n of g.nodes){
   assert.ok(n.x>=73 && n.y>=43 && n.x+73<=(g.width||1124) && n.y+43<=(g.height||448),g.id+':'+n.id)
   assert.ok(!g.nodes.some(o=>o!==n&&Math.abs(o.x-n.x)<146&&Math.abs(o.y-n.y)<86),g.id+' 的节点重叠 '+n.id)
   assert.ok(highlightRoute(g,n.id).ids.has(n.id))
 }
 assert.deepEqual(collisions(g),[],g.id+(g.phone?' 手机':' 桌面'))
}
test('电源架构图的部件和连线在桌面和手机布局均可读',()=>{
 assert.ok(diagrams.length>=16)
 assert.equal(new Set(diagrams.map(d=>d.id)).size,diagrams.length)
 for(const g of diagrams) {
   assert.ok(g.refs.length && g.refs.every(k=>reading[k]?.[1]?.startsWith('https://')))
   check(g)
   check(phoneLayout(g))
 }
})
test('无桥输入不会串接额外桥堆，调节信号不能作为主功率来源',()=>{
 const g=unitDiagram({
    nodes:'ac filter pfc bulk llc isolate sync bus low outputs sb control fan'.split(' ').map(id=>({id})),
    links:[{from:'ac',to:'filter'},{from:'filter',to:'pfc'},{from:'pfc',to:'bulk'},{from:'bulk',to:'llc'},
     {from:'llc',to:'isolate'},{from:'isolate',to:'sync'},{from:'sync',to:'bus'},{from:'bus',to:'outputs'},
     {from:'bus',to:'low'},{from:'low',to:'outputs'},{from:'bulk',to:'sb'},{from:'sb',to:'outputs'},
     {from:'control',to:'llc',kind:'control'},{from:'control',to:'pfc',kind:'control'},{from:'bus',to:'fan'}]
 })
 assert.ok(g.combined)
 assert.ok(!g.nodes.some(n=>n.id==='rectify'))
 const main=highlightRoute(g,'llc')
 assert.ok(main.ids.has('pfc')&&!main.ids.has('control'))
 assert.equal(examplesFor([{id:'pfc',label:'GaN 图腾柱 PFC'}],'pfc')[0],'totem')
 assert.equal(examplesFor([{id:'llc',label:'半桥 LLC'}],'llc')[0],'half')
 check(g);check(phoneLayout(g))
})
for(const p of products.filter(p=>p.type===6&&p.viewerUrl)){
 test('机型图沿用交付包，不增添连线 · '+p.name,()=>{
   const {power,data}=JSON.parse(readInstalled(p.viewerUrl))
   const g=unitDiagram(power)
   assert.ok(g?.nodes.length)
   for (const n of g.nodes) assert.ok(n.parts.length&&n.parts.every(id=>data.components.some(c=>c.id===id)),p.id+' '+n.id)
   assert.deepEqual(g.links.map(l=>[l.from,l.to]),power.links.map(l=>[l.from,l.to]))
   check(g);check(phoneLayout(g))
 })
}
