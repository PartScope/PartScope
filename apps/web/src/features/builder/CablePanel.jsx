// SPDX-License-Identifier: AGPL-3.0-only
import React,{useMemo,useState} from 'react'
import {useLocale} from '@partscope/i18n/react'
import {RotateCcw} from 'lucide-react'
import {fanWiringState} from '@partscope/fit/fan-wiring'
import {browseButtons} from '../../shared/navigation.js'
import Routing from './Routing.jsx'
import {RouteProgress} from './route-progress.js'
import MountSuggestions from './MountSuggestions.jsx'
import FanConnections from './FanConnections.jsx'
import {LeadAngles,Openings} from './WiringChoices.jsx'
import {choiceCount,sameWiring,setChoice,reconcileGroups,readyWiring} from './wiring-draft.js'
import {wiringCopy,wiringReason,failureText} from './wiring-text.js'
import './cable-panel.css'

// The current installation is the only source of fan ports, available exits
// and solved paths. Opening the editor never loads a sample configuration.
function CurrentBuild({missing,choose,advice,edit,disabled,t}){
 const items={chassis:t('机箱','Case'),board:t('主板','Motherboard'),psu:t('电源','Power supply')}
 return <div className="cableCurrent">
  <p>{t('根据当前安装的接口和机箱开孔自动走线。更换配件后会重新计算，未接通和待核实的管线会单独列出。',
   'Routes use the installed connectors and case openings. Replacing parts recalculates paths. Blocked and unverified connections are listed separately.')}</p>
  {!!missing.length&&<>
   <strong>{t('完整检查还需要','Needed for a full check')}</strong>
   <div className="cableMissing">{missing.map(k=>
    <button type="button" key={k} disabled={disabled} onClick={()=>choose(k)}>+ {items[k]}</button>)}</div>
   <p>{t('机箱和主板用于定位穿线孔与接口。加入电源可检查供电线，风扇、显卡和散热器按实际选件计算。','The case and board locate openings and headers. Add a power supply to check power leads. Fan, GPU and cooler routes depend on installed parts.')}</p>
  </>}
  {advice?.patch?.omitCard===false&&<div className="routeGuide">
   <strong>{t(advice.label,advice.labelEn)}</strong>
   <p>{t(advice.detail,advice.detailEn)}</p>
   {advice.source?.startsWith('https://')&&<a href={advice.source} target="_blank" rel="noopener noreferrer">{t('主板手册','Board manual')} ↗</a>}
   <div><button type="button" disabled={disabled} onClick={()=>edit({omitCard:false})}>{t(advice.applyLabel,advice.applyLabelEn)}</button></div>
  </div>}
  <a className="cableReference" href="#build/routes">{t('浏览参考装机','Browse reference builds')} →</a>
 </div>
}

