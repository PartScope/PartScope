// Disposable offline libraries only. This suite never resolves a production
// cell, opens a user project or runs scripts contained in a cell directory.
import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync,existsSync,symlinkSync,rmdirSync,linkSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {temporary} from './support.mjs'
import {article,offlineSources,views,fiducials,measurements,size} from './fixtures/crew-journey/reference.mjs'
import {Library,objects,verifyStorage} from '../engine/library.mjs'
import {newProject,edit} from '../engine/project.mjs'
import {sha,hash} from '../engine/util.mjs'
import {requireEntry} from '../engine/production/entry.mjs'
import {verification} from '../engine/crew/witness.mjs'
import {evidenceTools,verifyReadings} from '../engine/crew/evidence/index.mjs'
import {readingTools} from '../engine/crew/evidence/readings.mjs'
import {registeredReading} from '../engine/crew/evidence/reading-proof.mjs'
import {refreshBasis} from '../engine/crew/refresh.mjs'

const id='offline-board',product=article(true)
const witness='crew/verification/1/'+id,preview='render/live/2/'+id
const save=(file,data)=>writeFileSync(file,JSON.stringify(data,null,2))
const stored=file=>JSON.parse(readFileSync(file,'utf8'))
const local=(dir,fn)=>{
 const lib=new Library(dir)
 try{return fn(lib)}finally{lib.close()}
}
const copyObjects=(from,to,doc)=>{
 for(const key of objects(doc))assert.equal(to.put(from.get(key)),key)
}
const change=(lib,op,p={},bytes)=>edit(lib,id,op,{...p,rev:lib.head(id).rev},bytes)
function actor(lib,role,request,read){
 const actions=new Map()
 const ctx={lib,id,role,order:{id},read:()=>lib.read(id),change:(...args)=>change(lib,...args),
  signal:new AbortController().signal,reading:fn=>fn(),tool:(name,_,schema,fn)=>actions.set(name,p=>fn(schema.parse(p)))}
 evidenceTools(ctx,request)
 if(read)readingTools(ctx,read)
 return (name,input)=>actions.get(name)(input)
}
let seed,sample
before(async()=>{
 seed=temporary('refresh-seed')
 sample=new Library(seed.dir)
 const {request}=await offlineSources(product)
 newProject(sample,{id,category:'board',identity:product.identity})
 const collect=actor(sample,'official',request)
 const spec=await collect('evidence_capture',{url:product.url,role:'spec',owner:'maker',origin:'Offline transport',label:'QA dimensions',note:'Fictional calibration sheet'})
 for(const view of views)await collect('evidence_capture',{url:product.imageUrl(view),role:view==='bare'?'teardown':'photo',
   owner:'review',origin:'Offline synthetic camera',view,label:'Fixture '+view,note:'Synthetic QA only'})
 await change(sample,'board',{mode:'absent',note:'The offline coupon ships only with optical references.'})
 const facts=actor(sample,'facts',request)
 const source=spec.source.id
 await facts('evidence_dimensions',{source,quote:measurements,width:size[0],height:size[1],depth:size[2],note:'Calibration envelope on sheet.'})
 for(const [field,value,quote]of product.facts){
  const {candidate}=await facts('evidence_nominate',{field,value,quote,source})
  await facts('evidence_resolve',{candidate,quote,value,status:'accepted',reason:'Synthetic offline machine fixture for regression'})
 }
 for(const side of ['front','back']){
  const photo=sample.read(id).doc.sources.find(s=>s.view===side)
  const result=await actor(sample,'register')('evidence_register',{side,source:photo.id,points:fiducials(side==='back'),commit:true})
  assert(result.committed)
 }
 const gate=requireEntry(sample,id)
 assert(!gate.pending)
})

