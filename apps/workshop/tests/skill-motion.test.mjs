import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {displacements} from '../lib/motion-space.js'
import {partPlan,bareParts} from '../../web/src/features/live/LivePartView.js'
import {inspect} from '../tools/ps/inspect.mjs'
import {checkTravel} from '../tools/ps/clearance.mjs'
test('world and drawing axes stay distinct, child releases compose once',()=>{
 const components=[{id:'fork',explode:[-2,4,9]},{id:'insert',parent:'fork',explode:[3,-1,7]}]
 assert.deepEqual(displacements({components}).get('insert'),[1,-3,16])
 assert.deepEqual(displacements({components,skill:{explodeSpace:'world'}}).get('insert'),[1,3,16])
})
const file=fileURLToPath(new URL('../products/03-arcana/product.json',import.meta.url))
test('optical carrier clears PCB throughout explosion, pull and bare use the same definition',{skip:!existsSync(file)},async()=>{
 const {p,meta}=await inspect(file)
 const spec=[{axis:'Y',low:'pcb',high:'guide',min:0,open:24}]
 const [gap]=checkTravel(p,meta,spec)
 assert.ok(gap.ok,JSON.stringify(gap))
 assert.ok(gap.samples.every((q,i,l)=>q>0&&(!i||q>l[i-1])))
 assert.equal(checkTravel({...p,explodeSpace:'drawing'},meta,spec)[0].ok,false)
 const guide=p.components.find(q=>q.id==='guide'),model={...p,skill:{explodeSpace:'world',hide:p.views.hide}}
 const plan=partPlan(model,guide,'pull')
 assert.equal(plan.offset.guide[1],-24)
 assert.ok(plan.center[1]<guide.center[1])
 assert.ok(bareParts(model).has('guide'))
 assert.ok(!bareParts(model).has('pcb'))
})
