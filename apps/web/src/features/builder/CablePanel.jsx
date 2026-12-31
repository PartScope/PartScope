// SPDX-License-Identifier: AGPL-3.0-only
import { msgText } from '@partscope/i18n'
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
import {wiringReason,failureText} from './wiring-text.ts'
import './cable-panel.css'

// The current installation is the only source of fan ports, available exits
// and solved paths. Opening the editor never loads a sample configuration.
function CurrentBuild({missing,choose,advice,edit,disabled,locale}){
 const items={chassis:msgText('builder.case'),board:msgText('builder.motherboard'),psu:msgText('fit.powerSupply')}
 return <div className="cableCurrent">
  <p>{msgText('builder.routesUseTheInstalledConnectorsAndCaseOpenings')}</p>
  {!!missing.length&&<>
   <strong>{msgText('builder.neededForAFullCheck')}</strong>
   <div className="cableMissing">{missing.map(k=>
    <button type="button" key={k} disabled={disabled} onClick={()=>choose(k)}>+ {items[k]}</button>)}</div>
   <p>{msgText('builder.theCaseAndBoardLocateOpeningsAndHeaders')}</p>
  </>}
  {advice?.patch?.omitCard===false&&<div className="routeGuide">
   <strong>{locale==='en'?advice.labelEn:advice.label}</strong>
   <p>{locale==='en'?advice.detailEn:advice.detail}</p>
   {advice.source?.startsWith('https://')&&<a href={advice.source} target="_blank" rel="noopener noreferrer">{msgText('builder.boardManual')} ↗</a>}
   <div><button type="button" disabled={disabled} onClick={()=>edit({omitCard:false})}>{locale==='en'?advice.applyLabelEn:advice.applyLabel}</button></div>
  </div>}
  <a className="cableReference" href="#build/routes">{msgText('builder.browseReferenceBuilds')} →</a>
 </div>
}

export default function CablePanel(props){
 const {report,config,wiring,result,edit,choose}=props
 const locale=useLocale()
 const [tab,setTab]=useState('overview')
 const [focusWire,setFocusWire]=useState()
 const [draft,setDraft]=useState(null)
 const routing=draft?.base===config?draft.routing:config.routing
 const changed=!sameWiring(routing,config.routing)
 const {pending,failures,start,cancel}=wiring
 const ready=readyWiring(report,config)
 const missing=['chassis','board','psu'].filter(k=>!result.v[k]||result.unplaced?.has(k))
 const plan=useMemo(()=>fanWiringState(report?.fanLines,routing),[report?.fanLines,routing])
 const tabs=[['overview',msgText('builder.results')],['fans',msgText('builder.fans3')],['turns',msgText('builder.rotation')],['windows',msgText('builder.openings')]]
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
 const feedback=invalid?plan.errors.map(m=>wiringReason(locale,m)):(failures||[]).map(f=>failureText(locale,f))
 const controls={plan,routing:routing||{},report,update,locale}
 const prompt=<>
  {ready&&!missing.length&&<MountSuggestions {...props} disabled={changed||pending} locale={locale}/>}
  <CurrentBuild {...{missing,choose,locale,edit}} disabled={pending||changed} advice={ready&&report.xpanderAdvice}/>
 </>
 const empty=missing.length===3&&!config.cooler&&!config.gpu
 return <div className="cablePanel">
  <div className="cableTabs" role="group" aria-label={msgText('builder.cableSettings')} onKeyDown={browseButtons}>
   {tabs.map(([id,label])=><button type="button" key={id} aria-pressed={tab===id} disabled={pending}
    onClick={()=>setTab(id)}>{label}</button>)}
  </div>
  {empty?<section className="fitChecks cableEditor">{prompt}</section>:
   tab==='overview'?<Routing {...props} prompt={prompt} cableLocked={pending||changed||!!wiring.search} pickOpening={ready&&!pending&&report.windows?.length?openWire:null}
    pickLabel={msgText('builder.chooseOpening')} issueText={m=>wiringReason(locale,m)}/>:
   <section className="cableEditor fitChecks" aria-label={msgText('builder.cablePlan')} key={tab}>
    {ready?<fieldset disabled={pending}>
     {tab==='fans'?<FanConnections {...controls}/>:tab==='turns'?<LeadAngles {...controls}/>:
      <Openings {...controls} focusWire={focusWire} setFocusWire={setFocusWire}/>}
    </fieldset>:report?.config===config&&report.error?<p role="alert">{wiringReason(locale,report.error)}</p>:
     <p role="status"><RouteProgress channel={props.routeProgress} config={config} fallback={msgText('builder.readingMountsAndConnectors')} details/></p>}
   </section>}
  {!empty&&!wiring.search?.candidate&&(tab!=='overview'||changed||overrides>0)&&<div className="cableFooter">
   {!!feedback.length&&<div role="alert" className="cableMessages">{[...new Set(feedback)].map(m=><p key={m}>{m}</p>)}</div>}
   <div className="cableStatus" role="status">
    {pending?<RouteProgress channel={props.routeProgress} config={wiring.rigConfig} fallback={msgText('builder.checkingPathsOriginalPlanKept')}/>:
     failures?msgText('builder.notAppliedOriginalPlanKept'):
     changed?overrides?msgText('builder.unappliedCableSettings'):msgText('builder.applyToRestoreAutomaticWiring'):
     overrides?overrides+msgText('builder.customSettings'):msgText('builder.automaticWiring')}
   </div>
   {(changed||pending||overrides>0)&&<div className="cableActions">
    {pending?<button type="button" onClick={discard}>{msgText('builder.cancelCheck')}</button>:<>
     {overrides>0&&<button type="button" className="cableReset" onClick={()=>change({})} title={msgText('builder.resetAllConnectionsRotationsAndOpenings')}>
      <RotateCcw/>{msgText('builder.resetAll')}</button>}
     {changed&&<>
      <button type="button" onClick={discard}>{msgText('builder.cancel')}</button>
      <button type="button" className="cableApply" onClick={()=>start(routing)} disabled={!ready||invalid}>{msgText('builder.apply')}</button>
     </>}
    </>}
   </div>}
  </div>}
 </div>
}
