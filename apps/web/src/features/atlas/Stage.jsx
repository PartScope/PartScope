import LensControl from '../../shared/LensControl.jsx'
import {lensDefaults} from '@partscope/renderer/lens'
import { $t } from '@partscope/i18n'
import { useLocale } from '@partscope/i18n/react'
import {modelJSON} from '@partscope/renderer/remote'
import './shell.css'
import {PackageOpen,Package} from 'lucide-react'
import {CaseEditionSelect,CaseProfileSelect} from './CaseProfile.jsx'
import FinishPicker from '../FinishPicker.jsx'
import {productFinish} from '@partscope/fit/finishes'
import {microscope,microscopePart} from '@partscope/renderer/microscopy'
import {browseButtons} from '../../shared/navigation.js'
import React,{useState,useEffect,useRef} from 'react'
import {Aperture,ZoomIn,Box,Layers3,Maximize,Minimize,Plus,Minus,RotateCcw,Mouse,Orbit,Scan,ChevronDown,ArrowLeft,ArrowRight,X,Move3D,Focus,LocateFixed,Hand,MousePointer2,Microscope,Microchip} from 'lucide-react'
import {CpuLayers,SpreadControl} from './CpuLayers.jsx'
import {stagedExplosion} from '@partscope/renderer/studio/motion-space'
import {EmitterMap} from './EmitterMap.jsx'
import {ContactFaces,contactGauge} from './ContactFaces.jsx'
import {PrintReview} from './PrintReview.jsx'
import PackageCompare from './PackageCompare.jsx'
import {atlas} from '@partscope/renderer/studio/rgb-atlas'
import {lampProfile} from '@partscope/renderer/studio/skillLight'
import {Grid3X3} from 'lucide-react'
import {PixelEditor,usePixelScreen} from '../PixelDisplay.jsx'
import {RGBPanel} from './RGBPanel.jsx'
import {recall,remember} from '@partscope/renderer/studio/rgb-preset'
import {asset} from '../../platform/preview.js'
import {SitePicker} from './SitePicker.jsx'
import {siteGroup,resolveSite} from '@partscope/renderer/chip-sites'
import {insertAt} from '@partscope/fit/cooling'
import {CoolingDock} from './CoolingDock.jsx'
import {storedCoolerModule,saveCoolerModule} from './cooler-module.js'
import {FanControl} from './FanControl.jsx'
import {castingFor} from '@partscope/renderer/resources'
import {Footprints} from './Footprints.jsx'
import {Fabric,LaneDrawing,MapButton,RouteControl} from './Fabric.jsx'
import {profileFor,indexFor} from '@partscope/renderer/boards'
import {sessionFor,stateFor,accepts} from '@partscope/renderer/boards/board'
import {planForView} from '@partscope/renderer/boards/trace-layout'
import {powerStep} from '@partscope/renderer/power-path'
import {HiddenParts,PartEye} from './PartVisibility.jsx'
import {PowerPath} from './PowerPath.jsx'
import {Network as PowerIcon} from 'lucide-react'
const PowerAtlas=React.lazy(()=>import('./power/PowerAtlas.jsx'))

