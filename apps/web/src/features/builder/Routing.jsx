import { $t, msgText } from '@partscope/i18n'
import {useLocale} from '@partscope/i18n/react'
import React,{useState} from 'react'
import {Cable,CheckCircle2,AlertTriangle,RotateCcw,Waves} from 'lucide-react'
import {routeStatus,wiringGaps} from './route-summary.js'
import {RouteProgress} from './route-progress.js'
import {roles,title} from '@partscope/fit/inventory'
import {routeLabel} from './wiring-text.ts'
export {routesFor} from './route-summary.js'
import './routing.css'

const mm=n=>Number.isFinite(n)?Number(n.toFixed(1))+' mm':'—'
const deg=n=>Number.isFinite(n)?Number(n.toFixed(1))+'°':'—'
function Limit({name,id,config,edit,standard}){
 const [draft,type]=useState(null)
 const value=config[id]
 const raw=draft??value??''
 const ok=raw===''||Number(raw)>=1&&Number(raw)<=90
 function save(){
  const n=raw===''?undefined:Math.round(Number(raw)*10)/10
  if(ok&&n!==value)edit({[id]:n})
  type(null)
 }
 return <div className="routeLimit">
  <label><span>{$t(name)}</span>
   <input inputMode="decimal" type="number" min="1" max="90" step="0.1" value={raw}
    aria-label={msgText('phrases.maxBendPer10Mm', name)} aria-invalid={!ok} placeholder={$t(standard)}
    onChange={e=>type(e.target.value)} onBlur={save}
    onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape')type(null)}}/>
   <span>° / 10 mm</span>
  </label>
  <button title={msgText('phrases.resetBendLimit', name)} aria-label={msgText('phrases.reset', name)} disabled={value==null&&draft==null}
    onMouseDown={e=>e.preventDefault()} onClick={()=>{type(null);if(value!=null)edit({[id]:undefined})}}><RotateCcw size={15}/></button>
  {!ok&&<small>{msgText('builder.enterAValueFrom1To90')}</small>}
 </div>
}
const timestamp=n=>Math.floor(n/60)+':'+String(Math.floor(n)%60).padStart(2,'0')
function sourceAt(shot){
 try{
  const link=new URL(shot.url)
  if(!['http:','https:'].includes(link.protocol)||link.username||link.password)return
  if(shot.kind==='manual'){
   if(!Number.isInteger(shot.page)||shot.page<1)return
   link.hash='page='+shot.page
   return link.href
  }
  if(/(^|\.)(bilibili\.com|youtube\.com|youtu\.be)$/.test(link.hostname))link.searchParams.set('t',String(Math.floor(shot.start)))
  return link.href
 }catch{return}
}
function InstalledSources({row}){
 const en=useLocale()==='en'
 if(!row.ok||!row.routeEvidence?.length)return null
 const links=[]
 for(const href of new Set(row.routeEvidence)){
  try{
   const url=new URL(href)
   if(url.protocol!=='https:'||url.username||url.password)continue
   const page=url.hash.match(/^#page=(\d+)$/)?.[1]
   const time=url.searchParams.get('t')
   const where=page?(en?'Page ':'第 ')+page+(en?'':' 页'):time&&/^\d+$/.test(time)?timestamp(Number(time)):null
   const name=url.hostname==='www.eiga.works'?(url.pathname.endsWith('/assembly/')?(en?'EIGA · Assembly':'EIGA · 装机过程'):(en?'EIGA · Cable selection':'EIGA · 配线参考')):url.hostname
   links.push(<div className="routeShot" key={href}><a href={url.href} target="_blank" rel="noopener noreferrer">{name}{where&&' · '+where} ↗</a></div>)
  }catch{ /* Only navigable sources appear in the public viewer. */ }
 }
 if(!links.length)return null
 return <details className="routeGuide" data-used="true">
  <summary><b>{en?'Routing references':'走线参考'}</b> · {links.length}</summary>
  <p>{en?'Sources describe sections of the route. The installed hardware determines the exact path.':'资料仅用于参考局部走向，实际路径按当前安装位置计算。'}</p>
  {links}
 </details>
}
function Guidance({row}){
 const en=useLocale()==='en'
 const guide=row.advice
 if(!guide)return null
 return <details className="routeGuide" data-used={guide.used}>
  <summary><b>{(guide.used?msgText('builder.suggested'):(row.ok?msgText('builder.rerouted'):msgText('builder.suggestionUnused')))}</b> {$t(guide.label)}</summary>
  {guide.reason&&<p>{$t(guide.reason)}</p>}
  <div className="routeChain">{$t(guide.via.join(' → '))}</div>
  <ol>{guide.steps.map((text,n)=><li key={n}>{$t(text)}</li>)}</ol>
  <span>{msgText('builder.evidence')} {$t(guide.grade)}</span>
  {guide.evidence.map(shot=><div className="routeShot" key={shot.id}>
    <a href={sourceAt(shot)} target="_blank" rel="noopener noreferrer">{shot.author} · {shot.kind==='manual'?(en?'Page '+shot.page:'第 '+shot.page+' 页'):timestamp(shot.start)+'–'+timestamp(shot.end)} ↗</a>
    <small>{(shot.scope==='exact'?msgText('builder.sameRevision'):msgText('builder.sameFamily'))} · {$t(shot.layout)} · {$t(shot.note)}</small>
  </div>)}
 </details>
}
const current=n=>Number.isFinite(n)?Number(n.toFixed(3))+' A':'待核'
function FanLeadInfo({row}){
 if(row.family!=='pwm')return null
 const shared=row.slots?.length>1
 const speed=({'Full-Speed':'默认全速','Q-Fan Controlled':'Q-Fan 调速'})[row.defaultSpeed]||row.defaultSpeed
 const basis=({start:'启动电流',maximum:'最大电流',label:'铭牌电流',rated:'额定电流'})[row.ampBasis]||'电流'
 const sources=[[row.headerSource,row.hub&&!row.control?'集线器资料':'主板手册'],[row.ratingSource,'设备规格'],[row.labelSource,'铭牌']]
 if(row.moduleSource)sources.push([row.moduleSource,'转接头说明书'])
 if(row.leadSource!==row.ratingSource)sources.push([row.leadSource,'线长依据'])
 return <details className="routeGuide" data-fan-lead={row.slot}>
  <summary><b>{$t(row.location||'风扇供电')}</b> · {(row.control?msgText('builder.pwmSignal'):(row.header?msgText('phrases.loadLimit', current(row.amps), current(row.headerAmps)):msgText('builder.verifyHeader')))}</summary>
  {row.device&&<div className="routeChain">{$t(row.device)}{shared&&' × '+row.slots.length}{$t(row.header&&' → '+row.header)}</div>}
  <dl>
   {!row.control&&<><dt>12 V {(shared?msgText('builder.total'):$t(null))}{$t(basis)}</dt><dd>{$t(current(row.amps))}</dd></>}
   {row.ratedAmps>0&&row.ratedAmps!==row.amps&&<><dt>{msgText('builder.manufacturerRating')}</dt><dd>{$t(current(row.ratedAmps))}</dd></>}
   {Number.isInteger(row.exitIndex)&&<><dt>{msgText('builder.railConnector')}</dt><dd>{(row.exitIndex===0?msgText('builder.defaultCableExit'):msgText('builder.flippedCableExit'))} {msgText('builder.estimate')}</dd></>}
   {row.ledAmps>0&&<><dt>{msgText('builder.5VLedsExcluded')}</dt><dd>{$t(current(row.ledAmps))}</dd></>}
   {row.header&&<><dt>{msgText('builder.headerCurrentLimit')}</dt><dd>{$t(current(row.headerAmps))}</dd></>}
   {(speed||row.sharedControl)&&<><dt>{msgText('builder.speedControl')}</dt><dd>{$t([speed,row.sharedControl&&'共用 '+row.sharedControl+' 组'].filter(Boolean).join(' · '))}</dd></>}
   <dt>{msgText('builder.referenceLength')}</dt><dd>{row.nativeLength||row.overall?mm(row.nativeLength||row.overall):msgText('builder.unverified')}</dd>
  </dl>
  {row.note&&<small>{$t(row.note)}</small>}
  {!row.control&&row.startingCurrent==null&&<small>{msgText('builder.verifyTheStartingCurrent')}</small>}
  <div className="routeShot">{sources.map(([url,label])=>typeof url==='string'&&url.startsWith('https://')&&
    <a key={label} href={url} target="_blank" rel="noopener noreferrer">{$t(label)} ↗　</a>)}</div>
 </details>
}
function CardLeadInfo({row}){
 if(row.family!=='pcie'||row.port!=='ext-pwr')return null
 const references=[[row.cardSource,'扩展卡手册'],[row.sampleSource,'线材实测']]
 return <>
  <small>{$t(row.note)}{msgText('builder.onlyConnectorPositionAndRoutingAreChecked')}</small>
  <details className="routeGuide" data-card-lead={row.slot}>
   <summary><b>{msgText('builder.usbAuxiliaryPower')}</b> · {$t(row.psuPort||'模组口待核')}</summary>
   <div className="routeChain">{$t(row.device)} · {$t(row.location)} · EXT_PWR</div>
   {row.psuPort&&!row.elbow&&!row.sourceElbow&&<small>{msgText('builder.estimatedUsingSixPinsOfTheIncluded')}</small>}
   {row.leadNote&&<small>{$t(row.leadNote)}</small>}
   <div>{references.map(([url,label])=>typeof url==='string'&&url.startsWith('https://')&&
    <a key={label} href={url} target="_blank" rel="noopener noreferrer">{$t(label)} ↗　</a>)}</div>
  </details>
 </>
}
const passageKind={window:'穿孔',edge:'绕边',strap:'穿带'}
function Threaded({row}){
 if(!row.ok||!row.through?.length)return null
 const feed=['atx','eps','gpu','sata','pcie'].includes(row.family)
 const sequence=feed?[...row.through].reverse():row.through
 return <details className="routeGuide routePassages" data-used="true">
   <summary><b>{msgText('builder.waypoints')}</b> · {sequence.length} {msgText('builder.locations')}</summary>
   <ol>{sequence.map(step=><li key={step.id}>
     <span>{$t(passageKind[step.kind])}</span> {routeLabel(step.label,step.id)}
     <small>{(step.count>1?msgText('phrases.wires', step.count)+' ':$t(''))}{msgText('builder.crossSectionMargin')} {$t(mm(step.clearance))}</small>
   </li>)}</ol>
   <small>{msgText('builder.basedOnTheCableOuterDiameterCheck')}</small>
 </details>
}
function FanHubSummary({wires,hub}){
 if(!hub?.ports?.length)return null
 const fans=wires.filter(w=>w.hub===hub.label&&!w.control)
 if(!fans.length)return null
 const signal=wires.find(w=>w.hub===hub.label&&w.control)
 const power=wires.find(w=>w.chassisCircuit===hub.label&&w.family==='sata')
 const connected=fans.filter(w=>w.ok).length
 const stock=fans.filter(w=>w.prewired)
 const active=signal?.ok&&power?.ok&&connected===fans.length
 return <details className="routeGuide" data-used={active?'true':'false'}>
   <summary><b>{msgText('builder.caseFanHub')}</b> · {hub.ports.some(p=>p.pins===3)?msgText('builder.fan'):'PWM'} {connected} / {hub.ports.length} · {active?signal.header:msgText('builder.unrouted')}</summary>
   <p>{$t(hub.label)} · {msgText('builder.motherboardControl')} {signal?.ok?signal.header:msgText('builder.unrouted')} · {msgText('builder.sataPower')} {power?.ok?power.psuPort||'SATA':msgText('builder.unrouted')}</p>
   {!!stock.length&&<p>{msgText('builder.factoryWiring')} {stock.length} · {msgText('builder.presetPathsUsed')} {stock.filter(f=>f.factoryRoute).length}</p>}
   {fans.map(w=><p key={w.name}>{$t(w.location||w.device||w.slot)} → {$t(w.header?.replace(hub.label+' ','')||'未分配端口')} {!w.ok?msgText('builder.unrouted'):w.prewired&&!w.factoryRoute?msgText('builder.rerouted2'):null}</p>)}
   {stock.some(f=>f.factoryGrade==='inferred')&&<p>{msgText('builder.portAssignmentAndRoutingAreInferredCheck')}</p>}
 </details>
}
function LoomSummary({wires}){
 const anchors=new Map(),openings=new Map(),edges=new Map()
 function put(dst,step,wire){
   if(!dst.has(step.id))dst.set(step.id,{...step,members:[]})
   dst.get(step.id).members.push(wire.name)
 }
 for(const row of wires){
   if(!row.ok)continue
   for(const q of row.through||[])put(q.kind==='strap'?anchors:q.kind==='edge'?edges:openings,q,row)
   for(const q of row.ties||[])put(anchors,q,row)
 }
 const stats=[openings.size&&openings.size+' 个穿线孔',edges.size&&edges.size+' 处绕边',anchors.size&&anchors.size+' 处束线'].filter(Boolean)
 if(!stats.length)return null
 return <details className="loomSummary">
   <summary>{msgText('builder.rearRouting')} <span>{$t(stats.join(' · '))}</span></summary>
   {[...anchors.values(),...openings.values(),...edges.values()].map(q=>
    <div key={q.id}><b>{routeLabel(q.label,q.id)}</b>{q.channel&&<span> · {$t(q.channel)}</span>}
      <small>{q.members.map((member,i)=>routeLabel(member,'#'+(i+1))).join(' · ')}</small>
    </div>)}
   <p>{msgText('builder.eachLocationIsCountedOnceTiesMove')}</p>
 </details>
}
const exits={'+x':'向右出线','-x':'向左出线','+y':'向上出线','-y':'向下出线'}
function GpuCableMode({config,edit,locked,en}){
 const custom=config.gpuCable==='custom'
 return <fieldset className="gpuCableMode" disabled={locked}>
  <legend>{en?'GPU power cables':'显卡供电线'}</legend>
  <div>{[['stock',en?'Supplied':'随附线'],['custom',en?'Custom':'定制线']].map(([mode,label])=>
   <label key={mode}>
    <input type="radio" name="gpuCable" value={mode} checked={custom===(mode==='custom')}
     onChange={()=>edit({gpuCable:mode==='custom'?'custom':undefined})}/>
    {label}
   </label>)}</div>
  <p>{locked?(en?'Finish or cancel the current wiring changes first.':'请先完成或取消当前接线修改。'):custom?
   (en?'Estimates individual conductor paths for GPU power only. Other cables retain their bend settings.':'仅估算显卡供电线的逐芯路径。其他线缆沿用原折弯设置。'):
   (en?'Uses the supplied cable model. Manufacturer recommendations are shown separately from physical clearances.':'按随附线建模，厂商建议与实际净空分开显示。')}</p>
 </fieldset>
}
function GpuCableFit({row,en}){
 const fit=row.cableFit,guide=row.exitGuide
 if(row.family!=='gpu'||(!fit&&!guide))return null
 const custom=fit?.mode==='custom'
 const lengths=custom&&row.ok&&Array.isArray(fit.customLengths)?fit.customLengths:null
 const source=typeof guide?.source==='string'&&guide.source.startsWith('https://')?guide.source:null
 return <div className="routeGuide gpuCableFit" data-cable-mode={custom?'custom':'stock'}>
  {fit&&<>
   <b>{custom?(en?'Custom cable':'定制线'):(en?'Supplied cable':'随附线')} · {en?'Modeled straight runs after the plug housings':'外露壳体后直出长度估算'}</b>
   <dl><dt>{en?'PSU end':'电源端'}</dt><dd>{mm(fit.from)}</dd>
    <dt>{en?'GPU end':'显卡端'}</dt><dd>{mm(fit.to)}</dd></dl>
  </>}
  {guide?.mm>0&&<small>{en?'Manufacturer recommendation for the supplied cable':'原配线厂商建议'} · {fit?.guideEnds==='both'?(en?'each end':'两端各'):(en?'GPU end':'显卡端')} {mm(guide.mm)}
   {source&&<> · <a href={source} target="_blank" rel="noopener noreferrer">{en?'Cable guide ↗':'线材手册 ↗'}</a></>}</small>}
  {fit?.belowGuide&&<p className="gpuCableWarning">{en?'The modeled straight run is shorter than recommended. This estimate does not establish that the supplied cable can safely bend here.':'估算直出段短于原配线建议值，无法据此确认随附线可在此处安全弯折。'}</p>}
  {!!lengths?.length&&<details>
   <summary>{en?'Estimated conductor paths':'逐芯路径长度估算'} · {lengths.length}</summary>
   <p>{en?'Excludes terminals and manufacturing tolerances. Do not use these estimates for fabrication or electrical design.':'不含端子和加工公差。请勿作为制线或电气设计依据。'}</p>
   <ol>{lengths.map((n,i)=><li key={i}>{mm(n)}</li>)}</ol>
  </details>}
 </div>
}
function ExitClearance({row,en}){
 const s=row.exitSpace
 if(!s||row.axisToWall!=null)return null
 const end=s.end==='from'?(en?'PSU end':'电源端'):s.shared?(en?'Shared GPU plug':'显卡共用插头'):(en?'GPU end':'显卡端')
 const face=s.obstacle?$t(s.obstacle):s.axis===2?(en?'side panel':'侧板'):(en?'inner wall':'机箱内壁')
 return <div className="routeGuide" data-exit-space={s.end}>
  <small>{end} · {row.ok&&(row.flatReturn||row.sharedReturn)?(en?'Individual conductors routed':'逐芯回弯已接通'):(en?'Estimated bend clearance':'弯折净空估算')}</small>
  <dl>
   <dt>{en?'Distance to '+face:'插座至'+face+'垂距'}</dt><dd>{mm(s.travel)}</dd>
   <dt>{en?'Plug housing (est.)':'插头外露估计'}</dt><dd>{mm(s.housing)}</dd>
   <dt>{en?'Straight cable along axis':'沿轴线保留直线'}</dt><dd>{mm(s.straight-s.housing)}</dd>
   <dt>{s.available>=0?(en?'Room after straight run':'直出后剩余垂距'):(en?'Straight run overhang':'直出段超出内壁')}</dt><dd>{mm(Math.abs(s.available))}</dd>
   {!row.ok&&<><dt>{en?'Single-wire minimum (est.)':'单芯转弯所需垂距'}</dt><dd>{mm(s.need)}</dd></>}
  </dl>
  {!row.ok&&s.short<=0&&<small>{en?'A single wire can turn here. The full set still needs a clear path.':'单芯余量够，整排导线仍需同时避开邻线与结构件。'}</small>}
 </div>
}
function Route({row,index,pickOpening,pickLabel,issueText}){
 const en=useLocale()==='en'
 const wire=row.kind==='wire'
 const bend=row.elbow||row.sourceElbow
 const clip=row.sourceElbow?.rim&&!row.elbow
 const label=wire?row.name:(row.kind==='gpu-hose'?'显卡':'冷头')+'水管 '+(index+1)
 const belowGuide=row.ok&&wire&&row.family==='gpu'&&row.cableFit?.belowGuide
 return <article className="routeItem" data-ok={row.ok} data-pending={!!row.unassessed}>
  <header>{wire?<Cable/>:<Waves/>}<b>{routeLabel(label,row.connectionKey||row.family)}</b>
   <span data-below-guide={!!belowGuide}>{belowGuide?<><AlertTriangle/>{en?'Fits · below guideline':'几何有解，低于建议'}</>:
    row.ok?<><CheckCircle2/>{(clip?msgText('builder.fanSideExit'):(bend?msgText('builder.needsElbow'):msgText('builder.routed')))}</>:<><AlertTriangle/>{(row.unassessed?msgText('builder.toVerify'):msgText('builder.unrouted'))}</>}</span>
  </header>
  {wire&&<GpuCableFit row={row} en={en}/>}
  {row.socketTilt>0&&<small>{msgText('builder.gpuSocketTilt')} {row.socketTilt}°{row.ok&&<> · {(row.elbow?msgText('builder.insertAlongTheSocketAxisOnlyThe'):msgText('builder.insertAlongTheSocketAxis'))}</>}</small>}
  {row.sharedReturn&&<small>{en?'Two PSU leads · one GPU plug · verified together':'电源双分支 · 显卡共用插头 · 已联合校验'}</small>}
  {row.frontRise&&<small>{en?'Runs below the GPU, around its front edge and up to the PSU.':'沿显卡下沿向前，绕过卡端再向上接回电源。'}</small>}
  <ExitClearance row={row} en={en}/>
  {row.axisToWall!=null&&<dl>
   <dt>{msgText('builder.axialClearanceToCaseWall')}</dt><dd>{mm(row.axisToWall)}</dd>
   <dt>{msgText('builder.plugAndWireAllowance')}</dt><dd>{mm(row.straightDepth)}</dd>
  </dl>}
  {[row.sourceElbow,row.elbow].map((e,i)=>e&&<div key={i} className="routeGuide" data-elbow={e.side}>
    <b>{(e.rim?msgText('builder.fanSideExit'):(i?msgText('builder.deviceEnd'):msgText('builder.psuEnd2')))} · {!e.rim&&<>{msgText('builder.90Plug')} · </>}{$t(exits[e.side])}</b>
    <small>{!e.rim&&<>{msgText('builder.facingTheSocketWithLatchUp')} · </>}{(e.rim?msgText('builder.estimatedExitHeight'):msgText('builder.estPlugHeight'))} {mm(e.top??e.rise+e.size[1]/2)}</small>
  </div>)}
  {bend&&<>
    <small>{msgText('builder.straightPlugBlocked')} · {$t(row.straightIssue)}</small>
    {row.sourceElbow?.rim&&<small>{msgText('builder.routeAlongTheFanFrameCheckClip')}</small>}
    {!clip&&<small>{(['gpu','eps','atx','pcie'].includes(row.family)?msgText('builder.aCompatibleRightAngleCableIsRequired'):msgText('builder.anAngledCableOrAdapterIsRequired'))}</small>}
  </>}
  {row.ok?<dl>
   {row.psuPort&&['gpu','eps'].includes(row.family)&&<><dt>{msgText('builder.modularPsuPort')}</dt><dd>{row.psuPort}</dd></>}
   <dt>{(wire?msgText('builder.cableUsed'):msgText('builder.hoseLength'))}</dt><dd>{$t(mm(row.length))}</dd>
   {row.gravity?.acceleration>0&&row.gravity.below>.05&&<><dt>{msgText('builder.belowLowerPort')}</dt><dd>{$t(mm(row.gravity.below))}</dd></>}
   {row.cores>0&&<><dt>{msgText('builder.individualWires')}</dt><dd>{$t(row.cores)} {msgText('builder.wires2')}</dd><dt>{msgText('builder.longestWireEstimate')}</dt><dd>{$t(mm(row.longest))}</dd></>}
   {row.backRun>0&&<><dt>{msgText('builder.continuousRearRun')}</dt><dd>{$t(mm(row.backRun))}</dd></>}
   {row.joint&&<>
     <dt>{$t(row.joint.label)}</dt><dd>{msgText('builder.paired')}</dd>
     <dt>{(row.family==='pwm'?msgText('builder.stockFanLead'):msgText('builder.psuEnd'))}</dt><dd>{$t(mm(row.joint.start))}{(row.joint.before>0?$t(' / '+mm(row.joint.before)):' '+msgText('builder.verify'))}</dd>
     <dt>{(row.family==='pwm'?msgText('builder.preWiredExtension'):msgText('builder.caseEnd'))}</dt><dd>{$t(mm(row.joint.end))}{(row.joint.after>0?$t(' / '+mm(row.joint.after)):' '+msgText('builder.verify'))}</dd>
   </>}
   {row.swivel&&<><dt>{msgText('builder.elbowRotationEst')}</dt><dd>{deg(row.swivel.angle)}</dd></>}
   <dt>{msgText('builder.maxBendLimit')}</dt><dd>{$t(deg(row.bendDegPer10))} / {$t(deg(row.maxBendDegPer10))}</dd>
   {Number.isFinite(row.tightestRadius)&&<><dt>{msgText('builder.minBendRadius')}</dt><dd>{$t(mm(row.tightestRadius))}</dd></>}
   {Number.isFinite(row.separation)&&<><dt>{(wire?msgText('builder.hosesAndRigidFittings'):msgText('builder.otherLines'))}</dt><dd>{$t(mm(row.separation))}</dd></>}
  </dl>:row.axisToWall!=null?<p>{msgText('builder.straightPlugShortfall')} {mm(row.straightDepth-row.axisToWall)}</p>:row.unassessed?<p>{issueText(row.reason)} </p>:<p>{issueText(row.reason)} {(!wire&&row.reason==='长度不足'?msgText('phrases.availableLengthStraightLineDistance', mm(row.lengthLimit), mm(row.distance)):(row.noVerifiedElbow?$t(''):(wire?msgText('builder.checkTheConnectorDirectionOrChangeThe'):msgText('builder.tryReversingTheRadiatorOrRotatingThe'))))}</p>}
  {row.noVerifiedElbow&&<small>{msgText('builder.elbowFitIsUnverifiedAndExcludedFrom')}</small>}
  {row.angledReferences?.length>0&&<details className="routeGuide" data-angled-reference="">
   <summary>{msgText('builder.type5AngledCableReferences')}</summary>
   <small>{msgText('builder.bothBranchesShareOneRightAngleGpu')}</small>
   {row.angledReferences.map(ref=><small key={ref.sku}>
    <a href={ref.source} target="_blank" rel="noopener noreferrer">Style {ref.style} · {ref.sku} ↗</a>
    {' · '}{mm(ref.length)}{' · '}{ (ref.exit==='latch'?msgText('builder.exitsOnLatchSide'):msgText('builder.exitsOppositeLatch')) }
   </small>)}
  </details>}
  {row.family==='pwm'&&Number.isFinite(row.trialTurn)&&<small>{msgText('builder.underSwapFansSet')}{$t(row.location||'该风扇')}{msgText('builder.cableExitTo')} {$t(row.trialTurn)}{msgText('builder.withoutChangingAirflowThenRecheckRouting')}</small>}
  <FanLeadInfo key={[row.device,row.slot,row.header,row.amps].join('/')} row={row}/>
  {row.chassisCircuit&&<div className="routeGuide" data-circuit={row.chassisCircuit}>
     {row.psuPort&&<div className="routeChain">{$t(row.psuPort)} → {$t(row.chassisCircuit)}</div>}
     {row.note&&<small>{$t(row.note)}</small>}
     {typeof row.partSource==='string'&&row.partSource.startsWith('https://')&&<a href={row.partSource} target="_blank" rel="noopener noreferrer">{msgText('builder.caseWiringSource')}</a>}
   </div>}
  <CardLeadInfo key={[row.device,row.slot,row.psuPort,row.leadSource].join('/')} row={row}/>
  <Threaded row={row}/>
  {pickOpening&&row.connectionKey&&<button type="button" className="routeJump" onClick={()=>pickOpening(row.connectionKey)}>{pickLabel}</button>}
  {row.ties?.length>0&&<details className="routeGuide routeTies" data-used="true">
   <summary>{msgText('builder.cableTie')} {row.ties.length} {msgText('builder.locations')}</summary>
   {row.ties.map(tie=><p key={tie.id}><b>{routeLabel(tie.label,tie.id)}</b>{(tie.names.length>1?msgText('phrases.sharesATieWith', tie.names.filter(n=>n!==row.name).join('、')):msgText('builder.singleBundle'))}</p>)}
  </details>}
  {row.datumGrade==='inferred'&&<small>{(row.family==='pwm'?((row.usage==='pump'?msgText('builder.pumpLeadExitIsEstimatedCheckWhich'):msgText('builder.theModeledCableExitIsApproximateCheck'))):msgText('builder.connectorDirectionIsBasedOnModelAlignment'))}</small>}
  {row.overall>0&&<small>{row.cableFit?.mode==='custom'?(en?'Supplied cable length':'随附线参考长度'):(row.joint?msgText('builder.bothEnds'):msgText('builder.referenceLength'))} {$t(mm(row.overall))}  {typeof row.leadSource==='string'&&row.leadSource.startsWith('https://')&&<a href={row.leadSource} target="_blank" rel="noopener noreferrer">{msgText('builder.lengthSource')}</a>}</small>}
  <Guidance row={row}/>
  <InstalledSources row={row}/>
 </article>
}
export default function Routing({report,config,edit,result,choose,prompt,pickOpening,pickLabel,issueText=$t,cableLocked,routeProgress}){
 const english=useLocale()==='en'
 const [issueFilter,filter]=useState(false)
 const {rows:lines,waiting,error,issues,pending,disconnected,connected}=routeStatus(report,config)
 const gaps=wiringGaps(result,config,roles)
 const partial=gaps.length>0||result.unplaced?.size>0||result.counts?.bad>0
 const filtered=issueFilter&&issues.length>0
 const water=lines.filter(h=>h.kind!=='wire'),wires=lines.filter(h=>h.kind==='wire')
 const belowGuide=new Set(wires.filter(w=>w.family==='gpu'&&w.ok&&w.cableFit?.belowGuide).map(w=>w.cableFit.shared||w)).size
 const options=result.v.chassis?1:0
 const advised=lines.filter(l=>l.advice?.used||l.ok&&l.routeEvidence?.length).length
 const preset=rows=>{const levels=new Set(rows.filter(l=>Number.isFinite(l.maxBendDegPer10)).map(l=>deg(l.maxBendDegPer10).slice(0,-1)))
  return levels.size===1?[...levels][0]:'自动'}
 return <section className="routePanel fitChecks" aria-label={msgText('builder.automaticRouting')}>
  <header><strong>{msgText('builder.automaticRouting')}</strong>{!!lines.length&&<span>{$t(connected)} / {lines.length} {msgText('builder.connected')}</span>}</header>
  {waiting&&!error&&<p role="status" className="routeProgress"><RouteProgress channel={routeProgress} config={config} details
   fallback={(report?.config===config&&report.routing?msgText('builder.checkingConnectorsBendsAndClearance'):msgText('builder.readingMountingPositions'))}/></p>}
  {!!belowGuide&&<p className="gpuCableWarning" role="status">{english?
   'GPU plugs below the recommended straight run · '+belowGuide+'. Geometric fit only. Verify with the cable manufacturer.':
   belowGuide+' 组显卡供电的直出段短于原配线建议值。仅表示几何上接通，请向线材厂商核实。'}</p>}
  {!!lines.length&&partial&&<div className="routeReview" role="status">
   <span>{english?'Only installed parts are counted. Check the build before treating it as complete.':'只统计已装入部件，整机仍有装机问题。'}</span>
   {!!gaps.length&&<button type="button" onClick={()=>choose(gaps[0])}>{english?'Check ':'检查'}{$t(title[gaps[0]])}</button>}
  </div>}
  {(config.gpu||config.gpus?.length||config.gpuCable==='custom'||wires.some(w=>w.family==='gpu'))&&
   <GpuCableMode config={config} edit={edit} locked={cableLocked} en={english}/>}
  {prompt}
  {!waiting&&report?.routingIssues?.map((issue,i)=><p key={i} role="alert">{issueText(issue)}</p>)}
  {!!issues.length&&<div className="routeReview">
    <span>{$t([disconnected&&disconnected+' 未接通',pending&&pending+' 待核实'].filter(Boolean).join(' · '))}</span>
    <button aria-pressed={filtered} onClick={()=>filter(!filtered)}>{(filtered?msgText('builder.showAll'):msgText('builder.pendingOnly'))}</button>
  </div>}
  <p>{english?'Cable lengths are estimates. Coolant hose limits still apply.':'电线按路径估算用量，不限制原配线长。水管保留长度限制。'}</p>
  <FanHubSummary wires={wires} hub={result.v.chassis?.fanHub}/>
  <LoomSummary wires={wires}/>
  {water.some(r=>r.gravity?.acceleration>0)&&<details className="routeGuide" data-used="true">
    <summary><b>{msgText('builder.hoseSag')}</b> {msgText('builder.basedOnCaseOrientation')}</summary>
    <p>{msgText('builder.hoseShapeAccountsForGravityAndBending')}{$t(water.some(r=>r.gravity?.estimated)&&'缺少实测刚度的水管按外径估算。')}</p>
  </details>}
  <p>{msgText('builder.cablesLeaveAlongTheConnectorAxisSmaller')}</p>
  {wires.some(w=>w.cores)&&<p>{msgText('builder.powerLeadsAreShownAsSeparateWires')}</p>}
  <div className="routeLimits">
   {(water.length>0||result.v.cooler?.radiator||!!result.v.gpu?.rad)&&<Limit name="水管" id="hoseBend" {...{edit,config}} standard={preset(water)}/>}
   <Limit name="线缆" id="wireBend" {...{edit,config}} standard={preset(wires)}/>
   {options>0&&<div className="routePreference">
    <label className="routeVisible"><input type="checkbox" checked={!config.freeRoute} onChange={e=>edit({freeRoute:!e.target.checked})}/>{msgText('builder.preferCaseRouting')}</label>
    {!waiting&&<p>{config.freeRoute?(english?'Automatic paths with bend and clearance checks.':'自由寻路，保留折弯和避让检查。'):advised>0?(english?advised+' paths use documented regions. Expand a lead for sources.':advised+' 根经过建议区域，展开管线可查看依据。'):(english?'No suggested regions used.':'当前未采用机箱建议。')}</p>}
    {!!Object.keys(config.routing?.windows||{}).length&&<p>{english?'Selected openings remain required in either mode.':'两种模式都会保留手动指定的穿线孔。'}</p>}
   </div>}
   <label className="routeVisible"><input type="checkbox" checked={!config.hideWires} onChange={e=>edit({hideWires:!e.target.checked})}/>{msgText('builder.showCables')}</label>
  </div>
  <div aria-live="polite">
   {error?<p role="alert">{issueText(error)} {msgText('builder.returnToThe3dViewToRetry')}</p>:waiting?null:!lines.length?<p>{msgText('builder.noMatchingEndpointsConnectorsPortsAndMounting')}</p>:lines.map((row,i)=>(!filtered||!row.ok)&&<Route key={row.name+'-'+i} row={row} {...{pickOpening,pickLabel,issueText}} index={lines.slice(0,i).filter(r=>r.kind===row.kind).length}/>)}
  </div>
  {lines.some(l=>l.family==='storage')&&<button className="routeJump" onClick={()=>choose('second')}>{msgText('builder.checkDriveConnectorsAndPower')}</button>}
  {!!result.v.gpu?.radiator&&result.fit.case&&<button className="routeJump" onClick={()=>choose('gpu')}>{msgText('builder.adjustGpuRadiatorOrientation')}</button>}
  {lines.some(l=>l.family==='pwm'&&l.slot?.startsWith('cooler/')&&Number.isFinite(l.trialTurn))&&!result.v.cooler?.radiator&&
    <button className="routeJump" onClick={()=>choose('cooler')}>{msgText('builder.viewCoolerAndFanOptions')}</button>}
  {!!result.v.cooler?.radiator&&<button className="routeJump" onClick={()=>choose('cooler')}>{msgText('builder.adjustBlockAndRadiatorOrientation')}</button>}
  <p>{msgText('builder.estimatesUsePartEnvelopesASuggestedArea')}</p>
 </section>
}
