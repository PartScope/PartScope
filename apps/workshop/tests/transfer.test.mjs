// Local colour target. No real SKU, source photo or product database required.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFileSync,writeFileSync} from 'node:fs'
import sharp from 'sharp'
import {temporary} from './support.mjs'
import {Library} from '../engine/library.mjs'
import {design} from '../engine/project.mjs'
import {toolsFor} from '../engine/stock/tools.mjs'
import {sha,hash} from '../engine/util.mjs'
import {transferSources,checkPosition,exportTransfers} from '../engine/production/transfer.mjs'

const components=[['qfn',13.5,16,6,5,0,'U9'],['qfn',22,9,6,5,1,'U10']]
const meta={product:'plate-sample',project:'ink-sample',sku:'test-chip',layoutSHA256:hash(components)}
const order={...meta,format:'PartScope/transfer/1',art:{laser:{area:'face',marks:[
 {type:'legend',label:'QFN 48',ink:'#cccacc',family:'engraved',rect:[10,15,80,17]},
 {type:'circle',ink:'#aaaaaa',rect:[5,83,8,10]}]}},
 placements:components.map(([kind,x,y,w,h,side,ref],index)=>({
  index,ref,kind,at:[x,y],size:[w,h],side:side?'back':'front',angle:side?180:0,
  art:'laser',quality:'calibration',proof:[{source:'micro',box:[10,10,120,110]}]
 })),boardMarks:[]}
const raw={...meta,components,sources:{micro:{px:[450,350]}}}
test('ink refuses a mirrored face, unobserved character, shifted print or wrong sample',()=>{
 assert.equal(checkPosition(raw,order).placements.length,2)
 for(const modify of [
  o=>o.placements[0].at[0]+=.01,o=>o.placements[0].side='back',
  o=>o.placements.push(o.placements[0]),o=>o.placements[1].proof[0].box[2]=441,
  o=>o.art.laser.marks[0].scope='ambiguous',o=>o.art.laser.marks[0].type='trace',
  o=>o.placements[1].proof[0].source='other',o=>o.placements[1].ref='U11',
  o=>o.art.laser.area='die',o=>o.sku='other-model',o=>o.layoutSHA256='f'.repeat(64)
 ]){
  const sample=structuredClone(order)
  modify(sample)
  assert.throws(()=>checkPosition(raw,sample),String(modify))
 }
})
test('agent previews, checks in and exports the exact transparent master against the original survey',async()=>{
 const {dir,dispose}=temporary('transfers'),lib=new Library(dir),{project,product,sku}=meta
 try{
  const identity={sku,batch:'temporary',manufacturer:'test',name:'fixture'}
  lib.commit(design({id:product,identity,category:'gpu'}),0,'fixture')
  const doc=design({id:project,identity,category:'gpu'})
  doc.optics={sku,product,dies:[]}
  lib.commit(doc,0,'fixture')
  const source=await sharp({create:{width:450,height:350,channels:3,background:'#ec0000'}}).jpeg().toBuffer()
  const fname=join(dir,'input.json'),original=sha(source)
  writeFileSync(join(dir,original+'.jpg'),source)
  writeFileSync(fname,JSON.stringify({...raw,format:'PartScope/transfer-sources/1',sources:{
   micro:{px:[450,350],sha256:original,article:'https://example.org/lab',url:'https://example.org/lab.jpg'}
  }}))
  const {rev}=await transferSources(lib,fname,project,1)
  const agent=(session,scope={})=>toolsFor(lib,{project,recipeRev:rev,session,allowWrite:true,
   allowFactory:true,allowCheckin:true,allowReference:true,...scope})
  const a=agent('first'),invoke=(h,name,args={})=>h.invoke('model_ink_'+name,{rev,...args})
  assert.equal((await invoke(agent('read',{allowReference:false}),'catalog')).ok,false)
  const catalog=await invoke(a,'catalog')
  assert.equal(catalog.data.sources.micro.sha256,original)
  const preview=await invoke(a,'preview',{order})
  assert.ok(preview.ok,JSON.stringify(preview.data))
  assert.ok(preview.png.length>500)
  const expected=preview.data.stamp
  assert.equal(lib.head(project).rev,rev)
  assert.equal((await invoke(agent('second'),'checkin',{order,expected})).ok,false)
  const wrong=structuredClone(order)
  wrong.art.laser.marks[0].label='QFN 43'
  assert.equal((await invoke(a,'checkin',{order:wrong,expected})).ok,false)
  const saved=await invoke(a,'checkin',{order,expected})
  assert.equal(saved.ok,true,JSON.stringify(saved.data))
  assert.equal(saved.data.rev,rev+1)
  assert.throws(()=>exportTransfers(lib,project,rev,dir))
  const file=exportTransfers(lib,project,rev+1,dir)
  const bytes=readFileSync(join(dir,file.name+'.webp'))
  assert.equal(sha(bytes),file.image)
  const {data,info}=await sharp(bytes).raw().toBuffer({resolveWithObject:true})
  assert.equal(info.channels,4)
  let ink=0,paper=0
  for(let i=0;i<data.length;i+=4){
   if(!data[i+3]){paper++;continue}
   assert.ok((data[i]-data[i+1])*data[i+3]/255<12,'red appeared in composited foreground '+[...data.subarray(i,i+4)])
   ink++
  }
  assert(ink>100&&paper>ink)
  const atlas=JSON.parse(readFileSync(join(dir,product+'.json')))
  assert.deepEqual(atlas.placements.map(p=>p[5]),[0,1])
  assert.equal(atlas.table.length,1)
  assert.equal(atlas.table[0].count,2)
  assert.ok(atlas.table[0].w>120)
  assert.equal(sha(lib.get(original)),original)
  const changed=lib.read(project).doc
  changed.sources[0].quarantine=true
  lib.commit(changed,rev+1,'quarantine')
  assert.throws(()=>exportTransfers(lib,project,rev+2,dir),/隔离/)
 }finally{lib.close();dispose()}
})
