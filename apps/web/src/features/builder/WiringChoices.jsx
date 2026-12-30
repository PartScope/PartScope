// SPDX-License-Identifier: AGPL-3.0-only
import React,{useRef} from 'react'
import {Check,ChevronDown,RotateCw} from 'lucide-react'
import {browseButtons} from '../../shared/navigation.js'
import {wiringLabel,wiringReason} from './wiring-text.js'

const degrees=q=>Number.isInteger(q)?q*90+'°':'—'
export function LeadAngles({report,routing,update,t}){
 const parts={tower:t('风冷散热器','Air cooler'),case:t('机箱','Case'),radiator:t('冷排','Radiator')}
 const all=report.fanTurns||[]
 const adjustable=all.filter(f=>f.quarters?.length>1||routing.turns?.[f.slot]!=null)
 if(!adjustable.length)return <p>{t('当前风扇没有经过确认的可调安装角。','No verified alternative mounting angles for these fans.')}</p>
 return <>
  <div className="cableHeading"><strong>{t('风扇出线方向','Fan lead direction')}</strong><small>{adjustable.length}{t(' 处可调',' mounts')}</small></div>
  <p>{t('绕扇轴旋转扇框，保持风向。仅列出安装孔和卡扣允许的角度。','Turn the frame about the fan axis without reversing airflow. Only supported mounting angles appear.')}</p>
  <div className="cableStack">
   {adjustable.map(f=>{
    const name=wiringLabel(t,f.label,f.slot)
    const selected=routing.turns?.[f.slot]
    return <section className="cableFan" key={f.slot} data-turn={f.slot}>
     <div className="cableHeading"><RotateCw/><strong>{name}</strong><small>{parts[f.part]}</small></div>
     <p>{t('当前安装角','Installed angle')} {degrees(f.quarter)}</p>
     <div className="cableAngles" role="group" aria-label={name} onKeyDown={browseButtons}>
      {[null,...f.quarters].map(q=><button key={q??'auto'} type="button" aria-pressed={(selected??null)===q}
       onClick={()=>update('turns',f.slot,q)}>{q==null?t('自动','Auto'):degrees(q)}</button>)}
     </div>
     {f.reason&&<p className="cableWarning">{wiringReason(t,f.reason,'Check the hole pattern, clips and fixed connections.')}</p>}
    </section>
   })}
  </div>
  {all.length>adjustable.length&&<p>{t('另有固定出线或安装角未核实的风扇','Fixed or unverified mounts')} · {all.length-adjustable.length}</p>}
 </>
}

const wireName=(row,t)=>wiringLabel(t,row.name,row.connectionKey)
const openingName=(gate,t)=>wiringLabel(t,gate.label,gate.id)
export function Openings({report,routing,update,t,focusWire,setFocusWire}){
 const list=useRef(null)
 const wires=(report.wires||[]).filter(row=>row.connectionKey)
 const gates=(report.windows||[]).filter(g=>g.kind==='window'||g.kind==='edge')
 const active=wires.find(row=>row.connectionKey===focusWire)||wires[0]
 if(!gates.length)return <p>{t('当前机箱没有已标定的穿线孔或绕边位置。','No verified openings or edge paths for this case.')}</p>
 if(!active)return <p>{t('没有可指定穿线孔的连接线。请先安装带接口的配件。','No eligible cables. Install parts with registered connections first.')}</p>
 const key=active.connectionKey,selected=routing.windows?.[key]
 const path=(active.through||[]).filter(step=>step.kind!=='strap')
 if(['atx','eps','gpu','sata','pcie'].includes(active.family))path.reverse()
 const current=path.map(p=>openingName(p,t)).join(' → ')
 const selectWire=id=>{
  setFocusWire(id)
  list.current.open=false
  list.current.querySelector('summary').focus()
 }
 return <>
  <div className="cableHeading"><strong>{t('按线选择穿线孔','Choose a cable opening')}</strong><small>{wires.length}{t(' 条线',' leads')}</small></div>
  <p>{t('指定一处必经位置，其余路径自动求解。请另行核对插头能否穿过。','Choose one required opening. The remaining path is automatic. Verify plug clearance separately.')}</p>
  <details className="cableList" ref={list}>
   <summary><span><small>{t('连接线','Cable')}</small>{wireName(active,t)}</span><ChevronDown/></summary>
   <div>{wires.map(w=><button key={w.connectionKey} type="button" aria-pressed={key===w.connectionKey}
    onClick={()=>selectWire(w.connectionKey)}><span>{wireName(w,t)}</span>
    {routing.windows?.[w.connectionKey]&&<small>{t('已指定','Pinned')}</small>}
    {!w.ok&&<small className="cableWarning">{w.unassessed?t('待核','Check'):t('未接通','Failed')}</small>}</button>)}</div>
  </details>
  <p className="cableTrace">{t('当前路径','Current path')} · {active.ok?current||t('未穿孔','No opening'):wiringReason(t,active.reason)||t('未接通','Not connected')}</p>
  <div className="cableOpenings" role="radiogroup" aria-label={wireName(active,t)}>
   {[{id:'',label:t('自动选择','Auto-select')},...gates].map(g=>{
    const checked=(selected||'')===g.id,used=path.some(p=>p.id===g.id)
    return <label key={g.id} data-selected={checked}>
     <input type="radio" name="requiredOpening" value={g.id} checked={checked} onChange={()=>update('windows',key,g.id)}/>
     <span>{openingName(g,t)}
      {g.id&&<small>{g.kind==='edge'?t('绕边','Edge'):t('穿孔','Opening')}{used&&t(' · 当前经过',' · In use')}</small>}
     </span>
     {checked&&<Check/>}
    </label>
   })}
  </div>
 </>
}
