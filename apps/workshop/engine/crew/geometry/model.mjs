import {hash,need,sha} from '../../util.mjs'
import {renderSheet} from '../../stock/preview.mjs'
import {checkpoint,checkStamp,result,save} from './state.mjs'
import {checkGroup,localKey,build} from './build.mjs'
import {inspectAssembly} from './metrology.mjs'
import {certificate} from './receipt.mjs'

export function define(v,q){
 const groups=new Map(v.draft.groups.map(g=>[g.owner,g]))
 const seen=new Set(q.remove)
 need(q.remove.length||q.groups.length,'需指定要写入或撤回的配方组')
 need(q.remove.length===seen.size,'不能重复撤回配方组')
 for(const id of seen)need(groups.delete(id),'未找到需撤回的配方组 '+id)
 for(const proposal of q.groups){
  const {owner,also=[],segments,note}=proposal
  const original=need(v.partById.get(owner),'未声明实体 '+owner)
  for(const id of [owner,...also]){
   need(!seen.has(id),'不能在同批覆盖同一分件 '+id)
   seen.add(id)
   const p=need(v.partById.get(id),'未装配或未知实体 '+id)
   const d=v.decisions.get(id)
   need(d,'缺少装配锁 '+id)
   const library=d.item.mode==='library'
   need(['w','h','d','kind','material'].every(k=>p[k]===original[k]),'批量复用要求同包络、同类别与材质 '+id)
   const g={owner:id,segments,note,pose:localKey(v.doc,p,d,segments)}
   checkGroup(v.doc,p,g,library)
   groups.set(id,g)
  }
 }
 v.draft.groups=[...groups.values()].filter(g=>v.partById.has(g.owner))
 return [...seen]
}
export async function modelAction(ctx,name,q,v){
 const {lib,id}=ctx,{doc,draft,all,recipe}=v
 if(name==='geometry_profile'){
  const {profileAction}=await import('./board.mjs')
  return profileAction(ctx,q,v)
 }
 if(name==='geometry_define'){
  const changed=define(v,q)
  const stamp=save(ctx,draft,q.expected)
  const state=checkpoint(lib,id),r=result(state,'model')
  return {stamp,changed,metrics:r.metrics,issues:r.issues}
 }
 const submit=name==='geometry_commit'
 if(submit)need(v.preview?.full&&!v.rolesMissing.model.length,'需先补齐缺件并明确推送整机预览')
 const wanted=q.ids?new Set(q.ids):null
 const parts=all.filter(p=>(!wanted||wanted.has(p.id))&&(v.groups.has(p.id)||v.decisions.get(p.id)?.item.mode==='library'))
 if(wanted)need(wanted.size===parts.length,'预览包含未知或待补齐的实体')
 const full=parts.length===all.length
 need(parts.length,'没有可供预览的实体组')
 const bytes=await build(lib,doc,recipe,parts,ctx.signal)
 ctx.signal?.throwIfAborted()
 const measured=await inspectAssembly(lib,doc,recipe,bytes,parts,full)
 checkStamp(ctx,q.expected)
 if(!submit){
  // Give the producing agent the same byte stream that reaches the live
  // workbench. The contact sheet is a visual check, never a certificate.
  const image=await renderSheet(bytes,'sheet',{assembly:true})
  checkStamp(ctx,q.expected)
  const frame=await ctx.frame(bytes,parts,q.label)
  checkStamp(ctx,q.expected)
  const ticket={key:v.key,asset:sha(bytes),count:parts.length,full,metrics:measured.metrics,digest:hash(measured)}
  if(full||!v.preview?.full)draft.preview=ticket
  else draft.detail=ticket
  return {stamp:save(ctx,draft,q.expected),full,frame,image,asset:measured.asset,metrics:measured.metrics,
    warnings:measured.messages,missing:v.rolesMissing.model}
 }
 need(measured.asset===v.preview.asset&&hash(measured)===v.preview.digest,'装配内容与最后一次整机预览不同，请重新推送')
 const proof=certificate(doc,recipe,measured)
 const geometry=lib.putJSON(proof)
 checkStamp(ctx,q.expected)
 await ctx.change('model',{rev:v.rev,filename:id+'.glb',geometry},bytes)
 const next=checkpoint(lib,id),r=result(next,'model')
 need(next.doc.model?.geometry===geometry&&next.doc.model.hash===measured.asset,'检入后未能回读几何见证')
 return {...r,asset:measured.asset,geometry,stamp:next.stamp}
}
