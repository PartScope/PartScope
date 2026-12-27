// A local rebuild can restart at seq=1. Local and central databases also
// have independent revision numbers, but must agree on the document digest.
import {need,sha} from '../util.mjs'
import {liveBytes,liveSnapshot,beginStream,liveFrame,endStream} from '../live.mjs'
import {readHeader} from '../glb.mjs'
import {verification} from './witness.mjs'
export const frameToken=frame=>frame?.model?[frame.job,frame.seq,frame.model.hash].join('/'):null
export function candidate(local,id,manifest,main,seen){
 const item=local.cache('render/live/2/'+id)
 if(!item?.model||!item.seq||!['writing','ready'].includes(item.phase)||frameToken(item)===seen)return
 if(item.id!==id||item.proof!==manifest.gate||item.base!==(main.doc.model?.hash||''))return
 const head=local.head(id)
 if(!head||item.rev!==head.rev||head.digest!==main.digest||manifest.source!==main.digest)return
 if(manifest.baseJob&&item.job===manifest.baseJob&&item.seq<=manifest.base)return
 const entry=item.steps?.at(-1)
 if(!entry||entry.seq!==item.seq||entry.model?.hash!==item.model.hash)return
 // beginStream(resume) retains the last frame and gives the *next*
 // stage a new label. Never pair that pending label with earlier bytes.
 if(item.phase==='writing')return {...item,at:entry.at,label:entry.label}
 return item
}
// beginStream(resume) assigns a new job ID even when the step history is
// continuous. Match the cursor by both sequence and hash. A small set of
// fresh partials can all arrive during one poll (plate → ports → chipset).
export function unreplayed(item,seen,started){
 const rows=item.steps||[],floor=Date.parse(started)
 const [,seq,digest]=String(seen||'').split('/')
 if(item.phase==='writing'&&(item.seq===+seq&&item.model.hash===digest||Date.parse(item.at)<floor))return []
 if(!Number.isFinite(floor)||rows.length<2)return [item]
 const index=rows.findLastIndex(v=>v.seq===+seq&&v.model?.hash===digest)
 const batch=[]
 for(let i=index+1;i<rows.length-1;i++){
  const r=rows[i]
  if(!r.model?.hash||!(Date.parse(r.at)>=floor)||!(r.seq<item.seq&&r.seq>0)||
     !item.history?.includes(r.model.hash))continue
  batch.push({job:item.job,seq:r.seq,model:r.model,label:r.label,at:r.at})
 }
 return [...batch,item]
}
export function readRelay(local,id,item){
 const bytes=liveBytes(local,id,item.model.hash)
 const {desc}=readHeader(bytes)
 need(desc.meshes.length&&item.model.components.length>0&&sha(bytes)===item.model.hash,'分件几何不存在或内容已变')
 const parts=item.model.components.map(p=>({...p,name:p.label}))
 return {parts,bytes,label:String(item.label||'独立工位预览').slice(0,138)}
}
export async function pushValidated(ctx,bytes,parts,label){
 const {id,lib,role,event,valid}=ctx
 valid()
 need(role==='model'&&verification(lib,id),'此工序还没有已审核的建模依据')
 const {job}=beginStream(lib,id,label,{resume:true})
 try{
  await liveFrame(lib,id,job,bytes,{label,parts,guard:valid})
  valid()
  const frame=endStream(lib,id,job,false,label)
  event({type:'frame',label,seq:frame.seq,parts:frame.model.components.length,hash:frame.model.hash})
  return {seq:frame.seq,hash:frame.model.hash,parts:frame.model.components.length}
 }catch(e){try{endStream(lib,id,job,true)}catch{}throw e}
}
export async function recoverRelay(ctx,local,manifest){
 const {lib,id,valid}=ctx
 valid()
 const main=lib.read(id)
 need(verification(lib,id)&&manifest.id===id,'工单证据已变')
 const record=lib.cache('crew/'+id+'/survey'),supplies=lib.cache('crew/'+id+'/supplies')
 need(record?.gate===manifest.gate&&supplies?.gate===manifest.gate,'标注或库件锁仍未复核')
 const item=need(candidate(local,id,manifest,main),'独立副本尚无同版可恢复预览')
 need(item.phase==='ready','请等待构建完成')
 const prior=liveSnapshot(lib,id,null,false)
 if(prior.model?.hash===item.model.hash&&prior.rev===main.rev&&prior.phase==='ready')return {reused:true,seq:prior.seq}
 const {bytes,parts,label}=readRelay(local,id,item)
 return pushValidated({...ctx,valid(){
  valid()
  need(lib.head(id)?.digest===main.digest&&frameToken(local.cache('render/live/2/'+id))===frameToken(item),'构建已更新，未同步旧帧',409,'STALE')
 }},bytes,parts,label)
}
