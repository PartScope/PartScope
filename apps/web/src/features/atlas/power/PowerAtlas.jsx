import { $t } from '@partscope/i18n'
import React, {useEffect,useMemo,useRef,useState} from 'react'
import {ArrowRight,Box,ChevronLeft,ChevronRight,ExternalLink,Network,Route,X} from 'lucide-react'
import {diagrams,families,reading} from './library.js'
import {PowerModels,usePowerModels} from './PowerModels.jsx'
import {unitDiagram,examplesFor,phoneLayout} from './routes.js'
import {PowerCircuit} from './PowerCircuit.jsx'
import './power-atlas.css'

const evidence={verified:'规格核实',observed:'拆解可见', inferred:'结构推定'}
const linksFor=(g,key)=>g.links.filter(l=>l.from===key||l.to===key)
function sourceLinks(p){
 const links=p.evidence||[]
 const ranked=[...links].sort(([a],[b])=>Number(/拆解|规格|BOM|评测|数据表|Cybenetics/i.test(b))-Number(/拆解|规格|BOM|评测|数据表|Cybenetics/i.test(a)))
 const result=p.url?[[p.brand+' · 产品资料',p.url],...ranked]:ranked
 return result.filter(([,url],i)=>url&&result.findIndex(v=>v[1]===url)===i).slice(0,5)
}
function References({sources}){
 return <div className="powerReading">{sources.map(([name,url])=><a key={url} href={url} target="_blank" rel="noreferrer">{$t(name)}<ExternalLink/></a>)}</div>
}
function useNarrow(){
 const [narrow,set]=useState(()=>matchMedia('(max-width: 760px)').matches)
 useEffect(()=>{
  const query=matchMedia('(max-width: 760px)')
  const notify=()=>set(query.matches)
  query.addEventListener('change',notify)
  return ()=>query.removeEventListener('change',notify)
 },[])
 return narrow
}
export default function PowerAtlas({p,initial,close,locate,pick}){
 const ref=useRef(),pane=useRef()
 const [peer,setPeer]=useState('')
 const models=usePowerModels(p,!!peer)
 const active=models.options.find(row=>row.id===peer&&row.power)||p
 const local=active.id===p.id
 const unit=useMemo(()=>unitDiagram(active.power),[active.power])
 const [reference,show]=useState(unit?null:diagrams[0])
 const [part,select]=useState(initial||'')
 const [demo,focus]=useState('')
 const graph=reference||unit
 const key=reference?demo:part
 const chosen=graph.nodes.find(n=>n.id===key)
 const compact=useNarrow()
 const compare=entry=>{show(entry);focus('')}
 const changeModel=(id,node,compareUnits=true)=>{
  const target=models.options.find(row=>row.id===id)
  if(!target?.power)return
  show(null);setPeer(compareUnits?id:'');select(target.power.nodes.some(n=>n.id===node)?node:'')
 }
 const see=id=>reference?focus(id===key?'':id):select(id)
 const index=graph.nodes.indexOf(chosen)
 const step=offset=>see(graph.nodes[(Math.max(index,0)+offset+graph.nodes.length)%graph.nodes.length].id)
 const direct=chosen?linksFor(graph,key):[]
 const related=examplesFor(unit?.nodes||[],part)
 const example=diagrams.find(d=>d.id===(related[0]||examplesFor(unit?.nodes||[],'llc')[0]))||diagrams[0]
 const series=graph.nodes.filter(n=>['pfc','llc','sync','low'].includes(n.id))
 useEffect(()=>{
  const dialog=ref.current
  dialog.showModal()
  return ()=>dialog.close()
 },[])
 useEffect(()=>{if(pane.current)pane.current.scrollTop=0},[key,graph])
 useEffect(()=>{const body=ref.current.querySelector('.powerBody');body.scrollTop=0;body.querySelector('.powerCanvas').scrollTop=0},[!!reference,!!peer])
 const parts=local?chosen?.parts?.map(id=>p.detail?.findIndex(c=>c.id===id)).filter(i=>i>=0)||[]:[]
 return <dialog ref={ref} className="powerAtlas" aria-label={$t("电源架构图")} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===ref.current)close()}}>
 <div className="powerSheet">
  <header>
    <div className="powerBrand"><Network/><div><h2>{$t("电源架构图")}</h2><p>{$t(p.name)}</p></div></div>
    <div className="powerToggle">
     {unit&&<button aria-pressed={!reference&&!peer} onClick={()=>changeModel(p.id,part,false)}>{$t("本机架构")}</button>}
     {unit&&models.options.length>1&&<button aria-pressed={!!peer&&!reference} onClick={()=>changeModel(active.id,part)}>{$t("机型对照")}</button>}
     <button aria-pressed={!!reference} onClick={()=>compare(example)}>{$t("架构对照")} <b>{diagrams.length}</b></button>
    </div>
    <button className="powerDismiss" aria-label={$t("关闭架构图")} title={$t("关闭 · Esc")} onClick={close}><X/></button>
  </header>
  <div className="powerBody">
   <section className="powerCanvas">
    {!reference&&peer&&<PowerModels models={models} active={active.id} current={p} part={part} onChange={changeModel}/>}
    {reference?<div className="architectureSelect">
      <nav aria-label={$t("按电路功能浏览")}>{families.map((name,i)=><button aria-pressed={reference.section===i} key={name} onClick={()=>compare(diagrams.find(d=>d.section===i))}>{$t(name)}</button>)}</nav>
      <div>{diagrams.filter(d=>d.section===reference.section).map(d=><button key={d.id} data-design={d.id} aria-pressed={d.id===reference.id} onClick={()=>compare(d)}>{$t(d.name)}</button>)}</div>
     </div>:<div className="unitIntro">
       {!peer&&<strong>{series.length?series.map(n=>$t(n.label)).join('  /  '):$t(active.name)}</strong>}
       <nav>{[['','总览'],['bus','+12 V'],['low','+5 V / +3.3 V'],['sb','待机'],['control','控制']].filter(([k])=>!k||graph.nodes.some(n=>n.id===k)).map(([k,t])=><button key={k} aria-pressed={key===k} onClick={()=>select(k)}>{$t(t)}</button>)}</nav>
     </div>}
    <div className="powerGrid">
     <PowerCircuit graph={compact?phoneLayout(graph):graph} focus={see} selected={key} compact={compact}/>
    </div>
    {compact&&<label className="powerMobile">{$t("选择节点")}<select aria-label={$t("架构图节点")} value={key} onChange={e=>see(e.target.value)}>
      <option value="">{$t("总览")}</option>
      {graph.nodes.map((n,i)=><option key={n.id} value={n.id}>{i+1} · {$t(n.label)}</option>)}
    </select></label>}
    <footer>
     <div className="powerKey">
     {[[0,'输入与变换'],[1,'次级输出'],[2,'待机'],[3,'控制信号']].map(([k,name])=><span key={name}><i data-legend={k}/>{$t(name)}</span>)}
     </div>
     <p>{$t(reference?'功能原理示意 · 不对应本机的实际接线':'点选节点查看上游和直接去向。虚线表示控制信号，点线表示推定关系。')}</p>
    </footer>
   </section>
   <aside ref={pane} aria-label={$t("转换级说明")}>
    {!reference&&peer&&<div className="powerModelTitle"><small>{$t(active.brand)}</small><h3>{$t(active.name)}</h3>
      {!local&&<a href={'#'+active.id} onClick={close}>{$t("打开该机型的 3D 视图")} <ArrowRight/></a>}</div>}
    {reference?<div className="powerArticle">
      <span className="powerGrade reference">{$t("架构对照 ·")} {$t(families[reference.section])}</span>
      <h3>{$t(reference.name)}</h3>
      <p>{$t(reference.summary)}</p>
      {!chosen&&<p className="powerNote">{$t("选择图中任意器件，查看它的作用和能量去向。")}</p>}
      {reference.notes&&<p>{$t(reference.notes)}</p>}
    </div>:!chosen?<div className="powerArticle">
      <span className="powerGrade">{$t(local?'本机':'对照机型')} · {graph.nodes.length} {$t("个功能区")}</span>
      <h3>{$t("从输入到输出")}</h3>
      <p>{$t(peer?'点选不同机型的同一列，查看该级的器件与上下游。':'沿箭头查看电能经过的转换级。选择图中任意节点，可以打开同一分区的 3D 特写。')}</p>
      {series.map(n=><button className="powerMilestone" key={n.id} onClick={()=>select(n.id)}>{$t(n.label)}<ArrowRight/></button>)}
      <p className="powerNote">{$t(active.power.note)}</p>
     </div>:null}
    {chosen&&<div className="powerArticle" aria-live="polite">
      <div className="powerPager"><button aria-label={$t("上一节点")} onClick={()=>step(-1)}><ChevronLeft/></button>
       <small>{$t(String(index+1).padStart(2,'0'))} / {graph.nodes.length}</small><button aria-label={$t("下一节点")} onClick={()=>step(1)}><ChevronRight/></button></div>
      <h3>{$t(chosen.label)}</h3>
      {!reference&&<span className={'powerGrade '+chosen.grade}>{$t(evidence[chosen.grade]||'待核实')} · {local?parts.length:chosen.parts?.length||0} {$t("个分件")}</span>}
      <p>{$t(chosen.description)}</p>
      {!reference&&locate&&!!parts.length&&<>
       <button className="powerLocate" onClick={()=>locate(key,false)}><Box/>{$t("定位 3D 实体")}</button>
       <button className="powerLocate alt" onClick={()=>locate(key,true)}><Route/>{$t("查看上游全程")}</button>
       <details><summary>{$t("分件特写 ·")} {parts.length}</summary>{parts.map(i=><button className="powerMilestone" key={i} onClick={()=>pick(i)}>{$t(p.detail[i].label)}<ArrowRight/></button>)}</details>
      </>}
      {direct.length>0&&<h4>{$t("相邻节点")}</h4>}
      {direct.map((l,i)=>{
        const incoming=l.to===key
        const node=graph.nodes.find(n=>n.id===(incoming?l.from:l.to))
        return node&&<button className="powerEdge" key={i} onClick={()=>see(node.id)}><span>{$t(l.kind==='control'?'信号':incoming?'来自':'送往')}</span>{$t(node.label)}<ArrowRight/></button>
      })}
      {!reference&&related.length>0&&<><h4>{$t("同级架构对照")}</h4><div className="powerTags">{related.map(id=>{
        const d=diagrams.find(v=>v.id===id)
        return d&&<button key={id} onClick={()=>compare(d)}>{$t(d.name)}</button>
      })}</div></>}
    </div>}
    <h4>{$t("资料来源")}</h4>
    <References sources={reference?reference.refs.map(k=>reading[k]):sourceLinks(active)}/>
    <p className="powerNote">{$t("功能关系示意，不提供接线或拆机指引。电源内部有危险高压。")}</p>
   </aside>
  </div>
 </div></dialog>
}
