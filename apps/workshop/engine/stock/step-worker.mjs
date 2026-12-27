import {parentPort,workerData} from 'node:worker_threads'
import load from 'occt-import-js'
import {tessellate} from './step.mjs'
try{
 const asset=await tessellate(await load(),Buffer.from(workerData.bytes),workerData.group)
 parentPort.postMessage({asset})
}catch(e){
 parentPort.postMessage({error:e.status===422?e.message:'STEP 解析失败。请确认单位、实体与导出格式。'})
}