after(()=>{sample?.close();seed?.dispose()})
function prepare(t){
 const tmp=temporary('refresh-cell')
 const site=join(tmp.dir,'cell'),work=join(site,id),copy=join(work,'library')
 const manifestFile=join(site,'cell.json'),program=join(work,'builder.mjs'),artifact=join(work,'previous.glb')
 mkdirSync(work,{recursive:true})
 writeFileSync(program,"throw Error('Workers must not run during evidence refresh')")
 writeFileSync(artifact,'Local pending output')
 const lib=new Library(join(tmp.dir,'host')),old=sample.read(id).doc
 t.after(()=>{lib.close();tmp.dispose()})
 copyObjects(sample,lib,old)
 const head=lib.commit(old,0,'Old host evidence')
 const g=requireEntry(lib,id)
 const manifest={id,project:id,path:id+'/library',created:'2025-01-01T00:00:00Z',source:head.digest,gate:g.proof,align:g.align,fromRev:head.rev,base:11}
 save(manifestFile,manifest)
 const previous=local(copy,cell=>{
  copyObjects(lib,cell,old)
  const state=cell.commit(old,0,'Original copy')
  cell.cache(witness,{outcome:'continue',proof:g.proof,at:'old'})
  cell.cache(preview,{proof:g.proof,base:'',seq:11,job:'local drawing'})
  cell.cache('extra/local',{name:'worker-only catalogue'})
  return state
 })
 const logs=[]
 const ctx={id,lib,role:'annotate',order:{id},valid(){},read:()=>lib.read(id),event:e=>logs.push(e)}
 const refresh=(dir=copy,m=manifest)=>refreshBasis(ctx,site,dir,m)
 const last=()=>local(copy,cell=>cell.read(id))
 const confirm=()=>{
  const {proof}=requireEntry(lib,id)
  const result={proof,outcome:'continue',at:'current test observation'}
  lib.cache(witness,result)
  assert(verification(lib,id))
  return result
 }
 const addSource=async()=>{
  const buffer=Buffer.from('<!doctype html><html><head><title>QA observation</title></head><body><p>'+
   product.sku+' additional archive entry for a new offline calibration revision. New diameter, no live inventory.</p></body></html>')
  const meta={filename:'new-qa.html',origin:'In-memory test document',label:'Additional offline reference',owner:'review',role:'other'}
  return change(lib,'source',{meta},buffer)
 }
 return {tmp,site,copy,manifestFile,program,artifact,lib,manifest,ctx,previous,refresh,last,confirm,addSource,logs}
}

const stopped=(r,active=r.previous)=>{
 const now=r.last()
 assert.deepEqual([now.rev,now.digest],[active.rev,active.digest])
 assert.deepEqual(stored(r.manifestFile),r.manifest)
 assert.equal(r.logs.length,0)
}

test('a witness-only renewal preserves the current worker document, all other projects and an original Windows manifest path',async t=>{
 const r=prepare(t)
 const changed={...r.manifest,path:id+'\\library'}
 save(r.manifestFile,changed)
 const nextWitness=r.confirm()
 const before=local(r.copy,cell=>{
  const own=cell.read(id)
  own.doc.zoneNote='An independent worker is preparing a revised model'
  const retained=cell.commit(own.doc,own.rev,'Private working revision')
  newProject(cell,{id:'keep-local',category:'board',identity:{...product.identity,sku:'Different offline project'}})
  cell.cache('crew/verification/1/keep-local',{proof:'keep-local'})
  return {retained,sibling:cell.head('keep-local')}
 })
 const fresh=r.refresh(r.copy,changed)
 assert.equal(fresh.witness,hash(nextWitness))
 assert.equal(fresh.source,changed.source)
 assert.equal(fresh.gate,changed.gate)
 assert.equal(fresh.path,changed.path)
 assert.equal(fresh.base,changed.base)
 assert.deepEqual(stored(r.manifestFile),fresh)
 local(r.copy,cell=>{
  assert.equal(cell.read(id).digest,before.retained.digest)
  assert.equal(cell.head(id).rev,before.retained.rev)
  assert.equal(cell.read(id).doc.zoneNote,before.retained.doc.zoneNote)
  assert.deepEqual(cell.head('keep-local'),before.sibling)
  assert.deepEqual(cell.cache('crew/verification/1/keep-local'),{proof:'keep-local'})
  assert.deepEqual(cell.cache(witness),nextWitness)
  assert(verification(cell,id))
 })
 assert.deepEqual(r.refresh(r.copy,fresh),fresh)
 assert.equal(r.logs.length,1)
})

