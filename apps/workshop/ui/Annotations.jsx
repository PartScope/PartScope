import { $t, msgText } from '@partscope/i18n'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {ChevronLeft,ChevronRight,MapPin,LocateFixed,Eye,EyeOff,FileImage,History,LockKeyhole,
 ScanLine,ListFilter,RefreshCw,AlertTriangle,X,Link2,ArrowRight,Columns2} from 'lucide-react'
import {Main,Inspector,Spinner,Empty,Button,IconBtn,SearchBox,Modal,Tabs,Note,KeyVal,Pill,useDesk} from './common'
import {fmt,get,nfmt,searchKey,when} from './api'
import {PhotoDeck,PhotoStage,GalleryStyle,basisName,viewName,compareCandidate} from './AnnotationsGallery'
import {useVisible} from './visibility'
import {prepareAnnotations,faceName,kindName,stateName} from './AnnotationMap'
import css from './Annotations.css?inline'

const title=t=>t==='parts'?'零件':t==='aux'?'量测':'禁区'
const xy=a=>a?.map(q=>fmt(q,3)).join(' , ')
const pagesize=48
const stamp=v=>String(v||'').slice(0,10)
function useAnnotations(doc,rev){
 const visible=useVisible(),id=doc.id
 const [packet,setPacket]=useState({})
 const [retry,refresh]=useState(0)
 const token=id+'/'+rev
 useEffect(()=>{
  if(!visible||doc.sandbox)return
  const ctl=new AbortController()
  let timer,loading=false
  async function pull(){
   if(loading||ctl.signal.aborted||document.hidden)return
   clearTimeout(timer)
   loading=true
   let delay=25000
   try{
    const data=await get('annotations/'+encodeURIComponent(id)+'?rev='+rev,ctl.signal)
    if(ctl.signal.aborted)return
    if(data?.id!==id||data.schema!=='PartScope/annotations/1'||data.rev!==rev)throw Error('工单版本与标注不一致，请刷新项目')
    if(data.order?.running?.length||data.state==='draft')delay=8500
    setPacket(prev=>{
     if(prev.key===token&&!prev.error&&data.version===prev.data?.version&&data.order?.version===prev.data?.order?.version)return prev
     return {key:token,data}
    })
   }catch(e){
    if(!ctl.signal.aborted)setPacket(prev=>({key:token,data:prev.data?.id===id?prev.data:null,
     error:e.status===409?'工单修订已更新，请重新载入项目':e.message,status:e.status}))
   }finally{
    loading=false
    if(!ctl.signal.aborted)timer=setTimeout(pull,delay)
   }
  }
  document.addEventListener('visibilitychange',pull)
  pull()
  return ()=>{ctl.abort();clearTimeout(timer);document.removeEventListener('visibilitychange',pull)}
 },[visible,id,rev,retry,doc.sandbox])
 // Keep the same viewer mounted while live worker revisions advance.
 // Never reproject a prior revision through the new register.
 const previous=packet.data?.id===id&&!doc.sandbox
 const feed=packet.key===token?packet:previous?{data:packet.data,error:'正在核对新修订的标注'}:{pending:!doc.sandbox}
 const snapshot=useMemo(()=>feed.data&&feed.data.rev!==rev?{...feed.data,state:'stale'}:feed.data,[feed.data,rev])
 return {...feed,data:snapshot,refresh:()=>refresh(i=>i+1)}
}

