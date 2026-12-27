import test from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry,Vector3} from 'three'
import {throughFace,shieldFit,requireShieldFit} from '../engine/crew/panel/shield-fit.mjs'

// Synthetic translated boxes. Both orders of indices and a view offset are
// present so the fixture also catches the metre-to-mm and board-Y transforms.
function specimen(xOffset){
 const blocks=[],nodes=[],meshes=[],accessors=[],bufferViews=[],parts=[]
 let length=0
 function push(values,type,componentType){
  const bufferView=bufferViews.push({buffer:0,byteOffset:length,byteLength:4+values.byteLength})-1
  blocks.push(Buffer.alloc(4),Buffer.from(values.buffer,values.byteOffset,values.byteLength))
  length+=4+values.byteLength
  return accessors.push({bufferView,type,componentType,byteOffset:4,count:values.length/(type==='SCALAR'?1:3)})-1
 }
 function cube(id,kind,x,y,z,w,h,d,reverse=false){
  const g=new BoxGeometry(w/1000,h/1000,d/1000)
  const POSITION=push(g.attributes.position.array,'VEC3',5126)
  const indices=reverse?push(Uint32Array.from(g.index.array).reverse(),'SCALAR',5125):push(g.index.array,'SCALAR',5123)
  const mesh=meshes.push({primitives:[{attributes:{POSITION},indices}]})-1
  nodes.push({name:'mesh '+mesh,extras:{partscopeId:id},translation:[x/1000,y/1000,z/1000],mesh})
  parts.push({id,kind,physical:true})
  g.dispose()
 }
 cube('IO_SHIELD','panel',-90,-20,-17,1,7,5)
 cube('WIFI_SCREWS','fitting',-90+xOffset,-19,-18,1,2,1,true)
 cube('Far','fastener',80,-18,0,.8,1,2)
 cube('OutsideScope','pin',-89.8,-20,-16,.9,1.2,1.3)
 parts.push({id:'OLD_SCREW',physical:false})
 const data={asset:{version:'2.0'},buffers:[{byteLength:length}],scenes:[{nodes:nodes.map((_,i)=>i)}],scene:0,nodes,meshes,accessors,bufferViews}
 let head=Buffer.from(JSON.stringify(data))
 head=Buffer.concat([head,Buffer.alloc((4-head.length%4)%4,32)])
 const total=28+head.length+length
 const bytes=Buffer.concat([Buffer.from(new Uint32Array([0x46546c67,2,total,head.length,0x4e4f534a]).buffer),head,Buffer.from(new Uint32Array([length,0x004e4942]).buffer),...blocks])
 return [bytes,{parts},{width:200,height:300}]
}
const points=(...p)=>p.map(a=>new Vector3(...a))
test('shield surfaces require a crossing segment and support reversed normals',()=>{
 const face=points([0,0,0],[2,0,0],[0,2,0])
 const other=points([.2,.3,-1],[.2,.3,1],[.2,1,0])
 assert.deepEqual(throughFace(face,other),[.2,.65,0])
 assert.deepEqual(throughFace(other.reverse(),face.reverse()),[.2,.65,0])
 assert.equal(throughFace(face,face),undefined)
 assert.equal(throughFace(face,points([.2,.3,0],[.2,.3,1],[.2,1,0])),undefined)
 assert.equal(throughFace(face,points([1.8,1.4,-1],[1.8,1.4,1],[1.8,1.6,0])),undefined)
})
test('rear fastener crosses a folded shield by 38 microns and reports coordinates on the board',()=>{
 const a=specimen(.962)
 const check=shieldFit(...a)
 assert.equal(check.hardware,2)
 assert.equal(check.conflicts.length,1)
 const {part,crossings,samples}=check.conflicts[0]
 assert.equal(part,'WIFI_SCREWS')
 assert.ok(crossings>0)
 assert.ok(samples.every(([x,y,z])=>Math.abs(x-10.5)<.00002&&y>=168&&y<=170&&z>=-18.5&&z<=-17.5))
 assert.throws(()=>requireShieldFit(...a),/IO_SHIELD.*WIFI_SCREWS.*mm/)
})
test('exact contact, a small clearance and no physical shield remain valid',()=>{
 for(const x of [1,1.002,1.1]){
  const a=specimen(x)
  assert.deepEqual(requireShieldFit(...a).conflicts,[])
  a[1].parts[0].physical=false
  assert.equal(requireShieldFit(...a),undefined)
 }
})
test('missing physical mesh cannot silently clear the measurement',()=>{
 const a=specimen(2)
 a[1].parts.push({id:'Missing',kind:'fastener',physical:true})
 assert.throws(()=>requireShieldFit(...a),/装配网格缺件 Missing/)
})
