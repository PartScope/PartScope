// A later board revision may still point at the reviewed local package
// made for an earlier board. Replaying that package from its bytes preserves
// the original version key. Never rename a newly made model to fit an order.
import {join,resolve} from 'node:path'
import {existsSync} from 'node:fs'
import {z} from 'zod'
import {Library} from '../library.mjs'
import {need,hash} from '../util.mjs'
import {toolsFor} from '../stock/tools.mjs'
import {importShape,stored} from '../stock/registry.mjs'
import {verifyLock} from './flow.mjs'
import {sha256,ident,object} from './contract.mjs'

const contract=object({
 library:z.string().min(1),digest:sha256,
 versions:z.record(ident,z.string().regex(/^local\.mesh-[a-z0-9-]+-[a-f0-9]{18}@\d+\.\d+\.\d+$/))
})
function fields(r){
 const {id,version,title,group,mount,footprint,pitch,pins,aliases,mpn,note,credit,license,url,revision,datum}=r
 return {format:'glb',id,version,title,group,mount,footprint,pitch,pins,aliases,mpn,note,credit,license,url,revision,datum}
}
export async function retainParts(lib,{id,job,expected,retained},plan,review){
 const {library,digest,versions}=contract.parse(retained)
 const ids=Object.keys(versions)
 need(ids.length>0&&ids.length<=96&&existsSync(join(library,'workshop.sqlite'))&&resolve(library)!==resolve(lib.base),'请指定已核对的独立本机工坊及其版本')
 const archive=new Library(library)
 try{
  const {doc}=archive.read(id),f=doc.factory
  need(archive.head(id).digest===digest&&f?.plan===plan&&f.receipt?.asset===expected&&doc.model.hash===expected,'保留件对应的原始装配、指纹或版本已变化',409,'STALE')
  verifyLock(archive,doc)
  const selections=archive.data(f.selections)
  const host=toolsFor(lib,{session:job,allowRemote:false,allowWrite:true})
  const call=async(key,data)=>{
   const answer=await host.invoke('model_'+key,data)
   need(answer.ok,answer.data.error||'保留件核对失败')
   return answer.data
  }
  const staged=[]
  for(const family of ids){
   const key=versions[family],record=stored(archive,key)
   const test=review[family]
   need(selections.some(r=>r.family===family&&r.key===key&&r.sha256===record.model)&&
    record.source==='local'&&record.origin==='glb'&&record.revision.startsWith('ps-solid/')&&
    record.original&&record.review&&test?.expected===record.model&&test.review===record.review,
    '此件不是已复核的同批次工单版本 '+family)
   const verify=r=>need(hash(fields(r))===hash(fields(record))&&r.model===record.model&&r.original===record.original&&r.key===key,'本机版本与既有记录不一致 '+key,409,'MISMATCH')
   if(lib.db.prepare('SELECT 1 FROM stock WHERE key=?').get(key)){verify(stored(lib,key));continue}
   const r=await importShape(lib,job,fields(record),archive.get(record.original))
   verify(r)
   const image=await call('preview',{key:r.ticket,view:'sheet'})
   need(image.preview===test.preview&&image.sha256===record.model,'保留件的四视图与原始复核记录不符 '+family)
   staged.push({ticket:r.ticket,expected:record.model,review:record.review})
  }
  for(const candidate of staged)await call('add',candidate)
  return {preserved:ids.length,restored:staged.length}
 }finally{archive.close()}
}
