import {changeRotor} from '@partscope/fit/cooling-fans'
import {PsuForm} from '@partscope/fit/specs-power'
import {CardLayout,DriveForm} from '@partscope/fit/specs-storage'
import { $t, msgText } from '@partscope/i18n'
import {useLocale} from '@partscope/i18n/react'
import FinishPicker from '../FinishPicker.jsx'
import ExpansionPicker from './ExpansionPicker.jsx'
import {GpuControls,GpuSockets} from './GpuPicker.jsx'
import {gpuEditor,changeGpuModel,extraGpuIssue} from './gpu-choice.js'
import StoragePicker from './StoragePicker.jsx'
import {storageText} from './storage-text.js'
import MemoryPicker from './MemoryPicker.jsx'
import {availableDriveSlot,mismatch} from '@partscope/fit/storage'
import CoolingFans from './CoolingFans.jsx'
import {fanSites} from '@partscope/fit/cooling-fans'
import FanPicker from './FanPicker.jsx'
import {browseButtons} from '../../shared/navigation.js'
import {routesFor} from './Routing.jsx'
import {RouteProgress} from './route-progress.js'
import CablePanel from './CablePanel.jsx'
import LightPanel from './LightPanel.jsx'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {Fan,AlertCircle,Check,ChevronRight,CircleCheck,ExternalLink,Info,Search,Trash2,TriangleAlert,X} from 'lucide-react'
import {asset} from '../../platform/preview.js'
import {exampleFor,roles,title} from '@partscope/fit/inventory'
import {moduleOptions,radiatorChoices} from '@partscope/fit/cooling'
import {rearOptions,powerPositions,matchesPowerPosition} from '@partscope/fit/case-fit'
import {sideSamples,sideStack} from '@partscope/fit/side-stack'
import './mounts.css'
import {CaseEditionSelect,CaseProfilePicker} from '../atlas/CaseProfile.jsx'
import {caseEditions,caseProfiles,changeCaseEdition,changeCaseProfile} from '@partscope/fit/case-profiles'
import {caseCandidate,encode,evaluate,replace} from '@partscope/fit/selection'
const stamps={bad:'冲突',warn:'有影响',check:'需核实',ok:'匹配',note:'提示'}
function Stamp({level}){
 const Icon=level==='ok'?CircleCheck:level==='bad'?AlertCircle:level==='warn'?TriangleAlert:Info
 return <span className={'fitStamp lvl-'+level}><Icon/>{$t(stamps[level])}</span>
}
export function Photo({row,Icon}){
 return row?.product&&(!row.product.trial||row.product.cover)?<img className="fitThumb" decoding="async" src={asset(row.product)} alt=""/>:<span className="refPiece"><Icon/>{row&&<small>{msgText('shell.specifications')}</small>}</span>
}
function Ref({url,children}){return url&&/^https?:/.test(url)?<a className="fitRef" href={url} target="_blank" rel="noreferrer">{children}<ExternalLink/></a>:null}
function StackStudy({result,edit}){
 const {stack:s}=result.fit.case
 const h=result.v.chassis,samples=sideSamples.filter(row=>sideStack(h,row))
 if(!samples.length)return null
 return <section className="stackStudy">
  <div className="fitOptions" role="group" aria-label={msgText('builder.sideRadiatorGauge')}>
   <span>{msgText('builder.sideRadiatorGauge')}</span>
   <button aria-pressed={!s} onClick={()=>edit({sideTest:null})}>{msgText('builder.off2')}</button>
   {samples.map(row=><button key={row.id} aria-pressed={s?.sample.id===row.id} onClick={()=>edit({sideTest:row.id})}>{$t(row.span)}</button>)}
  </div>
  {s&&<div className="stackChecks" data-hits={s.hits.length}>
   <header><strong>{$t(s.sample.name)}</strong><Ref url={s.sample.url}>{msgText('shell.specifications')}</Ref></header>
   <p>{$t(s.sample.size.join(' × '))} {msgText('builder.mmDepthWithFans')} {$t(s.depth)} mm</p>
   <p>{(s.spacer?msgText('phrases.estimatedForAMmFanFrame', s.fan):(s.single?msgText('builder.useSelectedFan'):msgText('builder.useSelectedPair')))}{(Number.isFinite(s.limit)?' '+msgText('phrases.aboutMmLeftOnCpuSide', s.limit):$t(''))}</p>
   <p className={s.hits.length||s.mismatch?'stackAlert':''}>{$t(s.summary)}</p>
   <p>{msgText('builder.envelopeOnlyFittingsPumpAndTubingAre')}</p>
  </div>}
 </section>
}
function Clearances({result,choose}){
 const data=result.fit.case
 if(!data)return null
 const {chassis:h}=result.v
 return <section className="caseFit" aria-label={msgText('builder.caseClearance')}>
  <header><strong>{$t(h.revision)} · {(CardLayout.is(h.layout,CardLayout.DIRECT)?msgText('builder.directGpuMount'):msgText('builder.riserLayout'))}</strong><Ref url={h.manual}>{msgText('builder.buildManual')}</Ref></header>
  {data.metrics.length>0&&<><p><span>{msgText('builder.sizeLimit')}</span><span>{msgText('builder.freeMm')}</span></p>
   {data.metrics.map(({label,key,free,used,limit,comment})=>
    <button key={label} onClick={()=>choose(key)} title={$t(comment||'更换'+title[key])} data-limit={label} className={free<0?'over':free<1?'flush':''}>
     <span>{$t(label)}</span><i><b style={{width:Math.min(100,used/limit*100)+'%'}}/></i>
     <span>{$t(used)} / {$t(limit)}</span><strong>{free>0?'+':''}{$t(free)}</strong>
    </button>)}
   {data.radiatorGap&&<p className="mountGap" data-power-gap={data.radiatorGap.gap}><span>{msgText('builder.radiatorAssemblyTo')}{$t(data.radiatorGap.bracket)}</span><strong>{(data.radiatorGap.gap===0?msgText('builder.meshContact'):$t((Math.round(data.radiatorGap.gap*100)/100)+' mm'))}</strong></p>}
   {data.stockFanGaps?.map(({role,seat,label,gap})=><p className="mountGap" key={role+'/'+seat} data-stock-gap={gap}>
     <span>{(role==='gpu'?msgText('catalog.graphicsCards'):$t(''))}{msgText('builder.radiatorTo')}{$t(label)} {msgText('builder.mesh')}</span>
     <strong style={gap<1?{color:gap===0?'#ff9e85':'#f5ba77'}:undefined}>{(gap===0?msgText('builder.meshContact'):$t((Math.round(gap*100)/100)+' mm'))}</strong>
   </p>)}
   {data.metrics.some(a=>a.comment)&&<small>{$t(data.metrics.filter(a=>a.comment).map(a=>a.label+a.comment).join(' · '))}</small>}
  </>}
 </section>
}
function Daughtercard({card,selection,edit}){
 if(!card||!selection)return null
 return <div className="fitOptions" role="group" aria-label={$t(card.name)}>
   <span>{$t(card.name)}</span>
   {[[false,'装入'],[true,'取下']].map(([omit,label])=><button key={label} aria-pressed={selection.omitted===omit} onClick={()=>edit({omitCard:omit})}>{$t(label)}</button>)}
   {selection.reason?<small>{selection.reason}</small>:selection.omitted?<small>{msgText('builder.daughterboardRemoved')}{$t(card.removal)}</small>:selection.uses.length>0&&<small>{msgText('builder.aSelectedDriveUsesThisDaughterboard')}</small>}
  </div>
}
function AdjustableHub({hub,edit}){
 const {offset,adjustment:range}=hub
 const [draft,setDraft]=useState(offset)
 const value=useRef(offset)
 function preview(i,n){
   const next=value.current.map((v,k)=>i===k?n:v)
   value.current=next;setDraft(next)
 }
 function commit(){
   if(value.current.some((n,j)=>offset[j]!==n))edit({hubOffset:value.current.some(Boolean)?value.current:undefined})
 }
 return <div className="hubPose">
   <div><strong>{$t(hub.label)}</strong><button disabled={!offset.some(Boolean)} onClick={()=>edit({hubOffset:undefined})}>{msgText('builder.reset')}</button></div>
   {['左右','上下','前后'].map((text,i)=>range.max[i]>range.min[i]&&
     <label key={text}><span>{$t(text)}</span><input aria-label={msgText('phrases.hubOffset', text)} type="range" min={range.min[i]} max={range.max[i]} step="1"
       value={draft[i]} onChange={e=>preview(i,+e.target.value)} onPointerUp={commit} onKeyUp={commit} onBlur={commit}
       onPointerCancel={()=>{value.current=offset;setDraft(offset)}}/>
      <output>{(draft[i]===0?msgText('builder.home'):msgText('phrases.shiftMm', [['左','右'],['下','上'],['后','前']][i][draft[i]>0?1:0], Math.abs(draft[i])))}</output></label>)}
   <small>{$t(range.note)} <Ref url={range.source}>{msgText('builder.magneticMountGuide')}</Ref></small>
 </div>
}
function SlideControl({slide:s,slides,edit}){
 const [draft,setDraft]=useState(s.offset)
 const value=useRef(s.offset)
 function setOffset(n){
   const pairs=slides.filter(x=>x.manual&&x.id!==s.id).map(x=>[x.id,x.offset])
   if(n!==undefined)pairs.push([s.id,n])
   edit({slideOffsets:pairs.length?pairs:undefined})
 }
 function commit(){
   if(value.current!==s.offset)setOffset(value.current)
 }
 return <div className="hubPose">
   <div><strong>{$t(s.label)}</strong><button disabled={!s.manual} onClick={()=>setOffset()}>{msgText('fit.resetToAuto')}</button></div>
   <label><span>{(s.manual?msgText('fit.manual'):msgText('shell.auto'))}</span>
     <input type="range" aria-label={$t(s.label)+msgText('builder.offset')} min={s.minimum} max={s.travel} step="0.1"
       disabled={s.minimum>=s.travel} value={draft}
       onChange={e=>{value.current=+e.target.value;setDraft(value.current)}}
       onPointerUp={commit} onKeyUp={commit} onBlur={commit}
       onPointerCancel={()=>{value.current=s.offset;setDraft(s.offset)}}/>
     <output>{+draft.toFixed(2)} / {s.travel} mm</output>
   </label>
   <small>{msgText('fit.boardWidth2')} {+s.width.toFixed(2)} mm · {(s.limited?msgText('fit.slideAtTravelLimit'):(s.allowance>s.minimum?msgText('fit.allowMmForPowerCables', s.automatic):msgText('fit.minimumTravelMm', (+s.minimum.toFixed(2)))))} <Ref url={s.source}>{msgText('builder.installationGuide')}</Ref></small>
 </div>
}
function CaseAccessories({result,edit}){
 const h=result.v.chassis,hub=h?.fanHub,panels=h?.removable||[]
 const slides=result.fit.case?.boardSlides||[]
 if(!hub?.adjustment&&!panels.length&&!slides.length)return null
 const items=h.caseParts?.removed||[],selected=items.map(p=>p.id)
 const used=new Set((result.fit.storage?.units||[]).map(u=>u.position||u.choice?.slot))
 for(const r of result.fit.storage?.adapters||[])for(const s of r.stack||[])used.add(s.id)
 return <details className="caseFittings"><summary><b>{msgText('builder.caseAccessories')}</b><span>{(selected.length?msgText('phrases.traysRemoved', selected.length):(slides.length?msgText('fit.adjustedToBoardWidth'):(hub?.adjustment?msgText('builder.hubAndTrays'):msgText('builder.fitOrRemoveTray'))))}</span></summary>
   {slides.map(s=><SlideControl key={[s.id,s.offset,s.manual].join('/')} slide={s} slides={slides} edit={edit}/>)}
   {hub?.adjustment&&<AdjustableHub key={hub.id+'/'+hub.offset.join('/')} hub={hub} edit={edit}/>}
   {panels.length>0&&<div className="trayControls">
      {items.some(p=>p.forCable)&&<small>{msgText('builder.anEmptyTrayWasRemovedAutomaticallyFor')}</small>}
      {panels.map(p=>{
        const occupied=p.bays.some(k=>used.has('case/'+k))
        const off=selected.includes(p.id)
        const patch=off?selected.filter(k=>k!==p.id):[...selected,p.id]
        return <div key={p.id}><span>{$t(p.label)}</span><button title={(occupied?msgText('builder.moveInstalledDevicesFirst'):$t(p.note))}
          aria-label={$t((off?'装回':'取下')+p.label)} disabled={occupied&&!off} onClick={()=>edit({removedTrays:patch.length||panels.some(t=>t.cableClearance)?patch:undefined})}>
          {(off?msgText('builder.reinstall'):(occupied?msgText('builder.driveInstalled'):msgText('builder.remove3')))}</button></div>
      })}
      <small>{msgText('builder.removingAnEmptyTrayFreesRearCable')}<Ref url={panels[0].source}>{msgText('builder.installationGuide')}</Ref></small>
   </div>}
 </details>
}
function RiserBracket({result,edit}){
 const seat=result.fit.case?.riser
 if(!seat)return null
 const h=result.v.chassis
 return <div className="fitOptions" role="group" aria-label={msgText('builder.gpuRiserSocket')}>
  <span>{msgText('builder.gpuRiserSocket')}</span>
  {h.mounts.gpu.riser.positions.map(o=><button key={o.id} data-riser={o.id} aria-pressed={o.id===seat.id}
    onClick={()=>edit({riserMount:o.id})} title={$t(o.note)}>{$t(o.label)}</button>)}
  <Ref url={seat.url||h.manual}>{msgText('builder.mountingSource')}</Ref>
  <small>PCIe {$t(seat.gen)}.0 ×{$t(seat.lanes)} {msgText('builder.startingAtBracket')} {$t(seat.firstSlot+1)} {msgText('builder.available')} {$t(seat.capacity)} {msgText('builder.slots')}{$t(seat.note)}</small>
 </div>
}
function PowerBracket({result,edit,config,showGuide}){
 const frame=result.v.chassis
 const choices=powerPositions(frame)
 const position=result.fit.case?.powerMount
 const guide=showGuide&&Array.isArray(frame?.assemblyGuide)?frame.assemblyGuide.filter(g=>g&&typeof g.label==='string'&&Array.isArray(g.steps)&&g.steps.every(s=>typeof s==='string')):[]
 const psu=result.v.psu
 const list=psu?.factor?choices.filter(o=>matchesPowerPosition(o,psu)):choices
 const pinned=config.psuMount
 const invalid=position&&(!list.some(o=>o.id===position.id)||pinned&&pinned!==position.id)
 const adapter=psu&&PsuForm.has(frame?.power,PsuForm.ATX)&&!PsuForm.has(frame.power,psu.factor)&&PsuForm.has([PsuForm.SFX,PsuForm.SFX_L],psu.factor)
 const mode=invalid||result.unplaced.has('psu')||result.issues.some(i=>i.keys.includes('psu')&&i.keys.includes('chassis')&&i.level==='bad')?'挂位不匹配':position?.adapter?'转接框试装':adapter?'需 ATX 转接框':position?.estimatedFace?'孔位待核':frame?.mounts?'原生安装':'规格参考'
 if(!frame?.power?.length&&!guide.length)return null
 return <section className="powerBracket" aria-label={msgText('builder.psuBracket2')}>
  {!!frame.power?.length&&<div className="powerSpec">
   <span>{msgText('builder.caseSupport')} <strong>{frame.power.join(' / ')}</strong></span>
   {psu?.factor&&<span data-ready={mode==='原生安装'}>{psu.factor} · {psu.size?.[0]} mm · {$t(mode)}</span>}
  </div>}
  {position&&<>
   <div className="powerPositions" role="group" aria-label={$t(frame?.mounts?.psu?.positionLabel||'电源挂位')}>
    <header><strong>{$t(frame?.mounts?.psu?.positionLabel||'电源挂位')}</strong><Ref url={position.url||frame.manual}>{msgText('builder.mountingSource2')}</Ref></header>
    {list.length>0&&choices.length>1&&<button data-position="auto" aria-pressed={!pinned&&!invalid}
      onClick={()=>edit({psuMount:undefined})}>{msgText('builder.autoSelect')}</button>}
    {list.map(o=><button key={o.id} data-position={o.id} aria-pressed={o.id===position.id&&!invalid&&(!psu||!!pinned||choices.length===1)}
      onClick={()=>edit({psuMount:o.id})} title={$t(o.note)}>{$t(o.label)}</button>)}
   </div>
   {invalid?<p role="status">{(list.length?msgText('builder.theSavedMountDoesNotFitChoose'):msgText('builder.noMountMatchesThisFormFactorAnd'))}</p>:
    <p>{!pinned&&choices.length>1&&<b>{$t(position.label)} · </b>}{$t(position.note)}</p>}
  </>}
  {!!guide.length&&<details className="frameGuide"><summary>{msgText('builder.stepsAndPhotos')}</summary>
   {guide.map((row,i)=><section key={i}>
    <header><strong>{$t(row.label)}</strong><Ref url={row.url}>{(typeof row.ref==='string'?$t(row.ref):msgText('builder.photos'))}</Ref></header>
    <ol>{row.steps.map((item,n)=><li key={n}>{$t(item)}</li>)}</ol>
   </section>)}
  </details>}
 </section>
}
function FactoryFans({result,edit}){
 const seats=result.v.chassis?.mounts?.fans?.filter(f=>f.installed?.length)||[]
 const absent=result.fit.case?.removedFans || []
 if(!seats.length)return null
 return <div className="fitOptions" role="group" aria-label={msgText('builder.stockFans')}>
   <span>{msgText('builder.stockFans')}</span>
   {seats.map(f=>{
     const off=absent.includes(f.id)
     return <button key={f.id} data-stock-fan={f.id} aria-pressed={off}
      onClick={()=>edit({removedFans:off?absent.filter(id=>id!==f.id):[...absent,f.id]})}>
      {(off?msgText('builder.reinstall'):msgText('builder.remove'))} {$t(f.label)}</button>
   })}
   <small>{msgText('builder.anAddedFanOrRadiatorReplacesStock')}</small>
 </div>
}
const millimetres=x=>Number(x.toFixed(2))+' mm'
function RailFit({mount,pose,edit}){
 const [drag,set]=useState(null)
 if(!mount||(mount.ok&&!pose))return null
 if(!mount.ok)return <div className="railSeat invalid"><span>{$t(mount.reason)}</span>
   {mount.ranges.length>0&&<button onClick={()=>edit({railOffset:undefined})}>{msgText('builder.realign')}</button>}</div>
 if(mount.clamp)return <div className="railSeat"><div>
   <strong>{msgText('fit.springClamp')} · {millimetres(mount.clamp.total)}</strong>
   <span>{msgText('fit.clampingRange')} {mount.clamp.min}–{millimetres(mount.clamp.max)}</span>
  </div></div>
 const spans=mount.ranges.map(([a,b])=>[Math.ceil(a*100)/100,Math.floor(b*100)/100]).filter(([a,b])=>a<=b)
 const idx=spans.findIndex(([a,b])=>mount.slide>=a-.0001&&mount.slide<=b+.0001)
 const [min,max]=spans[idx]||[mount.slide,mount.slide]
 const change=v=>{set(null);if(Math.abs(v-mount.slide)>.00001)edit({railOffset:v||undefined})}
 const release=e=>change(+e.currentTarget.value)
 return <div className="railSeat">
  <div><strong>{mount.screws.length} {msgText('builder.holesAligned')}</strong><span>{msgText('builder.minGap')} {$t(millimetres(mount.clearance))}</span></div>
  {spans.length>1&&<label>{msgText('builder.travel')}<select aria-label={msgText('builder.radiatorTravel')} value={idx} onChange={e=>{const [a,b]=spans[+e.target.value];change(Math.round((a+b)*50)/100)}}>
    {spans.map(([a,b],i)=><option key={i} value={i}>{$t(a)} {msgText('builder.to')} {$t(millimetres(b))}</option>)}</select></label>}
  <label><span>{msgText('builder.railOffset')}</span>
   <input type="range" aria-label={msgText('builder.radiatorRailOffset')} min={min} max={max} step=".01" disabled={min===max} value={drag??mount.slide}
     onChange={e=>set(Number(e.target.value))} onKeyUp={release} onPointerUp={release} onBlur={e=>{if(drag!=null)release(e)}} onPointerCancel={()=>set(null)}/>
   <output>{$t(millimetres(drag??mount.slide))}</output>
   <button disabled={mount.slide===0&&drag==null} onClick={()=>{set(null);edit({railOffset:undefined})}}>{msgText('builder.reset')}</button>
  </label>
  <details><summary>{$t(min)} {msgText('builder.to')} {$t(max)} {msgText('builder.mmInstallationAndFasteners')}</summary>
   <ol>{pose.steps?.map(text=><li key={text}>{$t(text)}</li>)}</ol>
   <p>{msgText('builder.clampingSurface')} {$t(millimetres(mount.sheet))}{(mount.washer?msgText('phrases.spacer', millimetres(mount.washer.height)):$t(''))}{msgText('builder.screwEngagement')} {$t(millimetres(mount.depth))}{msgText('builder.gapToCore')} {$t(millimetres(mount.tipGap))}{msgText('builder.checkThreadingAndLengthAgainstTheSupplied')}</p>
  </details>
 </div>
}
function RailOptions({loop,fit,edit,v,gpu=false}){
   const rails=radiatorChoices(v.chassis,loop)
   const chosen=gpu?fit.case?.gpuLoop:fit.case?.loop
   const fixture=gpu?fit.case?.gpuLoopFit:fit.case?.loopFit
   return <>
     {!!rails.length&&<label>{msgText('builder.mount')}<select aria-label={(gpu?msgText('builder.gpuRadiatorMount'):msgText('builder.radiatorMount'))} value={chosen?.id||''} onChange={e=>edit({rail:e.target.value,railOffset:undefined})}>
       {!chosen&&<option value="">{msgText('builder.chooseRadiatorMount')}</option>}{rails.map(o=><option key={o.id} value={o.id}>{$t(o.label)}</option>)}
     </select></label>}
     {chosen&&<><span>{msgText('builder.endTank')}</span>{[false,true].map(f=><button key={String(f)} aria-pressed={chosen.flip===f} onClick={()=>edit({flipRail:f,railOffset:undefined})}>{(f?msgText('builder.flip180'):msgText('builder.standard2'))}</button>)}
     <small>{msgText('builder.hoseLength')} {$t(loop.hoses[0]?.nominal??loop.hoses[0]?.length)} mm{$t(loop.hoses[0]?.nominal&&' · 有效段约 '+Math.round(loop.hoses[0].length)+' mm')} {msgText('builder.seeRoutingForBendLimitsAndPaths')}</small></>}
     <RailFit key={chosen?.id+':'+chosen?.flip} mount={fixture} pose={chosen} edit={edit}/>
   </>
}
function FanHeight({slide:s,config,edit}){
 const limit=Math.min(200,Math.ceil((s.max-s.auto)/s.step))
 const stops=Array.from({length:limit+1},(_,i)=>Math.min(s.max,+(s.auto+i*s.step).toFixed(6))).filter(Boolean)
 const lift=n=>n?'+'+n+' mm':msgText('builder.home')
 const update=value=>{
  const towerLifts={...config.towerLifts}
  if(value)towerLifts[s.id]=Number(value)
  else delete towerLifts[s.id]
  edit({towerLifts:Object.keys(towerLifts).length?towerLifts:undefined})
 }
 return <label className="towerLift"><span>{$t(s.label)}</span>
  <select aria-label={$t(s.label)+msgText('fit.lift')} value={s.manual?s.raise:''} onChange={e=>update(e.target.value)}>
   <option value="">{msgText('shell.auto')} · {lift(s.auto)}</option>
   {stops.map(n=><option key={n} value={n}>{lift(n)}</option>)}
  </select>
 </label>
}
function TowerControls({fit,config,tower,edit}){
 const pose=tower.frontFit||tower.airFit
 const single=pose?.single??!!config.singleFan
 function choose(singleFan){
  const rotors=pose?changeRotor(config,'cooler',pose.site).rotors:config.rotors
  edit({singleFan,rotors})
 }
 return <>
  {tower.dual&&<div className="fitOptions"><span>{msgText('builder.fanLayout')}</span>
   <button aria-pressed={single} onClick={()=>choose(true)}>{msgText('builder.singleCenterFan')}</button>
   <button aria-pressed={!single} onClick={()=>choose(false)}>{msgText('builder.dualFans')}</button>
   <small>{fit.raise>0&&<>{msgText('fit.raiseFrontFan')} {fit.raise} mm · </>}{msgText('builder.totalHeight')} {fit.air} mm</small>
  </div>}
  {pose?.slides?.length>0&&<div className="fitOptions"><span>{msgText('fit.fanHeight')}</span>
   <small>{msgText('builder.totalHeight')} {fit.air} mm</small>
   {pose.slides.map(s=><FanHeight key={s.id} slide={s} config={config} edit={edit}/>)}
   <small>{msgText('fit.theFanClearsTheMemoryAutomaticallyRaise')}</small>
  </div>}
  {pose?.positions.length>1&&<div className="fitOptions"><span>{msgText('builder.mountingPosition2')}</span>
   {pose.positions.map(p=><button key={p.id} aria-pressed={pose.position===p.id} onClick={()=>edit({coolerPosition:p.id})}>{!p.offset.some(Boolean)?msgText('builder.centered'):p.offset[0]===0&&p.offset[2]===0&&p.offset[1]<0?<>{msgText('builder.offsetDown')} {-p.offset[1]} mm</>:p.offset[0]>0&&!p.offset[1]&&!p.offset[2]?<>{msgText('fit.offsetToTheRight')} {p.offset[0]} mm</>:p.offset.join(' / ')+' mm'}</button>)}
   <Ref url={tower.manual}>{msgText('builder.source2')}</Ref>
  </div>}
 </>
}
function Options({config,result,edit,k,choose}){
 const english=useLocale()==='en'
 const {rows,v,fit}=result
 const isDisk=(k==='drive'||k==='second')&&DriveForm.is(v[k]?.form,DriveForm.M2)
 const own=isDisk&&fit.storage.units.find(t=>t.role===k)
 const disk=own?.m2,choices=isDisk&&fit.storage.positions.filter(b=>b.m2)
 const format=isDisk&&storageText(fit)
 const rear=rearOptions(v.chassis)
 const reverseFan=!!rear[0]?.fans?.length&&!rear[0].moves?.some(m=>m.ids?.includes('ac-inlet'))
 const inlet=rear.length>0&&fit.case&&<div className="fitOptions" role="group" aria-label={(reverseFan?msgText('builder.rearFanBracket'):msgText('builder.rearAcInlet'))}>
   <span>{(reverseFan?msgText('builder.rearFanBracket'):msgText('builder.acInlet'))}</span>
   <button aria-pressed={!fit.case.rear} onClick={()=>edit({rearMount:undefined})}>{(reverseFan?msgText('builder.outside'):msgText('builder.bottom'))}</button>
   {rear.map(r=><button key={r.id} aria-pressed={fit.case.rear?.id===r.id} onClick={()=>edit({rearMount:r.id})}>{$t(r.label)}</button>)}
   <Ref url={fit.case.rear?.url||rear[0]?.url||v.chassis.manual}>{msgText('builder.rearBracket')}</Ref>
 </div>
 if(k==='chassis'&&fit.case)return <>{$t(inlet)}<RiserBracket {...{result,edit}}/><PowerBracket {...{result,edit,config}} showGuide/><CaseAccessories key={config.chassis+config.caseProfile} {...{result,edit}}/><FactoryFans {...{result,edit}}/><Clearances {...{result,choose}}/><StackStudy {...{result,edit}}/></>
 const extension=<><Daughtercard card={v.board?.extension} selection={fit.extension} edit={edit}/>
  {fit.expansion?.accessories?.map(ex=><Daughtercard key={ex.id} card={ex} selection={{...ex,omitted:!ex.requested}} edit={({omitCard})=>edit({boardCards:{...config.boardCards,[ex.id]:!omitCard}})}/>)}</>
 if(k==='cooler'&&v.cooler?.radiator){
   const loop=v.cooler.radiator
   const options=moduleOptions(v.cooler.modules)
   const turns=v.cooler.mountTurns||[0]
   const center=v.cooler.contact||[0,0]
   const [x,y]=(loop.hoses||[]).reduce(([x,y],{from})=>from?[x+from[0]-center[0],y+from[1]-center[1]]:[x,y],[0,0])
   const home=Math.round(Math.atan2(y,x)*2/Math.PI)
   const auto=config.pumpTurn==null&&config.coolerTurn==null
   const direction=n=>$t(['朝内存','朝上','朝后板','朝显卡'][((n??turns[0])+home+4)%4])
   return <>
    {!!options.length&&<div className="fitOptions" role="group" aria-label={$t(v.cooler.modules.label)}><span>{$t(v.cooler.modules.label)}</span>
     {options.map(o=><button key={o.id} aria-pressed={o.id===fit.insert?.id} onClick={()=>edit({insert:o.id})}>{$t(o.label)}</button>)}
    </div>}
    <div className="fitOptions" role="group" aria-label={msgText('builder.liquidCooling')}>
     {turns.length>1&&<><span>{msgText('builder.hoseOutlets')}</span>
       <button aria-pressed={auto} onClick={()=>edit({pumpTurn:undefined,coolerTurn:undefined})}>{english?'Auto':'自动'}{auto&&<> · {direction(fit.coolerTurn)}</>}</button>
       {turns.map(n=><button key={n} aria-pressed={!auto&&fit.coolerTurn===n} onClick={()=>edit({pumpTurn:n,coolerTurn:undefined})}>{direction(n)}</button>)}
       {auto&&fit.pumpAutoClearance&&<small>{english?'The pump was rotated to clear the motherboard components.':'已自动旋转冷头，避开主板上的器件。'}</small>}</>}
     <small>{msgText('builder.blockHeight')} {+v.cooler.size[2].toFixed(2)} mm · {$t(loop.span)} {msgText('builder.mmRadiatorCore')} {$t(loop.size.join(' × '))} {msgText('builder.mmWithFans')} {+loop.stackDepth.toFixed(2)} mm</small>
     <RailOptions {...{loop,fit,edit,v}}/>
    </div>
    <FactoryFans {...{result,edit}}/>
    {$t(extension)}
   </>
 }
 if(k==='cooler'&&fit.coolerTurn!=null)return <>
    {(v.cooler?.dual||v.cooler?.airFit)&&<TowerControls {...{fit,config,edit}} tower={v.cooler}/>}
    {v.cooler?.mountTurns?.includes(2)&&<div className="fitOptions" role="group" aria-label={msgText('builder.coolerOrientation')}>
      <span>{msgText('builder.coolerOrientation')}</span>
      {[[0,'正装'],[2,'反装 180°']].map(([n,label])=><button key={n} aria-pressed={fit.coolerTurn===n} onClick={()=>edit({coolerTurn:n})}>{$t(label)}</button>)}
      <Ref url={v.cooler.orientationUrl}>{msgText('builder.source2')}</Ref>
      <small>{(fit.coolerAuto?msgText('builder.autoClearDaughterboard')+' ':(fit.coolerAutoClearance?msgText('builder.autoRotatedForMotherboardClearance'):$t('')))}{(v.cooler.swapMount?$t((fit.coolerTurn?'弯管朝内存':'弯管朝后置 I/O')+' · '+(fit.case?.swapFan||v.cooler.changedFans?'自定义下置扇':'原配风扇下置')):(fit.coolerTurn?msgText('builder.reversed180'):msgText('builder.defaultOrientation')))}{(fit.extension?.coolerGap>0?' '+msgText('phrases.riserGapMm2', fit.extension.coolerGap):(fit.extension?.omitted?' '+msgText('builder.daughterboardRemoved2'):(fit.extension?.coolerCheck==='bounds'?(fit.extension.coolerClear?' '+msgText('builder.clearOfDaughterboardEst'):' '+msgText('builder.envelopeEstimate')):$t(''))))}</small>
    </div>}
    {$t(extension)}
    {$t(inlet)}
    {fit.coolerMemory?.length>0&&<small className="fitRamGap">{msgText('builder.coolerClearance2')} {$t(fit.coolerMemory.map(m=>m.id+' '+m.gap+' mm').join(' / '))}</small>}
   </>
 if(k==='board'||k==='cooler'&&fit.extension?.coolerHits.length>0)return extension
 if(k==='gpu'&&v.gpu?.radiator&&fit.case){
   const field={rail:'gpuRail',flipRail:'flipGpuRail',railOffset:'gpuRailOffset'}
   const change=values=>edit(Object.fromEntries(Object.entries(values).map(([k,v])=>[field[k],v])))
   return <>
    <RiserBracket {...{result,edit}}/>
    <div className="fitOptions" role="group" aria-label={msgText('builder.gpuLiquidCooling')}>
      <small>{msgText('builder.gpuRadiator')} {$t(v.gpu.radiator.span)} {msgText('builder.mmWithFans')} {$t(millimetres(v.gpu.radiator.stackDepth))}</small>
      <RailOptions loop={v.gpu.radiator} fit={fit} edit={change} v={v} gpu/>
      {fit.case.gpuFeed&&<small>{msgText('builder.gpuPowerAxisToPanel')} {$t(fit.case.gpuFeed.distance)} mm</small>}
    </div>
    <FactoryFans {...{result,edit}}/>
   </>
 }
 if(k==='gpu'&&fit.case?.riser)return <RiserBracket {...{result,edit}}/>
 if(k==='gpu'&&fit.case?.gpuFeed)return <div className="fitOptions">
   <span>{msgText('builder.socketAxisToPanel')} {$t(fit.case.gpuFeed.distance)} mm</span>
   <Ref url={v.gpu.installationUrl||rows.gpu.url}>{msgText('builder.mountingDiagram')}</Ref>
   <small>{msgText('builder.measuredFromTheSocketCenterAlongThe')}</small>
  </div>
 if(k==='memory'&&v.memory)return <MemoryPicker {...{result,config,edit}}/>
 if(k==='drive'&&v.drive&&!isDisk){
  const own=fit.storage.units.find(t=>t.role==='drive')
  const bays=fit.storage.positions.filter(p=>!p.m2)
  return <div className="fitOptions"><label>{msgText('builder.mountingPosition')}
    <select aria-label={msgText('builder.bootDriveSlot')} value={config.driveSlot||''} onChange={e=>edit({driveSlot:e.target.value})}>
     <option value="">{msgText('builder.autoSelect2')}{$t(own?.label?' · '+own.label:'')}</option>
     {config.driveSlot==='pending'&&<option value="pending">{msgText('builder.unassigned')}</option>}
     {bays.map(p=>{
       const reason=p.taken&&p.taken!=='system'?'已占用':mismatch(p,v.drive)
       return <option key={p.id} value={p.id} disabled={!!reason}>{$t([p.location,p.label,reason].filter(Boolean).join(' · '))}</option>})}
    </select></label>
    <button onClick={()=>choose('second')}>{msgText('builder.manageBaysAndAdapters')}</button>
    {own?.reason&&<small>{$t(own.reason)}</small>}
  </div>
 }
 if(isDisk&&choices?.length)return <div className="fitOptions"><label>{msgText('builder.mountingPosition')}
  <select aria-label={msgText('phrases.mount', title[k])} value={config[k+'Slot']||''} onChange={e=>edit({[k+'Slot']:e.target.value})}>
   <option value="">{msgText('builder.autoSelect2')}{format(disk?' · '+own.label:'')}</option>
   {choices.map(bay=>{
     const d=bay.m2
     const reason=bay?.taken&&bay.taken!=='system'?'已占用':mismatch(bay,v[k])
     if(bay.card)return <option key={bay.id} value={bay.id} disabled={!!reason}>{format([bay.label,bay.location,reason].filter(Boolean).join(' · '))}</option>
     return <option key={d.name} value={d.name} disabled={!!reason}>{$t(d.name)} · Gen{$t(d.gen)} ×{$t(d.width)}{d.sata?' / SATA':''}{(bay?.group==='rack'?' '+msgText('builder.expansionCard'):$t(''))}{$t(reason?' · '+reason:'')}</option>
   })}
  </select></label>
  {disk&&<small>{$t([disk.slot.origin,disk.link].filter(Boolean).join(' · '))}</small>}
  {own?.install&&<small>{$t(own.install)}</small>}
  {disk?.split&&<label>{msgText('builder.laneAllocation')}<select value={config.fullM2?'full':'split'} onChange={e=>edit({fullM2:e.target.value==='full'})}>
   <option value="split">{msgText('builder.autoDrive2Usb42')}</option><option value="full">{msgText('builder.drive4DisableHighSpeedUsb4')}</option>
  </select></label>}</div>
 if(k==='psu'&&(!fit.case?.psu||result.unplaced.has('psu')))return <><PowerBracket {...{result,edit,config}}/>{$t(fit.extension?.hits.length>0&&extension)}</>
 if(k==='psu'&&fit.case?.psu && v.psu && !result.unplaced.has('psu')){
   const c=fit.case
   return <>
   <PowerBracket {...{result,edit,config}}/>
   <div className="fitOptions" role="group" aria-label={msgText('builder.psuClearance')}>
     <span>{msgText('builder.psuClearance')}</span><Stamp level={c.powerMount?.adapter||c.powerMount?.estimatedFace?'check':result.issues.some(i=>i.keys.includes('psu')&&i.level==='bad')?'bad':'ok'}/>
     <Ref url={v.chassis.manual}>{msgText('builder.bracketDiagram')}</Ref>
     {Number.isFinite(c.boardPsuGap)&&<small>{msgText('builder.boardEdgeToPsu')} {$t(c.boardPsuGap)} mm{(c.nearestPart&&c.nearestPart!=='PCB'?msgText('phrases.nearestGapMm', ((v.board?.extension?.members.includes(c.nearestPart)?msgText('builder.daughterboard'):msgText('builder.accessory'))), c.psuGap):$t(''))}。</small>}
     <small>{(Number.isFinite(c.cableGap)?msgText('phrases.aboutMmForModularCables', c.cableGap):(Number.isFinite(c.gpuPsuGap)?msgText('phrases.verticalPsuToGpuClearanceMm', c.gpuPsuGap):$t('')))}{msgText('builder.enclosuresOnlySeeRoutingForCables')}</small>
   </div>
   {$t(extension)}
   </>
 }
 if(k==='cooler'&&(v.cooler?.dual||v.cooler?.airFit))return <TowerControls {...{fit,config,edit}} tower={v.cooler}/>
 return null
}
const formNames=[
 ['atx','standardatx','标准板','标准大板','大板'],
 ['eatx','extendedatx','扩展atx','扩展型atx','超大板','大板'],
 ['microatx','matx','μatx','uatx','小板','中板'],
 ['miniitx','mitx','itx','迷你itx','迷你板'],
 ['deepminiitx','deepitx','加长itx','深版itx','itx','miniitx'],
]
const formTerms=new Set(formNames.flat())
const compact=value=>value.normalize('NFKC').toLowerCase().replace(/×/g,'x').replace(/[^\p{L}\p{N}]/gu,'')
function searchTerms(query,board){
 const words=query.trim().split(/[\s,，、/·]+/u).map(compact).filter(Boolean)
 // Preserve "micro ATX" as one form even when another filter follows.
 if(board)for(let i=0;i<words.length;i++){
   for(let n=Math.min(3,words.length-i);n>1;n--){
     const form=words.slice(i,i+n).join('')
     if(formTerms.has(form)){words.splice(i,n,form);break}
   }
 }
 return words
}
function searchIndex(row){
 const {product:p={},info={}}=row
 const board=row.role==='board'
 const shape=board&&typeof info.shape==='string'?compact(info.shape):''
 const forms=board?formNames.find(group=>group.includes(shape))||[shape]:[]
 const brands=[row.brand,p.brand,p.cn].filter(s=>typeof s==='string'&&s).map(compact)
 const fields=[row.name,row.id,row.sub,p.name,p.sku,p.variant,p.chip,p.socket,info.type,info.moduleType,
   ...[p.tags,p.keywords].filter(Array.isArray).flat(),...forms,...brands].filter(s=>typeof s==='string'&&s).map(compact)
 const matches=word=>board&&formTerms.has(word)?forms.includes(word):fields.some(s=>s.includes(word))
 return term=>{
   const word=board?term.replace(/主板$/,''):term
   return matches(word)||brands.some(b=>word.startsWith(b)&&matches(word.slice(b.length)))
 }
}
function removedHardware(active,test){
 const limits=test.fit.case?.gpuClearance
 if(active!=='gpu'||!limits?.removed.length)return
 return {level:'check',label:'需拆下'+limits.removed.map(o=>o.label).join('、'),
   text:'拆下后限长 '+limits.length+' mm，限高 '+limits.width+' mm。'+limits.removed.map(o=>o.note).filter(Boolean).join(' '),
   url:test.v.chassis.manual}
}
function Pick({index,active,config,result,edit,change,icons,choose,recent,sort,gpuFocus}){
 const format=storageText(result.fit)
 const [query,setQuery]=useState(''),[hide,filter]=useState(false)
 const [factor,setFactor]=useState('')
 const filterFactor=active==='psu'?factor:''
 const factors=active==='psu'?[...new Set(index.groups.psu.map(r=>r.info.factor).filter(Boolean))].sort():[]
 const [fanHost,openFans]=useState(null)
 const [gpuKey,setGpuKey]=useState(gpuFocus?.key)
 const [slotPanel,showSlots]=useState(false)
 const selectGpu=key=>{setGpuKey(key);setQuery('');filter(false);showSlots(false);openFans(null)}
 useEffect(()=>{if(active==='gpu')selectGpu(gpuFocus?.key)},[active,gpuFocus])
 const editor=useMemo(()=>active==='gpu'?gpuEditor(config,result,gpuKey):null,[active,config,result,gpuKey])
 const {current,secondary,adding}=editor||{}
 const selectedId=editor?current?.id:config[active]
 const remove=()=>{
  change(editor?changeGpuModel(index,config,editor,''):replace(config,active,'',index))
  if(editor)selectGpu('gpu')
 }
 const apply=choice=>{
  change(choice)
  if(adding){
   selectGpu(secondary?choice.gpus.at(-1).key:'gpu')
   showSlots(true)
  }
 }
 const options=useMemo(()=>index.groups[active].map((row,i)=>{
  const selected=selectedId===row.id
  const candidate=!selected&&active==='chassis'?caseCandidate(index,config,row.id):null
  const choice=selected?config:editor?changeGpuModel(index,config,editor,row.id):candidate?.choice||replace(config,active,row.id,index)
  if(active==='drive'&&!selected){
    const slot=availableDriveSlot(result.fit.storage,row.info,'system')
    if(slot)choice.driveSlot=slot
  }
  const test=selected?result:candidate?.test||evaluate(index,choice)
  const shell=active==='chassis'&&test.v.chassis?.activeProfile?test.v.chassis:null
  const relevant=test.issues.filter(item=>item.keys.includes(active))
  let issue=relevant.find(item=>item.level==='bad')||relevant.find(item=>item.level==='warn')||removedHardware(active,test)||relevant.find(item=>item.source==='observedContact')||relevant.find(item=>item.level!=='note')||relevant[0]
  if(active==='psu' && issue?.source!=='observedContact' && test.fit.case?.psu && !test.fit.case.powerMount?.adapter && !test.fit.case.powerMount?.estimatedFace && !test.unplaced.has('psu') && !relevant.some(i=>i.level==='bad'||i.level==='warn')) {
    const free=test.fit.case.boardPsuGap
    issue={level:'ok',label:row.info.factor+' · 符合机箱规格'+(Number.isFinite(free)&&free>=0?' · 板边距 '+free+' mm':''),text:'电源规格与机箱支架匹配。线材和其他部件详见装机检查。'}
  }
  if(active==='psu' && issue?.level!=='bad' && issue?.level!=='warn'){
    const ps=test.fit.case?.powerMount
    const source=relevant.find(i=>i.label==='需 ATX 转接框'||i.label==='SFX 支架孔位待核')
    if(!test.unplaced.has('psu')&&source)issue=source
    if(test.unplaced.has('psu')&&ps)issue=relevant.find(i=>i.label==='电源安装孔位待核实'||i.label==='超出已校核的支架深度')||issue
  }
  if(secondary)issue=extraGpuIssue(test,current)
  const level=issue?.level||'none'
  const weight=selected?-1:level==='bad'?4:level==='warn'?2:level==='check'?1:0
  return {row,choice,selected,issue,level,weight,i,shell,order:row.product?.installOrder||0,matches:searchIndex(row)}
 }),[index,active,config,result,editor,selectedId,secondary,current])
 const terms=searchTerms(query,active==='board')
 const complete=terms.join('')
 const found=options.filter(({matches,row})=>(!filterFactor||PsuForm.same(row.info.factor,filterFactor))&&(matches(complete)||terms.every(matches)))
 const shown=hide?found.filter(({level})=>level!=='bad'):found
 shown.sort((a,b)=>(recent?b.order-a.order:a.weight-b.weight)||a.i-b.i)
 const hidden='已隐藏 '+(found.length-shown.length)+' 款冲突'
 const h=active==='chassis'?result.v.chassis:null
 const profile=h?.activeProfile?{options:caseProfiles(h),active:h.activeProfile,edition:h.activeEdition,editions:caseEditions(h)}:null
 const sample=profile?.active.example&&exampleFor(index,config.chassis,config.finishes?.chassis,profile.active.id,profile.edition?.id)
 const canApply=sample&&roles.every(k=>!sample[k]||index.groups[k]?.some(item=>item.id===sample[k]))&&encode(sample)!==encode(config)
 const row=editor?current?.row:result.rows[active],issues=result.issues.filter(i=>i.keys.includes(active))
 const sites=!secondary&&['cooler','gpu'].includes(active)?fanSites(row?.info):[]
 const altered=result.fit.rotors?.filter(u=>u.owner===active&&!u.reason).length||0
 if(sites.length&&fanHost===row.id)return <CoolingFans key={row.id} {...{sites,index,result,config,change,Photo}} owner={active} back={()=>openFans(null)}/>
 const extraIssue=secondary&&current&&extraGpuIssue(result,current)
 const alert=adding?null:secondary?(extraIssue?.level==='bad'?extraIssue:null):issues.find(v=>v.level==='bad')||issues.find(v=>v.level==='warn')||removedHardware(active,result)||issues.find(v=>v.source==='observedContact')||issues.find(v=>v.level==='check'&&!(active==='psu'&&v.label.startsWith('电源模组出线空间')))
 const above=profile&&alert?.level==='bad'
 if(editor&&current&&slotPanel)return <GpuSockets {...{editor,result,config,change,choose,remove}} close={()=>showSlots(false)} riser={<RiserBracket {...{result,edit}}/>}/>
 const warning=alert&&<div className={'fitWarning lvl-'+alert.level} role={above?'alert':undefined}><span>{format(alert.label)}</span>{format(alert.text)}<Ref url={alert.url}>{msgText('builder.source2')}</Ref></div>
 return <>
  <div className="fitFixed">
   <div className="fitPickerTitle"><b>{$t(title[active])}</b><small aria-live="polite">{(hide||filterFactor||terms.length>0)&&shown.length+' / '}{options.length} {msgText('builder.models')}</small>
    {row?.product?.trial?<Ref url={row.url}>{msgText('builder.specSource')}</Ref>:row?.product?<a className="fitRef" href={'#'+row.id+(profile?'/profile/'+profile.active.id:'')+(profile?.edition?'/edition/'+profile.edition.id:'')+(!secondary&&config.finishes?.[active]?'/finish/'+config.finishes[active]:'')}>{msgText('builder.viewInAtlas')}<ChevronRight/></a>:row&&<Ref url={row.url}>{msgText('builder.specSource')}</Ref>}
    {selectedId&&<button title={msgText('phrases.remove3', title[active])} onClick={remove}><Trash2/></button>}
   </div>
   {editor&&<GpuControls editor={editor} select={selectGpu} showSlots={()=>showSlots(true)}/>}
    {factors.length>1&&<div className="psuFactors" role="group" aria-label={msgText('shell.psuFormat')}>
     {['',...factors].map(f=><button key={f} data-factor={f} aria-pressed={filterFactor===f}
      onClick={()=>setFactor(f)}>{f||msgText('shell.all')}</button>)}
    </div>}
   {profile?.edition?<CaseEditionSelect profile={profile} choose={id=>change(changeCaseEdition(config,h,id))}/>: <FinishPicker place="fitFinish" spec={secondary?undefined:row?.product?.rig?.finishes} value={config.finishes?.[active]} change={id=>edit({finishes:{...config.finishes,[active]:id===row.product.rig.finishes.default?undefined:id}})}/>}
   {!!sites.length&&<button className="rotorEntry" aria-label={msgText('builder.replaceFan')} onClick={()=>openFans(row.id)}>
      <Fan/>{msgText('builder.replaceFan')}<small>{(sites[0].radiator?msgText('builder.radiator'):(sites.length===1?$t(sites[0].label):msgText('builder.tower')))} · {sites.length} {msgText('builder.fanMounts2')}{(altered?' '+msgText('phrases.changed', altered):$t(''))}</small><ChevronRight/>
   </button>}
   {profile&&<CaseProfilePicker profile={profile} choose={id=>change(changeCaseProfile(config,h,id))} onExample={canApply?()=>change(sample):undefined}/>}
   {above&&warning}
   {!secondary&&!adding&&<Options {...{config,result,edit,choose}} k={active}/>}
   {!above&&warning}
   <div className="fitPickTools">
    <div className="fitFind"><label><Search/><input type="text" placeholder={msgText('phrases.searchBrandOrSpecs', title[active])} aria-label={msgText('phrases.search', title[active])} value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button aria-label={msgText('shell.clearSearch')} onClick={()=>setQuery('')}><X/></button>}</label></div>
    <div className="fitPickOrder">
     <div role="group" aria-label={msgText('builder.sortParts')}>
      <button aria-pressed={!recent} onClick={()=>sort(false)}>{msgText('builder.bestFit')}</button>
      <button aria-pressed={recent} onClick={()=>sort(true)} title={msgText('builder.sortByFirstPublicationUpdatesDoNot')}>{msgText('builder.newest')}</button>
     </div>
     <button className="fitFilter" title={msgText('builder.hideKnownConflictsAndKeepUnverifiedModels')} aria-label={msgText('builder.hideConflicts')} aria-description={$t(hide?hidden:undefined)} aria-pressed={hide} onClick={()=>filter(!hide)}><span>{hide&&<Check/>}</span>{(hide?$t(hidden):msgText('builder.hideConflicts'))}</button>
    </div>
   </div>
  </div>
  <div className="fitChoices" key={query+hide+recent+filterFactor+(gpuKey||'')} aria-label={msgText('phrases.options', title[active])}>
   {shown.map(({row,choice,selected,issue,level,shell})=><button key={row.id} data-option={row.id} aria-pressed={selected} className="fitChoice" onClick={()=>{if(!selected)apply(choice)}}>
    <Photo row={row} Icon={icons[active]}/>
    <span className="fitMeta"><small>{$t(row.brand)}{$t(row.product?.variant?' · '+row.product.variant:'')}</small>
     <strong>{$t(row.name)}</strong><span>{shell?<>{$t(shell.activeProfile.label)} · GPU ≤ {shell.maxGpu} mm · CPU ≤ {shell.maxAir} mm</>:$t(row.sub)}</span>
     {issue&&<span className={'fitSummary lvl-'+level} title={format(issue.text)}><Stamp level={level}/>{format(issue.label)}</span>}
    </span>
    {selected&&<Check/>}
   </button>)}
   {!shown.length&&<div className="nothingFit">{msgText('builder.noMatches')}<button onClick={()=>{setQuery('');filter(false);setFactor('')}}>{msgText('builder.showAll')}</button></div>}
  </div>
 </>
}
function Checks({result,choose,report,config,setCheck,routeProgress}){
 const {issues,missing,counts}=result
 const format=storageText(result.fit)
 return <section className="fitChecks">
  {report?.config===config&&report.error&&<p role="alert">{$t(report.error)} {msgText('builder.returnToThe3dViewToRetry')}</p>}
  {report?.config===config&&report.routing&&<p role="status"><RouteProgress channel={routeProgress} config={config} fallback={msgText('builder.routingCablesAndHoses')} details/></p>}
  <p>{(counts.bad?msgText('phrases.conflictsSelectAnAffectedPartToReplace', counts.bad):(result.fit.intersections?.length?msgText('builder.meshIntersectionsNeedReviewSeeTheMarkers'):msgText('builder.noKnownHardConflictsBetweenSelectedParts')))}{msgText('builder.checksUsePublishedDataAndSizeEstimates')}</p>
  {routesFor(report,config).filter(r=>!r.ok).map(r=><article key={r.name} className="fitIssue lvl-warn"><div><Stamp level="warn"/><strong>{$t(r.name)} {(r.unassessed?msgText('builder.toVerify'):msgText('builder.unrouted'))}</strong></div><p>{$t(r.reason)}</p><div><button onClick={()=>setCheck('routing')}>{msgText('builder.checkRouting')}<ChevronRight/></button></div></article>)}
  {routesFor(report,config).filter(r=>r.ok&&(r.elbow||r.sourceElbow)).map(r=><article key={r.name} className="fitIssue lvl-warn"><div><Stamp level="warn"/><strong>{$t(r.name)} · {(r.sourceElbow?.rim&&!r.elbow?msgText('builder.fanSideExit'):msgText('builder.needsElbow'))}</strong></div><p>{$t(r.straightIssue)}</p><div><button onClick={()=>setCheck('routing')}>{msgText('builder.checkRouting')}<ChevronRight/></button></div></article>)}
  <Clearances {...{result,choose}}/>
  {missing.length>0&&<div className="fitMissing">{msgText('builder.pending')} {missing.map(k=><button key={k} onClick={()=>choose(k)}>{$t(title[k])}<ChevronRight/></button>)}</div>}
  {issues.map(({level,keys,label,text,url,jump},i)=><article key={i} className={'fitIssue lvl-'+level}>
   <div><Stamp level={level}/><strong>{format(label)}</strong></div>
   <p>{format(text)}</p>
   <div>{keys.map(k=><button className={jump===k?'mainJump':''} key={k} onClick={()=>choose(k)}>{$t(title[k])}<ChevronRight/></button>)}<Ref url={url}>{msgText('builder.source2')}</Ref></div>
  </article>)}
 </section>
}
export default function Selector(props){
 const {check,setCheck,result,active}=props
 const [recentFor,setRecentFor]=useState(()=>props.initialRecent&&!check?active:null)
 const receivedOrder=useRef(!!recentFor)
 useEffect(()=>{
   // Navigation may switch the active category one render after mounting.
   if(props.initialRecent&&!check&&!receivedOrder.current){
     receivedOrder.current=true
     setRecentFor(active)
   }else if(recentFor&&(check||active!==recentFor))setRecentFor(null)
 },[active,check,recentFor,props.initialRecent])
 const failures=routesFor(props.report,props.config).filter(r=>!r.ok).length
 const count=result.counts.bad+result.counts.check+result.counts.warn+failures
 return <aside className="fitPanel" aria-label={msgText('builder.selectionAndChecks')}>
  <div className="fitTabs" onKeyDown={browseButtons} role="group" aria-label={msgText('builder.buildTools')}>
   <button aria-pressed={!check} onClick={()=>setCheck(false)}>{msgText('builder.parts3')}</button>
   <button aria-pressed={check===true} onClick={()=>setCheck(true)}>{msgText('builder.buildChecks')} {!!count&&<em>{$t(count)}</em>}</button>
   <button className="routeTab" aria-label={msgText('builder.routing')} aria-pressed={check==='routing'} onClick={()=>setCheck('routing')}>{msgText('builder.routing')}{!!failures&&<em title={msgText('phrases.disconnectedOrUnverified', failures)}>{$t(failures)}</em>}</button>
   <button aria-pressed={check==='lighting'} onClick={props.openLights}>{msgText('builder.lighting')}</button>
  </div>
  {check==='routing'?<CablePanel {...props}/>:check==='lighting'?<LightPanel {...props}/>:check?<Checks {...props}/>:active==='aic'||active==='bay'?<ExpansionPicker {...props} Photo={Photo} key={active}/>:active==='second'?<StoragePicker {...props} Photo={Photo}/>:active==='fan'&&result.v.chassis?.mounts?.fans?.length?<FanPicker {...props} Photo={Photo} key={props.config.chassis}/>:<Pick {...props} key={active} recent={recentFor===active} sort={v=>setRecentFor(v?active:null)}/>}
 </aside>
}
