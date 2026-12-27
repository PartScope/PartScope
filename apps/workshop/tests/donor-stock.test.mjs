// Isolated synthetic measurements. No access to a production library,
// source image, worker, approval, or product model.
import test from 'node:test'
import assert from 'node:assert/strict'
import {temporary} from './support.mjs'
import {Library} from '../engine/library.mjs'
import {toolsFor} from '../engine/stock/tools.mjs'
import {meshInfo,StockMesh,normalizeGLB} from '../engine/stock/shape.mjs'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {sha,hash} from '../engine/util.mjs'
import {fits,groupsOf,preparePackage,verifyPackage} from '../engine/crew/donor/package.mjs'
import {ledger,offer,bind,prepare,snapshot,verifyLedger} from '../engine/crew/donor/stock-ledger.mjs'
import {donorStockTools,donorStockState,donorStockResult} from '../engine/crew/donor/stock.mjs'
import {donorLayer,donorOverlay} from '../engine/crew/donor/overlay.mjs'
import {toolbox} from '../engine/crew/host.mjs'

const id='stock-test',session='stock-fixture',grant={id,job:'offline-test',proof:hash('test')}
const base={proof:'tt-09',sourceHash:hash('fixture-only'),sourceBox:[25,34,66,78],side:'back',shape:'rect',
 x:27,y:16,z:-.615,zBasis:'seat',angle:0,d:null,uncertainty:{xy:.17,z:null,height:null},level:'inferred'}
const sample={
 proof:hash('test-points'),registration:hash('test-map'),limits:['仅用虚拟夹具'],unresolved:['保留未见面'],
 frame:{size:[133,43,7],left:0,right:133,top:10,bottom:43,face:'back',seatZ:-.615},
 parts:[
  {...base,id:'P1',w:.5,h:1,category:'capacitor',package:'chip'},
  {...base,id:'D1',x:56,w:8.4,h:10.7,category:'dram',package:'bga'},
  {...base,id:'D2',x:72,w:8.41,h:10.65,category:'dram',package:'bga'}
 ],
 zones:[{id:'opening',shape:'circle',x:10,y:39,r:.7}]
}
function fixture(t){
 const tmp=temporary('stock-operator'),lib=new Library(tmp.dir),m=structuredClone(sample)
 t.after(()=>{lib.close();tmp.dispose()})
 const run=(who=session,project=id)=>{
  const tool=toolsFor(lib,{session:who,project,allowRemote:false,allowWrite:true,allowAdd:true})
  return async(n,q)=>{
   const r=await tool.invoke(n,q)
   if(!r.ok)throw Error(r.data.error)
   return r.data
  }
 }
 const call=run()
 const open=()=>ledger(lib,id,grant,m)
 const search=fn=>(fn||call)('model_search',{q:'0402',origin:'library'})
 const view=k=>call('model_preview',{key:k})
 const pick=(g,o,turn)=>({groups:[g.group],key:o.key,expected:o.sha256,turn})
 const lock=(stamp,...items)=>bind(open(),session,{stamp,items})
 const stage=async()=>{
  await search()
  const {stamp,groups:[cap,body]}=offer(open())
  const standard=cap.options[0]
  await view(standard.key)
  const r=await prepare(open(),session,body.group,.90)
  const args={ticket:r.ticket,expected:r.sha256,review:'合成夹具的无字可见封装，仅用于几何验证'}
  await assert.rejects(call('model_add',args),/预览|查看/)
  const q=await view(r.ticket)
  assert.equal(q.sha256,r.sha256)
  const registered=await call('model_add',args)
  assert.equal(registered.key,r.key)
  return {stamp,cap,body,standard,record:r,items:[pick(cap,standard),pick(body,r)]}
 }
 return {lib,m,run,call,open,search,view,pick,lock,stage}
}