export function IconBtn({title,children,className='',...props}){
 return <button className={'icon '+className} type="button" aria-label={$t(title)} title={$t(title)} {...props}>{children}</button>
}
function DieScrub({drive,cut,onCut,deck=false}){
 if(deck){
  const count=drive.decks
  return <div className="dieScrub deckScrub" role="group" aria-label={$t("介质层选择")}>
   <span>{$t("阵列层")}</span>
   {[0,...Array.from({length:count},(_,i)=>i+1)].map(v=><button key={v} aria-label={$t(v?'第 '+v+' 层':'全部阵列')} aria-pressed={cut===v} onClick={()=>onCut(v)}>{$t(v||'全部')}</button>)}
  </div>
 }
 const total=drive.dies,value=cut||total
 const density=drive.bits>=1024?drive.bits/1024+' Tb':drive.bits+' Gb'
 return <div className="dieScrub" data-dies={value}>
  <label><span>{$t(cut?'第 '+value+' 片':'共 '+total+' 片')}<small>{$t(drive.bits?' × '+density:'')}</small></span>
   <input type="range" min={1} max={total} value={value} aria-label={$t("从基板向上显示的裸片数")}
    aria-valuetext={$t(value+' 片，共 '+total+' 片')} onChange={e=>onCut(+e.target.value)}/></label>
  <button onClick={()=>onCut(cut?0:total)}>{$t(cut?'全部展开':'移开封盖')}</button>
 </div>
}
export function Stage(props){
 const {p,active=true}=props
 const [load,receive]=useState()
 const [retry,again]=useState(0)
 useEffect(()=>{
  if(!active||!p.viewerUrl){receive(null);return}
  const ctl=new AbortController()
  modelJSON(p.viewerUrl,ctl.signal).then(d=>{
   if(d.data?.id!==p.id)throw Error('分件资料与所选产品不符')
   if(!ctl.signal.aborted)receive({source:p,entry:{...p,...d}})
  }).catch(e=>{if(!ctl.signal.aborted)receive({source:p,error:e.message})})
  return()=>ctl.abort()
 },[p,active,retry])
 if(p.viewerUrl&&(!load?.entry||load.source!==p))return <section className="stage">
  <div className="packageLoading" role="status">{load?.source===p&&load.error?
   <span className="stageError">{$t(load.error)}<button onClick={()=>{receive(null);again(n=>n+1)}}>{$t("重试")}</button></span>:<span>{$t("正在载入分件…")}</span>}</div></section>
 return <BoundStage {...props} p={p.viewerUrl?load.entry:p}/>
}
function BoundStage({active=true,caseLayout,chooseProfile,chooseEdition,shellLayout,chooseShell,pickedInsert,changeInsert,visibility,p,selected:requested,setSelected,siteIndex=0,full,setFull,initialLabels=true,onLens,pickedFinish,changeFinish,bayPicker,plate:metalwork}){
 const layout=caseLayout||shellLayout
 const selected=shellLayout?.blocked(requested)?-1:requested
 const [explode,setExplode]=useState(false),[labels,setLabels]=useState(initialLabels),[hover,setHover]=useState(-1)
 const [readingPower,readPower]=useState(false)
 const [attempt,reload]=useState(0)
 const [compatibility,setCompatibility]=useState(null)
 const [cpuSpread,setCpuSpread]=useState(100)
 const [bare,setBare]=useState(false),[length,setLength]=useState(0)
 const [wireless,setWireless]=useState(null)
 const [operation,setOperation]=useState(null)
 const [spinning,setSpinning]=useState(false)
 const [limit,setLimit]=useState(null)
 const [insert,chooseInsert]=useState(null)
 const [pace,changePace]=useState(1)
 const inserts=caseLayout?caseLayout.inserts:p.data?.inserts
 const remembered=React.useMemo(()=>storedCoolerModule(p,inserts),[p,inserts])
 const insertId=changeInsert?pickedInsert:insert?.product===p.id?insert.id:remembered
 const selectInsert=changeInsert||(id=>{
   chooseInsert({id,product:p.id})
   saveCoolerModule(p,inserts,id)
 })
 const {current:installed,hidden:away}=insertAt(inserts,insertId,p.detail?.[selected]?.id)
 const hubs=p.data?.rotors
 const visibleRotor=id=>!layout?.hidden.has(id)&&!away.includes(id)
 const demo=hubs?.filter(r=>(!r.module||r.module===installed?.id)&&(!layout||r.ids.some(visibleRotor)))
 const shafts=demo?.flatMap(r=>r.ids)||p.spin
 const driven=layout||installed?shafts?.filter(visibleRotor):shafts
 const spin=layout||installed?driven:p.spin
 const [storageBus,chooseBus]=useState('')
 const showBuses=p.drive?.hybrid&&selected===p.buses
 const steps=p.selector?.modes||p.fan?.modes||p.fan?.curve
 const fanLimit=limit?.id===p.id?limit.value:(steps?.length||1)-1
 const changeLimit=value=>{
  setLimit({id:p.id,value})
  setSpinning(!!steps[value][1])
 }
 const [side,setSide]=useState('normal')
 const [slice,setSlice]=useState(null)
 const cartridge=!!p.fan&&selected===6
 const deck=p.drive?.decks&&selected===p.deck
 const lenses=microscope(p)?.dies||[]
 const firstLens=lenses.find(d=>microscopePart(p,d)===selected)||lenses[0]
 const diagramLens=firstLens?.kind==='architecture'
 const lensName=diagramLens?'架构图':'显微图'
 const lensTitle=(firstLens?.relationship==='comparison'?'同代参考':'')+lensName+'与功能分区'
 const section=deck||p.drive?.dies&&selected===p.stack
 const dieCut=section&&slice?.product===p.id&&slice?.part===selected?slice.value:0
 const rotating=p.type===5||p.type===2&&p.rotating!==false||!!spin?.length
 const def=profileFor(p),packed=!!p.assembly||def?.engine==='glb'
 const [choices,choose]=useState(null),[loads,setLoads]=useState(0)
 const [usbModes,configureUSB]=useState(null)
 const [disabled,switchDevices]=useState({})
 const [inspectMux,setInspectMux]=useState('')
 const [partView,setPartView]=useState(null),[memoryMode,setMemoryMode]=useState(def?.memory.topologies[0]),[channel,setChannel]=useState('')
 const [menu,setMenu]=useState(false),[fallback,setFallback]=useState(false),[timer,setTimer]=useState(-1)
 const pixel=usePixelScreen(p.id,p.rig?.info?.pixelDisplay||p.chassis?.pixelDisplay)
 const rgbId=lampProfile(p.data,atlas)||p.assembly?.lighting?.profile||p.id
 const [ink,showInk]=useState(false),[sample,sampleFor]=useState('')
 const plates=p.data?.skill?.packages||[]
 const plate=plates.find(q=>q.parts.includes(p.detail?.[selected]?.id))
 useEffect(()=>{sampleFor('');showInk(false)},[p])
 useEffect(()=>{if(sample&&sample!==plate?.id)sampleFor('')},[plate?.id,sample])
 const [stored,saveOk]=useState(true),[rgbUI,toggleRGB]=useState(false),[ident,highlight]=useState(null)
 const [lightPoint,locate]=useState(null)
 const [edgeFace,setEdgeFace]=useState('front')
 const [mountedEdge,setMountedEdge]=useState(null)
 const contactView=p.assembly?p.assembly.areas?.[selected]?.id==='interface'&&contactGauge(p.assembly)
   :mountedEdge?.product===p.id&&mountedEdge.index===selected&&mountedEdge.gauge
 const [lamp,setLamp]=useState(()=>recall(rgbId))
 const lighting=lamp?.id===rgbId?lamp:recall(rgbId)
 const reframeDesk=React.useCallback(()=>viewer.current?.schedule(),[])
 const closeRGB=()=>{toggleRGB(false);highlight(null)}
 const setLighting=v=>{setLamp(v);saveOk(remember(v))}
 const [lightUI,showLight]=useState(false),[fx,setFx]=useState({ao:true,gi:true,rgb:true,clay:false,paper:false,ev:0,yaw:0})
 const [readiness,ready]=useState('loading'),[fail,warning]=useState(''),[hole,setHole]=useState(0)
 const locale=useLocale()
 const modelLabel=$t(p.name+' 交互模型。方向键旋转，加减缩放，Home 复位。')
 useEffect(()=>{
  if(readiness==='ready')root.current?.querySelector('.packageHost canvas')?.setAttribute('aria-label',modelLabel)
 },[locale,readiness,modelLabel])
 const root=useRef(),viewer=useRef(),state=useRef({explode,selected}),pickRef=useRef()
 const model=state.current
 const lensDefault=packed?lensDefaults.studio:lensDefaults.atlas
 const [focal,changeFocal]=useState()
 model.focal=focal??lensDefault
 model.hiddenParts=visibility?.hidden
 const [bayStatus,setBayStatus]=useState(null)
 const [bayAttempt,retryBay]=useState(0)
 // A socket can be chosen before this card's viewer metadata arrives.
 const lastFocus=useRef(bayPicker?.card?0:bayPicker?.viewRevision??bayPicker?.focusRevision??0)
 model.bayDrives=React.useMemo(()=>bayPicker&&bayPicker.units.map(({key,tray,row})=>{
   const product=row.product
   const src=row.id+'@'+(product?._bundle?.version||'spec')
   return {key,src,seat:tray,info:row.info,product:product&&{
    id:product.id,type:product.type,viewerUrl:product.viewerUrl,modelUrl:product.modelUrl,
    fitUrl:product.fitUrl,assemblyUrl:product.assemblyUrl,assembly:product.assembly,rig:product.rig,
   }}
 }),[bayPicker?.units,bayAttempt])
 model.plate=metalwork
 model.caseProfile=caseLayout?.active.id
 model.caseEdition=caseLayout?.edition?.id
 model.shellHidden=shellLayout?.bare?shellLayout.hidden:undefined
 model.bayAttempt=bayAttempt
 model.cardBays=bayPicker?.card
 model.trayBank=bayPicker?.seats.map(s=>s.tray)
 model.activeTray=bayPicker?.active
 const [sampleFinish,chooseSurface]=useState()
 model.finish=productFinish(p,caseLayout?.edition?.finish??(changeFinish?pickedFinish:sampleFinish))
 const cpuDies=p.type===1&&p.scene&&p.detail?.flatMap((d,index)=>d.kind==='die'?[{id:d.id,label:d.label||d.title||d.id,index}]:[])
 const hasDies=!!cpuDies?.length
 const staged=React.useMemo(()=>stagedExplosion(p.data),[p.data?.components])
 model.labels=labels
 model.cpuSpread=(hasDies&&side==='explode'||staged&&explode)&&selected<0?cpuSpread/100:undefined
 model.sample=sample===plate?.id?sample:null
 const cluster=siteGroup(p,selected)
 const site=resolveSite(p,selected,siteIndex)
 model.site=site
 model.dieCut=deck?0:dieCut
 model.deckCut=deck?dieCut:0
 model.branch=showBuses?storageBus:''
 model.bearingLift=cartridge&&slice?.product===p.id?slice.value:0
 model.recipe=fx.recipe??def?.lighting?.initial??(packed?'gold':undefined)
 const item=def?.parts[selected]
 const single=def?.drives.find(c=>c.part===item?.id)
 const groupMode=item?.group||''
 const kind=item?.trace||''
 const activeView=partView?.product===p.id&&partView.part===selected?partView:null
 const electrical=!fallback&&activeView?.power&&powerStep(p.power,activeView.power,activeView.whole)
 model.power=electrical||null
 const socket=p.data?.skill?.boardPoses?.sockets?.[item?.id]
 model.socketMode=socket&&activeView?.socketMode||''
 const vram=selected>=0&&p.partSets?.find(s=>['micron-d8bzf','gddr7-fbga266'].includes(s.stock)&&s.indices.includes(selected))
 const kpa=vram?.stock==='micron-d8bzf'
 const core=p.kind==='gpu'&&selected>=0&&selected===p.targets?.core
 model.vramMode=(core||vram)&&activeView?.vram||''
 const setVram=v=>v===model.vramMode?doIt('focus'):setPartView({product:p.id,part:selected,vram:v})
 // Only the explicit map button opens the diagram. The existing camera and
 // selected part stay mounted behind it, regardless of platform changes.
 const directTrace=!!kind&&!item?.bank&&(['cpu','pch','m2all','ram','sata','pcie','peg','peg2','lower','lower2','slim'].includes(kind)||def.routes?.slim?.includes(kind))
 const screen=fallback||!item?'':activeView?.mode||(directTrace?'tracks':'macro')
 const diagram=!!activeView?.diagram&&!fallback,tracking=screen==='tracks'
 const show=(mode,diagram=false,part=selected,branch=part===selected?activeView?.branch:'')=>setPartView({product:p.id,part,mode,diagram,branch})
 const usb=usbModes??def?.usb.map(id=>def.usb.includes(item?.id)&&id!==item.id?'off':'data')
 const session=def?sessionFor(def,{values:choices||def.auto?.[kind],disabled,usb,memoryMode,channel,loads}):null
 const update=(k,v)=>choose(stateFor(def,{...session.values,[k]:v},k).when)
 const autoExplode=!!groupMode&&!single
 const naked=!!def&&bare&&!groupMode&&!explode&&(selected<0||item?.view==='under')
 Object.assign(model,fx,{selected,groupMode,bare:naked,explode:autoExplode||(!item&&explode),length:single&&!accepts(single,length)?0:length})
 const emitters=p.assembly?.lighting
 const diodeView=emitters&&emitters.surfaces.some(s=>s.kind==='led'&&s.part===p.assembly.areas[selected]?.part)
 model.edgeFace=contactView?edgeFace:null
 model.lightPoint=diodeView&&lightPoint?.product===p.id?lightPoint?.part:null
 model.lighting=lighting;model.identify=ident
 if(lighting)model.rgb=lighting.power
 model.tracking=tracking?kind:''
 model.screen=screen
 model.pixelScreen=pixel?{spec:pixel.spec,program:pixel.program}:null
 model.side=side;model.hole=hole;model.diagram=diagram||readingPower
 model.uncovered=!!electrical||!!p.type&&side==='inside'&&selected===-1&&!explode
 const inspectFans=p.rotorViews?.includes(selected)||spin?.includes(p.detail?.[selected]?.id)
 // Park non-selected hardware even when it is shared across all case layouts.
 model.inserts=installed?.ids
 model.caseInsert=caseLayout&&installed&&installed.id!==inserts.default?{stock:inserts.options.find(o=>o.id===inserts.default).ids,chosen:installed.ids}:null
 model.insertHidden=away
 model.insertId=installed?.id
 model.fanLimit=fanLimit
 model.spinRatio=steps?steps[fanLimit][1]/(p.selector||p.fan).operating:hubs?pace:1
 model.spinning=rotating&&spinning&&model.spinRatio>0&&!model.uncovered&&(selected===-1||inspectFans)
 if(p.type!==0&&selected>=0)model.explode=false
 const impellers=screen==='macro'&&def?.shots?.[item?.id]?.main?.rotors
 model.rotors=model.spinning&&spin&&side!=='explode'?driven:spinning&&impellers&&!diagram?impellers:null
 model.selector=p.selector?{[p.selector.selector]:[p.selector.travel[fanLimit],0,0]}:undefined
 const linkage=screen==='macro'&&def?.shots?.[item?.id]?.main?.linkage
 model.joint=linkage&&operation?.part===selected?operation.at:0
 const wifiDetail=screen==='macro'&&['wifiCard','wifiSlot'].includes(item?.kind)
 model.wifiView=wifiDetail?(wireless?.part===selected?wireless.mode:item.kind==='wifiSlot'?'out':'open'):''
 model.plan=tracking?planForView(session,kind,model.length,activeView?.branch):null
 model.mux=tracking&&model.plan.gates.find(g=>g.id===inspectMux&&g.part&&!g.muted)||null
 const inspect=id=>setInspectMux(model.mux?.id===id?'':id)
 if(tracking)model.explode=!!(groupMode&&!single&&!model.mux)
 const doIt=id=>viewer.current?.action(id)
 const pick=(i,slot,n=0)=>{if(layout?.blocked(i))return;setSelected(i,n);if(i>=0)setLabels(true);setPartView(null);setHole(0);setSide('normal');setChannel(slot||'')}
 const selectPower=(id,whole=false)=>{
  setSpinning(false);setExplode(false);setMenu(false);showLight(false);closeRGB()
  setPartView({product:p.id,part:selected,power:id,whole})
 }
 const endPower=()=>setPartView(null)
 const openPower=()=>{setMenu(false);showLight(false);setSpinning(false);readPower(true)}
 pickRef.current=pick
 useEffect(()=>{
   if(!bayPicker||selected<0)return
   const id=p.detail?.[selected]?.id
   if(id&&id!==bayPicker.active&&bayPicker.seats.some(s=>s.key===id||s.tray.members?.includes(id)))
     bayPicker.focus(id)
 },[p,selected])
 const open=()=>{show(screen,true);setMenu(false);showLight(false)}
 const closeMap=()=>{
  show(screen)
  requestAnimationFrame(()=>root.current?.querySelector('.mapBtn')?.focus({preventScroll:true}))
 }
 const goTo=(i,mode,slot,key)=>{choose(session.values);if(i!==selected)pick(i,slot);else if(slot)setChannel(slot);setInspectMux('');show(mode,false,i,key)}
 const controls={kind,selected,session,inspect,mux:model.mux,switchDevice:k=>switchDevices({...disabled,[k]:!disabled[k]}),update,setLoads,configureUSB,full,setFull,open,select:i=>{choose(session.values);pick(i)},
   activeLink:model.plan?.selectedLink||(model.plan?.branch?.value==='slim'||kind==='slim'?'slim':''),
   branch:key=>{setInspectMux('');show('tracks',false,selected,key)},
   follow:(i,key)=>goTo(i,'tracks',key==='a'?'A':key==='b'?'B':'',def.hubs.some(h=>h.key===key)?'':key),
   locate:i=>goTo(i,'macro'),macro:()=>show('macro'),close:()=>pick(-1),trace:()=>show('tracks')}
 useEffect(()=>{
  if(!active){ready('loading');return}
  setHover(-1);setTimer(-1);setMenu(false)
  if(model.productId!==p.id){
   model.productId=p.id
   setBare(false);setExplode(false);setSpinning(false);setLimit(null);changePace(1);chooseInsert(null);setSide('normal')
  }
  if(model.type!==p.type){model.transform=null;model.type=p.type}
  const choosePart=(...args)=>pickRef.current(...args)
  const ctl=new AbortController()
  const {signal}=ctl
  ready('loading');warning('');setFallback(false)
  let v
  const threadFallback=compatibility===p?undefined:()=>{if(!signal.aborted)setCompatibility(p)}
  async function initialize(){
   if(packed){
    const [{mountPackage},loaded]=await Promise.all([import('@partscope/renderer/boards/package-view'),p.assembly&&!p.scene?import('./assembly-catalog.js').then(m=>m.readAssembly(p,signal)):null])
    if(signal.aborted)return
    const item=loaded?{...p,modelUrl:loaded.print?.url||p.modelUrl,data:{id:p.id,hash:loaded.print?.model||p.assembly.hash,dimensions:p.assembly,print:loaded.print,lighting:loaded.lighting,spin:p.spin,finishes:loaded.finishes,components:loaded.components}}:p
    v=mountPackage(root.current,item,model,choosePart,setHover,o=>{
     if(signal.aborted)return
     if(o.trayStatus)setBayStatus(old=>old&&old.serial===o.trayStatus.serial?old:o.trayStatus)
     if(o.error){warning(o.error);setFallback(true)}
     ready(o.progress==='ready'?'ready':'loading')
    },threadFallback)
   }else{
    const firstFrame=()=>{if(!signal.aborted)ready('ready')}
    const preview=threadFallback&&await import('@partscope/renderer/studio/preview-host')
    if(signal.aborted)return
    if(preview?.canIsolate()){
      v=preview.isolatedView(root.current,p,model,choosePart,setHover,firstFrame,threadFallback,groups=>{if(!signal.aborted)visibility?.bind(groups)})
    }else{
      const [{mountView},kit,casting]=await Promise.all([import('@partscope/renderer/viewer'),p.type?import('@partscope/renderer/recipes'):null,castingFor(p,signal)])
      if(signal.aborted)return
      v=mountView(root.current,p,model,choosePart,setHover,kit||{},casting,firstFrame)
    }
   }
   if(v?.visibilityGroups)visibility?.bind(v.visibilityGroups)
   setMountedEdge(v?.contact?{product:p.id,...v.contact}:null)
   setFallback(!v);viewer.current=v
  }
  initialize().catch(e=>{
   if(signal.aborted)return
   warning(e.message);setFallback(true);console.error('PartScope model',e)
  })
  return ()=>{ctl.abort();viewer.current=null;v?.destroy()}
 },[p,active,compatibility,attempt])
 useEffect(()=>{
   const request=bayPicker?.viewRevision??bayPicker?.focusRevision
   if(!request||request===lastFocus.current)return
   lastFocus.current=request
   if(bayPicker.viewRequest==='trays'){
     if(selected>=0||side!=='trays')view('trays')
     return
   }
   const index=p.detail?.findIndex(part=>part.id===bayPicker.activeTray?.id)
   if(index>=0&&selected!==index)pick(index)
 },[bayPicker?.viewRevision,bayPicker?.focusRevision,p])
 useEffect(()=>{viewer.current?.refreshOptics?.(p.optics)},[p,p.optics,active])
 useEffect(()=>{viewer.current?.schedule()},[explode,selected,siteIndex,labels,full,fx,bare,length,partView,choices,memoryMode,channel,usbModes,loads,disabled,wireless,spinning,side,hole,inspectMux,operation,fanLimit,lamp,ident,rgbUI,pixel?.program,lightPoint,model.edgeFace,model.sample,cpuSpread,readingPower,model.insertId,pace,model.finish?.id])
 useEffect(()=>{viewer.current?.schedule()},[model.focal,dieCut,model.bearingLift,model.branch,model.bayDrives,model.caseProfile,model.caseEdition,shellLayout?.bare,metalwork,model.hiddenParts])
 useEffect(()=>{chooseBus('')},[p,selected])
 useEffect(()=>{if(!section&&!cartridge)setSlice(null)},[section,cartridge])
 useEffect(()=>{
  setPartView(v=>v?.product===p.id&&v.part===selected?v:null)
  setEdgeFace('front');setWireless(null);setOperation(null);locate(null);highlight(null);if(packed)setSpinning(false);setHole(0);setInspectMux('')
  setLength(0);if(kind!=='ram')setChannel('');if(def?.usb.includes(item?.id))configureUSB(null)
  if(selected>=0)setLabels(true)
 },[p,selected])
 useEffect(()=>{
  const h=setTimeout(()=>setTimer(hover),hover<0?0:350)
  return ()=>clearTimeout(h)
 },[hover])
 useEffect(()=>{const key=e=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')&&root.current?.getClientRects().length&&!root.current.closest('[inert]')){
  if(diagram)closeMap();else if(electrical)endPower();else if(rgbUI)closeRGB();else if(model.mux)setInspectMux('');else if(lightUI)showLight(false);else if(menu)setMenu(false);else if(selected!==-1)pick(-1);else setFull(false)
 }};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[menu,selected,lightUI,rgbUI,diagram,screen,!!electrical,model.mux?.id])
 useEffect(()=>{if(layout&&!rotating)setSpinning(false)},[model.caseProfile,model.caseEdition,shellLayout?.bare,rotating])
 const focusedInsert=caseLayout&&installed?.ids.includes(p.detail?.[selected]?.id)?installed.id:null
 useEffect(()=>{if(focusedInsert)selectInsert(focusedInsert)},[p.id,focusedInsert])
 useEffect(()=>{setHover(-1);setTimer(-1)},[model.caseProfile,model.caseEdition,model.caseInsert?.chosen,model.insertId,shellLayout?.bare])
 const step=delta=>visibility?.step(selected,delta)??layout?.step(selected,delta)??(selected+p.parts.length+delta)%p.parts.length
 const current=electrical?-1:selected>=0?selected:labels&&!layout?.blocked(timer)&&!visibility?.isHidden(timer)?timer:-1
 const detail=def?.parts[current]||p.detail?.[current]
 const peerSet=p.partSets?.find(s=>s.root===selected||s.indices.includes(selected))
 const faces=peerSet?.banks&&p.partSets.filter(s=>s.banks&&s.stock===peerSet.stock)
 const frontOnly=p.assembly?.coverage==='front-envelope'
 const envelope=!!(frontOnly||p.assembly?.exterior||p.drive?.inferred)
 const mode=electrical?'power':p.type!==0?(selected>=0?'detail':side):item?.view==='rear'?'io':item?.view==='back'?'back':model.explode?'explode':naked||item?.view==='under'?'bare':'normal'
 const view=k=>{
   if(frontOnly&&k==='back'||envelope&&['inside','explode'].includes(k))return
   setHover(-1);setTimer(-1);setMenu(false)
   if(p.type!==0){
    if(k==='explode')setCpuSpread(100)
    pick(-1);setSide(k);setExplode(k==='explode');if(k==='inside'||k==='trays')setSpinning(false)
    doIt(k==='back'||k==='inside'&&p.insideBack?'back':'reset');return
   }
   if(staged&&k==='explode')setCpuSpread(100)
   setBare(k==='bare');setExplode(k==='explode')
   if(def&&['back','io','ioBack'].includes(k))pick(indexFor(def,k))
   else{pick(-1);setSide(k);doIt(k==='front'?'front':'reset')}
 }
 const markerName=(n,i)=>{
   if(bayPicker&&mode==='trays'){
     const id=p.detail?.[i]?.id,seat=bayPicker.seats.find(s=>s.key===id)
     if(seat){
       const row=bayPicker.units.find(u=>u.key===id)?.row
       return (bayPicker.card?id.toUpperCase():seat.index+1)+' · '+(row?row.name.split(' · ')[0].replace(/\s+[\d.]+\s*(TB|GB)(?:\s+E[13]\.S)?$/i,''):'空位')
     }
   }
   return def?.markers?.find(m=>m.part===def.parts[i]?.id)?.label||n
 }
 const showDies=hasDies&&!fallback&&selected<0&&['inside','explode'].includes(mode)
 const finishPicker=!fallback&&!diagram&&!rgbUI&&!lightUI&&model.finish&&<FinishPicker place="stageFinish" spec={p.rig.finishes} value={model.finish.id} change={changeFinish||chooseSurface}/>
 const showSpread=staged&&!showDies&&!fallback&&selected<0&&mode==='explode'
 return <section data-shell-off={shellLayout?.bare} data-case-profile={model.caseProfile} data-case-edition={model.caseEdition} data-insert-id={model.insertId} data-rotors={model.rotors?.join(' ')} data-plate={p.rig?.info?.brackets?metalwork:undefined} data-bay-loaded={bayStatus?.ready.join(' ')} data-bay-drives={bayStatus?.drives?.join(' ')} data-bay-displaced={bayStatus?.displaced?.join(' ')} data-product={p.id} data-stage={fallback?'fallback':readiness} data-version={p._bundle?.version} className={'stage '+(full?'immersive ':'')+(fx.paper?'paper ':'')+(explode?'exploded ':'')+(tracking?'tracking':'')} ref={root} data-board={def?.id} data-site={site?.n} data-chip-side={site?(site.back?'back':'front'):undefined} data-component={p.type&&selected>=0?selected:undefined} data-view={diagram?'map':tracking?'tracks':item?'macro':mode} data-ready={active&&readiness==='ready'} data-selected={item?.id??(bayPicker?p.detail?.[selected]?.id:undefined)} aria-label={$t("交互式硬件模型")} onPointerDown={e=>{if(menu&&!e.target.closest('.cam'))setMenu(false);if(lightUI&&!e.target.closest('.tools'))showLight(false)}}>
  <div className="gridpaper"></div>
  {ink&&plates.length>0&&<PackageCompare plates={plates} start={plate?.id} sampling={model.sample} close={()=>showInk(false)} showModel={(chosen,asSample)=>{
    const index=chosen.parts.includes(p.detail?.[selected]?.id)?selected:p.detail?.findIndex(q=>chosen.parts.includes(q.id))
    if(index>=0)pick(index)
    sampleFor(asSample?chosen.id:'')
    showInk(false)
  }}/>} 
  <div className="shadow"></div>
  {!fallback&&!envelope&&!electrical&&['inside','explode','bare'].includes(mode)&&p.modelReview?.inside&&<small className="sectionBasis frosted modelBasis">{$t(p.modelReview.inside)}</small>}
  {!fallback&&envelope&&<small className="sectionBasis frosted">{$t(frontOnly?'仅核实正面外形 · 背面待补充':'外观模型 · 内部布局未核实')}</small>}
  {!fallback&&!envelope&&p.drive?.visiblePackages&&(mode==='inside'||mode==='explode')&&<small className="sectionBasis frosted">{$t("按单面拆解照重建，另一面未核实")}</small>}
  {packed?<div className="packageHost" inert={diagram}/>:active&&<canvas key={p.id+attempt+(compatibility===p?'-local':'-worker')} inert={diagram} tabIndex={0} role="img" aria-label={$t(p.name+' 交互示意模型。方向键旋转，加减缩放，Home 复位。')}></canvas>}
  {active&&readiness==='loading'&&!fallback&&<div className="packageLoading" role="status">{(!p.trial||p.cover)&&<img src={asset(p)} alt=""/>}<span>{$t("正在装配模型…")}</span></div>}
  {bayPicker&&!fallback&&readiness==='ready'&&(bayStatus?.failed.length>0||bayStatus?.pending>0)&&<div className="bayProgress frosted" role="status">
    {bayStatus.pending>0&&<span>{$t("正在装入")} {$t(bayStatus.pending)} {$t("块盘…")}</span>}
    {bayStatus.failed.length>0&&<><span>{bayStatus.failed.length} {$t("块盘未能显示")}</span><button onClick={()=>retryBay(n=>n+1)}>{$t("重试")}</button></>}
  </div>}
  {fallback&&<div className="fallback">{(!p.trial||p.cover)&&<img alt={$t(p.name)} src={asset(p)}/>}<p className="stageError" role="alert">{$t(fail||'WebGL 暂不可用。')} {$t("可在部件列表中查询标注。")}<button onClick={()=>reload(n=>n+1)}>{$t("重试")}</button></p></div>}
  {item?.kind==='mounts'&&!fallback&&<svg className="mountOverlay">{def.mounts.filter(q=>!hole||q.n===hole).map(q=><g key={q.n} data-bore={q.n} onClick={()=>setHole(q.n)}><circle r="11"/><text x="15" y="4">{$t(String(q.n).padStart(2,'0'))}</text></g>)}</svg>}
  {tracking&&<LaneDrawing plan={model.plan} inspect={inspect} mux={model.mux} trace={key=>kind==='cpu'?controls.branch(key):controls.follow(indexFor(def,session.edges[key].part),key)}/>}
  {groupMode&&!model.mux&&labels&&!fallback&&<Footprints session={session} visibility={visibility} selected={selected} focus={()=>doIt('focus')} mode={groupMode} single={single} length={model.length} setLength={setLength} select={pick} tracking={tracking} channel={channel} setChannel={setChannel} onTrace={controls.trace} onMap={open} diagram={diagram}/>}
  {tracking&&<RouteControl visibility={visibility} {...controls} diagram={diagram} plan={model.plan} {...{memoryMode,setMemoryMode,channel,setChannel,length:model.length,setLength,single}}/>}
  {electrical&&<PowerPath p={p} step={electrical} onStep={selectPower} close={endPower} pick={pick} openPower={openPower}/>}
  {readingPower&&p.type===6&&<React.Suspense fallback={<div className="architectureWait" role="status">{$t("正在打开架构图…")}</div>}>
   <PowerAtlas p={p} initial={electrical?.node?.id||p.power?.nodes.find(q=>q.parts.includes(p.detail?.[selected]?.id))?.id}
     close={()=>readPower(false)}
     locate={!fallback&&p.power?(id,whole)=>{readPower(false);selectPower(id,whole)}:null}
     pick={i=>{readPower(false);pick(i)}}/>
  </React.Suspense>}
  {fallback&&p.type===6&&<button className="powerFallback" onClick={openPower}>{$t("电源架构图")}</button>}
  <div className={'annotations '+(readiness==='loading'||!labels||fallback||groupMode||naked||tracking||diagram||rgbUI||electrical?'off':'')}>
   <svg width="100%" height="100%">{p.parts.map(([n],i)=><polyline key={i} className={'connector '+(selected===i||hover===i?'hot':'')}/>)}</svg>
   {p.parts.map(([n],i)=><button key={i} className={'pin '+(selected===i||hover===i?'hot':'')} data-omitted={visibility?.isHidden(i)||undefined} aria-label={$t('查看'+n)} aria-pressed={selected===i}
    onPointerEnter={e=>{if(e.pointerType==='mouse')setHover(i)}} onPointerLeave={()=>setHover(-1)}
    onClick={()=>pick(i===selected?-1:i)}><i aria-hidden="true"/><span>{$t(markerName(n,i))}</span></button>)}
  </div>
  {!caseLayout&&finishPicker}
  {!fallback&&<div className="stageTop" inert={diagram} data-case-finish={caseLayout&&model.finish?.id}>
   <div role="group" aria-label={$t("模型视图")} onKeyDown={browseButtons} className={'seg frosted'+(p.chassis?' caseViews':'')}><button aria-pressed={mode==='normal'} onClick={()=>view('normal')}><Box/>{$t("3D 视图")}</button>{!envelope&&<button aria-pressed={mode==='explode'} onClick={()=>view('explode')}><Layers3/>{$t("爆炸视图")}</button>}
    {!!p.type&&<>
     {!envelope&&!(p.type===5&&p._bundle?.adapter==='assembly'&&!p.assembly?.interior)&&<button className="insideBtn" title={$t(hasDies?'移除顶盖，查看封装芯粒':undefined)} aria-pressed={mode==='inside'} onClick={()=>view('inside')}>{$t(p.chassis?'开侧板':'内部结构')}</button>}
     {bayPicker&&<button aria-pressed={mode==='trays'} onClick={()=>view('trays')}>{$t("装盘视图")}</button>}
     {p.chassis&&<><button aria-pressed={mode==='frame'} onClick={()=>view('frame')}>{$t("裸架")}</button><button aria-pressed={mode==='rear'} onClick={()=>view('rear')}>{$t("后板")}</button></>}
     {!frontOnly&&<button className="rearToggle" aria-pressed={mode==='back'} onClick={()=>view('back')}>{$t("背面")}</button>}
    </>}
    {p.power&&<button className="powerAction" aria-pressed={!!electrical} onClick={()=>electrical?endPower():selectPower(p.power.nodes.find(q=>q.parts.includes(p.detail?.[selected]?.id))?.id||p.power.nodes[0].id)}>{$t("功率路径")}</button>}
    {rotating&&<button aria-label={caseLayout?$t(model.spinning?'停止慢转':'风扇慢转'):undefined} aria-pressed={model.spinning} onClick={()=>{if(model.uncovered||selected>=0&&!inspectFans||side==='explode')view('normal');if(steps&&!model.spinRatio)changeLimit(steps.length-1);else setSpinning(!model.spinning)}}>{$t(model.spinning?'停转':'慢转')}</button>}
    {def&&<><button className="rearToggle" aria-pressed={mode==='bare'} onClick={()=>view('bare')}>{$t("裸板")}</button>{!frontOnly&&<button className="rearToggle" aria-pressed={mode==='back'} onClick={()=>view('back')}>{$t("背面")}</button>}<button className="rearToggle" aria-pressed={mode==='io'} onClick={()=>view('io')}>{$t("后置 I/O")}</button></>}</div>
   {shellLayout&&chooseShell&&<div className="shellAction"><button type="button" className="shellSwitch" aria-pressed={shellLayout.bare}
     title={$t(shellLayout.note||'拆壳后需另配散热和支架。')} onClick={()=>chooseShell(!shellLayout.bare)}>
     {shellLayout.bare?<Package/>:<PackageOpen/>}{$t(shellLayout.bare?'装回':'拆壳')}
     <span>{shellLayout.currentLength.toFixed(2)} mm</span>
   </button></div>}
   {caseLayout&&<CaseProfileSelect profile={caseLayout} choose={chooseProfile}/>}
   {caseLayout?.edition?<CaseEditionSelect profile={caseLayout} choose={chooseEdition} compact/>:caseLayout&&finishPicker}
   <div className="tools">
    <HiddenParts visibility={visibility} selected={selected} onOpen={()=>{setMenu(false);showLight(false);closeRGB()}}/>
    {p.type===6&&<button className="quickLens psuDiagram" aria-label={$t("电源架构图")} title={$t("电源架构图与拓扑对照")} onClick={openPower}><PowerIcon size={16}/><span>{$t("架构图")}</span></button>}
    {firstLens&&<button className="quickLens" title={$t(lensTitle)} aria-label={$t(lensTitle)} onClick={()=>onLens?onLens(firstLens.id):location.hash=p.id+'/die/'+firstLens.id}>{diagramLens?<Microchip size={16}/>:<Microscope size={16}/>}<span>{$t(lensName)}</span></button>}
    <button className="labelSwitch" title={$t("部件标注")} aria-pressed={labels} onClick={()=>{setLabels(!labels);setSelected(-1);setHover(-1)}}>{$t("部件标注")}<span className="toggle"/></button>
    <i className="divider"/>
    {pixel&&<button className="rgb-entry pxEntry" title={$t("机箱点阵")} aria-label={$t("机箱点阵")} aria-expanded={rgbUI==='matrix'} data-lit={pixel.program.enabled&&!!pixel.program.brightness&&!fx.clay} onClick={()=>{showLight(false);highlight(null);toggleRGB(rgbUI==='matrix'?false:'matrix')}}><Grid3X3/><span>{$t("点阵")}</span></button>}
    {lighting&&<button className="rgb-entry" title={$t("RGB 灯效")} aria-label={$t("RGB 灯效")} aria-expanded={rgbUI===true} data-lit={lighting.power&&!!lighting.brightness&&!fx.clay} onClick={()=>{showLight(false);if(rgbUI===true)closeRGB();else{highlight(null);toggleRGB(true)}}}><i className="rgb-disc"/><span>RGB</span></button>}
    <IconBtn title={$t("渲染设置")} onClick={()=>{closeRGB();showLight(!lightUI)}}><Aperture/></IconBtn>
    {lightUI&&<div className="frosted options"><b>{$t("实时渲染")}</b>
     {Object.entries({paper:'浅灰影棚背景',clay:'纯材质视图',ao:'环境光遮蔽',gi:'屏幕空间间接光',...(lighting?{rgb:'RGB 灯效与溢光'}:{})}).map(([k,name])=><button key={k} className="labelSwitch" aria-pressed={k==='rgb'?model.rgb:fx[k]} disabled={!model.hdr&&k!=='rgb'&&k!=='clay'} onClick={()=>k==='rgb'?setLighting({...lighting,power:!model.rgb}):setFx({...fx,[k]:!fx[k]})}>{$t(name)}<span className="toggle"/></button>)}
     {packed&&!p.assembly&&<div className="panelDyes" role="group" aria-label={$t("灯板色彩")}>{[['prism','光谱'],['gold','琥珀'],['ice','冰蓝'],['red','朱红'],['white','月白']].map(([recipe,title])=><button key={recipe} data-recipe={recipe} aria-label={$t(title)} title={$t(title)} aria-pressed={model.rgb&&recipe===model.recipe} onClick={()=>{setFx({...fx,recipe,rgb:true});if(lighting)setLighting({...lighting,power:true,groups:Object.fromEntries(Object.keys(lighting.groups).map(k=>[k,{...lighting.groups[k],on:true,mode:'native',paint:{}}]))})}}><i/></button>)}</div>}
      <div className="lightingControls">
      {['ev','yaw'].map((k,i)=><label key={k}>{$t(i?'灯光方位':'曝光补偿')}<span>{$t(i?fx[k]+'°':(fx[k]>0?'+':'')+fx[k].toFixed(1)+' EV')}</span>
      <input aria-label={$t(i?'灯光方位':'曝光补偿')} type="range" min={i?-180:-2} max={i?180:2} step={i?1:.1} value={fx[k]} onChange={e=>setFx({...fx,[k]:+e.target.value})}/></label>)}
      <div className="shotButtons"><button className="resetLight" onClick={()=>setFx({...fx,yaw:0,ev:0,rgb:true,recipe:def?.lighting?.initial})}>{$t("重置灯光")}</button><button className="resetLight" onClick={()=>viewer.current?.photo()}>{$t("导出 PNG")}</button></div>
     </div>
     <small>{model.hdr?<>{model.focal} mm · {$t(packed?'静止后累积 10 帧':'静止后累积 16 帧')}</>:$t("设备不支持 HDR，已使用基础光照")}</small></div>}
    <IconBtn title={$t(full?'退出全屏':'全屏查看')} onClick={()=>setFull(!full)}>{full?<Minimize/>:<Maximize/>}</IconBtn>
   </div>
  </div>}
  {!fallback&&!diagram&&rgbUI==='matrix'&&pixel&&<PixelEditor onDock={reframeDesk} key={p.id} master={!fx.clay} screen={pixel} close={closeRGB}/>}
  {!fallback&&!diagram&&lighting&&rgbUI===true&&<RGBPanel onDock={reframeDesk} key={p.id} layout={emitters} width={p.assembly?.width} value={lighting} inspect={highlight} stored={stored} onChange={setLighting} close={closeRGB} clay={fx.clay} onShow={()=>setFx({...fx,clay:false})}/>}
  {!fallback&&!diagram&&!rgbUI&&!lightUI&&selected===-1&&(!model.uncovered||caseLayout?.openSeat)&&side!=='explode'&&
   (installed||model.spinning&&demo?.length>0)&&<CoolingDock inserts={inserts} installed={installed}
     choose={selectInsert} spinning={model.spinning} pace={pace} setPace={changePace} hubs={demo}/>}
  {!fallback&&<div className="viewerNav" hidden={diagram} inert={diagram}>
   <div className="cam">
   {menu&&<div className="cameraMenu frosted">{def&&<><button onClick={()=>view('bare')}>{$t("裸板")}</button><button onClick={()=>{setMenu(false);view("io")}}>{$t("后置 I/O")}</button><button onClick={()=>{setMenu(false);view('ioBack')}}>{$t("I/O 焊面")}</button></>}
   {['正面','背面','向左旋转','向右旋转'].map((s,i)=><button key={i} onClick={()=>{if(i<2&&def)view(i?'back':'front');else if(i===1&&p.type)view('back');else{if(i<2){pick(-1);setSide('normal');setExplode(false)}doIt(['front','back','left','right'][i])}if(i<2)setMenu(false)}}>{$t(s)}</button>)}</div>}
   <div className="frosted zoom"><LensControl value={model.focal} initial={lensDefault} onChange={changeFocal} onOpen={()=>setMenu(false)}/><IconBtn title={$t("放大")} onClick={()=>doIt('in')}><Plus/></IconBtn><IconBtn title={$t("缩小")} onClick={()=>doIt('out')}><Minus/></IconBtn></div>
   <div className="frosted zoom"><IconBtn title={$t("选择视角")} aria-expanded={menu} onClick={()=>setMenu(!menu)}><Scan/></IconBtn><IconBtn title={$t("重置视角")} onClick={()=>{view('normal')}}><RotateCcw/></IconBtn></div>
   </div>
   <button className="axisButton" title={$t("重置视角")} aria-label={$t("坐标轴，重置视角")} onClick={()=>{view('normal')}}>
    <svg className="axis" viewBox="-38 -38 76 76">{['X','Y','Z'].map((a,i)=><g key={a} style={{color:['#ff827e','#8fdfad','#72aaff'][i]}}><line stroke="currentColor" strokeWidth="1.55"/><text fill="currentColor" textAnchor="middle">{$t(a)}</text></g>)}<circle r="3" fill="#eef3f8"/></svg>
   </button>
   {showDies&&<CpuLayers dies={cpuDies} pick={pick} amount={cpuSpread} setAmount={setCpuSpread} exploded={mode==='explode'}/>}
   {showSpread&&<SpreadControl amount={cpuSpread} setAmount={setCpuSpread}/>}
   {!showSpread&&!showDies&&!groupMode&&!tracking&&!diagram&&!electrical&&<div className="guide">{def&&selected<0&&<MapButton onClick={open}/>}<span><Orbit/>{$t("拖拽旋转")}</span><span><Mouse/>{$t("滚轮缩放")}</span><span><MousePointer2/>{$t("点击部件")}</span></div>}
  </div>}
  {!groupMode&&!tracking&&!diagram&&p.parts[current]&&<div className={'tip frosted '+(selected<0?'hovered':'')} role="status">
   <div><b>{$t(detail?.title||p.parts[current][1])}</b>{detail?.source?<a className="manual" target="_blank" rel="noreferrer" href={detail.source}>{$t(detail.page?'手册 p.'+detail.page:detail.sourceText||'拆解参考')}</a>:<small className={detail?.provisional?'provisional':undefined}>{$t(detail?.gradeText?detail.gradeText:detail?.grade==='inferred'?'部分推定':detail?.grade==='verified'?'资料核实':detail?.grade==='observed'||detail?.view==='back'?'照片重建':'示意定位')}</small>}{selected>=0&&!fallback&&<PartEye visibility={visibility} index={selected} caption onToggle={e=>{
    setTimer(-1);setHover(-1)
    if(e.detail===0)requestAnimationFrame(()=>root.current?.querySelector('.hiddenTrigger')?.focus({preventScroll:true}))
   }}/>}{selected>=0&&!fallback&&<button className="focusPart" onClick={()=>doIt("focus")}><ZoomIn/>{$t("特写")}</button>}{selected>=0&&<IconBtn title={$t("关闭标注")} onClick={()=>{setSelected(-1);setHover(-1)}}><X/></IconBtn>}</div>
   {selected>=0&&plate&&<button type="button" className="microInline" onClick={()=>showInk(true)}>{$t("丝印对照")}</button>}
   {selected>=0&&socket&&<div role="group" className="contactFaces" aria-label={$t("插座拆装")}>
    <div>{[['covered','闭盖'],['lift','拆盖'],['detail','针床']].map(([key,title])=><button type="button" key={key} aria-pressed={(model.socketMode||'detail')===key}
     onClick={()=>setPartView({product:p.id,part:selected,mode:'macro',socketMode:key})}>{$t(title)}</button>)}</div>
   </div>}
   {model.sample&&<button type="button" className="microInline" onClick={()=>sampleFor('')}>{$t("样片印字 · 返回实装")}</button>}
   {selected>=0&&lenses.filter(d=>microscopePart(p,d)===selected).map(d=><a className="microInline" key={d.id} href={onLens?'#'+d.id:'#'+p.id+'/die/'+d.id} onClick={onLens?e=>{e.preventDefault();onLens(d.id)}:undefined}>{$t(d.kind==='package'?(d.architecture===false?'封装微距':'封装微距与架构'):d.relationship==='comparison'?'同代参考图':d.kind==='architecture'?'查看架构分区':'查看裸片显微图')} ↗</a>)}
   {core&&!fallback&&<div className="contactFaces vramFaces"><div role="group" aria-label={$t("图形核心视角")}>
    {[['','在板位置'],['core','正面读字']].map(([value,name])=><button type="button" key={value} aria-pressed={model.vramMode===value} onClick={()=>setVram(value)}>{$t(name)}</button>)}
   </div></div>}
   {vram&&!fallback&&<div className="contactFaces vramFaces">
    <div role="group" aria-label={$t("显存封装视角")}>
     {[['','在板位置'],['top','正面读字'],['balls','焊球面']].map(([value,name])=><button type="button" key={value} aria-pressed={model.vramMode===value} onClick={()=>setVram(value)}>{$t(name)}</button>)}
    </div>
    {model.vramMode==='balls'&&kpa&&<a className="microInline" href="https://datasheet.octopart.com/MT61K512M32KPA-14%3AB-Micron-datasheet-149529543.pdf#page=6" target="_blank" rel="noreferrer">{$t("KPA 封装图 · 两组 5 × 18 ↗")}</a>}
    {model.vramMode==='balls'&&!kpa&&<a className="microInline" href="https://www.tomshardware.com/pc-components/gpus/what-is-gddr7-memory" target="_blank" rel="noreferrer">{$t("SC28 阵列参考 · 两组 7 × 19 ↗")}</a>}
   </div>}
   {selected>=0&&p.assembly?.print&&<PrintReview key={p.id+':'+selected} assembly={p.assembly} area={detail.id}/>}
   {contactView&&!fallback&&<ContactFaces gauge={contactView} face={edgeFace} onFace={f=>f===edgeFace?doIt("focus"):setEdgeFace(f)}/>}
   <p>{$t(model.vramMode==='balls'&&kpa&&!fallback?'180 颗焊球 · 横纵节距均为 0.75 mm，左右各五列，中央留空四列。球形按封装图估计。':model.vramMode==='balls'&&!fallback?'266 颗焊球 · 横向节距 0.73 mm，纵向 0.75 mm。中间两排中心距约 2 mm，焊后球形为估计。':model.vramMode==='top'&&p.id==='pro6000'&&!fallback?'14 × 12 mm · 双面显存。该颗粒的批次字样无法核对，保留塑封原色。':model.vramMode==='top'&&!fallback?'14 × 12 mm · 环氧塑封。圆点是方向标记，批次字样只保留实拍能确认的部分。':contactView&&!fallback?'节距 '+contactView.pitch.toFixed(2)+' mm · 错位 '+contactView.stagger.toFixed(2)+' mm · '+(contactView.type==='m2-m'?'M 键':'B + M 键'):site?<><strong className="chipReading">{$t(site.name)}</strong>{$t(site.role==='vacancy'?(p.drive.empty?'NAND 焊位 · 未安装':site.w*site.h>190?'与介质封装同尺寸 · 未安装':'小型焊位 · 用途未确认'):site.role==='dram'?p.module.mark||p.module.ic||p.memory+' '+p.cell:site.role==='media'?p.drive.flashMark||p.flash:p.drive.cacheMark||p.drive.cache)}</>:p.parts[current][2]||detail?.description)}</p>
   {diodeView&&!fallback&&<EmitterMap layout={emitters} width={p.assembly.width} inspect={highlight} pick={s=>locate(s?{...s,product:p.id}:null)} spot={model.lightPoint}/>}
   {cluster&&selected>=0&&!fallback&&<SitePicker group={cluster} site={site} part={selected} pick={pick}/>}
   {showBuses&&!fallback&&<div role="group" aria-label={$t("主机分支")} className="branchPicker">
    {[['','全部'],['nand','QLC'],['optane','傲腾']].map(([value,title])=><button data-route={value} key={value} aria-pressed={model.branch===value} onClick={()=>chooseBus(value)}>
     {value&&<i/>}{$t(title)}{value?' ×2':''}
    </button>)}
   </div>}
   {cartridge&&!fallback&&<div className="dieScrub bearingLift"><label><span>{$t("轴芯分离")}</span>
    <input type="range" aria-label={$t("轴芯分离")} min={0} max={100} step="1" value={Math.round(model.bearingLift*100)} aria-valuetext={Math.round(model.bearingLift*100)+'%'} onChange={e=>setSlice({product:p.id,value:+e.target.value/100})}/></label>
    <button onClick={()=>setSlice({product:p.id,value:model.bearingLift?0:1})}>{$t(model.bearingLift?'装回轴芯':'抽出轴芯')}</button></div>}
   {selected>=0&&(p.fan||p.selector&&inspectFans)&&!fallback&&<FanControl f={p.selector||p.fan} limit={fanLimit} change={changeLimit} enabled={model.spinning} toggle={()=>setSpinning(!model.spinning)}
    lit={model.rgb} setLit={value=>lighting?setLighting({...lighting,power:value}):setFx({...fx,rgb:value})} selected={selected}/>}
   {!!section&&!fallback&&<DieScrub drive={p.drive} deck={deck} cut={dieCut} onCut={value=>setSlice({product:p.id,part:selected,value})}/>}
   {peerSet&&!fallback&&<div className={'sampleSwitch pinSet'+(peerSet.banks?' banks':'')} role="group" aria-label={$t(peerSet.name)}>
     {faces?.length>1?<div className="bankFaces" style={{gridRow:'span '+peerSet.banks.length}}>{faces.map(s=>
      <button key={s.name} type="button" aria-label={$t(s.name+'总览')} title={$t(s.name+'总览')} aria-pressed={s===peerSet} onClick={()=>pick(s.root)}>{$t(s.name.replace('显存',''))}<small>{$t("全部")}</small></button>
     )}</div>:<button style={{gridRow:peerSet.banks?'span '+peerSet.banks.length:undefined}} aria-pressed={selected===peerSet.root} onClick={()=>pick(peerSet.root)}>{$t("全部")}</button>}
     {peerSet.banks?peerSet.banks.map(([title,group])=><div key={title} className="chipBank" style={{'--sockets':Math.max(...peerSet.banks.map(b=>b[1].length))}}>
      <span>{$t(title)}</span>{group.map((i,j)=><button key={i} title={$t(p.parts[i][0])} aria-label={$t(p.parts[i][0])} aria-pressed={selected===i} onClick={()=>pick(i)}>{$t(faces?.length>1?j+1:p.parts[i][0])}</button>)}
     </div>):peerSet.indices.map(i=><button key={i} aria-pressed={selected===i} onClick={()=>pick(i)}>{$t(p.parts[i][0])}</button>)}
   </div>}
   {!peerSet&&p.targets&&selected>=0&&!fallback&&<div className="sampleSwitch" role="group" aria-label={$t("内部结构")}>
     {Object.entries(p.targets).filter(([k,i])=>i>=0&&k!=='core').map(([k,i])=><button key={k} aria-pressed={selected===i} onClick={()=>pick(i)}>{$t(p.parts[i][0])}</button>)}
   </div>}
   {selected>=0&&item?.kind==='mounts'&&<div className="holeButtons">{[0,...def.mounts.map(m=>m.n)].map(n=><button key={n} aria-pressed={n===hole} onClick={()=>setHole(n)}>{$t(n||'全部')}</button>)}</div>}
   {!!p.type&&selected>=0&&!fallback&&<div className="partActions componentNav">
    <button onClick={()=>pick(step(-1))}><ArrowLeft/>{$t("上一个")}</button>
    {hasDies&&detail?.kind==='die'?<button onClick={()=>view('inside')}><Layers3/>{$t("芯粒总览")}</button>:<button onClick={()=>view('explode')}><Layers3/>{$t("分解总览")}</button>}
    <button onClick={()=>pick(step(1))}>{$t("下一个")}<ArrowRight/></button>
   </div>}
   {impellers&&<div className="wifiControls"><button aria-pressed={spinning} onClick={()=>setSpinning(!spinning)}>{$t(spinning?'停止转动':(impellers.length===2?'双风扇慢转':'叶轮慢转'))}</button></div>}
   {linkage&&<div className="wifiControls linkage" role="group" aria-label={$t(linkage.title)}>
    {linkage.states.map(([name,at])=><button key={at} aria-pressed={model.joint===at} onClick={()=>setOperation({part:selected,at})}>{$t(name)}</button>)}
   </div>}
   {wifiDetail&&<div className="wifiControls" role="group" aria-label={$t("无线网卡装配状态")}>
    {[['closed','装配'],['open','开盖'],['out','拔出网卡']].map(([value,label])=><button key={value} aria-pressed={model.wifiView===value} onClick={()=>setWireless({part:selected,mode:value})}>{$t(label)}</button>)}
   </div>}
   {def&&selected>=0&&!fallback&&<div className="partActions">
    {item?.kind==='antenna'&&<button onClick={()=>pick(indexFor(def,'wifi'))}>{$t("查看无线网卡")}</button>}
    {wifiDetail&&<>
     <button onClick={()=>pick(indexFor(def,item.kind==='wifiSlot'?'wifi':'wifiSlot'))}>{$t(item.kind==='wifiSlot'?'看网卡':'看插座')}</button>
     <button onClick={()=>pick(indexFor(def,'antenna'))}>{$t("天线座")}</button>
    </>}
    {kind&&<button className="traceAction" onClick={controls.trace}><Orbit/>{$t(kind==='usb4'?(def.usbLabels?'配置端口':'配置双口'):'追踪通道')}</button>}
    <MapButton onClick={open}/>
   </div>}
   {selected>=0&&['shield','back','ioBack'].includes(detail?.kind)&&<button className="ioFlip" onClick={()=>{setExplode(false);view(detail.kind==='ioBack'?'io':'ioBack')}}><Orbit/>{$t(detail.kind==='ioBack'?'查看接口正面':'查看 I/O 焊面')}</button>}
   {detail&&selected>=0&&detail.pins&&<div className="pinout"><small>{$t("信号分组 ·")} {$t(detail.name||detail.label)}　{$t("接线方向见手册")}</small>{detail.pins.map((row,r)=><div key={r}>{row.map((s,i)=><em className={!s?'void':''} key={i}>{$t(s??'缺')}</em>)}</div>)}</div>}
  </div>}
  {diagram&&<Fabric key={selected} {...controls} scope={kind} channel={channel} close={closeMap}/>}
 </section>
}
