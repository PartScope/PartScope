import {parentPort,workerData} from 'node:worker_threads'
import {readFileSync} from 'node:fs'
import {pack} from './stage-view.mjs'
if(parentPort&&workerData?.scope==='partscope.stage/1'){
 const {data,path}=workerData
 try{
  const bytes=pack(data,path?readFileSync(path):null,workerData.pictures)
  parentPort.postMessage(bytes,[bytes.buffer])
 }catch(e){parentPort.postMessage({error:e.message})}
}