test('real library search and preview, explicit neutral add, shared 1:1 lock and independent placement replay',async t=>{
 const {lib,m,open,lock,stage}=fixture(t)
 const {stamp,cap,body,standard,record,items}=await stage()
 assert.deepEqual([cap.owners,body.owners],[['P1'],['D1','D2']])
 assert.equal(standard.key,'kicad.c-0402@1.0.0')
 assert.equal(standard.turn,90)
 assert.equal(record.footprint,'VISIBLE-mould-dark-8.4x10.65x0.9')
 assert.ok(body.height.examples.length)
 assert.ok(!JSON.stringify(body.height.examples).includes('mpn'))
 const result=lock(stamp,...items)
 assert.equal(result.placements,3)
 assert.equal(result.library,2)
 assert.equal(result.progress,1)
 assert.equal((await prepare(open(),session,body.group,1)).existing,true)
 lib.db.exec('PRAGMA query_only=ON')
 const stock=await verifyLedger(open())
 assert.equal(stock.bytes.size,2)
 assert.equal(stock.proof,result.stamp)
 assert.deepEqual(stock.unresolved,m.unresolved)
 assert.deepEqual(stock.parts.map(p=>[p.id,p.x,p.y,p.level]),m.parts.map(p=>[p.id,p.x,p.y,'inferred']))
 const [first,next,other]=stock.parts
 assert.equal(first.angle,90)
 assert.deepEqual([first.w,first.h,first.d],[1,.5,.5])
 assert.equal(next.stockKey,other.stockKey)
 assert.equal(next.stockModel,sha(stock.bytes.get(record.key)))
 assert.equal(next.z+next.d/2,m.frame.seatZ)
 assert.equal(next.zBasis,'center')
 assert.deepEqual(next.delta,[0,-.05])
 assert.deepEqual(other.delta,[-.01,0])
 assert.equal(next.measured.h,10.7)
 assert.deepEqual(next.sourceBox,m.parts[1].sourceBox)
 for(const r of stock.locks){
  const info=await meshInfo(stock.bytes.get(r.key))
  assert.equal(info.images,0)
  assert.deepEqual(info.size,r.size)
  assert.ok(!r.mpn&&!r.pins&&!r.marking)
 }
 assert.deepEqual(lib.ids(),[])
})

test('a foreign project, different session, missing preview, guessed turn and stale SHA cannot lock',async t=>{
 const {run,open,lock,pick,search,view}=fixture(t)
 const remote=run('other','other')
 await search(remote)
 const {stamp,groups:[g,h]}=offer(open())
 const r=g.options[0],choice=pick(g,r)
 await remote('model_preview',{key:r.key})
 await assert.rejects(prepare(open(),session,h.group,1),/检索|model_search/)
 assert.throws(()=>lock(stamp,choice),/检索|model_search/)
 await search()
 await run('other2',id)('model_preview',{key:r.key})
 assert.throws(()=>lock(stamp,choice),/预览/)
 await view(r.key)
 assert.throws(()=>lock(stamp,{...choice,expected:hash('wrong')}),/SHA/)
 assert.throws(()=>lock(stamp,pick(g,r,0)),/尺寸|封装|类别|外形/)
 assert.throws(()=>lock(stamp,choice,choice),/重复/)
 assert.throws(()=>lock(stamp,pick(h,r)),/实测|外形/)
 assert.equal(snapshot(open()).locked,0)
 lock(stamp,choice)
 assert.throws(()=>lock(stamp,choice),/更新/)
 await assert.rejects(verifyLedger(open()),/未锁定/)
})

test('tampered receipts, source revision and changed traces invalidate the lock; views never resurrect deleted data',async t=>{
 const {lib,m,open,stage,lock}=fixture(t)
 const {stamp,items}=await stage()
 lock(stamp,...items)
 const v=open(),before=lib.cache(v.key)
 const changed=structuredClone(before)
 changed.entries[1].turn=90
 lib.cache(v.key,changed)
 assert.throws(()=>open(),/内容|版本/)
 lib.cache(v.key,before)
 m.proof=hash('new observation')
 assert.equal(snapshot(open()).parts.length,0)
 assert.deepEqual(lib.cache(v.key),before)
 m.proof=sample.proof
 lib.db.prepare("DELETE FROM stock_traces WHERE job=? AND action='model_preview'").run(session)
 await assert.rejects(verifyLedger(open()),/预览/)
})

