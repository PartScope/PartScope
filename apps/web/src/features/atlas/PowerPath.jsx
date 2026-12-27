import { $t } from '@partscope/i18n'
import React from 'react'
import {X,ArrowDown,ArrowRight,Zap,ChevronLeft,ChevronRight,Focus} from 'lucide-react'
import './power.css'

export function PowerPath({p,step,onStep,close,pick,openPower}){
 const {node,routes,whole,inputs,outputs}=step
 const {nodes}=p.power
 const i=nodes.indexOf(node)
 const go=id=>onStep(id,whole)
 const turn=delta=>go(nodes[(i+delta+nodes.length)%nodes.length].id)
 const label=k=>nodes.find(q=>q.id===k)?.label
 const direct=(link,incoming)=>{
  const id=incoming?link.from:link.to
  return <button className="powerLink" key={link.from+'-'+link.to+'-'+link.label} onClick={()=>go(id)}>
   {incoming?<ChevronLeft/>:null}
   <span>{$t(label(id))}<small>{$t(link.kind==='control'?'信号 · ':'')}{$t(link.label)}</small></span>
   {!incoming?<ChevronRight/>:null}
  </button>
 }
 return <section className="powerPanel frosted" aria-label={$t("电源功率路径")}>
  <div className="powerTitle"><Zap/><b>{$t("功率路径")}</b><button aria-label={$t("退出功率路径")} onClick={close}><X/></button></div>
  <div className="powerJump">
   <button aria-label={$t("上一转换级")} onClick={()=>turn(-1)}><ChevronLeft/></button>
   <select aria-label={$t("选择转换级")} value={node.id} onChange={e=>go(e.target.value)}>
    {nodes.map(q=><option key={q.id} value={q.id}>{$t(q.label)}</option>)}
   </select>
   <button aria-label={$t("下一转换级")} onClick={()=>turn(1)}><ChevronRight/></button>
  </div>
  <div className="powerModes">{['当前分区','上游全程'].map((title,k)=>
   <button key={title} onClick={()=>onStep(node.id,!!k)} aria-pressed={!!k===whole}>{$t(title)}</button>)}</div>
  {whole&&routes.map((trail,n)=>{
   const via=p.power.links.find(l=>l.to===node.id&&l.from===trail.at(-2))
   return <ol key={n} className="powerSteps" aria-label={$t('上游分支 '+(n+1))}>
    {routes.length>1&&<li className="powerCaption">{$t(via?.label||'分支 '+(n+1))}</li>}
    {trail.map((k,i)=>{
     const link=p.power.links.find(l=>l.to===k&&l.from===trail[i-1])
     return <li key={k}>{link?.kind==='control'?<small>{$t("控制信号 →")}</small>:i>0&&<ArrowDown/>}<button aria-current={k===node.id?'step':undefined} onClick={()=>go(k)}>{$t(label(k))}</button></li>
    })}</ol>
  })}
  <button className="powerAtlasButton" onClick={openPower}>{$t("查看整机架构图")}<ArrowRight/></button>
  <div className="powerArea" aria-live="polite">
   <strong>{$t(node.label)}</strong>
   <small>{$t(node.grade==='verified'?'资料核实':node.grade==='observed'?'拆解可见':'结构推定')} · {$t(node.side==='back'?'背面':'正面')} · {node.parts.length} {$t("件")}</small>
   <p>{$t(node.description)}</p>
  </div>
  <div className="powerFlow">{inputs.length>0&&<div><b>{$t("来自")}</b>{inputs.map(l=>direct(l,true))}</div>}
   {outputs.length>0&&<div><b>{$t("送往")}</b>{outputs.map(l=>direct(l,false))}</div>}</div>
  <div className="powerFind">
   <details><summary><Focus/>{$t("查看分件")}</summary>
    {node.parts.map(id=>{
     const at=p.detail.findIndex(o=>o.id===id)
     return at<0?null:<button key={id} onClick={()=>pick(at)}>{$t(p.detail[at].label)}<ArrowRight/></button>})}</details>
   <small>{$t("功能框图 · 高亮对应实体")}</small>
  </div>
 </section>
}
