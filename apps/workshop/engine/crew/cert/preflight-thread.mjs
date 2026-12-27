import {parentPort,workerData} from 'node:worker_threads'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {Library} from '../../library.mjs'
import {readOnlyChecks} from './preflight.mjs'
if(parentPort&&workerData?.scope==='partscope-card-preflight/1'){
 const {id,base,site}=workerData
 const lib=Object.create(Library.prototype)
 try{
  lib.base=base
  lib.cachedBoards=new Map()
  lib.db=new DatabaseSync(join(base,'workshop.sqlite'),{readOnly:true})
  lib.db.exec('PRAGMA busy_timeout=5000; PRAGMA query_only=ON')
  parentPort.postMessage({reply:await readOnlyChecks({lib,id,role:'model'},site)})
 }catch(e){parentPort.postMessage({error:String(e.message||'显卡预检失败').slice(0,520)})}
 finally{lib.db?.close()}
}
