import { $t, getLocale } from '@partscope/i18n'
import React,{useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {PackageOpen,X,Download,ArrowUpRight} from 'lucide-react'
import {get} from './api'
import {stageLink} from './crewWorkflow.mjs'
import './checkpoint.css'

function Viewer({initial,job,onClose}){
 const dialog=useRef()
 const [versions,save]=useState([]),[url,select]=useState(initial)
 const chosen=url.split('?token=')[1]
 useEffect(()=>{
  const ctrl=new AbortController()
  get('crew/'+job+'/stage-versions',ctrl.signal).then(data=>save(data.versions||[])).catch(()=>{})
  return ()=>ctrl.abort()
 },[job])
 useEffect(()=>{
  const d=dialog.current
  d.showModal()
  const escape=e=>{if(e.source===d.querySelector('iframe')?.contentWindow&&e.origin===location.origin&&e.data==='partscope.close-stage')d.close()}
  window.addEventListener('message',escape)
  return ()=>{window.removeEventListener('message',escape);d.close()}
 },[])
 return createPortal(<dialog ref={dialog} className="stage-reader" aria-label={$t("阶段交付")} onClose={onClose} onClick={e=>{if(e.target===dialog.current)e.target.close()}}>
  <div className="stage-frame">
   <div className="stage-bar"><span><PackageOpen/>{$t("已保存版本")}</span>
    {versions.length>1&&<select aria-label={$t("切换保存版本")} value={chosen}
     onChange={e=>select('/api/crew/'+job+'/stage-view?token='+e.currentTarget.value)}>
     {versions.map((v,i)=><option key={v.token} value={v.token} title={$t(v.reason)}>{$t(i===0?'最新 · ':'')}r{$t(v.modelRev??v.rev)}{$t(v.seq?' · 帧 '+v.seq:'')} · {$t(v.parts?v.parts+' 件':'资料')} · {new Date(v.at).toLocaleString(getLocale(),{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})}</option>)}
    </select>}
    <a href={url} target="_blank" rel="noopener noreferrer">{$t("单独打开")}<ArrowUpRight/></a>
    <button onClick={()=>dialog.current.close()} aria-label={$t("关闭阶段交付")}><X/></button>
   </div>
   <iframe src={url} title={$t("阶段模型与复核记录")}/>
  </div>
 </dialog>,document.body)
}
export function StageButton({p,action,busy,label}){
 const [url,set]=useState('')
 if(!p.delivery&&!['blocked','sample','paused'].includes(p.state))return null
 const open=async()=>{
  if(!p.delivery){await action('saveStage');return}
  set(stageLink(p,'view'))
 }
 return <><button type="button" onClick={open} disabled={p.delivery?!stageLink(p,'view'):busy} aria-haspopup={p.delivery?'dialog':undefined} aria-label={$t(label||(p.delivery?'阶段交付':'保存当前进度'))} className="cc-stage-open" title={$t(p.delivery?[p.delivery.scope,p.delivery.parts? p.delivery.parts+' 个分件':''].filter(Boolean).join(' · '):'保存当前可复核版本')}><PackageOpen/><span>{$t(label||(p.delivery?'阶段交付':'保存进度'))}</span></button>
  {url&&<Viewer key={p.key} initial={url} job={p.key} onClose={()=>set('')}/>}</>
}
export function StageHistory({p}){
 const [h,set]=useState(null)
 useEffect(()=>{
  const ctrl=new AbortController()
  get('crew/'+p.key+'/history',ctrl.signal).then(set).catch(()=>{})
  return ()=>ctrl.abort()
 },[p.key,p.state,p.delivery?.token,p.round,p.budget?.starts])
 const d=p.delivery,b=p.bounds
 return <section className="cc-checkpoints">
  {d&&<div className="cc-saved">
   <div><strong>{$t(d.scope)}</strong><span>{$t(d.hash||d.level?'模型 r'+(d.revision??d.modelRev??d.rev)+' · '+d.parts+' 个分件':d.facts+' 条核对规格')}</span></div>
   <p>{$t(p.halt?.reason||d.reason)}</p>
   {stageLink(p,'pack')&&<a href={stageLink(p,'pack')} download><Download/>{$t("下载阶段包")}</a>}
  </div>}
  {h&&<details className="cc-records">
   <summary>{$t("工单历史 · 重试")} {$t(h.retries)} {$t("次 · 退回")} {$t(h.returns)} {$t("次")}</summary>
   <p>{$t("共启动")} {$t(h.starts)} {$t("轮，正常进阶")} {$t(h.advances)} {$t("次，收到")} {$t(h.frames)} {$t("条预览帧记录。历史累计与本轮剩余额度分开计算。")}</p>
   {h.quiet&&<p>{$t("运行时相邻记录最长间隔")} {Math.ceil(h.quiet.maxMs/1000)} {$t("秒。交接或恢复")} {$t(h.restores+h.transfers)} {$t("次，其中撤回未接通的启动预约")} {$t(h.withdrawn)} {$t("次。暂停时段不计。")}</p>}
   {b&&p.budget&&<p>{$t("本轮已启动")} {$t(p.budget?.starts||0)} / {$t(b.starts)} {$t("次，跨工序返工")} {$t(p.round||0)} / {$t(b.returns)} {$t("轮。同一问题连续出现")} {$t(b.repeat)} {$t("轮后保存阶段成果。工位连续")} {Math.round(b.idleMs/60000)} {$t("分钟无响应将中止并限次重试。")}</p>}
   {h.repeated.map((v,i)=><p key={i}>{$t(v.count)} {$t("次 ·")} {$t(v.label)}</p>)}
  </details>}
 </section>
}
