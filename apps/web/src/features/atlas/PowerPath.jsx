import { $t, msgText } from '@partscope/i18n'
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
   <span>{$t(label(id))}<small>{(link.kind==='control'?msgText('atlas.signal')+' ':$t(''))}{$t(link.label)}</small></span>
   {!incoming?<ChevronRight/>:null}
  </button>
 }
 return <section className="powerPanel frosted" aria-label={msgText('atlas.psuPowerPath')}>
  <div className="powerTitle"><Zap/><b>{msgText('atlas.powerPath')}</b><button aria-label={msgText('atlas.exitPowerPath')} onClick={close}><X/></button></div>
  <div className="powerJump">
   <button aria-label={msgText('atlas.previousStage')} onClick={()=>turn(-1)}><ChevronLeft/></button>
   <select aria-label={msgText('atlas.selectConversionStage')} value={node.id} onChange={e=>go(e.target.value)}>
    {nodes.map(q=><option key={q.id} value={q.id}>{$t(q.label)}</option>)}
   </select>
   <button aria-label={msgText('atlas.nextStage')} onClick={()=>turn(1)}><ChevronRight/></button>
  </div>
  <div className="powerModes">{['当前分区','上游全程'].map((title,k)=>
   <button key={title} onClick={()=>onStep(node.id,!!k)} aria-pressed={!!k===whole}>{$t(title)}</button>)}</div>
  {whole&&routes.map((trail,n)=>{
   const via=p.power.links.find(l=>l.to===node.id&&l.from===trail.at(-2))
   return <ol key={n} className="powerSteps" aria-label={msgText('phrases.upstreamBranch', (n+1))}>
    {routes.length>1&&<li className="powerCaption">{$t(via?.label||'分支 '+(n+1))}</li>}
    {trail.map((k,i)=>{
     const link=p.power.links.find(l=>l.to===k&&l.from===trail[i-1])
     return <li key={k}>{link?.kind==='control'?<small>{msgText('atlas.controlSignal')}</small>:i>0&&<ArrowDown/>}<button aria-current={k===node.id?'step':undefined} onClick={()=>go(k)}>{$t(label(k))}</button></li>
    })}</ol>
  })}
  <button className="powerAtlasButton" onClick={openPower}>{msgText('atlas.showSystemArchitecture')}<ArrowRight/></button>
  <div className="powerArea" aria-live="polite">
   <strong>{$t(node.label)}</strong>
   <small>{(node.grade==='verified'?msgText('atlas.verifiedInReferences'):(node.grade==='observed'?msgText('atlas.visibleInTeardown'):msgText('atlas.inferredStructure')))} · {(node.side==='back'?msgText('builder.back'):msgText('atlas.front'))} · {node.parts.length} {msgText('builder.items')}</small>
   <p>{$t(node.description)}</p>
  </div>
  <div className="powerFlow">{inputs.length>0&&<div><b>{msgText('atlas.from')}</b>{inputs.map(l=>direct(l,true))}</div>}
   {outputs.length>0&&<div><b>{msgText('atlas.to2')}</b>{outputs.map(l=>direct(l,false))}</div>}</div>
  <div className="powerFind">
   <details><summary><Focus/>{msgText('atlas.viewPart')}</summary>
    {node.parts.map(id=>{
     const at=p.detail.findIndex(o=>o.id===id)
     return at<0?null:<button key={id} onClick={()=>pick(at)}>{$t(p.detail[at].label)}<ArrowRight/></button>})}</details>
   <small>{msgText('atlas.blockDiagramSelectToHighlightAPart')}</small>
  </div>
 </section>
}