test('a changed witness immediately before publication rolls back both database writes and the project marker',async t=>{
 const r=prepare(t)
 await r.addSource()
 const current=r.confirm()
 const added=r.lib.read(id).doc.sources.at(-1).hash
 let count=0
 r.ctx.valid=()=>{
  if(++count===4)r.lib.cache(witness,{...current,at:'a later independent observation'})
 }
 assert.throws(()=>r.refresh(),/复核记录已变|重验/)
 assert.equal(count,4)
 assert(!local(r.copy,cell=>cell.present(added)))
 stopped(r)
 assert.equal(local(r.copy,cell=>cell.cache(witness)).at,'old')
})

test('an interrupted marker update leaves the original revision and worker catalog intact',async t=>{
 const r=prepare(t)
 await r.addSource()
 r.confirm()
 let count=0
 r.ctx.valid=()=>{
  if(++count===4)save(r.manifestFile,{...r.manifest,editedBy:'concurrent operator'})
 }
 assert.throws(()=>r.refresh(),/清单已变/)
 assert.equal(r.last().digest,r.previous.digest)
 assert.equal(stored(r.manifestFile).editedBy,'concurrent operator')
 assert.equal(local(r.copy,cell=>cell.cache(witness)).at,'old')
})

test('refresh rejects even a same-content shortcut when the private witness points at a changed basis',async t=>{
 const r=prepare(t)
 r.confirm()
 const other=local(r.copy,cell=>{
  const state=cell.read(id)
  state.doc.identity.scopeNote+=' Changed only in this worker.'
  return cell.commit(state.doc,state.rev,'Changed registration context')
 })
 assert.throws(()=>r.refresh(),/证据|复核|资料/)
 stopped(r,other)
 assert.equal(local(r.copy,cell=>cell.cache(witness)).at,'old')
})

test('an object-directory junction is rejected even when the redirected child does not exist yet',async t=>{
 const r=prepare(t)
 const host=join(r.tmp.dir,'foreign-object-dir')
 mkdirSync(host)
 const meta={filename:'photo-notes.txt',origin:'Offline reference',label:'Optical QA introduction',owner:'review',role:'other'}
 let digest,buffer,prefix
 for(let i=0;i<256;i++){
  buffer=Buffer.from('Synthetic calibration on '+product.sku+' for testing unavailable object directory '+i)
  digest=sha(buffer)
  prefix=join(r.copy,'objects',digest.slice(0,2))
  if(!existsSync(prefix))break
 }
 assert(!existsSync(prefix))
 await change(r.lib,'source',{meta},buffer)
 r.confirm()
 symlinkSync(host,prefix,process.platform==='win32'?'junction':'dir')
 try{assert.throws(()=>r.refresh(),/链接|副本/)}finally{process.platform==='win32'?rmdirSync(prefix):unlinkSync(prefix)}
 assert(!existsSync(join(host,digest)))
 stopped(r)
})

test('the new basis must be verified on the host before any update is possible',async t=>{
 const r=prepare(t)
 r.confirm()
 await r.addSource()
 assert.throws(()=>r.refresh(),/复核|变更|资料/)
 r.lib.cache(witness,{outcome:'repair',proof:requireEntry(r.lib,id).proof})
 assert.throws(()=>r.refresh())
 stopped(r)
 r.confirm()
 assert.throws(()=>r.refresh(r.copy,{...r.manifest,id:'other-board'}))
 stopped(r)
})

test('same order key with another hardware SKU or a signed local head cannot be overwritten',async t=>{
 const r=prepare(t)
 await r.addSource()
 r.confirm()
 const wrong=local(r.copy,cell=>{
  const {doc,rev}=cell.read(id)
  doc.identity.sku+='-alternate'
  return cell.commit(doc,rev,'Different product')
 })
 assert.throws(()=>r.refresh(),/型号|SKU|版本|副本/)
 stopped(r,wrong)
 const locked=local(r.copy,cell=>{
  const doc=cell.read(id,r.previous.rev).doc
  doc.approval={stamp:'locked-fixture'}
  return cell.commit(doc,wrong.rev,'Frozen local output')
 })
 assert.throws(()=>r.refresh())
 stopped(r,locked)
})

