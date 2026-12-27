import {Worker} from 'node:worker_threads'
import {referencePictures} from './stage-pictures.mjs'
import {readCheckpoint} from './checkpoint.mjs'
import {stageView,player} from './stage-view.mjs'
import {need} from '../util.mjs'
// One CPU-intensive archive at a time. Keep lease renewal and chat on the
// main event loop. Concurrent downloads for one revision share the work.
const pending=new Map()
let last=Promise.resolve()
export function exportStage(lib,r,token){
 const k=lib.base+'|'+token
 if(pending.has(k))return pending.get(k)
 const data=last.then(()=>referencePictures(lib,r)).then(pictures=>new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./stage-thread.mjs',import.meta.url),{execArgv:[],workerData:{
   scope:'partscope.stage/1',data:r,pictures,path:r.asset?lib.path(r.asset.hash):null}})
  const stop=setTimeout(()=>{worker.terminate().catch(()=>{});reject(new Error('阶段包生成超时，仍可单独查看模型和记录'))},120000)
  stop.unref?.()
  worker.once('message',value=>{
   clearTimeout(stop)
   if(value.error)reject(new Error(value.error))
   else resolve(Buffer.from(value.buffer,value.byteOffset,value.byteLength))
  })
  worker.once('error',e=>{clearTimeout(stop);reject(e)})
  worker.once('exit',code=>{clearTimeout(stop);reject(new Error('阶段包生成未完成 '+code))})
 }))
 pending.set(k,data)
 last=data.then(()=>pending.delete(k),()=>pending.delete(k))
 return data
}
export async function stageRoute(lib,o,op,res,url,reply){
 if(op==='stage-player')return reply(res,player(),'text/javascript; charset=utf-8')
 const token=url.searchParams.get('token')
 need(/^[a-f0-9]{64}$/.test(token||''),'需要指定已保存的阶段版本',404)
 const record=readCheckpoint(lib,o,token)
 if(op==='stage-view'){
  // Only this non-mutating reader is embeddable inside the local SPA.
  res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'self'; connect-src 'self' blob: data:; img-src 'self' data: blob:; style-src 'unsafe-inline'; script-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'")
  return reply(res,stageView(record,token,await referencePictures(lib,record)),'text/html; charset=utf-8')
 }
 if(op==='stage-model'){
  need(record.asset,'此阶段尚无模型',404)
  return reply(res,lib.get(record.asset.hash),'model/gltf-binary')
 }
 if(op==='stage-pack'){
  const zip=await exportStage(lib,record,token)
  res.setHeader('Content-Disposition','attachment; filename="PartScope-'+(o.id||o.key)+'-'+token.slice(0,10)+'.zip"')
  return reply(res,zip,'application/zip')
 }
 if(op==='stage-data')return reply(res,record)
 throw new Error('此交付资源不可用')
}
