// MCP stdio adapter. One line of JSON-RPC per request, diagnostics never go to stdout.
import {createInterface} from 'node:readline'
import {toolsFor} from './tools.mjs'
import {need,explain} from '../util.mjs'
export async function serveTools(lib,scope={},input=process.stdin,output=process.stdout){
 const controller=new AbortController(),host=toolsFor(lib,{...scope,signal:controller.signal})
 const send=msg=>output.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n')
 const lines=createInterface({input,crlfDelay:Infinity})
 let ready=false
 try{
  for await(const raw of lines){
   if(!raw.trim())continue
   let m
   try{
    if(raw.length>1024*1024)throw Error()
    m=JSON.parse(raw)
   }catch{send({id:null,error:{code:-32700,message:'Expected a single JSON-RPC request'}});continue}
   if(m?.jsonrpc!=='2.0'||typeof m.method!=='string'){
    send({id:m?.id??null,error:{code:-32600,message:'Invalid request'}});continue
   }
   if(m.id==null)continue
   const id=m.id,reply=result=>send({id,result})
   try{
    if(m.method==='initialize'){
     const v=m.params?.protocolVersion
     const protocolVersion=['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(v)?v:'2025-06-18'
     ready=true
     reply({protocolVersion,capabilities:{tools:{listChanged:false}},serverInfo:{name:'partscope-models',version:'1.1.0'},instructions:'Model library operations. Search before generating. model_preview accepts a stock key or a staged ticket and returns a real image. A ticket is scoped to the current task. Distances in millimetres.'})
    }else if(m.method==='ping')reply({})
    else if(!ready)send({id,error:{code:-32002,message:'Initialize first'}})
    else if(m.method==='tools/list')reply({tools:host.declarations.map(({type,...r})=>r)})
    else if(m.method==='tools/call'){
     need(typeof m.params?.name==='string','缺少工具名')
     const {ok,data,png}=await host.invoke(m.params.name,m.params.arguments||{},String(id))
     const content=[{type:'text',text:JSON.stringify(data)}]
     if(png)content.push({type:'image',mimeType:'image/png',data:png.toString('base64')})
     reply({content,isError:!ok})
    }else send({id,error:{code:-32601,message:'Method not found'}})
   }catch(e){send({id,error:{code:-32602,message:explain(e).message}})}
  }
 }finally{controller.abort();lines.close();await host.drain()}
}