test('a mismatched parent directory cannot substitute the host or any unrelated library',async t=>{
 const r=prepare(t)
 await r.addSource()
 r.confirm()
 assert.throws(()=>r.refresh(r.lib.base))
 assert.throws(()=>r.refresh(join(r.tmp.dir,'cell-sibling',id,'library')))
 assert(!existsSync(join(r.tmp.dir,'cell-sibling')))
 stopped(r)
})

test('an unrelated library nested under the same site cannot be the target even with the same project ID and SKU',async t=>{
 const r=prepare(t)
 await r.addSource()
 r.confirm()
 const shadow=join(r.site,'different-branch','library')
 const stray=local(shadow,cell=>{
  copyObjects(sample,cell,r.previous.doc)
  return cell.commit(r.previous.doc,0,'A separate offline laboratory')
 })
 assert.throws(()=>r.refresh(shadow))
 assert.equal(local(shadow,cell=>cell.read(id)).digest,stray.digest)
 stopped(r)
})

test('a changed on-disk manifest invalidates an earlier argument even when the caller still passes the old object',async t=>{
 const r=prepare(t)
 await r.addSource()
 r.confirm()
 const current={...r.manifest,project:'other',path:'elsewhere/library'}
 save(r.manifestFile,current)
 assert.throws(()=>r.refresh())
 assert.equal(r.last().digest,r.previous.digest)
 assert.deepEqual(stored(r.manifestFile),current)
})

test('a corrupted newly supplied original fails before either revision or manifest changes',async t=>{
 const r=prepare(t)
 const updated=await r.addSource()
 r.confirm()
 const file=updated.doc.sources.at(-1).hash
 writeFileSync(r.lib.path(file),'Corrupt bytes')
 assert.throws(()=>r.refresh())
 stopped(r)
})

test('a corrupt host original cannot be rescued by an intact existing local object',async t=>{
 const r=prepare(t)
 const update=await r.addSource()
 r.confirm()
 const before=update.doc.sources.find(x=>x.view==='front').hash
 assert(local(r.copy,cell=>cell.present(before)))
 writeFileSync(r.lib.path(before),'Different bytes under an existing host key')
 assert.throws(()=>r.refresh())
 stopped(r)
})

test('a changed local package under an existing object digest cannot be overwritten or trusted',async t=>{
 const r=prepare(t)
 await r.addSource()
 r.confirm()
 const before=r.previous.doc.sources.find(x=>x.view==='back').hash
 const path=local(r.copy,cell=>cell.path(before))
 writeFileSync(path,'Damaged copy')
 assert.throws(()=>r.refresh())
 assert.equal(readFileSync(path,'utf8'),'Damaged copy')
 stopped(r)
})

test('the workshop ignores no symlink or hard link on a refresh destination',async t=>{
 const r=prepare(t)
 await r.addSource()
 r.confirm()
 const linked=join(r.tmp.dir,'linked-objects')
 const database=join(r.copy,'workshop.sqlite')
 const twin=join(r.tmp.dir,'another.sqlite')
 linkSync(database,twin)
 try{assert.throws(()=>r.refresh(),/链接|路径|副本|UNSAFE/)}finally{unlinkSync(twin)}
 stopped(r)
 const alias=join(r.site,'alias')
 symlinkSync(r.copy,alias,process.platform==='win32'?'junction':'dir')
 try{assert.throws(()=>r.refresh(alias))}finally{process.platform==='win32'?rmdirSync(alias):unlinkSync(alias)}
 stopped(r)
 mkdirSync(linked)
 const first=objects(r.previous.doc)[0]
 const object=local(r.copy,cell=>cell.path(first))
 const shadow=join(linked,'foreign')
 linkSync(object,shadow)
 try{assert.throws(()=>r.refresh())}finally{unlinkSync(shadow)}
 stopped(r)
})

test('a source revision changed while objects were staged must win over the in-flight refresh',async t=>{
 const r=prepare(t)
 await r.addSource()
 r.confirm()
 let checks=0
 r.ctx.valid=()=>{
  if(++checks===2){
   const {doc,rev}=r.lib.read(id)
   doc.zoneNote='Another host worker holds a newer basis'
   r.lib.commit(doc,rev,'Concurrent revision')
  }
 }
 assert.throws(()=>r.refresh(),/变|重验|重试|STALE/)
 stopped(r)
})

