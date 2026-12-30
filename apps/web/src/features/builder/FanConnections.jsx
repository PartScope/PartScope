// SPDX-License-Identifier: AGPL-3.0-only
import React from 'react'
import {Fan,Network} from 'lucide-react'
import {wiringLabel,wiringReason} from './wiring-text.js'

const amps=(a,t)=>a==null?t('待核','Unknown'):Number(Number(a).toFixed(3))+' A'
const fanTitle=(fan,t)=>wiringLabel(t,fan.label||fan.location,fan.slot)
const targetTitle=(id,t)=>id==='direct'?t('直连主板','Direct'):id==='hub'?t('机箱 Hub','Case hub'):t('分线器 ','Splitter ')+id

// Keep invalid saved selections visible and removable after a hardware change.
function Choice({name,label,value,options,auto,t,change}){
 const here=options.some(o=>o.id===value)
 return <label className="cableChoice"><span>{label}</span>
  <select aria-label={name} value={value||''} onChange={e=>change(e.target.value)}>
   <option value="">{t('自动','Auto')}{!value&&auto?' · '+auto:''}</option>
   {value&&!here&&<option disabled value={value}>{wiringLabel(t,value,'—')} · {t('不可用','Unavailable')}</option>}
   {options.map(o=><option key={o.id} value={o.id} disabled={o.disabled}>{o.label||o.id}</option>)}
  </select>
 </label>
}

function Group({group:g,plan,routing,update,t}){
 const hub=g.controlOnly,who=hub?t('机箱 Hub','Case hub'):g.direct?fanTitle(g.members[0],t):targetTitle(g.id,t)
 const candidates=hub?plan.hub?.control||[]:g.members[0].board.filter(id=>g.members.every(f=>f.board.includes(id)))
 const headers=plan.available.filter(p=>candidates.includes(p.id)).map(p=>({
  id:p.id,label:[p.id,p.amps!=null&&amps(p.amps,t),p.usage==='full-speed'&&t('全速','Full speed'),p.usage==='pump'&&t('泵兼用','Pump')].filter(Boolean).join(' · ')
 }))
 const tach=g.members.filter(f=>!hub||plan.hub.ports.some(p=>p.tach&&f.bank.includes(p.id))).map(f=>({id:f.slot,label:fanTitle(f,t)}))
 const source=tach.find(o=>o.id===g.tach)
 const header=routing.headers?.[g.id],rpm=routing.rpm?.[g.id]
 return <div className="cableGroup" data-group={g.id} data-error={!!g.error}>
  {!g.direct&&<><div className="cableHeading">
   <Network/><strong>{hub?wiringLabel(t,g.label,who):who}</strong>
   <small>{g.members.length} / {hub?plan.hub.ports.length:2}</small>
  </div>
  <p>{g.members.map(f=>fanTitle(f,t)).join(' · ')}</p></>}
  <Choice name={who+' · '+t('主板接口','Header')} label={t('主板接口','Header')} value={header} options={headers}
   auto={g.header} t={t} change={id=>update('headers',g.id,id)}/>
  {!g.direct&&(tach.length||rpm?<Choice name={who+' · '+t('测速风扇','RPM source')} label={t('测速风扇','RPM source')} value={rpm}
   options={tach} auto={source?.label} t={t} change={id=>update('rpm',g.id,id)}/>:<p>{t('无兼容的测速端，当前不能回传转速。','No compatible RPM output.')}</p>)}
  {!g.direct&&<small>{hub?t('Hub 负载','Hub load'):t('接口负载','Header load')} · {g.members.some(f=>f.amps==null)?t('待核','Unknown'):amps(g.amps,t)} / {amps(g.capacity,t)}
   {hub&&plan.hub.maxOutputWatts>0?' · '+plan.hub.maxOutputWatts+' W':''}</small>}
  {g.error&&<p className="cableWarning">{wiringReason(t,g.error)}</p>}
 </div>
}

export default function FanConnections({plan,routing,update,t}){
 if(!plan.fans.length)return <p>{t('未发现可分配的机箱风扇。请检查机箱和风扇安装位。','No assignable case fans. Check the case and fan mounts.')}</p>
 const shared=plan.groups.filter(g=>!g.direct)
 const ports=plan.hub?.ports||[]
 const enabled=['direct',...(ports.length?['hub']:[]),'A','B','C']
 const assigned=new Map(plan.groups.flatMap(g=>g.members.map(f=>[f.slot,g])))
 const labels=plan.occupied.map(p=>wiringLabel(t,p.id,'—')).join(' · ')
 return <>
  <div className="cableHeading"><strong>{t('机箱风扇','Case fans')}</strong><small>{plan.fans.length}{t(' 路出线',' leads')}</small></div>
  <p>{ports.length?t('自动优先把原装风扇接到 Hub，再由 Hub 接主板。','Auto routes stock fans to the case hub first. The hub connects to the board.'):
   t('此机箱没有可用的风扇 Hub。可直连主板，或另配双路分线器。','No available case hub. Connect directly or add a 2-way splitter.')}</p>
  {labels&&<details className="cableNote"><summary>{t('已占用或保留的接口','Occupied or reserved headers')}</summary><p>{labels}</p></details>}
  <div className="cableStack">
   {plan.fans.map(f=>{
    const group=assigned.get(f.slot),title=fanTitle(f,t)
    const options=enabled.map(id=>({id,label:targetTitle(id,t),disabled:id==='hub'&&!f.bank.length}))
    return <section className="cableFan" key={f.slot} data-fan={f.slot}>
     <div className="cableHeading"><Fan/><strong>{title}</strong><small>{f.factory?t('原装','Stock'):t('加装','Added')}</small></div>
     <p>{[wiringLabel(t,f.device,''),f.slots?.length>1&&'× '+f.slots.length,f.pins&&f.pins+' pin',amps(f.amps,t)].filter(Boolean).join(' · ')}</p>
     <Choice name={title+' · '+t('接至','Connect to')} label={t('接至','Connect to')} value={routing.targets?.[f.slot]} options={options}
      auto={targetTitle(f.target,t)} t={t} change={id=>update('targets',f.slot,id)}/>
     {group?.direct?<Group group={group} {...{plan,routing,update,t}}/>:
      <div className="cablePath">{[wiringLabel(t,f.hubPort,targetTitle(f.target,t)),f.header,group?.tach===f.slot&&t('测速','RPM')].filter(Boolean).join(' → ')}</div>}
     {f.error&&f.error!==group?.error&&<p className="cableWarning">{wiringReason(t,f.error)}</p>}
    </section>
   })}
  </div>
  {!!shared.length&&<div className="cableReturns">
   <div className="cableHeading"><strong>{t('回接主板','Upstream headers')}</strong></div>
   <p>{t('每组使用一个主板接口，只回传一把风扇的转速。A、B、C 为另配的双路分线器。','Each group uses one header and returns one RPM signal. A, B and C are optional 2-way splitters.')}</p>
   {shared.map(g=><Group key={g.id} group={g} {...{plan,routing,update,t}}/>)}
  </div>}
  {!!plan.alerts.length&&<ul className="cableNotes">{plan.alerts.map((a,i)=><li key={i}>{wiringReason(t,a)}</li>)}</ul>}
 </>
}
