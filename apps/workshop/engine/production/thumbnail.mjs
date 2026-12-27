import {workerData,parentPort} from 'node:worker_threads'
import {readFileSync} from 'node:fs'
import {sha,need} from '../util.mjs'
import {thumbnail} from '../stock/preview.mjs'
try{
 const b=readFileSync(workerData.path)
 need(sha(b)===workerData.digest,'缩略图对应的装配文件已更改')
 const result=Uint8Array.from(await thumbnail(b,workerData.flip,workerData.category))
 parentPort.postMessage({result},[result.buffer])
}catch(e){parentPort.postMessage({error:{message:e.message,code:'THUMBNAIL'}})}
