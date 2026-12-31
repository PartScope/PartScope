import { $t, msgText, getLocale } from '@partscope/i18n'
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
 return createPortal(<dialog ref={dialog} className="stage-reader" aria-label={msgText('workshop.phaseDelivery')} onClose={onClose} onClick={e=>{if(e.target===dialog.current)e.target.close()}}>
  <div className="stage-frame">
   <div className="stage-bar"><span><PackageOpen/>{msgText('workshop.savedVersion')}</span>
    {versions.length>1&&<select aria-label={msgText('workshop.switchSavedVersion')} value={chosen}
     onChange={e=>select('/api/crew/'+job+'/stage-view?token='+e.currentTarget.value)}>
     {versions.map((v,i)=><option key={v.token} value={v.token} title={$t(v.reason)}>{(i===0?msgText('workshop.latest2')+' ':$t(''))}r{$t(v.modelRev??v.rev)}{(v.seq?' '+msgText('phrases.frame2', v.seq):$t(''))} · {(v.parts?msgText('workshop.items', v.parts):msgText('shell.sources'))} · {new Date(v.at).toLocaleString(getLocale(),{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})}</option>)}
    </select>}
    <a href={url} target="_blank" rel="noopener noreferrer">{msgText('workshop.openIndividually')}<ArrowUpRight/></a>
    <button onClick={()=>dialog.current.close()} aria-label={msgText('workshop.closePhaseDelivery')}><X/></button>
   </div>
   <iframe src={url} title={msgText('workshop.stageModelAndReviewRecords')}/>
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
 return <><button type="button" onClick={open} disabled={p.delivery?!stageLink(p,'view'):busy} aria-haspopup={p.delivery?'dialog':undefined} aria-label={$t(label||(p.delivery?'阶段交付':'保存当前进度'))} className="cc-stage-open" title={(p.delivery?$t([p.delivery.scope,p.delivery.parts? p.delivery.parts+' 个分件':''].filter(Boolean).join(' · ')):msgText('workshop.saveCurrentVersionForReview'))}><PackageOpen/><span>{$t(label||(p.delivery?'阶段交付':'保存进度'))}</span></button>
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
   <div><strong>{$t(d.scope)}</strong><span>{(d.hash||d.level?msgText('workshop.modelRParts', (d.revision??d.modelRev??d.rev), d.parts):msgText('workshop.specificationsToCheck', d.facts))}</span></div>
   <p>{$t(p.halt?.reason||d.reason)}</p>
   {stageLink(p,'pack')&&<a href={stageLink(p,'pack')} download><Download/>{msgText('workshop.downloadPhasePack')}</a>}
  </div>}
  {h&&<details className="cc-records">
   <summary>{msgText('workshop.workOrderHistoryRetry')} {$t(h.retries)} {msgText('workshop.timeReturn')} {$t(h.returns)} {msgText('workshop.next')}</summary>
   <p>{msgText('workshop.totalStarted')} {$t(h.starts)} {msgText('workshop.wheelNormalProgression')} {$t(h.advances)} {msgText('workshop.timeReceived')} {$t(h.frames)} {msgText('workshop.onePreviewFrameRecordHistoricalCumulativeAnd')}</p>
   {h.quiet&&<p>{msgText('workshop.longestIntervalBetweenAdjacentRecordsDuringRuntime')} {Math.ceil(h.quiet.maxMs/1000)} {msgText('workshop.secondHandoverOrRestore')} {$t(h.restores+h.transfers)} {msgText('workshop.timeWhereTheUnconnectedStartReservationIs')} {$t(h.withdrawn)} {msgText('workshop.timesAreNotCountedDuringPausePeriods')}</p>}
   {b&&p.budget&&<p>{msgText('workshop.thisRoundHasBeenInitiated')} {$t(p.budget?.starts||0)} / {$t(b.starts)} {msgText('workshop.timeCrossProcessRework')} {$t(p.round||0)} / {$t(b.returns)} {msgText('workshop.laneTheSameIssueOccursRepeatedly')} {$t(b.repeat)} {msgText('workshop.saveStageOutcomesAtRearWorkspaceContinuous')} {Math.round(b.idleMs/60000)} {msgText('workshop.noResponseWithinMinutesWillTerminateAnd')}</p>}
   {h.repeated.map((v,i)=><p key={i}>{$t(v.count)} {msgText('workshop.time')} {$t(v.label)}</p>)}
  </details>}
 </section>
}
