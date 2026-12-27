import {workerData,parentPort} from 'node:worker_threads'
import {Library} from '../library.mjs'
import {toolsFor} from '../stock/tools.mjs'

const {base,id,op,p}=workerData,lib=new Library(base)
try{
 const host=toolsFor(lib,{project:id,recipeRev:p.rev,allowRemote:false,allowFactory:true,allowCheckin:op==='checkin'})
 const {ok,data}=await host.invoke('model_assembly_'+op,p)
 parentPort.postMessage(ok?{result:data}:{error:{message:data.error,code:data.code}})
}catch({message,code,status}){
 parentPort.postMessage({error:{message,code,status}})
}finally{lib.close()}
