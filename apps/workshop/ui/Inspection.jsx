import { $t, getLocale } from '@partscope/i18n'
import React,{useEffect,useRef,useState} from 'react'
import {ChevronRight,ClipboardCheck,ArrowUpRight,Check,CircleDashed,ScanLine,ChevronDown,X} from 'lucide-react'

const metric={measured:'量测通过',waiting:'待量测',missing:'待检入',failed:'量测未过'}
const operation={done:'已通过',checking:'复测中',returned:'已退回',blocked:'暂未通过',waiting:'等待中'}
const event={start:'开始',rework:'退回',retry:'重试',issue:'未通过',done:'完成',review:'待你复核'}
const day=t=>new Date(t).toLocaleString(getLocale(),{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
function findingHref(p,live,part){
 if(!live||!part)return null
 const pick={IO_SHIELD:'pull',Z890_PCH:'lift',DIMM2:'remove',DIMM2_CARD:'detail'}
 return pick[part]?live+'/part/'+encodeURIComponent(part)+'?view='+pick[part]:null
}
function Sheet({p,v,phases,close,project,live}){
 const ref=useRef()
 const [tab,setTab]=useState(v.issues.length?'issues':v.readings.length?'observations':'history')
 useEffect(()=>{
  const n=ref.current
  n.showModal()
  return ()=>{n.close()}
 },[])
 const active=v.active.join('、')
 const nav=[['issues','退回单',v.issues.length],['observations','实测记录',v.readings.length],['history','检验历程',null]]
 const first=v.issues.find(t=>t.blocked)||v.issues[0]
 const count=v.comparison.length
 const title=v.signed?'已签核':v.eligible?'等待你复核':v.assembly==='checking'?'装配检验中':v.assembly==='done'?(v.passed===count?'交付核对中':'实拍对照中'):v.assembly==='returned'?'装配检验退回':v.assembly==='blocked'?'装配检验未通过':v.model?'待装配检验':'尚待检入模型'
 const steps=[['模型量测',metric[v.machine],v.machine==='measured'],['装配检验',operation[v.assembly],v.assembly==='done'],['实拍对照',v.passed+' / '+count,v.passed===count],['交付前复核',v.signed?'已签核':v.eligible?'待你复核':'未到达',v.signed]]
 return <dialog ref={ref} className="vi-sheet" aria-labelledby="vi-title" onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===ref.current)close()}}>
  <div className="vi-shell">
   <header><div><small>{$t(p.name)}　/　r{$t(v.rev)}</small><h2 id="vi-title">{$t(title)}</h2></div>
    <button type="button" aria-label={$t("关闭验收记录")} onClick={close}><X/></button>
   </header>
   <div className="vi-scroll">
    <div className="vi-summary">
     {steps.map(([k,val,ok])=><section key={k} data-ok={!!ok}><small>{ok?<Check/>:<CircleDashed/>}{$t(k)}</small><strong>{$t(val)}</strong></section>)}
    </div>
    <p className="vi-read">{$t(v.at?'最近一次本版量测 '+day(v.at)+'　·　r'+v.measuredRev+'　·　':'')}{$t(v.model?'模型 '+v.model:'尚无检入模型')}
     {active&&<span>{$t("当前工位")}　{$t(active)}</span>}</p>
    {v.prior&&<p className="vi-prior">{$t("上次量测　r")}{$t(v.prior.rev)} · {$t(day(v.prior.at))} · {$t(v.prior.measured?'量测通过':'量测未过')}　{$t("只作历史对照")}</p>}
    {v.errors.map((e,i)=><p className="vi-error" key={i}>{$t(e)}</p>)}
    <details className="vi-photos"><summary><ScanLine/>{$t("实拍对照")}　{$t(v.passed)} / {$t(count)}
      <span>{$t(v.comparison.filter(x=>!x.count).length?'有视角缺少原图':v.visual==='running'?'正在核验':v.passed===count?'已核验':'查看可用原图数')}</span><ChevronDown/></summary>
     <ul>{v.comparison.map(q=><li key={q.view} data-state={q.passed?'done':q.count?'waiting':'missing'}><b>{$t(q.label)}</b><span>{$t(q.passed?'已核验':q.count?q.count+' 张候选':'缺少原图')}</span></li>)}</ul>
     <p>{$t("原图按方向和分辨率筛选。每个视角都要核对相同版本的模型，候选数量不计入验收进度。")}</p>
    </details>
    <div className="vi-tabs" aria-label={$t("查看验收记录")}>{nav.map(([key,label,n])=>
     <button key={key} type="button" aria-pressed={tab===key} onClick={()=>setTab(key)}>{$t(label)}{n!=null&&<small>{n}</small>}</button>)}</div>
    {tab==='issues'&&<>
     {!!v.issues.length&&<p className="vi-hint">{$t("待处理")} {$t(v.open)} {$t("项　·　依据已变，待复测")} {$t(v.recheck)} {$t("项")}</p>}
     {!v.issues.length&&<p className="vi-empty">{$t("当前没有未结的退回单。装配检验和实拍对照分别记录。")}</p>}
     {[...v.issues].sort((a,b)=>Number(b.blocked)-Number(a.blocked)).map(t=><details key={t.id} className="vi-row" open={t.id===first?.id}>
      <summary><i data-hold={t.blocked}>{$t(t.blocked?'待处理':'待复测')}</i><b>{$t(t.part||phases[t.stage]?.label||'整机')}</b><span>{$t(phases[t.role]?.label||t.role)}</span><ChevronDown/></summary>
      <p>{$t(t.issue)}</p><footer><time>{$t(day(t.at))}　{$t(!t.current?'先前版本退回':'本版退回')}</time>
       {findingHref(p,live,t.part)&&<a href={findingHref(p,live,t.part)} onClick={close}>{$t("查看部件")}<ArrowUpRight/></a>}</footer>
     </details>)}
    </>}
    {tab==='observations'&&<>
     {v.prior&&!!v.readings.length&&<p className="vi-hint">{$t("以下为 r")}{$t(v.prior.rev)} {$t("的测线记录，本版需独立复测。")}</p>}
     {!v.readings.length&&<p className="vi-empty">{$t("本版尚未写入单件测线记录。量测通过仅代表相应的自动检查通过。")}</p>}
     {v.readings.map((q,i)=><details className="vi-row" key={q.ticket} open={i===0}>
      <summary><i>{$t(q.rays)} {$t("条测线")}</i><b>{$t(q.part)}</b><span>{$t(day(q.at))}</span><ChevronDown/></summary>
      <p>{$t(q.observation)}</p>{q.limit&&<p className="vi-limit">{$t("未核实范围")}　{$t(q.limit)}</p>}
      <footer><time>{$t(q.name)}</time>{(!v.prior||v.prior.model===v.model)&&findingHref(p,live,q.part)&&<a href={findingHref(p,live,q.part)} onClick={close}>{$t("查看部件")}<ArrowUpRight/></a>}</footer>
     </details>)}
    </>}
    {tab==='history'&&<ol className="vi-log">{!v.log.length&&<li>{$t("尚未进入装配检验。")}</li>}{v.log.map(e=>
      <li key={e.seq}><time>{$t(day(e.at))}</time><div><b>{$t(phases[e.role]?.label)} · {$t(event[e.kind]||e.kind)}</b><p>{$t(e.note)}</p></div></li>)}</ol>}
   </div>
   <footer className="vi-links">
    <a href={project(p.id,'sources')} onClick={close}>{$t("证据库")}<ArrowUpRight/></a><a href={project(p.id,'model')} onClick={close}>{$t("检入模型")}<ArrowUpRight/></a>
    {(v.eligible||v.passed>0||v.signed)&&<a href={project(p.id,'review')} onClick={close}>{$t("验收对照")}<ArrowUpRight/></a>}
   </footer>
  </div>
 </dialog>
}
export function Inspection({p,phases,live,project}){
 const v=p.validation,[open,show]=useState(false)
 if(p.validationError)return <p className="vi-error">{$t(p.validationError)}</p>
 if(!v)return null
 return <>
  <button className="vi-entry" type="button" aria-label={$t("打开验收记录")} aria-haspopup="dialog" onClick={()=>show(true)}>
   <ClipboardCheck/><strong>{$t("验收记录")}</strong>
   <span className="vi-wide">{$t(v.attempts?'装配检验已启动 '+v.attempts+' 轮':'等待装配检验')}</span>
   {v.issues.length>0?<em>{$t(v.open>0?'待处理 '+v.open+' 项':'待复测 '+v.recheck+' 项')}</em>:<span>{$t(v.assembly==='waiting'?metric[v.machine]:'装配'+operation[v.assembly])}</span>}
   <span className="vi-view">{$t("实拍对照")} {$t(v.passed)}/{v.comparison.length}</span><ChevronRight/>
  </button>
  {open&&<Sheet {...{p,v,phases,live,project}} close={()=>show(false)}/>}
 </>
}