export function AnnotationGate({Manual}){
 const {doc,snap,target,reload}=useDesk(),[choice,setChoice]=useState('')
 const feed=useAnnotations(doc,snap.rev)
 const data=feed.data,manual=doc.bom.parts.length+doc.bom.zones.length
 const total=data?.rebasing?0:(data?.parts?.length||0)+(data?.zones?.length||0)
 const aux=data?.donor
 const donorN=(aux?.parts?.length||0)+(aux?.zones?.length||0)
 const donor=useMemo(()=>data?.kind==='prefab'&&aux?.kind==='donor'&&aux.level==='inferred'&&donorN&&
  {...aux,order:data.order,rev:data.rev,state:data.state==='stale'?'stale':aux.state},[data,aux,donorN])
 const showRef=(choice==='donor'||!choice&&target==='donor')&&!!donor
 const available=!!data&&(data.kind!=='none'||!!data.order?.key)&&!!(total||data.sources?.length||data.state==='stale'||data.issues?.length)
 const jump=!!target&&data&&[...data.parts,...data.zones].some(q=>q.id===target)&&
  ![...doc.bom.parts,...doc.bom.zones].some(q=>q.id===target)
 const manualTarget=target==='inventory'||target?.startsWith('ref:')
 const auto=showRef||available&&(choice&&choice!=='donor'?choice==='auto':!manualTarget&&(!manual||jump||data.workflow===4&&!target&&total>0))
 const refresh=feed.status===409?reload:feed.refresh
 const controls=available?<Tabs label="标注来源" className={'annotationModes'+(donor?' annThree':'')} value={showRef?'donor':auto?'auto':'manual'} onChange={setChoice}
  options={[['auto',<><LockKeyhole size={13}/>{msgText('workshop.workspaceLabeling')} <small>{$t(nfmt(total))}</small></>],...(donor?[['donor',<>{msgText('workshop.authorizationReference')} <small>{$t(nfmt(donorN))}</small></>]]:[]),['manual',<>{msgText('workshop.manualChecklist')} <small>{$t(nfmt(manual))}</small></>]]}/>:
  feed.error?<button type="button" className="annotationRetry" onClick={refresh} title={$t(feed.error)}><RefreshCw size={14}/>{msgText('workshop.retryWorkspaceAnnotation')}</button>:null
 if(feed.pending&&!manual&&!choice)return <Main className="annotationWait"><Spinner>{msgText('workshop.readWorkspaceAnnotations')}</Spinner></Main>
 return <><style>{css}</style><GalleryStyle/>
  {auto?<Workcell key={showRef?'donor':'project'} data={showRef?donor:data} controls={controls} error={feed.error} refresh={refresh}/>:<Manual annotationControls={controls} keepManual={()=>setChoice('manual')}/>}
 </>
}
function SourceDetails({data,photo,active,lost,onClose}){
 const {go,snap}=useDesk()
 function open(stage){onClose();go(stage,photo.id)}
 const job=data.order,isRef=data.kind==='donor'
 return <Modal className="annProvenance" title={msgText('workshop.labelSourceAndVersion')} onClose={onClose} footer={
  <>{photo&&!isRef&&<Button icon={FileImage} onClick={()=>open('sources')}>{msgText('workshop.viewOriginalPhoto')}</Button>}
   {photo&&!isRef&&photo.inverse&&<Button kind="primary" icon={ScanLine} onClick={()=>open('align')}>{msgText('workshop.verifyAlignment')}</Button>}</>}>
  <section className="annSourceHead">
   <div><strong>{$t(kindName(data.kind))}</strong><Pill type={data.state==='current'?'ok':'sand'}>{$t(stateName(data.state))}</Pill></div>
   {isRef?<p>{msgText('workshop.authorizationSampleIsSolelyForLayoutInference')}</p>:<p>{msgText('workshop.workspaceLabelingIsForViewingOnlyManual')}</p>}
  </section>
  {active&&<section><h3>{$t(active.label||active.id)}</h3>
   <KeyVal k="编号" mono>{active.id}</KeyVal>
   <KeyVal k="来源类别">{$t(basisName(active.mode))}</KeyVal>
   {(active.level||isRef)&&<KeyVal k="依据等级">{(isRef?msgText('workshop.authorizationInference'):$t(({measured:'实测',verified:'已核验',projected:'配准投影',inferred:'推断',observed:'照片观察'})[active.level]||'待核对'))}</KeyVal>}
   {active.original!==active.source&&<KeyVal k="原始点位" mono>{$t(active.original)}</KeyVal>}
   {active.mode==='projection'&&active.fromPx&&<KeyVal k="原始坐标" mono>{$t(xy(active.fromPx))} px</KeyVal>}
   {active.mode==='projection'&&<p>{msgText('workshop.theCurrentCoordinatesAreProjectedFromThe')}</p>}
   {active.type==='aux'&&<p>{msgText('workshop.thisIsAnIndependentImageMeasurementNot')}</p>}
   <KeyVal k={isRef?'推定中心':'板面中心'} mono>{(active.mm?$t(xy(active.mm)+' mm'):msgText('workshop.notMeasured'))}</KeyVal>
   <KeyVal k={active.mode==='projection'?'投影位置':'原片位置'} mono>{$t(xy(active.px))} px</KeyVal>
   {active.box&&<KeyVal k="取证框" mono>{$t(xy(active.box))} px</KeyVal>}
   {active.size&&<KeyVal k="尺寸" mono>{$t(active.size.map(x=>fmt(x,4)).join(' × '))} mm</KeyVal>}
   {Number.isFinite(active.radius)&&<KeyVal k="半径" mono>{$t(fmt(active.radius,4))} mm</KeyVal>}
   {Number.isFinite(active.rotation)&&<KeyVal k="旋转" mono>{$t(fmt(active.rotation,4))}°</KeyVal>}
   {active.note&&<p>{$t(active.note)}</p>}
  </section>}
  <section>
   {photo&&<><h3>{$t(photo.label)}</h3><KeyVal k="底图">{$t(faceName(photo.side))}　{$t(photo.width)} × {$t(photo.height)} px</KeyVal>
    <KeyVal k="资料编号" mono>{photo.id}</KeyVal>
      {photo.photoLabel&&<KeyVal k="照片进度">{$t(photo.photoLabel)}</KeyVal>}
      {photo.viewNote&&<p>{$t(photo.viewNote)}</p>}
      {photo.recheckCount>0&&<KeyVal k="等待重审">{$t(photo.recheckCount)} {msgText('workshop.itemReviewedAndDisplayed')}</KeyVal>}
    <KeyVal k="本图依据">{$t([...new Set(photo.entries.map(q=>basisName(q.mode)))].join(' · ')||'仅供参考，没有已核验点位')}</KeyVal>
    {Number.isFinite(photo.rms)&&<KeyVal k="配准 RMS" mono>{$t(fmt(photo.rms,4))} mm</KeyVal>}
    {typeof photo.scope==='string'&&<p>{$t(photo.scope)}</p>}</>}
   <KeyVal k="标注修订" mono>r{$t(data.rev)}</KeyVal>
   {snap.rev!==data.rev&&<KeyVal k="项目修订" mono>r{$t(snap.rev)}</KeyVal>}
   {job&&<><KeyVal k="工作任务" mono>{$t(job.key)}</KeyVal>
    {job.label&&<KeyVal k="当前工序">{$t(job.label)}</KeyVal>}
    {Number.isFinite(job.version)&&<KeyVal k="任务版本" mono>{job.version}</KeyVal>}
    {job.at&&<KeyVal k="最近更新">{$t(when(job.at))}</KeyVal>}</>}
  </section>
  {data.workflow!==4&&<section className="annDigests">{[['原片指纹',photo?.hash],['投影来源',active?.fromHash],['本图量测',active?.proof||photo?.proof],['点位数据',data.digest],['标注快照',data.version],['资料依据',data.proof]].map(([name,digest])=>
   digest&&<div key={name}><span>{$t(name)}</span><code>{$t(String(digest))}</code></div>)}</section>}
  {lost>0&&<Note type="warn">{msgText('builder.found')} {$t(lost)} {msgText('workshop.oneRecordDoesNotMatchTheCurrent')}</Note>}
  {[...(data.issues||[]),...(data.missing||[]),...(data.limits||[])].map((s,i)=><Note type="warn" key={i}>{$t(String(s))}</Note>)}
 </Modal>
}
function Workcell({data,controls,error,refresh}){
 const {doc,snap,target,setDrawer,drawer,go}=useDesk()
 const map=useMemo(()=>prepareAnnotations(doc,data),[doc,data])
 const {images,photos,rows,lost,primary,independent}=map
 const [photoId,setPhoto]=useState(()=>images[0]?.id),[selected,select]=useState(''),[query,search]=useState('')
 const [type,choose]=useState('all'),[hidden,hide]=useState(false),[details,show]=useState('')
 const [page,setPage]=useState(0),[focus,setFocus]=useState(null),[comparison,compare]=useState('')
 const plane=useRef(),pair=useRef(),list=useRef(),input=useRef(),jumped=useRef(''),activeBtn=useRef()
 const photo=photos.get(photoId)||images[0],second=photo?.id===comparison?null:photos.get(comparison)
 const isRef=data.kind==='donor',term=searchKey(query)
 const {matches,onPhoto,onSecond}=useMemo(()=>{
  const filter=r=>(type==='all'||r.type===type)&&(!term||r.term.includes(term))
  const local=photo?.entries.filter(filter)||[],other=second?.entries.filter(filter)||[]
  const pool=[...rows,...independent].filter(filter)
  const matches=term?pool:photo?.index.size?local:pool
  if(term)matches.sort((a,b)=>Number(searchKey(b.id)===term)-Number(searchKey(a.id)===term)||Number(searchKey(b.label).startsWith(term))-Number(searchKey(a.label).startsWith(term)))
  return {matches,onPhoto:local,onSecond:other}
 },[rows,photo,second,independent,term,type])
 const active=primary.get(selected)
 const observed=active&&(photo?.index.get(active.key)||second?.index.get(active.key))
 const selectedHere=observed||active
 const maxPage=Math.max(0,Math.ceil(matches.length/pagesize)-1),current=Math.min(page,maxPage)
 const pageRows=matches.slice(current*pagesize,(current+1)*pagesize)
 const currentSide=faceName(photo?.side)
 const stale=data.state==='stale'||!!error
 function openDetails(s=photo){show(s?.id||'summary')}
 const detailsPhoto=photos.get(details)||photo
 function choosePhoto(s){
  if(!s)return
  if(s===second)compare(photo?.id)
  setPhoto(s.id);hide(false)
  const index=(term?matches:s.entries.filter(q=>type==='all'||q.type===type)).findIndex(r=>r.key===selected)
  setPage(Math.max(0,Math.floor(index/pagesize)))
  setFocus(active?{id:active.key}:null)
 }
 function switchPair(s){
  compare(s?.id||'')
  if(active)setFocus({id:active.key})
 }
 function pick(q,{fromList=false,target=false,here=false,original=false}={}){
  if(!q){select('');setFocus(null);return}
  const item=primary.get(q.key)||q
  const pinned=photo?.index.has(q.key)||second?.index.has(q.key)
  const next=original||!here&&!pinned
  const dst=next?photos.get(item.source):photo
  if(next)choosePhoto(dst)
  select(item.key);hide(false)
  if(target){search('');choose('all')}
  const pool=target||next&&!term?dst?.entries.filter(q=>target||type==='all'||q.type===type)||[]:matches
  setPage(Math.max(0,Math.floor(pool.findIndex(r=>r.key===q.key)/pagesize)))
  setFocus({id:item.key})
  if(fromList&&drawer==='right')setDrawer('')
 }
 useEffect(()=>{
  if(isRef||!target){jumped.current='';return}
  if(jumped.current===target)return
  const r=rows.find(q=>q.id===target)
  if(r){jumped.current=target;pick(r,{target:true})}
  else if(photos.has(target)){jumped.current=target;choosePhoto(photos.get(target))}
 },[target,rows])
 useEffect(()=>{if(selected&&!active&&!data.rebasing){select('');setFocus(null)}},[selected,active,data.rebasing])
 useEffect(()=>{
  const el=list.current
  if(el)el.scrollTop=0
 },[current,term,type,photo?.id])
 useEffect(()=>{
  const b=activeBtn.current,el=list.current
  if(!b||!el)return
  const a=b.getBoundingClientRect(),s=el.getBoundingClientRect()
  if(a.top<s.top||a.bottom>s.bottom)el.scrollTop+=a.top-s.top-el.offsetHeight*.35
 },[current,active?.key,focus,drawer])
 function filter(s){search(s);setPage(0);select('');hide(false)}
 function layer(t){choose(t);setPage(0);hide(false);select('')}
 const reset=()=>{select('');setFocus(null);plane.current?.fit();pair.current?.fit()}
 const restore=()=>{choose('all');filter('');reset()}
 const different=term&&matches.length&&!onPhoto.length
 const quickSides=images.length===2&&images[0].side==='front'&&images[1].side==='back'
 const status=stale?'待更新':data.rebasing?'基准更新中':isRef?'推断':stateName(data.state)
 const alert=error||(data.rebasing?'工位正在更新定位基准。旧点位已隐藏，原片可继续查看。':data.state==='stale'?data.issues?.[0]||'资料已更新，当前保留上一版标注':lost.length?'已隐藏 '+lost.length+' 条与原片不符的记录':'')
 const goSearch=()=>{
  setDrawer('right')
  requestAnimationFrame(()=>input.current?.querySelector('input')?.focus())
 }
 return <>
 <Main className="annDesk">
  <header className="mapBar annTools">{$t(controls)}
   <div className="annPhotoChoice">
    {quickSides&&<Tabs label="观察面" options={images.map(s=>[s.id,<>{$t(faceName(s.side))} <small>{$t(s.index.size)}</small></>])} value={photo.id} onChange={id=>choosePhoto(photos.get(id))}/>}
    {images.length>1&&<Button className="annCompare" icon={Columns2} aria-pressed={!!second} onClick={()=>switchPair(second?null:compareCandidate(images,photo,active))}>
     {(second?msgText('workshop.endComparison'):msgText('workshop.sideBySideComparison'))}</Button>}
    {images.length===1&&<span className="annSingle">{$t(currentSide)}</span>}
    <IconBtn label={hidden?'显示工位标注':'只看原片'} icon={hidden?EyeOff:Eye} active={hidden} onClick={()=>hide(v=>!v)}/>
    <IconBtn label="刷新工位标注" icon={RefreshCw} onClick={refresh}/>
   </div>
   <Button className="annCompact" icon={ListFilter} onClick={goSearch}>{msgText('workshop.searchAndList')}</Button>
  </header>
  {isRef&&<button type="button" className="annAlert annDonor" onClick={()=>openDetails()}><Link2 size={15}/><span>{msgText('workshop.samplePhotoForLayoutInferenceOnly')}</span><ArrowRight size={15}/></button>}
  {alert&&<button className="annAlert" type="button" onClick={()=>openDetails()}><AlertTriangle size={15}/><span>{$t(alert)}</span><ArrowRight size={15}/></button>}
  {photo?<div className={'mapSurface annPhoto'+(second?' annSplit':'')}>
   <PhotoStage {...{doc,data,photo,selection:active,pick,focus,hidden,inspect:openDetails,plane}} rows={onPhoto} paired={!!second}
    back={()=>pick(active,{original:true})}
    other={hidden?<button type="button" onClick={()=>hide(false)}>{msgText('workshop.restoreAnnotations')}</button>:!!different?<button type="button" onClick={()=>pick(matches[0],{original:true})}>{msgText('workshop.goTo')}{$t(faceName(matches[0].side))}{msgText('workshop.result')}</button>:
      type!=='all'||term?<button type="button" onClick={restore}>{msgText('workshop.clearFilter')} <X size={14}/></button>:null}/>
   {second&&<PhotoStage {...{doc,data,selection:active,pick,focus,hidden,inspect:openDetails}} photo={second}
     plane={pair} rows={onSecond} secondary paired swap={()=>choosePhoto(second)}/>}
  </div>:<Empty icon={FileImage} title={msgText('workshop.noMatchingOriginalFootageAvailableTemporarily')} desc="请核对资料和标注版本。"><Button onClick={()=>openDetails()}>{msgText('workshop.viewSourceAndVersion')}</Button></Empty>}
  {images.length>1&&<PhotoDeck {...{doc,data,images,photo,active}} other={second} pick={choosePhoto} compare={switchPair}/>}
  <div className="annLayers">
   <div role="group" aria-label={msgText('workshop.workspaceAnnotationLayer')}>
    <button type="button" className="solo" aria-pressed={!hidden&&type==='all'} onClick={()=>layer('all')}>{msgText('shell.all')}</button>
    {(independent.length?['parts','zones','aux']:['parts','zones']).map(k=><button type="button" key={k} onClick={()=>layer(k)} aria-pressed={!hidden&&type===k} className="solo">
     <i className={'annDot '+k}/>{$t(title(k))} <strong>{$t(photo?.[k]||0)}</strong></button>)}
   </div>
   <span className="annGuide">{msgText('workshop.clickToPlaceScrollToZoomDrag')}</span>
   <button type="button" className="annVersion" onClick={()=>openDetails()} aria-label={msgText('workshop.viewAnnotationSourceAndVersion')}>
    <History size={15}/><span>{msgText('workshop.sourceAndVersion')}</span><b>r{$t(data.rev)}</b>
   </button>
  </div>
 </Main>
 <Inspector className="annInspector" title={(isRef?msgText('workshop.authorizationReference'):msgText('workshop.workspaceLabeling'))} tag={<Pill type={stale?'sand':''}><LockKeyhole size={12}/>{msgText('workshop.readOnly')}</Pill>}
  footer={<div className="annBottom">
   <button type="button" className="annStatus" onClick={()=>openDetails()} title={msgText('workshop.viewStationUpdates', stamp(data.version))}>
    <i data-stale={stale||undefined}/><span>{$t(kindName(data.kind))}</span><b>{$t(status)}</b>
   </button>
   {isRef||!photo?.inverse?<Button className="small" onClick={()=>openDetails()}>{msgText('workshop.viewSource')}</Button>:photo&&<Button className="small" onClick={()=>go('align',photo.id)}>{msgText('workshop.viewAlignment')}</Button>}
  </div>}>
   <div className="annSearch" ref={input}>
    <SearchBox value={query} onChange={filter} placeholder={msgText('workshop.searchAllPhotosForPartNumbersOr')}
     onKeyDown={e=>{
      if(e.nativeEvent?.isComposing)return
      if(e.key==='Enter'&&matches.length){e.preventDefault();pick(matches[0],{fromList:true})}
      if(e.key==='Escape'){e.stopPropagation();filter('')}
     }}/>
    <div className="annCount">
     <span>{(term?msgText('builder.fits'):(photo?.index.size?$t(viewName(photo)):msgText('workshop.allPositioning')))} <b>{matches.length}</b> / {$t(nfmt(rows.length+independent.length))}</span>
     {maxPage>0&&<div>
      <IconBtn label="上一页标注" icon={ChevronLeft} disabled={!current} onClick={()=>setPage(current-1)}/>
      <span>{$t(current+1)} / {$t(maxPage+1)}</span>
      <IconBtn label="下一页标注" icon={ChevronRight} disabled={current>=maxPage} onClick={()=>setPage(current+1)}/>
     </div>}
    </div>
   </div>
   <div className="annRows" ref={list} aria-label={msgText('workshop.workspaceLabelingList')}>
    {pageRows.map(p=><button type="button" key={p.key} title={$t(p.id+' · '+p.label)} aria-pressed={selected===p.key}
      ref={selected===p.key?activeBtn:null} data-marker={p.id} onClick={()=>pick(p,{fromList:true})}>
     <i className={'annDot '+p.type}/>
     <span><b>{$t(p.label||p.id)}</b><small>{p.id}</small></span>
     {term?<small>{$t(faceName(p.side))}</small>:selected===p.key?<LocateFixed size={16}/>:p.mode!=='native'?<small>{(p.mode==='projection'?msgText('workshop.projection'):msgText('workshop.measurement'))}</small>:null}
    </button>)}
    {!pageRows.length&&<div className="annNoHits"><p>{(data.rebasing?msgText('workshop.afterUpdateNewPointsWillBeAutomatically'):(term?msgText('workshop.noMatchingAnnotationFound'):msgText('workshop.thisLayerHasNoAnnotations')))}</p>
     {!data.rebasing&&<Button className="small" onClick={restore}>{msgText('workshop.clearFilter')}</Button>}</div>}
   </div>
   {active?<section className="annSelection" aria-label={msgText('workshop.selectedAnnotations')}>
    <div><span><i className={'annDot '+active.type}/>{$t(title(active.type))}　{active.id}</span>
     <IconBtn icon={X} label="取消标注选择" onClick={reset}/>
    </div>
    <strong>{$t(active.label)}</strong>
    <p className="annMeasure">{$t(active.mm?'X '+fmt(active.mm[0],3)+'　Y '+fmt(active.mm[1],3)+' mm':xy(active.px)+' px')}</p>
    <p className="annBasis">{(observed?$t(basisName(observed.mode)):msgText('workshop.theCurrentPhotoDoesNotShowThe'))}{(active.views?.length>1?msgText('workshop.linkedPhotos', active.views.length):$t(''))}</p>
    {selectedHere.note&&<p className="annWitness">{$t(selectedHere.note)}</p>}
    <div><button className="link" onClick={()=>{pick(active,{fromList:true})}}><LocateFixed size={14}/>{msgText('shell.locate')}</button>
     <button className="link" onClick={()=>openDetails(photos.get(selectedHere.source))}><Link2 size={14}/>{msgText('workshop.viewEvidence')}</button>
     {active.source!==photo?.id&&<button className="link" onClick={()=>pick(active,{fromList:true,original:true})}>{msgText('workshop.originalAnnotation')}</button>}</div>
   </section>:<div className="annHint"><MapPin size={16}/>
     <span>{(data.rebasing?msgText('workshop.duringBenchmarkPositioningUpdateYouCanZoom'):(photo?.recheckCount>0?msgText('workshop.recordsWillAppearAfterReview', photo.recheckCount):(!photo?.index.size?msgText('workshop.thisImageIsForReferenceOnlySelecting'):(isRef?msgText('workshop.boardSurfaceCoordinatesInferredFromSampleNot'):(data.kind==='prefab'?msgText('workshop.appearancePreFabricationCoversOnlyVerifiedVisible'):msgText('workshop.theDotsInTheFigureRepresentComponents'))))))}</span></div>}
 </Inspector>
 {details&&<SourceDetails data={data} photo={detailsPhoto} active={detailsPhoto?.index.get(selected)} lost={lost.length} onClose={()=>show('')}/>}
 </>
}
