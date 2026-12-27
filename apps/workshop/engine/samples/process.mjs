// Rendering and mesh certification run outside the HTTP event loop, so live
// subscribers can read the intermediate GLBs as each one is committed.
import {parentPort,workerData} from 'node:worker_threads'
import {Library} from '../library.mjs'
import {explain} from '../util.mjs'
import {buildSample} from './build.mjs'
import {renderRecipe} from './api.mjs'
const {base,id,op,rev,view}=workerData
let lib
try{
 if(op==='view'){
  const {png}=await renderRecipe(id,view)
  parentPort.postMessage({png})
 }else{
  lib=new Library(base)
  const result=await buildSample(lib,id,{rev,commit:op==='checkin'})
  parentPort.postMessage({result})
 }
}catch(err){
 const {code,status,message}=explain(err)
 parentPort.postMessage({error:{code,status,message}})
}finally{lib?.close()}
