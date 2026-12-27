import test from 'node:test'
import assert from 'node:assert/strict'
import {Document,NodeIO} from '@gltf-transform/core'
import {componentIO} from '../tools/ps/precision.mjs'
test('毫米装配经标准 GLB 导出回读后保留 4.5 μm 局部平移',async()=>{
 const doc=new Document(),scene=doc.createScene()
 const parent=doc.createNode('board').setTranslation([.005,-.003,.007])
 const child=doc.createNode('mask').setTranslation([.00000735,0,-.0000045])
 scene.addChild(parent)
 parent.addChild(child)
 parent.addChild(doc.createNode('identity'))
 const io=componentIO()
 const bytes=await io.writeBinary(doc)
 const target=await new NodeIO().readBinary(bytes)
 const result=target.getRoot().listNodes()
 assert.deepEqual(result[1].getTranslation(),child.getTranslation())
 assert.deepEqual(result[1].getWorldMatrix(),child.getWorldMatrix())
 assert.deepEqual(result[0].getTranslation(),parent.getTranslation())
 assert.equal((await io.writeJSON(doc)).json.nodes[2].translation,undefined)
})
