import { $t, msgText } from '@partscope/i18n'
import { useWorkCover, useInstalledProject } from './covers'
import PagedRow from './PagedRow'
import React,{useState,useEffect,useRef,useMemo} from 'react'
import {Check,Box,Boxes,Move,Camera,Trash2,CloudUpload,Upload,PanelRight,Focus,RotateCcw,ArrowRight,Eye,EyeOff,Plus,Minus,SlidersHorizontal,Sun,Image,ChevronRight,ChevronLeft,ChevronDown,Maximize,ZoomIn,ZoomOut,Scan,Settings2,Layers,CheckCheck,FileDigit,ScanEye,CircleDashed,Aperture,Microscope,MousePointer2,ExternalLink,ArrowUpRight} from 'lucide-react'
import {useDesk,Main,IconBtn,Button,Tabs,Input,SourceSelect,Inspector,Section,Note,Next,Issues,Stat,Empty,Pill,Spinner,ShortSource,KeyVal,Toggle,Modal,DownloadBtn,SearchBox} from './common'
import {projectUrl,docImage,fmt,viewOf,saveFile,byteLabel,nfmt,searchKey,when,post} from './api'
import {useVisible} from './visibility'
import {modes,mountStage,covers,withDisplay} from '../lib/stage'
import {TraceLayer,TraceInspector,useTrace} from './Trace'
import {ProofEntry,AssemblyProof} from './AssemblyProof'
import {SampleBuild} from './SampleBuild'
function payload(doc){
 const {width,height,depth}=doc.identity
 return {id:doc.id,hash:doc.model.hash,sku:doc.identity.sku,dimensions:{width:width||doc.model.summary.size[0],height:height||doc.model.summary.size[1],depth:depth||doc.model.summary.size[2]},
  components:doc.bom.parts.filter(p=>p.physical).map(p=>({...p,center:[p.x,p.y,p.z],size:[p.w,p.h,p.d],label:p.name}))}
}
function Importer({close}){
 const {doc,run,busy,snap,notify}=useDesk()
 const [sending,sent]=useState(false)
 async function draft(){
  sent(true)
  try{
   await post('live/'+doc.id+'/draft',{label:'预览 · '+file.name.slice(0,97)},file)
   close();location.hash='#live/'+doc.id
  }catch(e){notify(e.message,'error')}finally{sent(false)}
 }
 const [file,pick]=useState()
 const inFile=useRef()
 return <Modal title={msgText('workshop.checkInCandidateGlb')} onClose={close}>
  <div className="stack">
   <input ref={inFile} hidden accept=".glb" type="file" onChange={e=>pick(e.target.files[0])}/>
   <button className="drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();pick(e.dataTransfer.files[0])}} onClick={()=>inFile.current.click()}>
    <Boxes/><b>{(file?$t(file.name):msgText('workshop.selectOrDragInModel'))}</b>
    <small>{(file?$t(byteLabel(file.size)):msgText('workshop.staticGltf20GlbSingleFile'))}</small>
   </button>
   <Note>{msgText('workshop.unitIsMetersFrontFacingZEntity')}</Note>
   {doc.model&&<Note type="warn">{msgText('workshop.replaceWithNewCandidateOldModelRemains')} {$t(snap.rev)}{msgText('workshop.afterModifyingTheEntityOrMaterialA')}</Note>}
   {import.meta.env.MODE==='studio'&&<Button disabled={!!busy||!file||sending} icon={Eye} onClick={draft}>{(sending?msgText('workshop.sending'):msgText('workshop.sendToRealTimePreviewKeepCurrent'))}</Button>}
   <Button kind="primary" disabled={!!busy||!file||sending} icon={Upload} onClick={async()=>{
    const r=await run('model',{filename:file.name},file)
    if(r)close()
   }}>{(busy?msgText('workshop.checking'):msgText('workshop.importAndVerify2'))}</Button>
  </div>
 </Modal>
}
function DraftStatus({id}){
 const [latest,change]=useState(null)
 useEffect(()=>{
  if(import.meta.env.MODE!=='studio')return
  const stream=new EventSource('/api/live/'+encodeURIComponent(id)+'/events')
  stream.onmessage=e=>{const s=JSON.parse(e.data);if(s.id===id)change(s)}
  return ()=>stream.close()
 },[id])
 const q=latest?.id===id&&latest
 if(!q)return null
 const g=q.coverage
 return <div role="status" className="draftStatus">
  <b>{(q.draft?msgText('workshop.inProgressNotCheckedInYet'):(q.phase==='writing'?msgText('workshop.generatingPreview'):(q.phase==='review'?msgText('workshop.preAssemblyCheck'):(q.phase==='interrupted'?msgText('workshop.assemblyInterrupted'):msgText('workshop.waitingForTheFirstFrame')))))}</b>
  {g&&<span>{msgText('workshop.componentGroupCoverage')} {$t(g.done)} / {$t(g.total)}{(g.next?msgText('workshop.missing2', g.next):$t(''))}</span>}
  <span>{(q.parts?msgText('workshop.previewFrameGroups', q.seq, q.parts):$t(''))}{$t(q.label)}</span>
  <Button kind="ghost" icon={Eye} onClick={()=>location.hash='#live/'+id}>{msgText('workshop.followModelingPreview')}</Button>
 </div>
}
function NoModel({open}){
 const {doc,go,tab,snap}=useDesk()
 const cover=useWorkCover(doc)
 const installed=useInstalledProject(doc.id)
 const pic=doc.sources.find(s=>s.format==='image'&&['front','angle','drawing'].includes(s.view))
 return <><Main title={(tab==='review'?msgText('workshop.acceptanceComparison'):msgText('workshop.modelCheckIn'))} subtitle="检入 GLB 后，可逐件核对模型与零件清单。">
  <div className="emptyModel">
   {(pic||cover)?<figure><img src={pic?docImage(doc.id,pic):cover} alt={$t(doc.identity.name)}/><figcaption>{(pic?msgText('workshop.atlasReferencePhoto'):msgText('workshop.modelPackCover'))}</figcaption></figure>:<Boxes size={74} strokeWidth={1.1}/>}
   <h2>{$t(doc.identity.name)}</h2><DraftStatus id={doc.id}/>
   <p>{(installed?msgText('workshop.atlasHasModelPacksButThisProject'):msgText('workshop.thisProjectHasNotBeenCheckedIn'))}</p>
   <div className="actions wrap">
    {installed&&<a className="btn primary" href={'#'+doc.id}><Box size={16}/>{msgText('workshop.viewAtlasModels')}</a>}
    <Button kind={installed?'':'primary'} icon={Upload} onClick={open}>{msgText('workshop.importGlb')}</Button>
    <ProofEntry/><SampleBuild empty/>
    <Button icon={Layers} onClick={()=>go('bom')}>{msgText('workshop.createWorkOrder')}</Button></div>
  </div>
 </Main><Inspector title={msgText('workshop.checkInConditions')} footer={<Button kind="primary" block icon={ArrowRight} onClick={()=>go('bom')}>{msgText('workshop.organizePartsAndAssembly')}</Button>}>
  <Section title={msgText('workshop.namingAndCoordinates')}>
   <p className="dim">{msgText('workshop.useTheCenterOfTheEnvelopeAs')}</p>
   <KeyVal k="待匹配零件">{msgText('workshop.items2', snap.audit.metrics.parts)}</KeyVal>
   <a className="external" href="/manual/Blender制作.md" target="_blank" rel="noreferrer">{msgText('workshop.viewManufacturingInstructions')} <ArrowUpRight size={13}/></a>
  </Section>
  <Section title={msgText('workshop.inventoryCheck')}><Issues stage="bom"/></Section>
  <Section title={msgText('workshop.checkInVerification')}><Issues stage="model" onFix={open}/></Section>
 </Inspector></>
}
function RiserCheck({doc}){
 const p=doc.bom.parts.find(q=>q.id==='DIMM2_CARD')
 const socket=doc.bom.parts.find(q=>q.id==='DIMM2')
 const result=doc.model.panel?.measured?.mount
 const seated=socket&&p?.parent===socket.id&&p.w<p.d&&Math.abs(p.x-socket.x)<.12
 const url='#live/'+encodeURIComponent(doc.id)+'/part/DIMM2_CARD?view='
 return <Section title={msgText('workshop.qDimm2Assembly')}>
  {!seated&&<Note type="warn">{msgText('workshop.thisCheckedInVersionPlacesTheAttachment')}</Note>}
  {seated&&result&&<>
   <KeyVal k="卡边中线">{$t('X '+result.contacts.axisX+' mm')}</KeyVal>
   <KeyVal k="两侧接点">{$t(result.contacts.rows.join(' + '))}</KeyVal>
   <KeyVal k="主板本体">{$t(result.hostHeight+' mm')}</KeyVal>
   <KeyVal k="装机总高">{$t(result.installedHeight+' mm')}</KeyVal>
   <p className="dim">{msgText('workshop.basedOnTheGridOfThisEdition')}</p>
  </>}
  <div className="actions"><a className="link" href={url+'detail'}>{msgText('workshop.lookAtVerticalInsert')}</a><a className="link" href={url+'pull'}>{msgText('workshop.remove')}</a><a className="link" href={url+'remove'}>{msgText('workshop.checkEmptySlots')}</a></div>
 </Section>
}
function ModelInfo({view,act,open,net}){
 const {doc,go,snap,policy,run,busy}=useDesk()
 const uploadProfile=useRef()
 const [q,set]=useState(''),[max,limit]=useState(60),[show,toggle]=useState(false)
 const m=doc.model.summary
 const p=doc.bom.parts.find(t=>t.id===view.target)
 const list=doc.bom.parts.filter(v=>v.physical&&searchKey(v.name+v.id+v.marking).includes(searchKey(q)))
 const problems=snap.audit.issues.filter(i=>i.stage==='model')
 return <Inspector title={(p?msgText('workshop.componentCloseUp2'):msgText('workshop.modelInspection'))} tag={problems.length?<Pill type="sand">{problems.length} {msgText('workshop.itemsPendingProcessing')}</Pill>:<Pill type="ok">{msgText('workshop.geometricCheckPassed')}</Pill>}
  footer={<div className="stack tight"><Next label="开始逐视角对照"/><Button kind="plain" icon={Upload} block onClick={open}>{msgText('workshop.replaceCandidateModel')}</Button></div>}>
  {!p&&<><ProofEntry/><SampleBuild act={act}/></>}
  {doc.bom.parts.some(q=>q.id==='DIMM2_CARD')&&<RiserCheck doc={doc}/>} 
  {doc.category==='board'&&!doc.sandbox&&<Section title={msgText('workshop.motherboardInteractionDefinition')} action={<button className="link" disabled={!!busy} onClick={()=>uploadProfile.current?.click()}>{(doc.profile?msgText('workshop.reassociate'):msgText('workshop.selectJson'))}</button>}>
   <input hidden ref={uploadProfile} type="file" accept=".json" aria-label={msgText('workshop.importInteractionDefinition')} onChange={async e=>{const f=e.target.files[0];e.target.value='';if(f)await run('profile',{},f)}}/>
   {doc.profile?<p className="dim">{$t(doc.profile.parts)} {msgText('workshop.anInteractiveTarget')} {$t(doc.profile.modes)} {msgText('workshop.setAllocation')} {$t(doc.profile.paths)} {msgText('workshop.groupTracking')} {$t(doc.profile.muxes)} {msgText('workshop.groupMux')}</p>:<p className="dim">{msgText('workshop.associateBoarduxDefinitionsVerifyLensLinkSlot')}</p>}
   {doc.stock&&<button className="link" onClick={()=>go('stock')}>{msgText('workshop.commonComponents')} {$t(doc.stock.count)} {msgText('workshop.assemblyWorkspace')} <ArrowRight size={14}/></button>}
  </Section>}
  {net?.show&&<TraceInspector {...{net,act}}/>}
  {p&&<Section title={$t(p.name)} action={<button className="link" onClick={()=>act('select','')}>{msgText('workshop.deselect2')}</button>}>
   <div className="actions wrap"><Pill>{p.id}</Pill><Pill>{$t(policy.levels[p.level])}</Pill><Pill>{$t(policy.surfaces[p.material])}</Pill></div>
   <p className="dim">{$t(p.description||p.detail)}</p>
   {p.marking&&<KeyVal k="封装标识">{$t(p.marking)}</KeyVal>}
   <KeyVal k="毫米尺寸">{$t([p.w,p.h,p.d].join(' × '))}</KeyVal>
   <div className="dualActions"><Button icon={Focus} onClick={()=>act('focus',p.id)}>{msgText('atlas.closeUp')}</Button><Button icon={EyeOff} onClick={()=>act('mute',p.id)}>{msgText('workshop.hide')}</Button></div>
   <button className="link" onClick={()=>go('bom',p.id)}>{msgText('workshop.verifyInTheList')} <ArrowRight size={14}/></button>
  </Section>}
  {!!problems.length&&<Section title={msgText('workshop.needsCorrection')}><Issues stage="model" onFix={m=>m.target?go('bom',m.target):open()}/></Section>}
  {!p&&<Section title={$t(doc.model.name)}>
   <KeyVal k="外形">{$t(m.size.map(n=>fmt(n,3)).join(' × '))} mm</KeyVal>
   <div className="statGrid"><Stat label="关联实体">{$t(nfmt(Object.keys(snap.audit.mapped||{}).length))}</Stat><Stat label="三角面">{$t(nfmt(m.triangles))}</Stat></div>
   <button className="link" onClick={()=>toggle(!show)}>{msgText('workshop.meshAndMaterials')} <ChevronDown size={14}/></button>
   {show&&<><KeyVal k="文件大小">{$t(byteLabel(doc.model.bytes))}</KeyVal><KeyVal k="网格节点">{$t(String(m.nodes))}</KeyVal><KeyVal k="图像纹理">{$t(String(m.images))}</KeyVal>
   <KeyVal k="材质">{$t(String(m.materials.length))}</KeyVal>
   {m.materials.slice(0,60).map((q,i)=><div className="materialChip" key={i}><b>{$t(q.name||'材质 '+(i+1))}</b><small>{msgText('workshop.metal')} {$t(fmt(q.metal))}　{msgText('workshop.rough')} {$t(fmt(q.rough))}{(q.normal?'　'+msgText('workshop.normal'):$t(''))}{q.ao?'　AO':''}</small></div>)}</>}
  </Section>}
  {net&&!net.show&&<TraceInspector {...{net,act}}/>}
  <Section title={msgText('workshop.visibility')} action={<button className="link" onClick={()=>act('restore')}>{msgText('builder.showAll')}</button>}>
   <SearchBox value={q} onChange={set} placeholder={msgText('workshop.filterEntityIdAndName')}/>
   <div className="meshList">{list.slice(0,max).map(x=>{
    const muted=view.muted?.includes(x.id)||view.view==='inside'&&covers.includes(x.kind)
    return <div key={x.id} className={(view.target===x.id?'on ':'')+(muted?'muted':'')}><button type="button" title={$t(x.name)} onClick={()=>act('select',x.id)}><b>{x.id}</b><span>{$t(x.name)}</span></button>
    <IconBtn icon={Focus} label={'特写 '+x.id} onClick={()=>act('focus',x.id)}/><IconBtn icon={muted?EyeOff:Eye} label={'切换可见性 '+x.id} onClick={()=>act('mute',x.id)}/></div>
   })}{list.length>max&&<button className="link" onClick={()=>limit(max+120)}>{msgText('workshop.moreEntities')}</button>}</div>
  </Section>
  <Section title={msgText('workshop.photographyAndLighting')}><KeyVal k="等效焦距">67 mm</KeyVal><KeyVal k="影棚环境">{(view.ibl===null?msgText('workshop.loading'):(view.ibl?$t('HDR / PMREM'):msgText('workshop.backupLighting')))}</KeyVal>
   <KeyVal k="色调映射">PBR Neutral</KeyVal>
   {!view.hdr&&<Note>{msgText('workshop.currentDeviceUsesCompatibleRenderingScreenSpace')}</Note>}
  </Section>
 </Inspector>
}
function SignView({current,change,source,pick,author,setAuthor,capture,preview,openComparison}){
 const {doc,snap,policy,go,run,busy,notify}=useDesk()
 const [comment,note]=useState(''),[waiting,wait]=useState(false)
 const entries=Object.entries(policy.comparisons)
 const selected=doc.comparisons[current]
 const done=v=>doc.comparisons[v]?.digest===snap.audit.content
 const complete=entries.filter(([k])=>done(k)).length
 const refs=doc.sources.filter(s=>s.view===viewOf(current)&&s.format==='image')
 const disabled=busy||!source||!author.trim()||!comment.trim()||!preview||waiting
 const submit=async()=>{
  if(disabled)return
  wait(true)
  try{
   const bytes=await capture()
   const result=await run('compare',{source:source.id,view:current,by:author,note:comment,digest:snap.audit.content},bytes)
   if(result){
    note('')
    const next=entries.find(([v])=>v!==current&&!done(v))?.[0]
    if(next)change(next)
   }
  }catch(e){notify(e.message,'error')}
  finally{wait(false)}
 }
 return <Inspector title={msgText('workshop.perViewAcceptance')} tag={<Pill type={complete===8?'ok':''}>{$t(complete)} / 8</Pill>} footer={<div className="stack tight">
  <Button kind="primary" icon={Check} disabled={disabled} block onClick={submit}>{(waiting?msgText('workshop.rendering'):(done(current)?msgText('workshop.updateThisView'):msgText('workshop.saveAndApplyThisView')))}</Button>
  <Next label="查看交付检查"/></div>}>
  <Section title={$t(policy.comparisons[current])}>
   <div className="viewList">{entries.map(([v,title])=><button id={'check-'+v} className={current===v?'on':''} key={v} onClick={()=>change(v)}>
    {done(v)?<Check size={14}/>:<CircleDashed size={14}/>}{$t(title)}</button>)}</div>
   {source?<><ShortSource s={source}/><button className="link" onClick={openComparison}>{msgText('workshop.openComparisonSlider')} <ArrowRight size={13}/></button></>:
    <Note type="warn">{msgText('systems.missing')}{$t(policy.views[viewOf(current)])}{msgText('workshop.reference4')}<button className="link" onClick={()=>go('sources')}>{msgText('workshop.supplementOriginalImage')}</button></Note>}
   {refs.length>1&&<SourceSelect label="实物对照" filter={s=>refs.includes(s)} value={source?.id} onChange={pick}/>}
  </Section>
  {selected&&<Section title={(done(current)?msgText('workshop.lastReview'):msgText('workshop.compareWithExpired'))}>
   <img className="savedShot" src={projectUrl(doc.id,'shot/'+current+'?r='+snap.rev)} alt={msgText('workshop.originalAcceptanceScreenshot')}/>
   <p className="dim">{$t(selected.note)}</p><small className="subtle">{$t(selected.by)}　·　{$t(when(selected.at))}</small>
  </Section>}
  <Section title={msgText('workshop.recordConclusion')}>
   <Input label="核对人" value={author} onChange={setAuthor} placeholder={msgText('workshop.nameOrDesignation')}/>
   <Input textarea label="所见差异与结论" rows={4} value={comment} onChange={note} placeholder={msgText('workshop.verifyStructureProportionsMaterialsAndActionFeedback')}/>
   <p className="dim">{msgText('workshop.confirmThatTheCurrentViewMatchesThe')}</p>
  </Section>
 </Inspector>
}
function Wipe({data,close}){
 const [t,move]=useState(50),[mode,switchMode]=useState('wipe')
 const [scale,setScale]=useState(1),[dx,X]=useState(0),[dy,Y]=useState(0)
 useEffect(()=>()=>URL.revokeObjectURL(data.shot),[data.shot])
 return <Modal className="compareModal" title={msgText('workshop.realVsCandidateComparison')} onClose={close}>
  <div className="stack">
   <div className="flexRow"><Tabs value={mode} onChange={switchMode} options={{wipe:'滑动对照',pair:'并排查看'}}/>
    <button className="link" onClick={()=>{X(0);Y(0);setScale(1);move(50)}}>{msgText('workshop.revertPosition')}</button></div>
   <div className={'wipe '+mode}>
    <div><img src={data.source} alt={msgText('workshop.physicalReference')} style={{transform:'translate('+dx+'%,'+dy+'%) scale('+scale+')'}}/></div>
    <div style={mode==='wipe'?{clipPath:'inset(0 0 0 '+t+'%)'}:null}><img src={data.shot} alt={msgText('atlas.realTimeRendering')}/></div>
    <span>{msgText('workshop.reference2')}</span><span>{msgText('workshop.render')}</span>
    {mode==='wipe'&&<><b style={{left:t+'%'}}/><input aria-label={msgText('workshop.referencesAndModelSplitPosition')} min="0" max="100" step=".1" value={t} type="range" onChange={e=>move(+e.target.value)}/></>}
   </div>
   <div className="sliders">
    <label>{msgText('workshop.referenceSize')} <input value={scale} min=".3" max="3" step=".005" type="range" onChange={e=>setScale(+e.target.value)}/></label>
    <label>{msgText('workshop.horizontal')} <input value={dx} min="-75" max="75" step=".1" type="range" onChange={e=>X(+e.target.value)}/></label>
    <label>{msgText('fit.vertical')} <input value={dy} min="-75" max="75" step=".1" type="range" onChange={e=>Y(+e.target.value)}/></label>
   </div>
   <p className="dim">{msgText('workshop.dragTheBoundaryLineHereOnlyThe')}</p>
  </div>
 </Modal>
}
function Studio({open}){
 const visible=useVisible()
 const {doc,tab,target,snap,notify,busy,policy}=useDesk(),review=tab==='review'
 const stage=useRef(),node=useRef()
 const [view,status]=useState({view:'angle',amount:0,ev:0})
 const [setup,tune]=useState(false),[comparison,setComparison]=useState(),[issue,warn]=useState('')
 const [author,setAuthor]=useState('')
 const [arm,setArm]=useState(review&&Object.hasOwn(modes,target)?target:review?'front':target?.startsWith('net:')?'inside':'angle')
 const [refId,setRef]=useState('')
 const pending=useRef(arm)
 const data=useMemo(()=>withDisplay(payload(doc),snap.display),[snap.audit.content,snap.display?.edition])
 const im=doc.factory?.imprint
 const url=im?.model&&im.asset===doc.model.hash&&im.asset===doc.factory.receipt?.asset?'/api/factory/'+doc.id+'/print?hash='+im.model:projectUrl(doc.id,'model?hash='+doc.model.hash)
 const act=(...args)=>stage.current?.act(...args)
 const net=useTrace(view,act,review)
 const source=doc.sources.find(s=>s.id===refId&&s.format==='image'&&s.view===viewOf(arm))||doc.sources.find(s=>s.format==='image'&&!s.quarantine&&s.view===viewOf(arm))
 const ready=!!view.loaded&&view.progress==='ready'&&view.ibl!==null
 const change=m=>{pending.current=m;setArm(m);setRef('');act('view',m);tune(false)}
 useEffect(()=>{
  if(!visible){status(v=>({...v,loaded:false,progress:'loading'}));return}
  let mounted=true,initialized=false
  try{
   stage.current=mountStage(node.current,url,data,v=>{
    if(!mounted)return
    status(v)
    if(v.loaded&&!initialized){
     initialized=true
     if(target&&data.components.some(p=>p.id===target))act('focus',target)
     else act('view',pending.current)
    }
   })
  }catch(e){warn('此浏览器无法打开 WebGL 2。请启用硬件加速后重试。')}
  return ()=>{mounted=false;stage.current?.close();stage.current=null}
 },[url,snap.audit.content,data.edition,visible])
 useEffect(()=>{if(review&&Object.hasOwn(modes,target)&&target!==arm)change(target)},[target])
 const save=async()=>{try{saveFile(await stage.current.capture(),doc.id+'-'+view.view+'.png')}catch(e){notify(e.message,'error')}}
 const wipe=async()=>{
  if(!ready||!source)return
  const current=stage.current
  try{
   const bytes=await current.capture()
   if(current===stage.current)setComparison({source:docImage(doc.id,source),shot:URL.createObjectURL(bytes)})
  }
  catch(e){notify(e.message,'error')}
 }
 const error=issue||view.error
 const selected=doc.bom.parts.find(p=>p.id===view.target)
 const showModel=!(view.view==='inside'&&!data.components.some(p=>covers.includes(p.kind)))
 const suitable=ready&&view.view===arm&&(!review||view.clay===(arm==='clay')&&(arm==='explode'?view.amount>.1:view.amount===0))
 return <>
  <Main className="modelWork">
   <div className="modelBar">
    <PagedRow name="模型视角" className="views" current={review?arm:view.view}>{Object.entries(modes).map(([key,label])=><button key={key} aria-pressed={(review?arm:view.view)===key} onClick={()=>change(key)}>{$t(label)}</button>)}</PagedRow>
    <div className="actions"><IconBtn label="摄影设置" icon={SlidersHorizontal} active={setup} onClick={()=>tune(!setup)}/><IconBtn label="导出 PNG" icon={Camera} disabled={!ready} onClick={save}/></div>
   </div>
   <div className={'studioSurface'+(view.paper?' paperMode':'')}>
    <div className="studioCanvas" data-ready={ready} data-print={data.print?.model} data-finish={data.edition} ref={node}/>
    <TraceLayer net={net} stage={stage} ready={ready}/>
    <div className="mapRibbon"><div><small>{(doc.sandbox?msgText('workshop.calibrationCalibrationDrill'):msgText('workshop.studioCandidateModels'))}</small>
    <b>{$t(selected?.name||doc.identity.name)}</b></div>
    <div className="mapScale">{$t(doc.model.summary.size.join(' × '))} mm</div></div>
    {error?<div className="stageStatus" role="alert">{$t(error)}</div>:!view.loaded?<div className="stageStatus"><Spinner>{msgText('workshop.readGlbAndSceneMaterials')}</Spinner></div>:null}
    {setup&&<div className="pop studioOptions stack">
     <div className="flexRow"><b>{msgText('workshop.studioSetup')}</b><button className="link" onClick={()=>act('reset')}>{msgText('shell.reset')}</button></div>
     <div className="stack tight"><KeyVal k="曝光">{$t(fmt(view.ev,1))} EV</KeyVal><input aria-label={msgText('workshop.exposureAdjustment')} type="range" min="-2" max="2" step=".1" value={view.ev} onChange={e=>act('ev',e.target.value)}/></div>
     <Toggle checked={view.ao} disabled={!view.hdr} onChange={v=>act('ao',v)}>{msgText('workshop.contactShielding')}</Toggle>
     <Toggle checked={view.gi} disabled={!view.hdr} onChange={v=>act('gi',v)}>{msgText('atlas.screenSpaceIndirectLighting')}</Toggle>
     <Toggle checked={view.clay} onChange={v=>act('clay',v)}>{msgText('systems.removeTexture')}</Toggle>
     <Toggle checked={view.paper} onChange={v=>act('paper',v)}>{msgText('workshop.lightShadeStudio')}</Toggle>
    </div>}
    {review&&source&&<button className="compareThumb" aria-label={msgText('workshop.referenceSlider')} onClick={wipe} disabled={!ready}><img src={docImage(doc.id,source)} alt={msgText('workshop.realWorldReference')}/><span><ScanEye size={14}/>{msgText('workshop.referenceSlider')}</span></button>}
    {!review&&<div className="lensTag"><Aperture size={14}/>67 mm <i/>{view.ibl?'HDR':'STUDIO'} <i/>{$t(modes[view.view])}</div>}
    <div className="planeNav">
     <IconBtn label="拉远" onClick={()=>act('zoom',1.22)} icon={Minus}/><IconBtn label="靠近" onClick={()=>act('zoom',.81)} icon={Plus}/>
     <i/><IconBtn label="重置视图" onClick={()=>{if(review)change(arm);else act('reset')}} icon={RotateCcw}/>
    </div>
   </div>
   {review&&!suitable&&ready&&<Note type="warn">{msgText('workshop.viewHasDriftedFromTheCurrentVerify')}<button className="link" onClick={()=>change(arm)}>{msgText('workshop.restoreReviewView')}</button></Note>}
   <div className="modelFoot">
    <div className="explode"><Layers size={16}/><span>{msgText('builder.explode')}</span><input type="range" aria-label={msgText('workshop.disassemblyLevel')} min="0" max="1" step=".01" value={view.amount} onChange={e=>act('explode',e.target.value)}/><b>{Math.round(view.amount*100)}%</b></div>
    <span className="subtle">{(!showModel?msgText('workshop.unlabeledCasingPleaseVerifyInternalStructure'):(view.target?msgText('workshop.selectedDoubleClickForACloseUp', view.target):msgText('workshop.dragToRotateScrollToZoomDouble')))}</span>
   </div>
  </Main>
  {review?<SignView key={arm} current={arm} change={change} source={source} pick={setRef} author={author} setAuthor={setAuthor} preview={suitable} capture={()=>stage.current.capture()} openComparison={wipe}/>:<ModelInfo {...{view,act,open,net}}/>}
  {comparison&&<Wipe data={comparison} close={()=>setComparison(null)}/>}
 </>
}
export default function Model(){
 const {doc,tab,target}=useDesk(),[show,display]=useState(false)
 if(tab==='model'&&target==='proof')return <AssemblyProof/>
 const open=()=>display(true)
 return <>{doc.model?<Studio open={open}/>:<NoModel open={open}/>}{show&&<Importer close={()=>display(false)}/>}</>
}