test('only verified blind-reading evidence for this document accompanies a refresh, not foreign receipts',async t=>{
 const r=prepare(t)
 await r.addSource()
 const get=async()=>{throw Error('No remote transport in this fixture')}
 const a=actor(r.lib,'facts',get,async(_,opts)=>{
  opts.event({type:'thread',thread:'1fa2453790abcdef',model:'gpt-6.3-astra'})
  return [{field:'1',value:product.sku,quote:product.sku}]
 })
 const source=r.lib.read(id).doc.sources.find(s=>s.view==='front').id
 const {rows}=await a('evidence_reading',{source,items:[{box:[108,30,390,35],reading:product.sku}]})
 await a('evidence_resolve',{candidate:rows[0].candidate,value:product.sku,region:rows[0].region,status:'accepted',reason:'Offline control of independent reader receipt'})
 const {doc}=r.lib.read(id)
 const f=doc.facts.find(q=>q.id===rows[0].candidate)
 const {seal}=registeredReading(r.lib,doc,f)
 const stamp='crew/readings/1/'+id+'/'+seal
 const other='crew/readings/1/'+id+'/'+'f'.repeat(64)
 r.lib.cache(other,{proof:'unrelated'})
 assert((await verifyReadings(r.lib,doc)).ok)
 r.confirm()
 try{r.refresh()}catch(e){stopped(r);throw e}
 const cell=new Library(r.copy)
 try{
  assert.equal(cell.read(id).doc.facts.find(q=>q.id===f.id).value,product.sku)
  assert.deepEqual(cell.cache(stamp),r.lib.cache(stamp))
  assert.equal(cell.cache(other),undefined)
  assert.deepEqual(await verifyReadings(cell,cell.read(id).doc),{ok:true,issues:[],metrics:{readings:1}})
  assert(verification(cell,id))
 }finally{cell.close()}
})

test('reviewed host evidence appends one local revision without changing worker code, output, history or a second order',async t=>{
 const r=prepare(t)
 const {lib,copy,artifact,program,manifest,manifestFile}=r
 const oldProgram=sha(readFileSync(program)),oldOutput=sha(readFileSync(artifact))
 const source=await r.addSource()
 const record=r.confirm()
 const foreign=newProject(lib,{id:'other-board',category:'board',identity:{...product.identity,sku:'OTHER'}})
 const unrelated=lib.put(Buffer.from('belongs to a different project'))
 lib.cache('crew/verification/1/'+foreign.doc.id,{proof:'different order'})
 const digest=lib.head(id).digest
 const next=r.refresh()
 assert.equal(next.source,source.digest)
 assert.equal(next.fromRev,source.rev)
 assert.notEqual(next.gate,manifest.gate)
 assert.equal(next.base,0)
 assert.equal(next.path,manifest.path)
 assert.equal(next.created,manifest.created)
 assert.deepEqual(stored(manifestFile),next)
 assert.equal(sha(readFileSync(program)),oldProgram)
 assert.equal(sha(readFileSync(artifact)),oldOutput)
 assert.equal(lib.head(id).digest,digest)
 assert.equal(lib.read('other-board').digest,foreign.digest)
 assert.equal(r.logs.length,1)
 local(copy,cell=>{
  assert.equal(cell.read(id).rev,r.previous.rev+1)
  assert.equal(cell.read(id,r.previous.rev).digest,r.previous.digest)
  assert.equal(cell.read(id).digest,source.digest)
  assert.deepEqual(verifyStorage(cell,cell.read(id).doc),[])
  assert.deepEqual(cell.cache(witness),record)
  assert(verification(cell,id))
  assert.deepEqual(cell.ids(),[id])
  assert.equal(cell.cache('crew/verification/1/other-board'),undefined)
  assert.equal(cell.cache('extra/local').name,'worker-only catalogue')
  assert.equal(cell.cache(preview).job,'local drawing')
  assert(!cell.present(unrelated))
 })
 assert.deepEqual(r.refresh(copy,next),next)
 assert.equal(r.last().rev,r.previous.rev+1)
})