test('component collisions and measured hole keepouts reject a multi-group update atomically',async t=>{
 const {m,open,lock,stage}=fixture(t)
 const {stamp,items}=await stage()
 m.zones[0].x=56;m.zones[0].y=16
 assert.throws(()=>lock(stamp,...items),/禁放区/)
 m.zones=[]
 m.parts[2].x=60
 assert.throws(()=>lock(stamp,...items),/重叠/)
 assert.equal(snapshot(open()).parts.length,0)
 m.parts[2].x=70
 m.frame.seatZ=.615
 assert.throws(()=>lock(stamp,...items),/落板/)
})

test('vendor-specific art, hidden pins, front face or unjustified device claims cannot be substituted for an anonymous package',async t=>{
 const {lib}=fixture(t)
 const p=sample.parts[1],[g]=groupsOf([p])
 const r=await preparePackage(lib,session,g,.91)
 assert.equal(fits(p,r),true)
 for(const change of [{mpn:['other-code']},{images:1},{pins:84},{revision:'other'},{mount:'tht'},
  {id:'local.not-the-same-model'},{footprint:'a different device'},{license:'needs-review'}]){
  assert.equal(fits(p,{...r,...change}),false)
 }
 for(const changes of [{side:'front'},{level:'verified'},{proof:'n3d-05'},{zBasis:'center'}]){
  assert.throws(()=>groupsOf([{...p,...changes}]),/实测/)
 }
 await assert.rejects(preparePackage(lib,session,g,3),/高度/)
 await assert.rejects(verifyPackage(lib,{...r,original:lib.put(Buffer.from('another byte stream'))},p),/重放/)
})

test('old single-body LED and diffusing lens have separate version keys, deterministic geometry and two exact hashes',async t=>{
 const {lib}=fixture(t),p={...base,id:'L0',w:3.1,h:1.5,category:'led',package:'led'}
 const [g]=groupsOf([p]),d=.94
 const next=await preparePackage(lib,session,g,d)
 assert.equal(next.version,'2.0.0')
 assert.equal(next.revision,'PartScope/visible-package/2')
 assert.equal((await meshInfo(await verifyPackage(lib,next,p))).materials,2)
 // Recreate a first-generation test coupon without invoking the new
 // generator. Fitting a v2 body in this record must never pass replay.
 const revision='PartScope/visible-package/1',size=[p.w,p.h,d]
 const stem='local.visible-lens-'+hash([revision,'lens','white',size.join('x')]).slice(0,20)
 const geometry=new RoundedBoxGeometry(p.w,p.h,d,2,Math.min(.11,p.h*.064,d*.16))
 geometry.translate(0,0,d/2)
 const {position,normal}=geometry.attributes,mesh=new StockMesh()
 mesh.add('white',position.array,normal.array,Array.from({length:position.count},(_,i)=>i))
 geometry.dispose()
 const first=(await mesh.write()).bytes,bytes=(await normalizeGLB(first)).bytes
 const old={...next,id:stem,key:stem+'@1.0.0',version:'1.0.0',revision,original:lib.put(first),model:lib.put(bytes),...await meshInfo(bytes)}
 assert.notEqual(old.id,next.id)
 assert.notEqual(old.original,next.original)
 assert.notEqual(old.model,next.model)
 assert.equal((await meshInfo(await verifyPackage(lib,old,p))).materials,1)
 for(const [model,wrong] of [[old,next],[next,old]]){
  await assert.rejects(verifyPackage(lib,{...model,original:wrong.original},p),/重放/)
  await assert.rejects(verifyPackage(lib,{...model,model:wrong.model,triangles:wrong.triangles},p),/重放/)
  assert.equal(fits(p,{...model,revision:wrong.revision}),false)
 }
})

test('generic shapes replay from their physical sizes without SKU, face art, ball layout or family text',async t=>{
 const {lib}=fixture(t)
 const cases=[['dram',8.9,10.2,.936],['passive',.31,.65,.29],['led',3.2,1.2,1.05],['testpoint',.66,.66,.06],
  ['inductor',1.9,2.54,1.05],['pad',1.37,.71,.035],['resistor',.41,.21,.13],['capacitor',.82,1.36,.45]]
 for(const [category,w,h,d] of cases){
  const p={...base,id:'U8',category,w,h,shape:category==='testpoint'?'circle':'rect'}
  const [g]=groupsOf([p]),r=await preparePackage(lib,session,g,d)
  const bytes=await verifyPackage(lib,r,p)
  assert.equal(sha(bytes),r.model)
  assert.equal(r.images,0)
  assert.ok(r.size.every((x,i)=>Math.abs(x-[w,h,d][i])<.00002))
  assert.equal(r.pins,null)
  assert.ok(!r.title.includes('U8')&&!r.footprint.includes('U8'))
  assert.equal(r.footprint.includes('tt-09'),false)
 }
})

