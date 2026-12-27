#!/usr/bin/env node
import {parseArgs} from 'node:util'
import {readFileSync,existsSync,statSync} from 'node:fs'
import {join,basename} from 'node:path'
import {newProject,edit,summary,snapshot,sourceOf} from './engine/project.mjs'
import {Library,defaultBase} from './engine/library.mjs'
import {intake,seed} from './engine/queue.mjs'
import {specimen} from './fixtures/sample.mjs'
import {runAstra,extractWithAI,requested} from './engine/astra.mjs'
import {work,help} from './engine/cli.mjs'
import {verifyAll,backup,recover} from './engine/archive.mjs'
import {need,Problem,explain,root} from './engine/util.mjs'
const output=x=>process.stdout.write((typeof x==='string'?x:JSON.stringify(x,null,2))+'\n')
const {values:v,positionals:[cmd,...args]}=parseArgs({allowPositionals:true,strict:true,options:{
 lib:{type:'string'},all:{type:'boolean'},ai:{type:'boolean'},force:{type:'boolean'},consent:{type:'boolean'},strict:{type:'boolean'},help:{type:'boolean',short:'h'},
 page:{type:'string'},json:{type:'boolean'},owner:{type:'string'},role:{type:'string'},origin:{type:'string'},view:{type:'string'},
 batch:{type:'string'},category:{type:'string'},report:{type:'string'},rev:{type:'string'},pcb:{type:'string'},revision:{type:'string'},
 net:{type:'string'},ref:{type:'string'},out:{type:'string'},url:{type:'string'},
 workers:{type:'string'},expected:{type:'string'},references:{type:'boolean'},assemble:{type:'boolean'},checkin:{type:'boolean'},offline:{type:'boolean'},extract:{type:'boolean'},readonly:{type:'boolean'},bind:{type:'boolean'},session:{type:'string'},project:{type:'string'},part:{type:'string'}
}})
let lib
try{
 if(!cmd||['help','-h','--help'].includes(cmd))output(help)
 else if(cmd==='restore-library'){
  need(args[0]&&args[1],'恢复需要备份路径和新的空目录')
  output(recover(args[0],args[1]))
 }else if(cmd==='doctor'){
  const info={node:process.version,base:v.lib||defaultBase(),workshop:existsSync(join(root,'web/index.html')),viewer:existsSync(join(root,'player-dist/index.html')),hdr:existsSync(join(root,'web/world/studio.hdr')),sqlite:'ok'}
  lib=new Library(v.lib)
  info.projects=lib.ids().length
  if(v.ai)try{info.ai=await runAstra()}catch(e){info.ai={requested,available:false,message:e.message}}
  output(info)
 }else{
  lib=new Library(v.lib)
  const id=args[0]
  if(['models','model-agent','models-mcp'].includes(cmd)){
   const {runModelCLI}=await import('./engine/stock/cli.mjs')
   await runModelCLI(lib,cmd,args,v,output)
  }else if(cmd==='factory'){
   const {archiveKit,materialize}=await import('./engine/production/intake.mjs')
   const {status}=await import('./engine/production/flow.mjs')
   if(['print','print-catalog'].includes(args[0]))output(await (await import('./engine/production/lettering.mjs')).runPrint(lib,args,v))
   else if(['ink-sources','ink-proof','ink-export'].includes(args[0]))output(await (await import('./engine/production/transfer.mjs')).transferCLI(lib,args,v))
   else if(args[0]==='relief')output(await (await import('./engine/production/relief.mjs')).registerRelief(lib,args[1],args[2],Number(v.rev)))
   else if(args[0]==='review-finish')output(await (await import('./engine/production/finish-review.mjs')).finishReview(args.slice(1),v))
   else if(args[0]==='export-standard')output(await (await import('./engine/production/standards.mjs')).exportStandard(lib,args[1],args[2],v.out))
   else if(args[0]==='optics')output(await (await import('./engine/production/optics.mjs')).readStudy(lib,args[1],Number(v.rev||0)))
   else if(args[0]==='run'){
    const result=await (await import('./engine/production/runs.mjs')).runPacket(lib,args[1],v)
    output(result)
    if(result.failed)process.exitCode=1
    else if(result.waiting)process.exitCode=2
   }
   else if(args[0]==='runs')output((await import('./engine/production/runs.mjs')).overview(lib))
   else if(args[0]==='intake')output(await archiveKit(lib,args[1],Number(v.rev||0),{offline:v.offline}))
   else if(args[0]==='measure')output(materialize(JSON.parse(readFileSync(args[1],'utf8'))))
   else if(args[1])output(await (await import('./engine/production/kit.mjs')).kitCLI(lib,args,v))
   else output(status(lib,v.project||args[0]))
  }else if(cmd==='samples'){
   const {samplesCLI}=await import('./engine/samples/api.mjs')
   await samplesCLI(lib,args,v,output)
  }else if(cmd==='live'){
   const {liveSnapshot,beginStream,liveFrame,endStream,compactStatus}=await import('./engine/live.mjs')
   const [project,op,file,...caption]=args
   const label=caption.join(' ')
   if(!op||op==='status')output(compactStatus(liveSnapshot(lib,project)))
   else if(op==='start')output(compactStatus(beginStream(lib,project,[file,...caption].filter(Boolean).join(' '))))
   else if(op==='finish'||op==='fail')output(compactStatus(endStream(lib,project,v.session,op==='fail',[file,...caption].filter(Boolean).join(' '))))
   else if(op==='frame'){
    const {readFileSync}=await import('node:fs')
    const ticket=v.session||beginStream(lib,project,label).job
    try{
     const step=await liveFrame(lib,project,ticket,readFileSync(file),{label})
     output(compactStatus(v.session?step:endStream(lib,project,ticket,false,label)))
    }catch(e){if(!v.session)try{endStream(lib,project,ticket,true)}catch{};throw e}
   }else throw new Problem('live 可用 status、start、frame、finish 或 fail')
  }else if(cmd==='init'){
   const r=await seed(lib)
   const trial=await specimen(lib)
   output({new:r,fixture:trial.doc.id})
  }else if(cmd==='create')output(await newProject(lib,{id,category:args[1],identity:{name:args[2]}}))
  else if(cmd==='list')output(lib.ids().map(k=>summary(lib,k)))
  else if(cmd==='backup'){need(args[0],'请指定备份目标路径');output(backup(lib,args[0]))}
  else if(cmd==='verify'&&!id){const {digests,...info}=verifyAll(lib);output(info)}
  else if(cmd==='collect'){
   const ids=v.all?lib.ids():[id]
   for(const k of ids){
    const tasks=await intake(lib,k,{force:v.force})
    output({id:k,tasks})
    if(tasks.some(r=>r.state==='failed'))process.exitCode=2
   }
  }else if(cmd==='ai'){
   const rev=v.rev?+v.rev:lib.read(id).rev
   output((await extractWithAI(lib,id,{source:args[1],rev,page:+v.page||1,consent:v.consent})).message)
  }else await work(lib,cmd,args,v,output)
 }
}catch(e){
 const err=explain(e);output({code:err.code,status:err.status,message:err.message})
 if(!(e instanceof Problem)&&e.name!=='ZodError')process.stderr.write(e.message+'\n')
 process.exitCode=1
}finally{lib?.close()}
