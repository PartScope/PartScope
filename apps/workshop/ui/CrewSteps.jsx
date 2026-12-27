import { $t, getLocale } from '@partscope/i18n'
import React,{useEffect,useRef,useState} from 'react'
import {ArrowUpRight,Box,Check,ChevronRight,ClipboardCheck,Download,Info,LoaderCircle,X} from 'lucide-react'
import {StageButton} from './Checkpoint'
import {currentTasks,hasPreview,needsReview,stageLink,stepStatus,steps,tier} from './crewWorkflow.mjs'

export function Steps({p,phases,jump}){
 const tasks=currentTasks(p)
 const now=tasks.find(t=>t.state==='running')||tasks.find(t=>t.state==='blocked')||tasks.find(t=>p.ready?.includes(t.role))
 return <ol className="wf-path" aria-label={$t("制作进度")}>
  {steps.map(({role,name,short},i)=>{
   const task=p.tasks[role],state=stepStatus(p,task)
   const label=phases[role]?.label||name
   return <li key={role} data-step={role} data-state={task?.state}>
    <button type="button" onClick={()=>jump(role)} disabled={!task}
     aria-label={$t((i+1)+' · '+label+' · '+state)} title={$t(label+' · '+state+'，打开工序详情')} aria-current={now?.role===role?'step':undefined}>
     <i>{task?.state==='done'?<Check/>:task?.state==='running'?<LoaderCircle className="cw-spin"/>:i+1}</i>
     <span>{$t(label)}</span><b>{$t(short)}</b>
    </button>
   </li>
  })}
 </ol>
}
function DeliveryNotes({p,project,close,warnings}){
 const modal=useRef()
 const d=p.delivery,rev=d.revision??d.modelRev??d.rev
 useEffect(()=>{
  const el=modal.current
  el.showModal()
  return ()=>el.close()
 },[])
 return <dialog className="wf-sheet" aria-label={$t("交付范围与复检")} ref={modal} onCancel={close} onClick={e=>{if(e.target===modal.current)close()}}>
  <section>
   <header><h3>{$t(tier(p)&&tier(p)+'　')}{$t(d.title||d.scope||'本次交付')}</h3><button type="button" aria-label={$t("关闭交付说明")} onClick={close}><X/></button></header>
   <div className="wf-body">
    <b>{$t(p.name)}</b>
    <p className="wf-metadata">{$t([rev!=null?'r'+rev:'',d.parts?d.parts.toLocaleString()+' 个分件':'',d.triangles?d.triangles.toLocaleString()+' 个三角面':'',(d.created||d.at)?new Date(d.created||d.at).toLocaleString(getLocale(),{hour12:false}):''].filter(Boolean).join('　·　'))}</p>
    {d.scope&&d.scope!==d.title&&<p>{$t(d.scope)}</p>}
    {p.review?.report?.summary&&<><h4>{$t("实物复核记录")}</h4><p>{$t(p.review.report.summary)}</p></>}
    {p.review?.parts>0&&<p className="wf-metadata">{$t("公共件")} {$t(p.review.library||0)}　{$t("·　自建")} {$t(p.review.defined||0)}　{$t("·　估算外形")} {$t(p.review.estimated||0)}</p>}
    {['running','queued'].includes(p.state)&&d.reviewRequired&&<p>{$t("本次调整仍在进行，你可以先查看或下载上一次复核时保存的模型。")}</p>}
    {needsReview(p)&&<p className="wf-check"><ClipboardCheck/>{$t("待人工复检")}</p>}
    {warnings.length>0&&<><h4>{$t("使用前请留意 ·")} {warnings.length} {$t("项")}</h4><ul>{warnings.map((q,i)=><li key={i}>{$t(q)}</li>)}</ul></>}
   </div>
   <footer>
    {p.id&&<a href={project(p.id,'sources')}>{$t("查看证据")}<ArrowUpRight/></a>}
    {p.id&&p.state==='review'&&<a href={project(p.id,'review')}>{$t("验收对照")}<ArrowUpRight/></a>}
    {stageLink(p,'pack')&&<a href={stageLink(p,'pack')} download><Download/>{$t("下载阶段包")}</a>}
    <StageButton p={p} label="查看模型"/>
   </footer>
  </section>
 </dialog>
}
export function Delivery({p,project}){
 const [open,show]=useState(false)
 const d=p.delivery
 if(!hasPreview(p))return null
 const warnings=(d.warnings||[]).map(w=>w.message).filter(Boolean)
 const rev=d.revision??d.modelRev??d.rev
 const revising=['running','queued'].includes(p.state)&&p.delivery?.reviewRequired
 const status=revising?'已保留上版':p.standard?.open?'阶段说明':needsReview(p)?'待人工复检':warnings.length?'交付提示':'交付说明'
 const title=d.title||d.scope||'阶段模型'
 return <section className="wf-delivery" aria-label={$t("当前交付")}>
  <span className="wf-tier">{$t(tier(p)||<Box/>)}</span>
  <div className="wf-summary">
   <div><strong title={$t(title)}>{$t(title)}</strong>{rev!=null&&<small>r{$t(rev)}</small>}{!!d.parts&&<small>{d.parts.toLocaleString()} {$t("件")}</small>}</div>
   {warnings.length>0&&<button type="button" className="wf-first" aria-haspopup="dialog" title={$t(warnings[0])} onClick={()=>show(true)}>{$t(warnings[0])}</button>}
  </div>
  <button type="button" className="wf-note" aria-haspopup="dialog" onClick={()=>show(true)} data-check={needsReview(p)} title={$t("查看交付范围、复检与下载")}>
   {needsReview(p)?<ClipboardCheck/>:<Info/>}{$t(status)}{warnings.length>0&&<em>{warnings.length}</em>}<ChevronRight/>
  </button>
  {stageLink(p,'pack')&&<a className="wf-download" href={stageLink(p,'pack')} download aria-label={$t("下载阶段包")} title={$t("下载阶段包")}><Download/></a>}
  <StageButton p={p} label="查看模型"/>
  {open&&<DeliveryNotes p={p} project={project} warnings={warnings} close={()=>show(false)}/>}
 </section>
}
