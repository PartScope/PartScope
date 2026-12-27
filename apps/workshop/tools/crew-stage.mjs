// Export the immutable version currently selected by an existing order.
// No intake, worker takeover, edits to a model or access to unsigned releases.
import {Library} from '../engine/library.mjs'
import {Orders} from '../engine/crew/store.mjs'
import {readCheckpoint,checkpointSummary} from '../engine/crew/checkpoint.mjs'
import {exportStage} from '../engine/crew/stage-download.mjs'
import {resolve,join} from 'node:path'
import {mkdirSync} from 'node:fs'
import {need,safeId,sha,atomic} from '../engine/util.mjs'
const [destination,...items]=process.argv.slice(2)
need(destination&&items.length,'请指定目录和已建档的产品')
const dir=resolve(destination)
mkdirSync(dir,{recursive:true})
const lib=new Library(process.env.PARTSCOPE_LIBRARY||'../../storage/workshop'),store=new Orders(lib)
try{
 for(const arg of items){
  const id=safeId(arg),o=store.load(store.forProject(id))
  const h=need(checkpointSummary(lib,o),'工单尚无可导出版本')
  const data=readCheckpoint(lib,o,h.token)
  const bytes=await exportStage(lib,data,h.token)
  const file=id+'-stage.zip'
  atomic(join(dir,file),bytes)
  console.log(JSON.stringify({id,file,token:h.token,hash:h.hash,rev:h.modelRev,seq:h.seq,parts:h.parts,pending:h.pending,bytes:bytes.length,sha256:sha(bytes)}))
 }
}finally{lib.close()}
