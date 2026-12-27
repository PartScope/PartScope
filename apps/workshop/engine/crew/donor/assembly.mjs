import {need} from '../../util.mjs'
import {isolated} from '../host.mjs'
import {toolsFor} from '../../stock/tools.mjs'
import {scopeFor} from '../prefab/gate.mjs'
import {pushPrefab} from '../prefab/stream.mjs'
import {donorAnnotationTools,donorAnnotationInstructions,donorAnnotationState,donorAnnotationResult} from './annotation.mjs'
import {donorStockTools,donorStockInstructions,donorStockState,donorStockResult} from './stock.mjs'
import {donorTools} from './index.mjs'

function digest(m){
 const keys=['proof','progress','registration','phase','locked','total','inventory','hash','triangles','bytes','seq','annotation','missing','limits']
 const out=Object.fromEntries(keys.filter(k=>JSON.stringify(m[k]??null).length<=2400&&m[k]!==undefined).map(k=>[k,m[k]]))
 for(const k of ['parts','zones','unresolved'])if(m[k]!=null)out[k]=Array.isArray(m[k])?m[k].length:m[k]
 return out
}
export async function runAssembly(stage,report,options){
 const {role,id,order,lib,valid,signal,session}=stage
 const grant=order.donor.grant
 const ctx={...stage,donor:report.metrics,prefab:scopeFor(lib,id,order.prefab.proof),workcell:null,change:undefined,attach:undefined}
 ctx.valid=()=>{valid();need(lib.head(id).rev===grant.rev,'样板注册依据已变化',409,'STALE_SCOPE')}
 ctx.read=()=>{ctx.valid();return lib.read(id)}
 ctx.frame=(bytes,parts,label)=>stage.serialize(async()=>{
  ctx.valid()
  need(role==='donorModel','仅内部装配工位可推送')
  return pushPrefab(ctx,bytes,parts,'银色样板参照 · '+String(label||'内部预览').slice(0,150))
 })
 const annotate=role==='donorAnnotate',supply=role==='donorStock'
 let check,instructions,stock,before
 if(annotate){
  donorAnnotationTools(ctx)
  check=()=>donorAnnotationResult(lib,id,grant)
  instructions=donorAnnotationInstructions
  before=donorAnnotationState(lib,id,grant)
 }else{
  const a=await donorAnnotationResult(lib,id,grant)
  need(a.ok,'样板定位尚未通过 '+a.issues[0],409,'STALE_SCOPE')
  ctx.annotation=a.metrics
  ctx.seenDonor=new Map()
  donorTools({...ctx,tool:(key,desc,schema,fn)=>{
   if(key==='donor_sources')ctx.tool(key,desc,schema,fn)
   if(key==='donor_image')ctx.tool(key,desc,schema,async q=>{
    const out=await fn(q)
    if(!q.crop&&out?.image&&out.record?.hash)ctx.seenDonor.set(q.id,out.record.hash)
    return out
   })
  }})
  if(supply){
   donorStockTools(ctx)
   instructions=donorStockInstructions
   stock=toolsFor(lib,{session,project:id,signal,allowRemote:false,allowWrite:true,allowAdd:true,allowBinding:false,allowCheckin:false})
   for(const d of stock.declarations)if(['model_search','model_info','model_preview','model_add','model_staged'].includes(d.name))ctx.add(d,p=>stock.reply(p))
   check=()=>donorStockResult(lib,id,grant)
   before=donorStockState(lib,id,grant)
  }else{
   const s=await donorStockResult(lib,id,grant)
   need(s.ok,'参照封装未锁定 '+s.issues[0],409,'STALE_SCOPE')
   ctx.stock=s.metrics
   const mod=await import('./model.mjs')
   if(role==='donorInspect')return (await import('./inspection.mjs')).inspectDonor(ctx,mod,options)
   need(role==='donorModel','无效样板工位')
   mod.donorModelTools(ctx)
   instructions=mod.donorModelInstructions
   check=()=>mod.donorModelResult(lib,id,grant)
   before=ctx.stock
  }
 }
 const limit=annotate?175:supply?355:65
 const prompt=JSON.stringify({sku:grant.sku,scope:order.donor.scope,work:role,proof:report.metrics.proof,progress:digest(before),remarks:ctx.feedback,attempt:order.tasks[role].tries})
 const request=String(instructions)+' 保持原始图像、封装、机械和外观的证据边界。委托为授权银色裸板可见布局推定，禁止填入任何金色实物事实、料号或贴字，禁止推断不可见焊球。读取上轮进度，沿用已核实点位和锁件，只处理实际缺口。不要中途只汇报计划。工具预算 '+limit+' 次，在剩余 6 次前完成复核并给出简洁结论。'
 let turn
 try{
  turn=await isolated(ctx,request,prompt,{maxCalls:limit,timeout:2700000,...options})
 }finally{await stock?.drain()}
 ctx.valid()
 const result=await check()
 need(result&&typeof result.ok==='boolean','缺少样板复验结论')
 const metrics=digest(result.metrics||{})
 return {...result,metrics,message:turn.message,issues:result.ok?[]:result.issues?.length?result.issues:['请根据上轮进度继续实测或完成复验'],ok:!!(result.ok&&turn.calls)}
}
