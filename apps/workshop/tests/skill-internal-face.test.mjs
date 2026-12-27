import test from 'node:test'
import assert from 'node:assert/strict'
import {sceneFor} from '../tools/ps/product-view.mjs'

const components = [
  {id:'armor',center:[12,10,3],size:[24,20,1.5]},
  {id:'package',side:'back',center:[12,10,-1],size:[10,11,1]},
]
const scene = options => sceneFor({
  category:'ram',components,
  views:{hide:['armor'],focus:['package'],...options},
},components)

test('internal view opens on the populated rear face and retains its hide list', () => {
  const {views,markers,shots}=scene({insideBack:true})
  assert.ok(views.inside.direction[2]<0)
  assert.equal(views.inside.yaw,views.back.yaw)
  assert.deepEqual(views.inside.hidden,['armor'])
  assert.ok(markers.find(m=>m.part==='package').rear)
  assert.ok(shots.package.main.direction[2]<0)
})

test('front default and explicit camera presets are preserved', () => {
  assert.ok(scene({}).views.inside.direction[2]>0)
  const inside={view:'inside',direction:[0,.7,-1],hidden:['armor'],yaw:160}
  assert.deepEqual(scene({insideBack:true,camera:{inside}}).views.inside,inside)
})
