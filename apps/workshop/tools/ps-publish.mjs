import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {args,library,run,output,writeJSON} from './ps/common.mjs'
import {inspect} from './ps/inspect.mjs'
import {bindOptions} from './ps/options.mjs'
import {presentation} from './ps/presentation.mjs'
import {previewPlates} from '../engine/package-plates.mjs'
import {readHeader} from '../engine/glb.mjs'
import {saveTrial} from './ps/trial.mjs'
import {fixedSlots,mark,slotDir} from '../engine/skill-slots.mjs'
import {beginStream,liveFrame,endStream,liveSnapshot} from '../engine/live.mjs'

export async function stage(lib,{p,bytes,meta,result,dir,sockets},label){
 const title=label||('独立建模 · '+(result.ok?'六视角复核':'制作中')+' · '+p.components.length+' 个分件')
 const current=lib.read(p.id).doc
 if(current.category!==p.category)throw Error('工位品类不一致')
 const view=presentation(p,bytes)
 const {finishes}=bindOptions(dir,{},bytes)
 if(finishes)view.finishes=finishes
 if(sockets)view.boardPoses=sockets
 const {plates,warnings}=await previewPlates(lib,dir,p,readHeader(bytes).desc.materials||[])
 if(plates.length)view.packages=plates
 result.warnings.push(...warnings)
 const {job}=beginStream(lib,p.id,title,{workflow:'skill',resume:true})
 try{
  await liveFrame(lib,p.id,job,bytes,{summary:meta,label:title,parts:p.components.map(c=>({...c,level:c.grade||c.level})),skill:{dimensions:p.dimensions,view}})
  endStream(lib,p.id,job,false,title)
 }catch(e){try{endStream(lib,p.id,job,true)}catch{}throw e}
 const snapshot=liveSnapshot(lib,p.id,null,false)
 if(snapshot.job!==job||snapshot.model.components.length!==p.components.length)throw Error('预览回读未能核齐所有分件')
 try{result.trial=await saveTrial(lib,{p,dir},snapshot)}
 catch(e){result.warnings.push('交互试装待更新 · '+e.message)}
 if(result.trial?.markNotice)result.warnings.unshift(result.trial.markNotice)
 return {frame:snapshot.seq,preview:'http://127.0.0.1:5193/#live/'+p.id}
}
export async function publish(file,opt={}){
 if([opt.check,opt.preview,opt.stage,opt.apply].filter(Boolean).length>1)throw Error('一次只能选一个动作')
 const data=await inspect(file)
 const {dir,result,p}=data
 writeJSON(resolve(dir,'inspection.json'),result)
 const row=fixedSlots().find(s=>s.id===p.id&&slotDir(s)===dir)
 if(!result.errors.length&&(opt.stage||opt.preview)){
   const lib=library()
   try{Object.assign(result,await stage(lib,data,opt.label||(opt.preview?'制作中 · '+p.components.length+' 个分件':null)))}finally{lib.close()}
   if(row)mark(row,opt.preview?'building':result.ok?'staged':'changes',opt.preview?(opt.label||'初装已可预览，仍在制作中。'):result.ok?'已送入实时预览，等待人工复核。':result.findings.slice(0,2).join(' · '),{model:p.model,parts:result.parts,frame:result.frame,triangles:result.triangles,scope:p.scopeNote})
 }else if(result.ok&&opt.apply){
   const {release}=await import('./ps/release.mjs')
   const lib=library()
   let out
   try{out=await release(data,{lib,version:opt.version})}finally{lib.close()}
   Object.assign(result,out)
   if(row)mark(row,'released','已更新本机硬件图鉴',{catalog:out.url})
 }
 return result
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await run(async()=>{
 const [[file],opt]=args('label version','check preview stage apply')
 if(!file||opt.help)return console.log('ps-publish product.json --check | --preview | --stage [--label 文案] | --apply [--version 1.1.0]')
 const r=await publish(file,opt)
 output({...r,warnings:r.warnings.slice(0,6),errors:r.errors.slice(0,12),findings:r.findings.slice(0,14)})
 if(!r.ok&&!((opt.stage||opt.preview)&&r.preview))process.exitCode=1
})