export default function CablePanel(props){
 const {report,config,wiring,result,edit,choose}=props
 const t=wiringCopy(useLocale())
 const [tab,setTab]=useState('overview')
 const [focusWire,setFocusWire]=useState()
 const [draft,setDraft]=useState(null)
 const routing=draft?.base===config?draft.routing:config.routing
 const changed=!sameWiring(routing,config.routing)
 const {pending,failures,start,cancel}=wiring
 const ready=readyWiring(report,config)
 const missing=['chassis','board','psu'].filter(k=>!result.v[k]||result.unplaced?.has(k))
 const plan=useMemo(()=>fanWiringState(report?.fanLines,routing),[report?.fanLines,routing])
 const tabs=[['overview',t('总览','Results')],['fans',t('风扇接法','Fans')],['turns',t('出线角','Rotation')],['windows',t('穿线孔','Openings')]]
 const change=next=>{
  if(failures||wiring.search)cancel()
  setDraft({base:config,routing:next})
 }
 const update=(field,key,value)=>{
  let next=setChoice(routing,field,key,value)
  if(field==='targets')next=reconcileGroups(next,plan,fanWiringState(report.fanLines,next))
  change(next)
 }
 const discard=()=>{cancel();setDraft(null)}
 const openWire=key=>{setFocusWire(key);setTab('windows')}
 const overrides=choiceCount(routing)
 const topologyChanged=['targets','headers','rpm'].some(k=>!sameWiring({[k]:routing?.[k]},{[k]:config.routing?.[k]}))
 const invalid=overrides>0&&topologyChanged&&plan.errors.length>0
 const feedback=invalid?plan.errors.map(m=>wiringReason(t,m)):(failures||[]).map(f=>failureText(t,f))
 const controls={plan,routing:routing||{},report,update,t}
 const prompt=<>
  {ready&&!missing.length&&<MountSuggestions {...props} disabled={changed||pending} t={t}/>}
  <CurrentBuild {...{missing,choose,t,edit}} disabled={pending||changed} advice={ready&&report.xpanderAdvice}/>
 </>
 const empty=missing.length===3&&!config.cooler&&!config.gpu
 return <div className="cablePanel">
  <div className="cableTabs" role="group" aria-label={t('接线设置','Cable settings')} onKeyDown={browseButtons}>
   {tabs.map(([id,label])=><button type="button" key={id} aria-pressed={tab===id} disabled={pending}
    onClick={()=>setTab(id)}>{label}</button>)}
  </div>
  {empty?<section className="fitChecks cableEditor">{prompt}</section>:
   tab==='overview'?<Routing {...props} prompt={prompt} cableLocked={pending||changed||!!wiring.search} pickOpening={ready&&!pending&&report.windows?.length?openWire:null}
    pickLabel={t('选择穿线孔','Choose opening')} issueText={m=>wiringReason(t,m)}/>:
   <section className="cableEditor fitChecks" aria-label={t('接线方案','Cable plan')} key={tab}>
    {ready?<fieldset disabled={pending}>
     {tab==='fans'?<FanConnections {...controls}/>:tab==='turns'?<LeadAngles {...controls}/>:
      <Openings {...controls} focusWire={focusWire} setFocusWire={setFocusWire}/>}
    </fieldset>:report?.config===config&&report.error?<p role="alert">{wiringReason(t,report.error)}</p>:
     <p role="status"><RouteProgress channel={props.routeProgress} config={config} fallback={t('正在读取安装位置与接口…','Reading mounts and connectors…')} details/></p>}
   </section>}
  {!empty&&!wiring.search?.candidate&&(tab!=='overview'||changed||overrides>0)&&<div className="cableFooter">
   {!!feedback.length&&<div role="alert" className="cableMessages">{[...new Set(feedback)].map(m=><p key={m}>{m}</p>)}</div>}
   <div className="cableStatus" role="status">
    {pending?<RouteProgress channel={props.routeProgress} config={wiring.rigConfig} fallback={t('正在试算，原方案已保留…','Checking paths. Original plan kept…')}/>:
     failures?t('未应用，已保留原方案。','Not applied. Original plan kept.'):
     changed?overrides?t('有未应用的接线修改','Unapplied cable settings'):t('应用后恢复全自动接线','Apply to restore automatic wiring'):
     overrides?overrides+t(' 项手动设置',' custom settings'):t('自动接线','Automatic wiring')}
   </div>
   {(changed||pending||overrides>0)&&<div className="cableActions">
    {pending?<button type="button" onClick={discard}>{t('取消计算','Cancel check')}</button>:<>
     {overrides>0&&<button type="button" className="cableReset" onClick={()=>change({})} title={t('重置所有接线、出线角和穿线孔','Reset all connections, rotations and openings')}>
      <RotateCcw/>{t('恢复自动','Reset all')}</button>}
     {changed&&<>
      <button type="button" onClick={discard}>{t('取消','Cancel')}</button>
      <button type="button" className="cableApply" onClick={()=>start(routing)} disabled={!ready||invalid}>{t('应用并重算','Apply')}</button>
     </>}
    </>}
   </div>}
  </div>}
 </div>
}
