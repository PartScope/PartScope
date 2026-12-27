import { $t } from '@partscope/i18n'
import React,{useEffect,useRef,useState} from 'react'
import {ArrowUpRight,ChevronLeft,ChevronRight,ScanLine,X,ZoomIn,ZoomOut} from 'lucide-react'
import {get} from './api'

const views={front:'正面',back:'背面',angle:'斜视',side:'侧面',detail:'细节',explode:'爆炸',inside:'背甲下方'}
const groups={target:'金色实物与厂图',mechanical:'机械图',donor:'授权银色样板',lead:'补充对照'}
const uses={measured:'原图量测',inferred:'结构推定',unknown:'未能确认'}
const phase=t=>({running:'进行中',done:'已完成',blocked:'待处理',paused:'已暂停'})[t?.state]||'待开始'
const picture=(key,hash)=>'/api/crew/'+key+'/fit?asset='+hash

function Regions({data,job}){
 const [index,select]=useState(0),[zoom,setZoom]=useState(false)
 const {photos,readings}=data,mark=readings[index]||readings[0]
 const shot=photos.find(x=>x.id===mark.source)
 const [x,y,w,h]=mark.region
 // These are original photo pixels. Crop in SVG coordinates, retaining
 // the source aspect ratio, without changing the actual measured region.
 const inset=Math.max(Math.max(w,h)*.13,6)
 const ax=Math.max(0,x-inset),ay=Math.max(0,y-inset)
 const box=zoom?[ax,ay,Math.min(shot.width,x+w+inset)-ax,Math.min(shot.height,y+h+inset)-ay]:[0,0,shot.width,shot.height]
 const url=picture(job,shot.hash)
 const choose=v=>{select(v);setZoom(false)}
 return <div className="af-regions">
  <div className="af-picker">
   <button aria-label={$t("上一处定位")} disabled={!index} onClick={()=>choose(index-1)}><ChevronLeft/></button>
   <select aria-label={$t("选择原片定位")} value={index} onChange={e=>choose(+e.target.value)}>
    {readings.map((v,i)=><option value={i} key={i}>{i+1} / {readings.length}　{$t(v.feature)} · {$t(groups[photos.find(q=>q.id===v.source).group])}</option>)}
   </select>
   <button aria-label={$t("下一处定位")} disabled={index===readings.length-1} onClick={()=>choose(index+1)}><ChevronRight/></button>
  </div>
  <button className="af-photo" type="button" aria-label={$t(zoom?'看整张原图':'放大定位区域')} onClick={()=>setZoom(!zoom)}>
   <svg viewBox={box.join(' ')} preserveAspectRatio="xMidYMid meet" role="img" aria-label={$t(mark.feature)}>
    <image key={shot.hash} href={url} width={shot.width} height={shot.height}/>
    <rect x={x} y={y} width={w} height={h} fill="none" stroke="#00161c" strokeWidth={4} vectorEffect="non-scaling-stroke"/>
    <rect x={x} y={y} width={w} height={h} fill="none" stroke="#55ffe5" strokeWidth={2} vectorEffect="non-scaling-stroke"/>
   </svg>
   <span>{zoom?<ZoomOut/>:<ZoomIn/>}{$t(zoom?'全图':'放大')}</span>
  </button>
  <div className="af-caption"><span>{$t(groups[shot.group])} · {$t(shot.width)} × {$t(shot.height)}</span>
   <a href={url} target="_blank" rel="noreferrer">{$t("原图")}<ArrowUpRight/></a></div>
  <div aria-live="polite">
   <h3><span data-use={mark.use}>{$t(uses[mark.use])}</span>{$t(mark.feature)}</h3>
   <p>{$t(mark.finding)}</p>
   <small>{$t(shot.label)}　·　{shot.id}</small>
  </div>
 </div>
}
function ViewReport({report,job}){
 const [index,set]=useState(()=>Math.max(0,report.views.findIndex(v=>v.note.includes('退回项'))))
 const q=report.views[index]
 return <div className="af-regions">
  <p className="vi-hint">{$t("第")} {$t(report.frame)} {$t("帧 ·")} {$t(report.issues?'已退回合装工位，以下为当时的检验画面':'独立复检已通过，仅限推定样板')}</p>
  <div className="af-tabs">{report.views.map(({view},i)=><button key={view} aria-pressed={i===index} onClick={()=>set(i)}>{$t(views[view])}</button>)}</div>
  <a className="af-render" href={picture(job,q.hash)} target="_blank" rel="noreferrer"><img key={q.hash} src={picture(job,q.hash)} alt={$t(views[q.view]+'独立检验渲染图')}/></a>
  <p>{$t(q.note)}</p>
 </div>
}
function Sheet({p,live,project,close}){
 const box=useRef()
 const [tab,set]=useState('evidence'),[data,show]=useState(null),[error,warn]=useState(''),[retry,request]=useState(0)
 const {finishSurvey:survey,finishModel:model,finishInspect:review}=p.tasks
 useEffect(()=>{
  const node=box.current
  node.showModal()
  return ()=>node.close()
 },[])
 useEffect(()=>{
  const ctrl=new AbortController()
  warn('')
  get('crew/'+p.key+'/fit',ctrl.signal).then(v=>{if(!ctrl.signal.aborted)show(v)})
   .catch(e=>{if(!ctrl.signal.aborted){show(null);warn(e.message)}})
  return ()=>ctrl.abort()
 },[p.key,survey.metrics?.proof,model.metrics?.proof,review.metrics?.proof,retry])
 const ready=review.state==='done'&&data?.review&&data.model?.hash===review.metrics?.asset
 const hasReview=ready||data?.returned
 const content=tab==='views'&&!hasReview?'evidence':tab
 const tabs=[['evidence','原片定位'],['limits','装配依据'],['views',ready?'独立复检':data?.returned?'退回记录':'独立复检']]
 return <dialog ref={box} className="vi-sheet af-sheet" onClick={e=>{if(e.target===box.current)close()}}
  aria-labelledby="af-title" onCancel={e=>{e.preventDefault();close()}}>
  <div className="vi-shell">
   <header><div><small>{$t(p.name)}　/　r{$t(p.rev)}　{$t("·　推定版")}</small><h2 id="af-title">{$t("金色外观与银色裸板")}</h2></div>
    <button onClick={close} aria-label={$t("关闭合装记录")}><X/></button>
   </header>
   <div className="vi-scroll">
    {error?<p role="alert">{$t(error)} <button onClick={()=>request(retry+1)}>{$t("重试")}</button></p>:!data?<p>{$t("读取工位记录…")}</p>:<>
     <p className="vi-prior">{data.photos.length} {$t("张原片 ·")} {data.readings.length} {$t("处定位 ·")} {$t(data.contacts)} {$t("个触点")}　{$t(ready?'合装复检完成，待你复核':'合装 '+phase(model)+'，独立复检 '+phase(review))}</p>
     <div className="vi-tabs">{tabs.map(([k,name])=><button key={k} disabled={k==='views'&&!hasReview}
       aria-pressed={content===k} onClick={()=>set(k)}>{$t(name)}{k==='views'&&<small>{hasReview?6:0}/6</small>}</button>)}</div>
     {content==='evidence'&&<Regions data={data} job={p.key} key={data.proof}/>}
     {content==='limits'&&<div className="af-notes">
      <h3>{$t("测量与对齐")}</h3><p>{$t(data.fit)}</p>
      {data.model&&model.state==='done'&&<><h3>{$t("第")} {$t(data.model.frame)} {$t("帧 ·")} {$t(data.parts)} {$t("个分件")}</h3>{data.model.items.map(i=>
       <details className="vi-row" key={i.id}><summary><b>{$t(i.name)}</b><ChevronRight/></summary><p>{$t(i.detail)}</p>
        {live&&<a href={live+'/part/'+encodeURIComponent(i.id)+'?view=detail'} onClick={close}>{$t("查看装配位置")} <ArrowUpRight/></a>}</details>)}</>}
      <h3>{$t("仍未证实的部分")}</h3>
      <ul>{[...new Set([...data.limits,...(model.state==='done'&&data.model?.limits||[]),...(ready?data.review.limits:[])])].map(q=><li key={q}>{$t(q)}</li>)}</ul>
     </div>}
     {content==='views'&&<><ViewReport report={ready?data.review:data.returned} key={ready?data.review.at:data.returned.at} job={p.key}/>
      {ready&&data.returned&&<details className="vi-row"><summary>{$t("上次退回的第")} {$t(data.returned.frame)} {$t("帧")}<ChevronRight/></summary><ViewReport report={data.returned} job={p.key}/></details>}</>}
    </>}
   </div>
   <footer className="vi-links">
    <a href={project(p.id,'bom/donor')} onClick={close}>{$t("样板标注")}<ArrowUpRight/></a>
    {live&&<a href={live} onClick={close}>{$t("实时预览")}<ArrowUpRight/></a>}
   </footer>
  </div>
 </dialog>
}
export function AssemblyEvidence({p,live,project}){
 const [open,show]=useState(false)
 const {finishSurvey:survey,finishModel:model,finishInspect:review}=p.tasks
 if(!p.donor||survey?.state!=='done')return null
 return <>
  <button type="button" className="vi-entry" aria-label={$t("打开合装记录")} aria-haspopup="dialog" onClick={()=>show(true)}>
   <ScanLine/><strong>{$t("合装记录")}</strong>
   <span>{$t("原片定位")} {$t(survey.metrics.regions)} {$t("处")}</span>
   <span className="vi-wide">{$t("整条合装 ·")} {$t(phase(model))}</span>
   <span className="vi-view">{$t(review.state==='done'?'独立复检 '+review.metrics.views+'/6':review.state==='running'?'六视角复检中':p.feedback?.some(q=>q.by==='finishInspect')?'查看退回记录':'待独立复检')}</span><ChevronRight/>
  </button>
  {open&&<Sheet {...{p,live,project}} close={()=>show(false)}/>}
 </>
}
