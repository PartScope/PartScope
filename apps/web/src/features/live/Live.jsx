import LensControl from '../../shared/LensControl.jsx'
import {lensDefaults} from '@partscope/renderer/lens'
import { $t, msgText, getLocale } from '@partscope/i18n'
import '@partscope/i18n/studio'
import FinishPicker from '../FinishPicker.jsx'
import {selectFinish} from '@partscope/fit/finishes'
import React,{useState,useRef,useEffect} from 'react'
import {Ellipsis,AlertCircle,ArrowUpRight,ChevronDown,Check,ChevronLeft,ChevronRight,Box,Boxes,Layers3,RotateCcw,Plus,Minus,Play,Pause,Maximize,Minimize,Eye,RefreshCw,Radio,Wrench,X,Camera,Activity} from 'lucide-react'
import {mountStage,withDisplay} from '@partscope/renderer/studio/stage'
import {stagedExplosion} from '@partscope/renderer/studio/motion-space'
import {SpreadControl} from '../atlas/CpuLayers.jsx'
import './live.css'
import LiveParts,{usePartRequest} from './LiveParts.jsx'
import {liveEdition,origins,readPartLink,resolvePart} from './LivePartView.js'
import IssueReport from './IssueReport.jsx'
import {Lightbulb} from 'lucide-react'
import {lampProfile} from '@partscope/renderer/studio/skillLight'
import {atlas} from '@partscope/renderer/studio/rgb-atlas'
import {recall,remember} from '@partscope/renderer/studio/rgb-preset'
import {RGBPanel} from '../atlas/RGBPanel.jsx'
import {drafts} from '../../platform/data.js'
const phasesBySeat={queued:'等待制作',assigned:'核对资料',building:'制作中',proof:'影棚复核',staged:'待你复核',review:'复核中',changes:'待修改',released:'已上图鉴',paused:'已暂停'}
const get=async(path,signal)=>{
 const r=await fetch('/api/'+path,{signal,cache:'no-store'})
 if(!r.ok){
  const detail=await r.json().catch(()=>null)
  throw Error(detail?.error||'暂时无法读取预览数据，请稍后重试。')
 }
 return r.json()
}
const messageFor=(error,fallback)=>!error||/failed to fetch|networkerror|load failed|unexpected token|httperror/i.test(error)?fallback:error
const format=at=>at?new Date(at).toLocaleTimeString(getLocale(),{hour12:false}):''
// Pre-assembly is a distinct disposable preview. It cannot be selected
// as a committed model, catalog product or proof of inspection.
function viewable(s){
 if(!s?.prefab||s.model||s.saved||!s.gate?.blocked)return s
 const {model,steps,job,seq,label,at}=s.prefab
 return {...s,model,steps,job,seq,label,at,display:null,draft:true,source:'prefab',phase:'prefab'}
}
const options=[['angle','透视'],['front','正面'],['back','背面'],['inside','裸板'],['explode','爆炸视图'],['clay','白模']]
function Icon({icon:G,name,click,...props}){return <button title={$t(name)} aria-label={$t(name)} onClick={click} {...props}><G/></button>}
function streamUrl(selected){return 'live/'+encodeURIComponent(selected)}
function frameUrl(s,current){
 const id=s.id,model=current?s.model:s.saved
 const path=current&&s.source==='prefab'?'prefab/'+id+'/frame':current&&s.source==='live'?'live/'+id+'/frame':'projects/'+id+'/model'
 return '/api/'+path+'?hash='+model.hash
}
const titles={identity:'产品型号',sources:'证据库',board:'点位图',facts:'规格核对',align:'正反面配准'}
function Checkpoint({stream}){
 const g=stream.gate
 const link=k=>'#workshop/'+stream.id+'/'+k
 const heading=g.blocked?'装配前核对':'等待首个装配版本'
 const error=Math.max(0,...g.align.map(v=>v.maxCheck||0))
 const notice={board:g.pointMode==='absent'?'有缺项':'',
  align:g.alignmentWarning?(g.alignmentWarning.code==='missing'?'单面配准':'局部配准'):''}
 const values={
  sources:g.photos+' 份资料 · '+g.images+' 张图',
  board:g.pointMode==='absent'?'未取得同版点位图':g.pointMode==='bound'?'已匹配版次':'待核查',
  facts:g.accepted+' 条已核对'+(g.pending?' · '+g.pending+' 条候选':''),
  align:g.align.length?(g.align.length+' 组 · 最大检查偏差 '+error.toFixed(3)+' mm'):'待定位',
  identity:stream.name
 }
 return <section className="inspection" aria-label={msgText('workshop.preAssemblyCheck2')}>
  {g.cover?<a className="proofImage" href={link('sources')+'/'+g.cover.id}>
   <img src={g.cover.url} alt={$t(g.cover.label)}/><span><Camera/>{$t(g.cover.label)} {msgText('workshop.referenceImage')}</span>
  </a>:<div className="await-source"><Boxes/><strong>{msgText('workshop.organizingReferences')}</strong></div>}
  <div className="inspectionList">
   <div><h2>{$t(heading)}</h2><small>r{$t(stream.rev)}</small></div>
   {g.steps.map(v=><a key={v.id} href={link(v.id)} data-check={v.count||notice[v.id]?'todo':'pass'}>
    <i>{v.count||notice[v.id]?'':<Check size={12}/>}</i>
    <span><b>{$t(titles[v.id])}</b><small>{$t(values[v.id])}</small></span>
    <em>{(v.count?msgText('phrases.tasks', v.count):$t(notice[v.id]||'已核对'))}</em><ChevronRight size={15}/>
   </a>)}
   <p>{$t(g.issues[0]?.message||g.alignmentWarning?.message||'检查通过。收到第一版产品模型后将在这里显示。')}</p>
  </div>
 </section>
}
function Line({items,stream}){
 const track=useRef(null)
 const [edge,setEdge]=useState(1)
 const focus=stream?.id
 const seats=!!items[0]?.slot
 useEffect(()=>{
  const el=track.current
  if(!el)return
  const measure=()=>setEdge((el.scrollLeft<1?1:0)+(el.scrollLeft+el.clientWidth>=el.scrollWidth-1?2:0))
  function frame(){
   const cur=el.querySelector('[aria-current]')
   if(cur && el.clientWidth)el.scrollLeft=cur.offsetLeft-(el.clientWidth-cur.offsetWidth)/2
   measure()
  }
  const observer=new ResizeObserver(frame)
  observer.observe(el)
  el.addEventListener('scroll',measure,{passive:true})
  frame()
  return()=>{observer.disconnect();el.removeEventListener('scroll',measure)}
 },[focus,items.length,seats])
 if(!items.length)return null
 const move=sign=>track.current?.scrollBy({left:sign*Math.max(155,track.current.clientWidth-152),behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'})
 const links=items.map(q=><a key={q.id} title={$t(q.title)} href={'#live/'+q.id} aria-current={focus===q.id?'page':undefined}>
   <span><i data-state={q.phase}/>{q.slot&&<b>{$t(String(q.slot).padStart(2,'0'))} </b>}{$t(q.label)}</span>
   <small>{$t(q.summary||(q.blocked?q.photos+' 份资料 · '+q.facts+' 条已核对':q.phase==='committed'?'已检入':q.parts?'草稿 · '+q.parts+' 个分组':'等待首帧'))}</small>
  </a>)
 return <nav aria-label={msgText('workshop.batchTasks')} className="production-line" data-seats={seats?items.length:undefined}>
  {(seats?$t(<><button aria-label={msgText('workshop.previousWorkspaces')} disabled={!!(edge&1)} onClick={()=>move(-1)}><ChevronLeft size={16}/></button>
  <div className="stationStrip" ref={track} onKeyDown={e=>{
   const jump={ArrowRight:e.target.nextElementSibling,ArrowLeft:e.target.previousElementSibling,Home:track.current.firstElementChild,End:track.current.lastElementChild}[e.key]
   if(jump?.focus){e.preventDefault();jump.focus()}
  }}>{$t(links)}</div>
  <button aria-label={msgText('workshop.nextWorkspaces')} disabled={!!(edge&2)} onClick={()=>move(1)}><ChevronRight size={16}/></button></>):$t(links))}
 </nav>
}
// Keep the entire drawing surface available to camera drags. Only the
// framing margins change when docked controls need clearance.
function frameInset(host,target,spread){
 const parent=host.parentElement,portrait=matchMedia('(max-width:760px) and (min-height:481px), (max-width:519px)').matches
 const rect=host.getBoundingClientRect()
 const bounds=selector=>parent.querySelector(selector)?.getBoundingClientRect()
 const dock=bounds('.lp-controls')
 const top=Math.max(bounds('.live-head')?.bottom||0,bounds('.production-line')?.bottom||0,
  bounds('.lp-origin')?.bottom||0,portrait?dock?.bottom||0:0)
 const zoom=bounds('.live-zoom'), ribbon=bounds('.live-ribbon')
 const occupied=Math.max(0,rect.bottom-(ribbon?.top??rect.bottom))
 const across=portrait&&zoom&&zoom.width>zoom.height
 const closeEdge=portrait?Math.max(0,rect.bottom-(bounds('.liveFinish')?.top??rect.bottom)):0
 const lower=target?Math.max(occupied,rect.bottom-(bounds('.lp-picked')?.top??rect.bottom),occupied+(portrait?112:72)):
    spread?Math.max(occupied+64+(bounds('.liveFinish')?.height||0),portrait?160:168):
    across?Math.max(occupied,rect.bottom-(zoom?.top??rect.bottom)):occupied
 const left=portrait?4:(dock?.right||rect.left)-rect.left+8
 const right=across?4:Math.max(0,rect.right-(zoom?.left??rect.right))+8
 return [left,Math.max(0,top-rect.top)+8,right,Math.max(lower,closeEdge)+8]
}
function Canvas({activeFrame,current,active,lens,request,sequence}){
 const interact=useRef()
 const host=useRef(),stage=useRef(),mounted=useRef(),previous=useRef(),wanted=useRef(),[status,set]=useState({}),[displayed,show]=useState(),[problem,warn]=useState(''),[retry,again]=useState(0)
 const source=withDisplay(current?activeFrame?.model:activeFrame?.saved,activeFrame?.display)
 const model=current?liveEdition(source,sequence):source
 const displayedCurrent=!!model&&displayed===activeFrame.id+'|'+(model.edition||model.hash)
 const channel=lampProfile(model,atlas)
 const [focal,changeFocal]=useState(lensDefaults.studio)
 const [lamp,editLamp]=useState(),[panel,switchPanel]=useState(false),[identify,indicate]=useState(null)
 const value=React.useMemo(()=>channel?(lamp?.id===channel?lamp:recall(channel)):null,[channel,lamp])
 useEffect(()=>{switchPanel(false);indicate(null)},[channel,active])
 useEffect(()=>{
  if(active&&displayed&&value)stage.current?.act('lighting',{lighting:value,identify,rgb:value.power})
 },[active,displayed,value,identify])
 const act=(...v)=>stage.current?.act(...v)
 const [color,setColor]=useState(null)
 const spec=model?.skill?.finishes
 const finish=selectFinish(spec,color?.owner===activeFrame?.id?color?.id:null)
 useEffect(()=>{
  if(active&&displayedCurrent&&finish)stage.current?.act('finish',finish.materials)
 },[active,displayed,displayedCurrent,finish?.id])
 const picked=model?.components.find(p=>p.id===status.target)
 React.useImperativeHandle(lens,()=>({part:picked?.id,async shoot(){
  const selected=stage.current
  if(!selected||!model||previous.current!==activeFrame.id+'|'+(model.edition||model.hash))throw Error('请等待新帧加载完成')
  const {eye,aim,up,view}=selected.pose()
  const blob=await selected.capture()
  if(selected!==stage.current||previous.current!==displayed)throw Error('预览画面已更换')
  return {part:picked,pose:{eye,aim,up,view},blob}
 }}),[model,displayed,picked,activeFrame?.id])
 useEffect(()=>{
  if(!model||!active){
   const last=stage.current
   stage.current=null;previous.current=null;wanted.current=null
   last?.close();show(null);set({})
   return
  }
  const url=model.print?.url||frameUrl(activeFrame,current)
  const tag=activeFrame.id+'|'+(model.edition||model.hash)
  wanted.current=tag
  warn('')
  if(previous.current===tag&&stage.current){stage.current.cancelPending();return}
  if(!stage.current||mounted.current!==activeFrame.id){
   stage.current?.close();previous.current=null;show(null);set({})
   mounted.current=activeFrame.id
   try{
    const v=mountStage(host.current,url,model,o=>{
     if(v!==stage.current)return
     set(o)
     if(o.loaded&&o.modelHash){previous.current=activeFrame.id+'|'+(o.edition||o.modelHash);show(previous.current)}
     if(o.error&&(wanted.current===tag||o.loaded))warn(o.error)
    },{frameInset,pick:({id})=>interact.current?.select(id)})
    stage.current=v
   }catch(e){warn(e.message)}
  }else{
   const before=stage.current
   before.replace(url,model).catch(e=>{if(before===stage.current&&wanted.current===tag)warn(e.message)})
  }
 },[active,activeFrame?.id,model?.hash,model?.edition,retry])
 useEffect(()=>()=>{stage.current?.close();stage.current=null},[])
 useEffect(()=>{if(active&&displayedCurrent)stage.current?.act('focal',focal)},[active,displayedCurrent,displayed,focal,retry])
 const refresh=()=>{stage.current?.close();stage.current=null;previous.current=null;again(v=>v+1)}
 return <>
  <div className="live-camera" ref={host} data-ready={displayedCurrent&&status.progress==='ready'} data-model={displayedCurrent?activeFrame.id+'|'+(source.edition||source.hash):''} data-print={source?.print?.model} data-finish={source?.edition} hidden={!model}/>
  {!model&&activeFrame?.gate?<Checkpoint stream={activeFrame}/>:!model?<div className="live-wait" role="status"><Boxes/><h2>{msgText('workshop.waitingForTheFirstFrame')}</h2><p>{msgText('workshop.thePreviewUpdatesWhenThisWorkspaceSends')}</p><a href={'#workshop/'+activeFrame.id+'/model'}>{msgText('shell.viewWorkOrder')}<ArrowUpRight/></a></div>:
   problem?<div className="live-wait live-load-error" role="alert"><AlertCircle/><h2>{msgText('workshop.modelUnavailable')}</h2><p>{$t(messageFor(problem,'请检查本机服务是否可用，然后重新加载模型。'))}</p><button onClick={refresh}><RefreshCw/>{msgText('atlas.reload')}</button></div>:
   !displayed&&<div className="live-wait" role="status"><div className="live-spin"/>{msgText('workshop.assembling3dModel')}</div>}
  {model&&<>
   {finish&&!picked&&!panel&&<FinishPicker place="liveFinish" spec={spec} value={finish.id} change={id=>setColor({owner:activeFrame.id,id})}/>}
   <LiveParts {...{host,model,stage,interact,status,request,sequence}} options={model.skill?.category==='chassis'?options.map(o=>o[0]==='inside'?['inside','裸架']:o):options} stream={activeFrame}
     ready={active&&status.loaded&&displayed===activeFrame.id+'|'+(model.edition||model.hash)&&!problem}/>
   {displayedCurrent&&!picked&&!problem&&status.view==='explode'&&stagedExplosion(model)&&
    <SpreadControl amount={Math.round(status.amount*100)} setAmount={n=>act('explode',n/100)}/>}
   <div className="live-zoom" role="group" aria-label={msgText('builder.viewTools')}>{value&&<><Icon icon={Lightbulb} name="RGB 灯光" click={()=>switchPanel(!panel)}/><i/></>}<LensControl value={focal} initial={lensDefaults.studio} onChange={changeFocal}/><Icon icon={Plus} name="放大" click={()=>act('zoom',.82)}/><Icon icon={Minus} name="缩小" click={()=>act('zoom',1.22)}/><i/><Icon icon={RotateCcw} name="重置视角" click={()=>interact.current?.reset()}/></div>
   {value&&panel&&<RGBPanel key={channel} value={value} inspect={indicate} close={()=>switchPanel(false)} clay={status.view==='clay'} onShow={()=>act('view','angle')} onChange={v=>{remember(v);editLamp(v)}}/>}
   {displayed&&displayed!==activeFrame.id+'|'+(model.edition||model.hash)&&!problem&&<span className="live-switching" role="status">{msgText('workshop.loadingNextPreview')}</span>}
  </>}
 </>
}
const stateNames={running:'进行中',checked:'已检入',waiting:'等待复核',preview:'预览完成',failed:'未通过',stopped:'已中断'}
function Worklog({run,stream}){
 const ref=useRef(),latest=useRef()
 const [open,toggle]=useState(false)
 useEffect(()=>{
  if(open)latest.current?.scrollIntoView({block:'nearest'})
 },[open,run?.events?.length])
 if(!run||run.id!==stream?.id)return null
 const stats=[[run.total,'点位'],[run.versions,'库内版本'],[run.contacts,'触点'],[run.printed,'重绘图层'],[run.coated,'封装材质'],[run.leds,'灯珠']].filter(([val])=>Number.isFinite(val)&&val>0)
 const label=stateNames[run.state]||run.state
 return <>
  <button className="live-report-trigger" title={msgText('phrases.assemblyRecord', label)} aria-label={msgText('workshop.assemblyRecord2')} aria-haspopup="dialog" onClick={()=>{ref.current.showModal();toggle(true)}}><Activity/>{msgText('workshop.assemblyRecord2')}</button>
  <dialog className="live-report" ref={ref} aria-labelledby="run-name" onClose={()=>toggle(false)}
   onClick={e=>{if(e.target===ref.current)ref.current.close()}}>
   <article>
    <header><div><small>{msgText('workshop.assemblyRecord')}　{new Date(run.started).toLocaleDateString(getLocale())}</small><h2 id="run-name">{$t(stream.name)}</h2></div>
     <Icon icon={X} name="关闭装配记录" click={()=>ref.current.close()}/></header>
    <div className="live-run-status" data-state={run.state} role="status">
     <span><i/>{$t(label)}</span><b>{$t(run.note)}</b>
     {run.rev>0&&<small>r{$t(run.rev)}</small>}
    </div>
    {run.rev>0&&run.rev!==stream.rev&&run.state!=='running'&&<p>{msgText('workshop.thisRecordIsForR')}{$t(run.rev)}{msgText('workshop.currentProjectR')}{$t(stream.rev)}。</p>}
    {stats.length>0&&<dl>{stats.map(([n,title])=><div key={title}><dt>{$t(title)}</dt><dd>{n.toLocaleString(getLocale())}</dd></div>)}</dl>}
    <ol aria-label={msgText('workshop.taskSteps')} tabIndex="0">{run.events.map((q,i)=><li key={i} data-stage={q.stage} ref={i===run.events.length-1?latest:undefined}>
     <time>{$t(format(q.at))}</time><i/><span>{$t(q.note)}</span>
    </li>)}</ol>
    <footer><a href={'#workshop/'+run.id+'/model'}><Wrench/>{msgText('workshop.reviewInStudio')}<ArrowUpRight/></a></footer>
   </article>
  </dialog>
 </>
}
function FrameTrack({steps,pos,choose}){
 const track=useRef()
 useEffect(()=>{
  const bar=track.current
  const center=()=>{
   const target=bar.children[pos]
   if(target&&bar.clientWidth)bar.scrollLeft=target.offsetLeft-(bar.clientWidth-target.offsetWidth)/2
  }
  const observer=new ResizeObserver(center)
  observer.observe(bar);center()
  return ()=>observer.disconnect()
 },[pos,steps.length])
 const move=e=>{
  const row=track.current
  const target={ArrowRight:e.target.nextElementSibling,ArrowLeft:e.target.previousElementSibling,Home:row.firstElementChild,End:row.lastElementChild}[e.key]
  if(target){e.preventDefault();target.focus()}
 }
 return <div className="live-frames" role="group" aria-label={msgText('workshop.preview')} ref={track} onKeyDown={move}>
  {steps.map((s,i)=><button key={s.seq} title={$t(s.seq+' · '+s.label)} aria-label={$t(s.seq+' '+s.label)} aria-pressed={i===pos} data-past={i<pos} tabIndex={i===Math.max(0,pos)?0:-1} onClick={()=>choose(s)}><i/></button>)}
 </div>
}
const Trial=React.lazy(()=>import('./Trial.jsx'))
export default function Live({id,active,projectRef,trial}){
 const [run,tracking]=useState(null),[line,receive]=useState([]),[crew,crewStatus]=useState(null)
 const [catalog,assign]=useState([]),[stream,setStream]=useState(null),[newest,change]=useState(null),[choice,select]=useState(null),[paused,pause]=useState(false),[cut,split]=useState(false),[wide,full]=useState(false)
 const [online,connected]=useState('loading'),[problem,fail]=useState(''),[attempt,refresh]=useState(0)
 const lens=useRef(),follow=useRef(true),latest=useRef(),showing=useRef(),probe=useRef()
 const project=id||'current'
 const [tools,openTools]=useState(false),[idle,setIdle]=useState(false),[stations,toggleStations]=useState(false)
 const actions=useRef(),toolButton=useRef()
 useEffect(()=>{openTools(false)},[project,active,trial])
 useEffect(()=>{
  if(!tools)return
  const close=e=>{
   if(!actions.current?.contains(e.target)&&!actions.current?.querySelector('dialog[open]'))openTools(false)
  }
  document.addEventListener('pointerdown',close)
  document.addEventListener('focusin',close)
  return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('focusin',close)}
 },[tools])
 const request=usePartRequest(active),played=useRef()
 const skill=crew?.skillOnly&&crew.team
 const jobs=skill?skill.slots.map(s=>({...s,key:s.job,skill:true,reserved:s.slot,last:s.note})):crew?.orders||[]
 const activeJob=jobs.find(j=>j.id===stream?.id)
 const phaseFor=j=>j.state==='sample'?(j.donor?.total>6?'合装版待你复核':'样板待复核'):j.donor&&j.state==='blocked'?'合装需处理':j.prefab?.ready&&j.state==='blocked'?'整机待补证':j.running.map(k=>crew.phases[k]?.label||k).join('、')||({queued:'已排队',review:'待你复核',paused:'已暂停',blocked:'有阻塞',signed:'已签核',running:'等待下一工序',cancelled:'已取消'}[j.state]||'')
 const assigned=jobs.filter(j=>j.id&&(j.reserved||j.seat?.slot)&&!j.draining).sort((a,b)=>(a.reserved||a.seat.slot)-(b.reserved||b.seat.slot))
 const displayed=skill?assigned.map(j=>({
  id:j.id,slot:j.slot,label:j.name,title:j.name+' · '+j.note,phase:j.state,
  summary:(phasesBySeat[j.state]||j.state)+(j.parts&&j.frame?' · 帧 '+j.frame:j.frame?' · 旧版':' · 暂无帧')
 })):assigned.length?assigned.map(j=>({
  id:j.id,phase:j.state,slot:j.reserved||j.seat.slot,label:j.name,title:j.name+' · '+j.last,summary:phaseFor(j)
 })):line.map(v=>{
  const j=jobs.find(j=>j.id===v.id)
  return j?{...v,title:j.last,summary:phaseFor(j),phase:j.state}:v
 })
 const latestJob=jobs.find(j=>j.id&&!line.some(v=>v.id===j.id)&&j.state!=='cancelled')
 if(!assigned.length&&latestJob){if(displayed.length>4)displayed.pop()
  displayed.unshift({id:latestJob.id,phase:latestJob.state,title:latestJob.last,label:latestJob.name,summary:phaseFor(latestJob)})}
 const steps=stream?.steps||[]
 const pos=steps.findIndex(s=>s.seq===(choice||stream?.seq))
 const message=choice?steps[pos]?.label:stream?.label
 const current=!cut||!stream?.saved
 const frame=current?stream?.model:stream?.saved
 const apply=q=>{setStream(q);showing.current=q;if(projectRef)projectRef.current=q.id;fail('')}
 const resume=()=>{
  follow.current=true;pause(false);select(null);split(false);probe.current?.abort()
  if(latest.current)apply(latest.current)
 }
 useEffect(()=>{
  if(!active)return
  connected('loading');tracking(null);setIdle(false);fail('')
  const ctl=new AbortController()
  if(project!==showing.current?.request){
   follow.current=true;pause(false);select(null);split(false)
   setStream(null);change(null);latest.current=null;showing.current=null
  }
  const loadProjects=()=>get('projects',ctl.signal).then(assign).catch(()=>{})
  loadProjects()
  const commands=new EventSource('/api/crew/events')
  let busy=false,dirty=false
  commands.onmessage=async()=>{
   if(busy){dirty=true;return}
   busy=true
   try{const bundle=await get('crew?desk=1',ctl.signal);if(!ctl.signal.aborted)crewStatus(bundle)}catch{}finally{
    busy=false
    if(dirty&&!ctl.signal.aborted){dirty=false;commands.onmessage()}
   }
  }
  commands.onmessage()
  const source=new EventSource('/api/'+streamUrl(project)+'/events')
  let serial=0,pending
  source.addEventListener('queue',e=>{if(!ctl.signal.aborted)receive(JSON.parse(e.data))})
  source.addEventListener('pipeline',e=>{if(!ctl.signal.aborted)tracking(JSON.parse(e.data))})
  source.onopen=()=>connected('ok')
  source.onerror=()=>connected('reconnect')
  source.onmessage=async event=>{
   const signature=JSON.parse(event.data)
   if(signature.phase==='idle'&&!signature.id){setIdle(true);return}
   setIdle(false)
   const n=++serial
   pending?.abort();pending=new AbortController()
   try{
    const q=viewable(await get(streamUrl(project),pending.signal))
    if(n!==serial||ctl.signal.aborted)return
    q.request=project
    if(latest.current&&(q.id!==latest.current.id||signature.rev!==latest.current.rev))loadProjects()
    latest.current=q;change(q)
    if(!follow.current)return
    // On an initial deep link resolve the requested snapshot before the
    // canvas downloads anything. A live mesh can be tens of megabytes.
    const route=!showing.current&&readPartLink(location.hash)
    const source=resolvePart(q,route),wanted=source?.step
    if(source?.saved){freeze();split(true);apply(q);return}
    if(wanted&&(wanted.seq!==q.seq||wanted.hash!==q.model?.hash)){
     let result
     try{result=viewable(await get(streamUrl(q.id)+'?step='+wanted.seq,pending.signal))}
     catch(e){if(e.name==='AbortError')throw e}
     if(n!==serial||ctl.signal.aborted||!follow.current)return
     if(result?.job===q.job&&result?.model?.hash===wanted.hash){
      freeze();select(wanted.seq);apply({...result,request:project});return
     }
    }
    // Keep following the focused part across successive isolated frames.
    // The latest button still returns to the full stream immediately.
    const part=lens.current?.part
    if(part&&showing.current?.id===q.id&&q.draft&&!q.model?.components.some(p=>p.id===part)&&
       showing.current?.model?.components?.some(p=>p.id===part)&&q.steps?.some(t=>t.hash===showing.current.model.hash))return
    apply(q)
   }catch(e){if(n===serial&&!ctl.signal.aborted&&e.name!=='AbortError')fail(e.message)}
  }
  const esc=e=>{
   if(e.key!=='Escape'||e.defaultPrevented||document.querySelector('dialog[open]'))return
   if(actions.current?.dataset.open==='true'){openTools(false);toolButton.current?.focus();return}
   full(false)
  }
  window.addEventListener('keydown',esc)
  return ()=>{commands.close();source.close();pending?.abort();ctl.abort();probe.current?.abort();window.removeEventListener('keydown',esc)}
 },[project,active,attempt])
 const freeze=()=>{pause(true);follow.current=false}
 const step=async s=>{
  if(!s)return
  freeze()
  probe.current?.abort()
  const ctrl=new AbortController();probe.current=ctrl
  try{
   const q=viewable(await get(streamUrl(stream.id)+'?step='+s.seq,ctrl.signal))
   if(q.job!==stream.job||q.model?.hash!==s.hash)throw Error('已开始下一轮建模，回到最新画面继续。')
   if(ctrl.signal.aborted||probe.current!==ctrl)return
   select(s.seq);split(false);apply({...q,request:project})
  }catch(e){if(!ctrl.signal.aborted)fail(e.message)}
 }
 useEffect(()=>{
  if(!active||!request||!stream||stream.request!==project||played.current===request||
    request.id!==stream.id&&request.id!=='current')return
  played.current=request
  const selection=resolvePart(stream,request)
  if(selection?.stale){fail('链接中的预览帧已更新，请查看最新画面');return}
  if(selection?.saved){freeze();split(true);return}
  const target=selection?.step
  if(!target){if(cut&&stream.model?.components?.some(x=>x.id===request.part))split(false);return}
  if((choice||stream.seq)===target.seq&&frame?.hash===target.hash){freeze();select(target.seq)}
  else step(target)
 },[active,request,stream,project])
 const building=!skill&&run?.id===stream?.id&&run?.state==='running'
 const working=skill?activeJob?.active:newest?.phase==='writing'||building
 const late=newest&&stream&&(newest.job!==stream.job||newest.seq!==stream.seq||newest.model?.hash!==stream.model?.hash||newest.display?.edition!==stream.display?.edition)
 const scope=!skill&&current&&stream?.coverage
 const status=late&&!paused?'跟随所选分件':stream?.pose==='mounted'&&stream?.draft?'竖插预览':scope?('部件组 '+scope.done+' / '+scope.total+(scope.next?' · 待补 '+scope.next:' · 待质检')):'制作草稿 · 未检入'
 const phase=!stream&&problem?'预览加载失败':!stream&&idle?'暂无预览':online==='reconnect'?'重新连接中':online==='loading'?'连接中':stream?.historical?'历史帧 r'+stream.historical+' · 待复核':paused?'已暂停跟随':stream?.source==='prefab'?(stream.label?.startsWith('金色合装')?'金色合装 · 推定版':stream.label?.startsWith('银色样板')?'银色裸板参照':'可见分件预制'):building?run.note:working?'建模中':stream?.phase==='review'?'装配前核对':stream?.phase==='queued'?'待装配':stream?.phase==='interrupted'?'构建中止':!current?'检入版对比':stream?.draft?status:stream?.saved?'工坊检入版':'等待更新'
 if(trial&&active&&stream&&stream.request===project)return <React.Suspense fallback={<div className="paneBusy">{msgText('workshop.assemblingInteractiveView')}</div>}>
  <Trial key={stream.id+'-'+(choice||stream.seq)} stream={stream} seq={choice||stream.seq} published={activeJob?.state==='released'}/>
 </React.Suspense>
 return <section className={'live-view'+(wide?' live-wide':'')} data-stations={stations} data-phase={newest?.phase} data-job={stream?.job} data-seq={choice||stream?.seq} aria-label={msgText('workshop.modelingRealTimePreview')}>
  <div className="live-head">
   <div className="live-which">
    <span role="status" className={'live-state '+(working?'working ':'')+(paused||online==='reconnect'?'paused':'')}><i/>{$t(activeJob?.skill?
     [String(activeJob.slot).padStart(2,'0')+' 号工位',phasesBySeat[activeJob.state],online!=='ok'?(online==='loading'?'连接中':'重新连接中'):!current?'检入版对比':paused?'已暂停跟随':frame&&!frame.skill?'历史版本':!frame?'等待首帧':null].filter(Boolean).join(' · '):
     <>{$t(phase)}{$t(!paused&&activeJob&&'　·　'+(activeJob.state==='signed'?'已签核':activeJob.state==='review'?'待你复核':activeJob.state==='sample'?phaseFor(activeJob):phaseFor(activeJob)+' · 未验收'))}</>)}</span>
    <label title={$t(stream?.name||'选择跟随的项目')}><span>{$t(stream?.name||'实时建模')}</span><ChevronDown/>
     <select aria-label={msgText('workshop.followModelingProject')} value={project} onChange={e=>{location.hash='#live/'+e.target.value}}>
      <option value="current">{msgText('workshop.followTheProjectCurrentlyBeingModeled')}</option>
      {catalog.map(p=><option key={p.id} value={p.id}>{$t(p.name)}</option>)}
     </select>
    </label>
   </div>
   <div className="live-actions" ref={actions} data-open={tools}>
    <div className="live-primary" hidden={!stream}>
    {activeJob?.state==='released'&&<a className="live-candidate live-published" href={'#'+stream.id} title={msgText('workshop.openThisProductInTheOfficialAtlas')}>{msgText('workshop.officialAtlas')}<ArrowUpRight size={14}/></a>}
    {current&&frame?.skill&&<a className="live-candidate" href={'#live/'+stream.id+'/trial'} title={msgText('workshop.useTheOfficialAtlasInteractionMethodTo')}>{msgText('workshop.interactiveTrialAssembly')}</a>}
    {frame&&stream&&!stream.historical&&!stream.gate?.blocked&&drafts.some(p=>p.id===stream.id)&&<a href={'#'+stream.id} className="live-candidate" title={msgText('workshop.viewUnverifiedInteractivePrototypeAssembly')}>{msgText('workshop.assemblyCloseUp')}</a>}
    <button aria-label={(paused?((late?msgText('workshop.followNewVersion'):msgText('workshop.restoreFollow'))):msgText('workshop.pauseFollow'))} className="live-suspend" disabled={!stream} aria-pressed={paused} onClick={paused?resume:freeze}>{paused?<><Play/> {(late?msgText('workshop.followNewVersion'):msgText('workshop.restoreFollow'))}</>:<><Pause/>{msgText('workshop.pauseFollow')}</>}</button>
    {stream?.saved&&stream?.model?.hash!==stream.saved.hash&&<button aria-label={(cut?msgText('workshop.goBackToDraft'):msgText('workshop.reviewIncomingVersion'))} className="live-compare" onClick={()=>split(!cut)} aria-pressed={cut}><Eye/>{(cut?msgText('workshop.goBackToDraft'):msgText('workshop.reviewIncomingVersion'))}</button>}
    {activeJob&&!['cancelled','signed'].includes(activeJob.state)&&<IssueReport key={activeJob.key} job={activeJob} stream={stream} phases={crew.phases} lens={lens} frame={frame} current={current} choice={choice} follow={follow} freeze={freeze} resume={resume} active={active}/>}
    </div>
    <button className="live-more" ref={toolButton} aria-label={msgText('workshop.morePreviewActions')} aria-expanded={tools} aria-controls="live-tools" title={msgText('workshop.morePreviewActions')} onClick={()=>openTools(!tools)}><Ellipsis/></button>
    <div className="live-tools" id="live-tools">
    {!wide&&displayed.length>0&&<button className="live-stations" aria-pressed={stations} onClick={()=>{toggleStations(!stations);openTools(false);toolButton.current?.focus()}}>{(stations?msgText('workshop.collapseWorkspaceColumn'):msgText('workshop.showWorkspaceColumn'))}</button>}
    <a className="live-candidate crew-jump" href={activeJob?'#workshop/crew/'+activeJob.key:'#workshop/crew'} title={(activeJob?.donor?.fit?.regions?msgText('phrases.reviewPositionsAndIndependentChecksInThe', activeJob.donor.fit.regions):(activeJob?.workflow===4?msgText('phrases.openTaskStepsDone', activeJob.count, activeJob.total):msgText('workshop.viewAutomaticModelingQueue')))}>{(activeJob?.workflow===4?msgText('phrases.task', activeJob.count, activeJob.total):(activeJob?.donor?.fit?.regions?msgText('phrases.assemblyRecordLocations', activeJob.donor.fit.regions):msgText('shell.queue')))}</a>
    {stream?.source==='prefab'&&<Limits stream={stream}/>}
    {scope&&<Progress scope={scope} standard={current&&stream?.standard} four={stream?.workflow===4}/>}
    {!skill&&<Worklog key={stream?.id} run={run} stream={stream}/>}
    {frame?.skill?.scopeNote&&<ScopeNote key={stream?.id} body={frame.skill.scopeNote} job={activeJob}/>}
    </div>
    <Icon className="live-full" icon={wide?Minimize:Maximize} name={wide?'退出全屏':'全屏预览'} click={()=>{openTools(false);full(!wide)}}/>
   </div>
  </div>
  {!wide&&<Line items={displayed} stream={stream}/>}
  {stream?
   <Canvas lens={lens} activeFrame={stream} current={current} active={active} request={request} sequence={choice||stream?.seq}/>:
   problem||online==='reconnect'?<div className="live-wait" role="alert"><AlertCircle/><h2>{msgText('workshop.unableToConnectToRealTimePreview')}</h2>
    <p>{$t(messageFor(problem,'请检查本机服务。连接恢复后，预览会自动更新。'))}</p>
    <button onClick={()=>refresh(i=>i+1)}><RefreshCw/>{msgText('shell.retry')}</button></div>:
   idle?<div className="live-wait" role="status"><Boxes/><h2>{msgText('workshop.noActivePreviewsCurrently')}</h2><p>{msgText('workshop.youCanSwitchToAnotherWorkspaceOr')}</p>
    <a href="#workshop/crew">{msgText('workshop.viewModelingQueue')}<ArrowUpRight/></a></div>:
   <div className="live-wait" role="status"><div className="live-spin"/>{msgText('workshop.connectingToRealTimePreview')}</div>}
  {stream&&problem&&<div className="live-problem" role="alert">{$t(messageFor(problem,'这帧暂时无法读取，已保留上一次画面。'))}<button onClick={()=>{resume();refresh(i=>i+1)}}>{msgText('workshop.viewLatest')}</button></div>}
  {stream&&(!stream.gate||frame)&&<div className="live-ribbon">
   <div className="live-step"><span>{(!current?msgText('phrases.checkedInR', stream.rev):(steps.length?msgText('phrases.preview', String(choice||stream.seq).padStart(2,'0')):$t('r'+stream.rev)))}</span>
    <strong title={(current?$t(message):msgText('workshop.studioCheckInVersion2'))}>{(current?$t(message):msgText('workshop.studioCheckInVersion2'))}</strong>
    <small>{(frame?msgText('phrases.groupsTriangles', frame.components.length, (frame.triangles||0).toLocaleString(getLocale())):msgText('workshop.noGeometryAvailable'))}</small>
    <time>{$t(format(choice?steps[pos]?.at:stream.at))}</time>
    <a href={activeJob?.skill?'#workshop/crew/'+activeJob.key:'#workshop/'+stream.id+(stream.source==='prefab'?'/align':'/model')}><Wrench/>{(activeJob?.skill?msgText('workshop.workspaceChat'):(stream.source==='prefab'?msgText('workshop.viewAlignment'):msgText('workshop.enterStudio')))}<ArrowUpRight/></a>
   </div>
   {steps.length>1&&<div className="live-track">
    <Icon icon={ChevronLeft} name="上一帧" click={()=>step(steps[pos-1])} disabled={pos<=0}/>
    <FrameTrack steps={steps} pos={pos} choose={step}/>
    <Icon icon={ChevronRight} name="下一帧" click={()=>step(steps[pos+1])} disabled={pos>=steps.length-1}/>
    <button aria-label={msgText('workshop.latest')} className="live-latest" aria-pressed={!paused} onClick={resume}><Radio/>{msgText('workshop.latest')}</button>
   </div>}
  </div>}
 </section>
}
function ScopeNote({body,job}){
 const modal=useRef()
 return <>
  <button className="live-limits" onClick={()=>modal.current.showModal()}><Layers3/>{msgText('workshop.recoveryScope')}</button>
  <dialog ref={modal} className="live-report live-limits-report" aria-label={msgText('workshop.recoveryScope')} onClick={e=>{if(e.target===modal.current)modal.current.close()}}>
   <article><header><div><small>{$t(job?.name)}</small><h2>{msgText('workshop.recoveryScope')}</h2></div><Icon icon={X} name="关闭复原范围" click={()=>modal.current.close()}/></header>
   <div className="live-limits-copy"><p>{$t(body)}</p>{job&&<a href={'#workshop/crew/'+job.key}>{msgText('workshop.viewWorkspaceRecord')} <ArrowUpRight/></a>}</div></article>
  </dialog>
 </>
}
function Limits({stream}){
 const modal=useRef(),source=origins(stream,stream.model)
 return <>
  <button type="button" className="live-limits" title={msgText('workshop.viewPreDefinedReferencesAndUncoveredAreas')} aria-label={msgText('workshop.predefinedRange')} aria-haspopup="dialog" onClick={()=>modal.current.showModal()}><Layers3/>{msgText('workshop.predefinedRange')}</button>
  <dialog className="live-report live-limits-report" ref={modal} aria-label={msgText('workshop.predefinedRange')} onClick={e=>{if(e.target===modal.current)modal.current.close()}}>
   <article>
    <header><div><small>{msgText('workshop.physicalEvidenceR')}{$t(stream.rev)}</small><h2>{(source?msgText('workshop.appearanceAndReferenceLayout'):msgText('workshop.visibleComponentPreFabrication'))}</h2></div><Icon icon={X} name="关闭范围说明" click={()=>modal.current.close()}/></header>
    <div className="live-limits-copy">
     {source&&<><h3>{$t(source.target)}　·　{$t(source.donor)}</h3>
      <p>{msgText('workshop.extraDisplayForThisFrame')} {$t(source.layout)} {msgText('workshop.oneAuthorizedSampleLocationTargetInternalNot')}</p>
      <a href={'#workshop/'+stream.id+'/bom/donor'}>{msgText('workshop.compareToSampleOriginalPhoto')} <ArrowUpRight/></a></>}
     <h3>{msgText('workshop.completeSystemMissing')}</h3>{stream.prefab.missing.map(v=><p key={v}>{$t(v)}</p>)}
     <h3>{msgText('workshop.evidenceScopeForThisFrame')}</h3>{stream.prefab.limits.map(v=><p key={v}>{$t(v)}</p>)}
     <a href={'#workshop/'+stream.id+'/sources'}>{msgText('workshop.viewOriginalImageAndBlueprint')} <ArrowUpRight/></a>
    </div>
   </article>
  </dialog>
 </>
}
function Progress({scope,standard,four}){
 const modal=useRef()
 const report=standard?.open?'结构待核 '+standard.open+' 项':standard?.release==='unverified'?'待补依据':four?'装配记录':'部件组 '+scope.done+'/'+scope.total
 return <>
  <button type="button" title={msgText('workshop.checkTheEntityGroupsInTheCurrent')} aria-haspopup="dialog" onClick={()=>modal.current.showModal()} className="scope-trigger" data-issues={!!standard?.open}><Layers3/>{$t(report)}</button>
  <dialog className="live-report" ref={modal} aria-label={msgText('workshop.componentGroupCoverage')} onClick={e=>{if(e.target===modal.current)modal.current.close()}}>
   <article>
    <header><div><small>{(four?msgText('workshop.fourStepStudioPreview'):msgText('workshop.verifyByGroupingEntitiesByCurrentFrame'))}</small><h2>{(four?$t(report):msgText('phrases.groupCoverage', scope.done, scope.total))}</h2></div><Icon icon={X} name="关闭部件组列表" click={()=>modal.current.close()}/></header>
    {!!standard?.open&&<p>{msgText('workshop.prioritizeCheck')}　{$t(standard.priority.join('、'))}{(standard.open>standard.priority.length?' '+msgText('fit.andOthers'):$t(''))}</p>}
    {standard&&<p>{msgText('workshop.structuralConcerns')} {$t(standard.open)} {msgText('workshop.itemInferred')} {$t(standard.uncertain)} {msgText('workshop.itemMissing')} {$t(standard.missingReferences)} {msgText('workshop.itemDataOrAlignment')}</p>}
    {four&&<p>{msgText('workshop.theFollowingIsTheExistingLabeledAssembly')}</p>}
    <p>{msgText('workshop.indicatesThatTheGroupHasAppearedIn')}</p>
    <div className="scope-list">{scope.steps.map(s=><div key={s.label} data-ok={!s.missing.length}>
     <span>{!s.missing.length?<Check/>:<Box/>}{$t(s.label)}</span><small>{$t(s.count)} / {$t(s.total)}</small>
     {!!s.count&&!!s.missing.length&&<em>{msgText('systems.missing')} {$t(s.missing.join('、'))}</em>}
    </div>)}</div>
   </article>
  </dialog>
 </>
}