test('the worker has only measured-group operations; wrong role, guessed dimensions and unverified source grants are rejected',async t=>{
 const {lib}=fixture(t),ctx={id,lib,session,role:'donorStock',order:{id,key:grant.job,donor:{grant}},
  valid(){},serialize:fn=>fn()}
 Object.assign(ctx,toolbox(ctx))
 assert.throws(()=>donorStockTools({...ctx,role:'model'}),/本单选型/)
 assert.throws(()=>donorStockTools({...ctx,order:{...ctx.order,key:'not-this-order'}}),/本单选型/)
 donorStockTools(ctx)
 assert.deepEqual(ctx.catalog.declarations.map(d=>d.name),['donor_stock','donor_package','donor_lock','donor_stock_verify'])
 const call=(tool,args)=>ctx.catalog.reply({tool,arguments:args,callId:hash([tool,args])})
 const denied=await call('donor_package',{group:'g-000000000000',height:1,width:11,sku:'not-permitted'})
 assert.equal(denied.success,false)
 const before=lib.db.prepare('SELECT total_changes() n').get().n
 lib.db.exec('PRAGMA query_only=ON')
 assert.equal((await call('donor_stock',{})).success,false)
 assert.equal((await call('donor_stock_verify',{})).success,false)
 assert.equal(donorStockState(lib,id,grant).progress,0)
 assert.equal((await donorStockResult(lib,id,grant)).ok,false)
 assert.equal(lib.db.prepare('SELECT total_changes() n').get().n,before)
 assert.equal(donorOverlay(lib,id,{order:{key:'foreign'},donor:{grant}}).state,'stale')
})

test('the inferred image layer keeps the donor pixel frame separate from the target assembly and rejects mismatched pictures',()=>{
 const source={id:'tt-09',hash:base.sourceHash,level:'inferred',role:'layout',width:160,height:100,
  transform:{usage:'layout',mmToPX:[1,0,0,0,1,0,0,0,1]}}
 const m={...sample,phase:'annotate',progress:.5,inventory:{},issues:[],level:'inferred',source,
  frame:{...sample.frame,edgeX:66.5,pcbWidth:133},unresolved:[{region:'R01',detail:'只见反光'}],
  parts:[{...sample.parts[1],name:'大型封装',sourceBox:[72,21,10,12]}],
  zones:[{...base,id:'B1',shape:'circle',kind:'bore',category:'hole',x:10,y:39,r:.7,sourceBox:[122,3,2,2]}]}
 const r=donorLayer('fixture-run',m)
 assert.equal(r.kind,'donor')
 assert.equal(r.state,'draft')
 assert.equal(r.level,'inferred')
 assert.deepEqual(r.parts[0].px,[77,27])
 assert.deepEqual(r.parts[0].mm,[56,16])
 assert.equal(r.parts[0].level,'inferred')
 assert.equal(r.zones[0].radius,.7)
 assert.deepEqual(r.zones[0].px,[123,4])
 assert.equal(r.sources[0].image,'/api/crew/fixture-run/donor-image?source=tt-09&hash='+source.hash)
 assert.deepEqual(r.missing,[...sample.limits,'R01 · 只见反光'])
 assert.notEqual(r.version,donorLayer('fixture-run',{...m,proof:hash('other observation')}).version)
 assert.throws(()=>donorLayer('../other',m))
 assert.throws(()=>donorLayer('fixture-run',{...m,source:{...source,role:'edge-only'}}),/标定/)
 assert.throws(()=>donorLayer('fixture-run',{...m,source:{...source,hash:hash('wrong image')}}),/实测/)
 assert.throws(()=>donorLayer('fixture-run',{...m,parts:[{...m.parts[0],sourceBox:[1,1,3,3]}]}),/实拍/)
})
