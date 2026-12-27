import React,{useEffect,useRef,useState} from 'react'
import {ArrowUpRight,Box,Check,ChevronRight,ClipboardCheck,Download,Info,LoaderCircle,X} from 'lucide-react'
import {StageButton} from './Checkpoint'
import {currentTasks,hasPreview,needsReview,stageLink,stepStatus,steps,tier} from './crewWorkflow.mjs'

export function Steps({p,phases,jump}){
 const tasks=currentTasks(p)
 const now=tasks.find(t=>t.state==='running')||tasks.find(t=>t.state==='blocked')||tasks.find(t=>p.ready?.includes(t.role))
 return <ol className="wf-path" aria-label="制作进度">
  {steps.map(({role,name,short},i)=>{
   const task=p.tasks[role],state=stepStatus(p,task)
   const label=phases[role]?.label||name
   return <li key={role} data-step={role} data-state={task?.state}>
    <button type="button" onClick={()=>jump(role)} disabled={!task}
     aria-label={(i+1)+' · '+label+' · '+state} title={label+' · '+state+'，打开工序详情'} aria-current={now?.role===role?'step':undefined}>
     <i>{task?.state==='done'?<Check/>:task?.state==='running'?<LoaderCircle className="cw-spin"/>:i+1}</i>
     <span>{label}</span><b>{short}</b>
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
 return <dialog className="wf-sheet" aria-label="交付范围与复检" ref={modal} onCancel={close} onClick={e=>{if(e.target===modal.current)close()}}>
  <section>
   <header><h3>{tier(p)&&tier(p)+'　'}{d.title||d.scope||'本次交付'}</h3><button type="button" aria-label="关闭交付说明" onClick={close}><X/></button></header>
   <div className="wf-body">
    <b>{p.name}</b>
    <p className="wf-metadata">{[rev!=null?'r'+rev:'',d.parts?d.parts.toLocaleString()+' 个分件':'',d.triangles?d.triangles.toLocaleString()+' 个三角面':'',(d.created||d.at)?new Date(d.created||d.at).toLocaleString('zh-CN',{hour12:false}):''].filter(Boolean).join('　·　')}</p>
    {d.scope&&d.scope!==d.title&&<p>{d.scope}</p>}
    {p.review?.report?.summary&&<><h4>实物复核记录</h4><p>{p.review.report.summary}</p></>}
    {p.review?.parts>0&&<p className="wf-metadata">公共件 {p.review.library||0}　·　自建 {p.review.defined||0}　·　估算外形 {p.review.estimated||0}</p>}
    {['running','queued'].includes(p.state)&&d.reviewRequired&&<p>本次调整仍在进行，你可以先查看或下载上一次复核时保存的模型。</p>}
    {needsReview(p)&&<p className="wf-check"><ClipboardCheck/>待人工复检</p>}
    {warnings.length>0&&<><h4>使用前请留意 · {warnings.length} 项</h4><ul>{warnings.map((q,i)=><li key={i}>{q}</li>)}</ul></>}
   </div>
   <footer>
    {p.id&&<a href={project(p.id,'sources')}>查看证据<ArrowUpRight/></a>}
    {p.id&&p.state==='review'&&<a href={project(p.id,'review')}>验收对照<ArrowUpRight/></a>}
    {stageLink(p,'pack')&&<a href={stageLink(p,'pack')} download><Download/>下载阶段包</a>}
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
 return <section className="wf-delivery" aria-label="当前交付">
  <span className="wf-tier">{tier(p)||<Box/>}</span>
  <div className="wf-summary">
   <div><strong title={title}>{title}</strong>{rev!=null&&<small>r{rev}</small>}{!!d.parts&&<small>{d.parts.toLocaleString()} 件</small>}</div>
   {warnings.length>0&&<button type="button" className="wf-first" aria-haspopup="dialog" title={warnings[0]} onClick={()=>show(true)}>{warnings[0]}</button>}
  </div>
  <button type="button" className="wf-note" aria-haspopup="dialog" onClick={()=>show(true)} data-check={needsReview(p)} title="查看交付范围、复检与下载">
   {needsReview(p)?<ClipboardCheck/>:<Info/>}{status}{warnings.length>0&&<em>{warnings.length}</em>}<ChevronRight/>
  </button>
  {stageLink(p,'pack')&&<a className="wf-download" href={stageLink(p,'pack')} download aria-label="下载阶段包" title="下载阶段包"><Download/></a>}
  <StageButton p={p} label="查看模型"/>
  {open&&<DeliveryNotes p={p} project={project} warnings={warnings} close={()=>show(false)}/>}
 </section>
}
