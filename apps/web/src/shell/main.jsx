import { $t, msgText } from '@partscope/i18n'
import {LanguageSwitch, useLocale} from '@partscope/i18n/react'
import {atlasShell} from '../features/atlas/shell.js'
import {atlasProfile,buildPath,buildRoute,catalogEditionId,catalogProfileId,catalogShellOff} from '../features/atlas/case-profile.js'
import {useBayPicker} from '../features/atlas/BayPicker.jsx'
import {productFinish} from '@partscope/fit/finishes'
import {microscope,chipIndex} from '@partscope/renderer/microscopy'
import React,{useState,useEffect,useRef,useLayoutEffect} from 'react'

import {CodeXml,Box,Heart,Columns2,Search,LayoutGrid,Settings2,CircleHelp,ChevronRight,ChevronLeft,SlidersHorizontal,Share2,Plus,Check,ArrowUpRight,ExternalLink,Info,LocateFixed,Layers3,Database,Cpu,MemoryStick,Fan,HardDrive,ChartNoAxesColumn,MonitorDown,Network,Microchip,ScanLine,GitCompareArrows,PanelTop,Bookmark,MousePointer2,AppWindow,Rows3,ArrowRightLeft,ArrowUpDown,Keyboard,Download,Ellipsis} from 'lucide-react'


import {usePager} from '../shared/usePager.js'
import {commonParts} from '@partscope/renderer/recipes/relations'
import {catalogPath,resolvePartId,resolveSite} from '@partscope/renderer/chip-sites'
import {Stage,IconBtn} from '../features/atlas/Stage.jsx'
import {ViewBoundary} from '../shared/ViewBoundary.jsx'
import {profileFor} from '@partscope/renderer/boards'
import Dialogs from './Dialogs.jsx'
import products,{byId,cats,match} from '../platform/data.js'
import {usePartVisibility} from '../features/atlas/PartVisibility.jsx'
import {ProductInfo} from '../features/atlas/ProductInfo.jsx'

import '../styles.css'
import '../features/atlas/atlas.css'
import '../features/atlas/pairs.css'
import './shell.css'
import {browseButtons,followSelection} from '../shared/navigation.js'
import './workspace.css'
import './atlas-layout.css'
import {PanelsTopLeft,Wrench,ListTodo,PcCase} from 'lucide-react'
const Builder=React.lazy(()=>import('../features/builder/Builder.jsx'))
const studio=import.meta.env.MODE==='studio'
const Workshop=studio?React.lazy(()=>import('@partscope/workshop')):null
const DieLens=React.lazy(()=>import('../features/atlas/DieLens.jsx'))
const emptySelection={id:'',name:'PartScope',type:-1,parts:[],tags:[],specs:[]}
const localKey=()=>location.hash.slice(1).split('/')[0]
const Live=studio?React.lazy(()=>import('../features/live/Live.jsx')):null
function currentArea(){
 const [a,id,tab,finish,caseProfile,modifier]=location.hash.slice(1).split('/')
 if(a==='build')return buildRoute(id,tab,finish,caseProfile,modifier)
 if(studio&&['live','progress','workshop'].includes(a))return {area:a==='progress'?'live':a,id:id||(a==='workshop'?'unify-x':'current'),tab}
 const item=byId(a),mate=id==='pair'&&byId(tab)
 if(id==='die'&&microscope(item)?.dies?.some(d=>d.id===tab))return {area:'catalog',id:a,die:tab}
 if(item&&mate&&commonParts(item,mate).length)return {area:'catalog',id:item.id,mate:mate.id}
 return {area:'catalog',id:item?.id||products[0]?.id||''}
}
if(studio&&/^#[a-z0-9_-]+\/(identity|sources|board|facts|align|bom|model|review|release|stock)(\/|$)/.test(location.hash))
 history.replaceState(null,'','#workshop/'+location.hash.slice(1))

import {GpuSupportIcon} from '../shared/GpuSupportIcon.jsx'
import {asset} from '../platform/preview.js'
export {asset}
const art=[
 <><rect x="3" y="2" width="18" height="20" rx="2"/><rect x="6" y="5" width="7" height="7" rx="1"/><path d="M16 5v7m2-7v7M6 15h12M6 18h8"/></>,
 <><rect x="5" y="5" width="14" height="14" rx="2"/><path d="M8 2v3m4-3v3m4-3v3M8 19v3m4-3v3m4-3v3M2 8h3m-3 4h3m-3 4h3m14-8h3m-3 4h3m-3 4h3"/><rect x="9" y="9" width="6" height="6" rx=".5"/></>,
 <><path d="M1 4v15m0-13h20q1 0 1 1v9q0 1-1 1H1m4 0v2h10v-2"/><circle cx="7.5" cy="11.5" r="3"/><circle cx="16.5" cy="11.5" r="3"/></>,
 <><path d="M2 6h20v5l-1 1 1 1v4H2v-4l1-1-1-1ZM5 9v4m3-4v4m4-4v4m4-4v4m3-4v4M5 17v2m3-2v2m3-2v2m5-2v2m3-2v2"/></>,
 <><rect x="5" y="2" width="14" height="20" rx="2"/><circle cx="12" cy="10" r="4"/><path d="m9 13 3-3m-4 8h1m3 0h4"/></>,
 null,
 <><rect x="2" y="4" width="20" height="16" rx="2"/><circle cx="9" cy="12" r="4.25"/><path d="M16 9h3v5h-3zM16 17h3M9 10v4m-2-2h4"/></>]
function Category({i}){return i===11?<GpuSupportIcon/>:i===9||i===10?<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{i===9?<><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 12h20M6 8h7m-7 8h7m4-8h1m-1 8h1"/></>:<><path d="M1.5 3H5v18M5 6h16v10H5m3 0v2h8v-2m-6-7h4v4h-4zM18 9v4"/></>}</svg>:i===8?<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 4h18M3 7.5h18M3 11h18M3 14.5h18M6 3v12c0 3 2 4 4 4h6m2-16v12a4 4 0 0 1-4 4M8 21h8"/></svg>:i===7?<PcCase/>:i===5?<Fan/>:<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{art[i]}</svg>}
function read(key,init){try{return JSON.parse(localStorage.getItem('ps:'+key))??init}catch{return init}}
export function local(key,init){
 const [value,set]=useState(()=>read(key,init))
 useEffect(()=>{try{localStorage.setItem('ps:'+key,JSON.stringify(value))}catch{}},[value])
 return [value,set]
}
function fromHash(){
 const h=location.hash.slice(1).split('/')
 if(!products.length)return [emptySelection,-1,0]
 const product=byId(currentArea().id)||products[0],k=h[1]==='die'?chipIndex(product,h[2]):Number(h[1])
 const index=resolvePartId(product,k)
 const layout=atlasProfile(product,catalogProfileId(location.hash),catalogEditionId(location.hash))||atlasShell(product,catalogShellOff(location.hash))
 const selected=layout?.blocked(index)?-1:index
 const n=/^p[1-9]\d{0,2}$/.test(h[2])?Number(h[2].slice(1)):0
 return [product,selected,resolveSite(product,selected,n)?.n||0]
}
export default function App({revision,catalogPending}){
 const locale=useLocale()
 const [[p,selected,siteIndex],setActive]=useState(fromHash)
 const bayPicker=useBayPicker(p,products)
 const [plates,pickPlate]=useState({})
 const nativePlate=p.rig?.info?.profile
 const plate=p.rig?.info?.brackets?.[plates[p.id]]?.profile||(p.rig?.info?.brackets?.[nativePlate]?'original':nativePlate)
 const choosePlate=next=>pickPlate(prior=>({...prior,[p.id]:next}))
 const [route,navigate]=useState(currentArea)
 const inCatalog=route.area==='catalog'
 const finishId=location.hash.match(/\/finish\/([a-z][a-z0-9_-]*)$/)?.[1]
 const editionId=catalogEditionId(location.hash)
 const profileId=catalogProfileId(location.hash)
 const caseLayout=React.useMemo(()=>atlasProfile(p,profileId,editionId,finishId),[p,profileId,editionId,finishId])
 const finish=productFinish(p,caseLayout?.edition?.finish??finishId)
 const finishSuffix=finish&&finish.id!==p.rig.finishes.default?'/finish/'+finish.id:''
 const bare=inCatalog&&catalogShellOff(location.hash)
 const shellLayout=React.useMemo(()=>atlasShell(p,bare),[p,bare])
 const effectiveLayout=caseLayout||shellLayout
 const layoutSuffix=(caseLayout?.suffix||'')+(shellLayout?.bare?'/shell/off':'')
 const suffix=layoutSuffix+finishSuffix
 function chooseShell(off){
   const next=atlasShell(p,off)
   if(!next||next.bare===shellLayout?.bare)return
   const part=next.blocked(selected)?-1:selected
   const site=part===-1?0:siteIndex
   history.replaceState(null,'',catalogPath(p,part,site)+(next.bare?'/shell/off':'')+finishSuffix)
   setActive([p,part,site])
 }
 function chooseProfile(id){
   const next=atlasProfile(p,id,caseLayout?.edition?.id)
   if(!next||next.active.id===caseLayout?.active.id)return
   const part=next.blocked(selected)?-1:selected
   history.replaceState(null,'',catalogPath(p,part,siteIndex)+next.suffix+finishSuffix)
   setActive([p,part,siteIndex])
 }
 function chooseEdition(id){
   const next=atlasProfile(p,profileId,id)
   if(!next?.edition||next.edition.id!==id||id===caseLayout?.edition?.id)return
   const part=next.blocked(selected)?-1:selected
   const site=part<0?0:siteIndex
   history.replaceState(null,'',catalogPath(p,part,site)+next.suffix)
   setActive([p,part,site])
 }
 function selectFinish(id){
   const next=productFinish(p,id)
   if(!next)return
   history.replaceState(null,'',catalogPath(p,selected,siteIndex)+layoutSuffix+(next.id===p.rig.finishes.default?'':'/finish/'+next.id))
   navigate(currentArea())
 }
 const inQueue=route.area==='workshop'&&route.id==='crew'
 const queueProject=useRef('')
 const resolving=!!catalogPending
 const liveProject=useRef(),visited=useRef({}),previous=useRef({id:p.id})
 visited.current[route.area]=true
 if(route.area==='workshop'&&!inQueue){previous.current[route.id]=location.hash;previous.current.workshopId=route.id}
 const [tab,setTab]=useState(0),[full,setFull]=useState(false),[modal,writeModal]=useState(route.mate?'pair':'')
 const [favorite,favs]=local('favorites',[]),[savedCompare,setCompare]=local('compare',[])
 const compare=Array.isArray(savedCompare)?[...new Set(savedCompare.filter(id=>byId(id)))]:[]
 const [compareType,setCompareType]=useState(p.type)
 useEffect(()=>{setCompareType(p.type)},[p.type])
 const [filtered,setFiltered]=useState(null),[toast,message]=useState(''),[canInstall,setInstall]=useState(window.psPrompt)
 const [installApps,apps]=local('apps',[])
 const [partQuery,setPartQuery]=useState('')
 const timeout=useRef()
 const notify=s=>{clearTimeout(timeout.current);message(s);timeout.current=setTimeout(()=>message(''),2400)}
 useEffect(()=>()=>clearTimeout(timeout.current),[])
 // Keep an open workshop and any selection intact during a registry refresh.
 // Rebind only if this version, or its comparison partner, has changed.
 useLayoutEffect(()=>{
  const active=byId(p.id)
  if(active===p&&(!route.mate||byId(route.mate)))return
  if(!inCatalog){setActive([active||products[0]||emptySelection,-1,0]);return}
  if(!products.length)return
  if(!p.id){
   // First publication of a delayed catalog must keep the deep link, selection
   // and any search the user has already typed.
   const next=currentArea()
   setActive(fromHash())
   navigate(next)
   if(next.mate)writeModal('pair')
   return
  }
  if(!active){
   const next=products.find(q=>q.type===p.type)||products[0]
   history.replaceState(history.state,'','#'+next.id)
   notify(p.name+' 已停用，已切换到 '+next.name)
  }else if(route.mate&&!byId(route.mate)){
   history.replaceState(history.state,'','#'+p.id)
  }
  setActive(fromHash())
  navigate(currentArea())
  setFiltered(null);setTab(0);writeModal('')
 },[revision])
 const all=products.filter(x=>x.type===p.type)
 const [term,searchShelf]=useState('')
 const [wide,setWide]=useState(()=>matchMedia('(min-width:1280px)').matches)
 useEffect(()=>{const media=matchMedia('(min-width:1280px)'),onChange=()=>setWide(media.matches);media.addEventListener('change',onChange);return ()=>media.removeEventListener('change',onChange)},[])
 useEffect(()=>{searchShelf('')},[p.type])
 const pool=filtered?all.filter(x=>filtered.includes(x.id)):all
 const list=term&&wide?pool.filter(x=>match(x,term)):pool
 function setModal(name){
  if(route.mate&&name!=='pair'){
   history.replaceState(null,'',catalogPath(p,selected,siteIndex))
   navigate({area:'catalog',id:p.id})
  }
  writeModal(name)
 }
 const handleRoute=()=>{
  const next=currentArea()
  navigate(next);writeModal(next.mate?'pair':'');setFull(false)
  if(next.area==='catalog'){
   const target=fromHash()
   setActive(target)
   if(target[0]!==p){setTab(0);setFiltered(null)}
  }
 }
 function manage(){
  try{sessionStorage.setItem('ps:return',location.hash||'#'+p.id)}catch{}
  location.hash='#packages'+(p.id?'/'+p.id:'')
 }
 function switchTo(area){
  if(area==='catalog'&&!products.length){
   if(resolving){if(inCatalog)setModal('catalog');else location.hash=previous.current.catalog||'#';return}
   manage();return
  }
  if(area==='build'){
   if(inCatalog)previous.current.catalog=location.hash||'#'+p.id
   location.hash='#build'
   return
  }
  if(area==='queue'){
   if(inCatalog)previous.current.catalog=location.hash||'#'+p.id
   const target=inCatalog&&p.modelReview?p.id:route.area==='live'&&byId(liveProject.current)?.modelReview?liveProject.current:inQueue?route.tab:''
   location.hash='#workshop/crew'+(target?'/'+target:'')
   return
  }
  if(area===route.area&&!inQueue){if(area==='catalog')setModal('catalog');return}
  const item=inCatalog||route.area==='build'?(p.id||(inCatalog&&localKey())||previous.current.workshopId||''):inQueue?(queueProject.current||previous.current.workshopId||liveProject.current||p.id):route.id==='current'?(liveProject.current||p.id):route.id
  if(area==='catalog')location.hash=byId(item)&&item!==p.id?'#'+item:(previous.current.catalog||'#'+p.id)
  else {
   if(inCatalog)previous.current.catalog=location.hash||'#'+p.id
   location.hash=area==='workshop'?(previous.current[item]||(item?'#workshop/'+item+'/model':'#workshop')):'#live/'+(route.area==='workshop'?item:'current')
  }
 }
 useEffect(()=>{
  function keys(e){
   if(!inCatalog||route.die||['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName))return
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();setModal('search')}
   if(e.key==='/'&&!modal&&!e.ctrlKey&&!e.metaKey){e.preventDefault();setModal('search')}
  }
  const prompt=e=>{e.preventDefault();setInstall(e)}
  window.addEventListener('hashchange',handleRoute);window.addEventListener('keydown',keys);window.addEventListener('beforeinstallprompt',prompt)
  return()=>{window.removeEventListener('hashchange',handleRoute);window.removeEventListener('keydown',keys);window.removeEventListener('beforeinstallprompt',prompt)}
 },[modal,route,p])
 useEffect(()=>{
  setPartQuery('')
  document.querySelector('.tabbody')?.scrollTo(0,0)
 },[p,filtered])
 useEffect(()=>{
  document.title=(inCatalog?$t(p.name):(route.area==='build'?msgText('shell.pcBuilder'):(route.area==='live'?msgText('shell.livePreview'):(inQueue?msgText('shell.modelingQueue'):msgText('shell.workshop')))))+' · PartScope'
 },[route.area,inQueue,p,locale])
 function select(item,filter=null,part=-1,n=0){
  if(!item){manage();return}
  if(!item.parts[part]||(item===p?effectiveLayout:atlasProfile(item))?.blocked(part))part=-1
  navigate({area:'catalog',id:item.id})
  setFiltered(filter);setActive([item,part,resolveSite(item,part,n)?.n||0]);setTab(0);writeModal('');setFull(false)
  const hash=catalogPath(item,part,n)+(item.id===p.id?suffix:"")
  if(location.hash!==hash)history.pushState(null,'',hash)
  document.querySelector('.workspace')?.scrollTo(0,0)
 }
 function setSelected(i,n=0){
  if(effectiveLayout?.blocked(i))return
  setActive([p,i,resolveSite(p,i,n)?.n||0]);history.replaceState(null,'',catalogPath(p,i,n)+suffix)
 }
 function toggleFav(id){
  const yes=favorite.includes(id)
  favs(yes?favorite.filter(x=>x!==id):[...favorite,id]);notify(yes?'已取消收藏':'已保存到收藏夹')
 }
 function toggleCompare(id){
  if(compare.includes(id)){setCompare(compare.filter(x=>x!==id));notify('已移出对比台');return}
  if(compare.filter(q=>byId(q)?.type===byId(id)?.type).length>=4){notify('最多同时对比 4 款，请先移除一款');return}
  setCompareType(byId(id)?.type??p.type);setCompare([...compare,id]);notify('已加入对比台')
 }
 async function share(){
  const link=location.href.split('#')[0]+catalogPath(p,selected,siteIndex)+suffix
  try{await navigator.clipboard.writeText(link);notify(selected>=0?'已复制部件链接':'已复制型号链接')}catch{setModal('share')}
 }
 const visibility=usePartVisibility(p,selected,setSelected,effectiveLayout)
 const review=p.verification,def=profileFor(p)
 const chosen=compare.includes(p.id),saved=favorite.includes(p.id)
 const {ref:track,prev,next,page,overflow}=usePager(p.id+'/'+list.map(row=>row.id).join(',')+'/'+route.area)
 const railRef=useRef(null)
 const catalogMemory=useRef(new Map())
 useLayoutEffect(()=>{
  if(!inCatalog||!p.id)return
  catalogMemory.current.set(p.type,p.id)
  if(!resolving)return followSelection(railRef.current)
 },[p.id,inCatalog,revision,resolving])
 function showCategory(type){
  if(type===p.type){setModal('filter');return}
  const last=byId(catalogMemory.current.get(type))
  select(last?.type===type?last:products.find(item=>item.type===type))
 }
 const install=async()=>{
  if(canInstall){await canInstall.prompt();setInstall(null);setModal('')}else setModal('install')
 }
 return <div className={'app'+(studio?' unified':'')} data-area={route.area} data-version={p._bundle?.version} data-product={p.id} data-revision={revision}>
  <header className="header">
   <button className="brand" aria-label="PartScope" onClick={()=>resolving?switchTo('catalog'):select(products[0])}><img src={window.PS_ASSETS?.mark||"./mark.svg"} alt=""/>PartScope</button>
   <nav aria-label={msgText('shell.mainNavigation')} onKeyDown={browseButtons}>
    <button data-nav="catalog" aria-current={inCatalog?'page':undefined} className={inCatalog?'active':''} onClick={()=>switchTo('catalog')}><Box/>{msgText('shell.hardwareAtlas')}</button>
    <button data-nav="build" className={route.area==='build'?'active':''} aria-current={route.area==='build'?'page':undefined} onClick={()=>switchTo('build')}><PcCase/>{msgText('shell.pcBuilder')}</button>
    {studio?<><button aria-current={route.area==='live'?'page':undefined} className={route.area==='live'?'active':''} onClick={()=>switchTo('live')}><PanelsTopLeft/>{msgText('shell.livePreview')}</button>
    <button aria-current={route.area==='workshop'&&!inQueue?'page':undefined} className={route.area==='workshop'&&!inQueue?'active':''} onClick={()=>switchTo('workshop')}><Wrench/>{msgText('shell.workshop')}</button>
    <button className={'queueNav'+(inQueue?' active':'')} aria-current={inQueue?'page':undefined} aria-label={msgText('shell.modelingQueue')} title={msgText('shell.modelingQueue')} onClick={()=>switchTo('queue')}><ListTodo/><span><span className="queuePrefix">{msgText('shell.auto')}</span>{msgText('shell.queue')}</span></button></>:<>
    <button onClick={()=>setModal('compare')}><Columns2/>{msgText('shell.compare')}{compare.length>0&&<i>{compare.length}</i>}</button>
    <button onClick={()=>setModal('favorites')}><Heart/>{msgText('shell.favorites')}</button>
    </>}
   </nav>
   <div className="rightHeader">
    {studio&&inCatalog&&<><IconBtn title={msgText('shell.compare')} className="dock-compare" onClick={()=>setModal('compare')}><Columns2/>{compare.length>0&&<i>{compare.length}</i>}</IconBtn><IconBtn title={msgText('shell.favorites')} onClick={()=>setModal('favorites')}><Heart/></IconBtn></>}
    {route.area==='workshop'&&!inQueue&&<span className="localName">{$t(byId(route.id)?.name||route.id)}</span>}
    <button className="search" aria-label={msgText('shell.searchHardware')} aria-keyshortcuts="Control+k Meta+k /" title={msgText('shell.searchHardwareCtrlK')} onClick={()=>setModal('search')}><Search/><span>{msgText('shell.searchPartsOrSpecs')}</span><kbd>Ctrl K</kbd></button>
    <i className="divider"/>
    {studio&&<button type="button" aria-label={msgText('shell.modelPackages')} title={msgText('shell.modelPackages')} className="packageNav" onClick={manage}><Database/><span>{msgText('shell.packages')}</span></button>}
    <LanguageSwitch/>
    <button className="communityNav" type="button" title={msgText('shell.openSourceCommunity')} aria-label={msgText('shell.openSourceCommunity')} onClick={()=>setModal('open')}><CodeXml/><span>{msgText('shell.openSource')}</span></button>
    <IconBtn title={msgText('shell.tools')}  onClick={()=>setModal('apps')}><LayoutGrid/></IconBtn>
    <IconBtn title={msgText('shell.installPartscope')} className="download" onClick={install}><MonitorDown/></IconBtn>
    <IconBtn title={msgText('shell.more')} className="more" onClick={()=>setModal('more')}><Ellipsis/></IconBtn>
   </div>
  </header>
  {studio&&visited.current.live&&<div className="localPane" hidden={route.area!=='live'}><ViewBoundary><React.Suspense fallback={<div className="paneBusy">{msgText('shell.connectingToLivePreview')}</div>}><Live projectRef={liveProject} trial={route.tab==='trial'} active={route.area==='live'} id={route.id}/></React.Suspense></ViewBoundary></div>}
  {studio&&visited.current.workshop&&<div className="localPane" hidden={route.area!=='workshop'}><ViewBoundary><React.Suspense fallback={<div className="paneBusy">{msgText('shell.openingTheWorkshop')}</div>}><Workshop products={products} revision={revision} active={route.area==='workshop'} queueProject={queueProject}/></React.Suspense></ViewBoundary></div>}
  {resolving&&(inCatalog||route.area==='build')&&<main className="catalogPending">{$t(catalogPending)}</main>}
  {!resolving&&route.area==='build'&&<div className="builderPane"><ViewBoundary><React.Suspense fallback={<div className="paneBusy">{msgText('shell.openingThePcBuilder')}</div>}><Builder {...{products,revision,route,notify}}/></React.Suspense></ViewBoundary></div>}
  {!resolving&&!!products.length&&p.id&&visited.current.catalog&&route.area!=='build'&&<><aside ref={railRef} onKeyDown={browseButtons} className="rail" aria-label={msgText('shell.categories')} inert={!inCatalog}>
   {cats.map((c,i)=>products.some(x=>x.type===i)&&<button key={c} aria-pressed={i===p.type} title={(p.type===i?msgText('phrases.filter', c):$t(c))} onClick={()=>showCategory(i)}><Category i={i}/>{$t(c)}</button>)}
   <IconBtn title={msgText('shell.help')} className="help" onClick={()=>setModal('help')}><CircleHelp/></IconBtn>
  </aside>
  <main className="workspace" inert={!inCatalog||!!route.die}>
   <ViewBoundary key={p.id+'@'+p._bundle?.version}><Stage caseLayout={caseLayout} chooseProfile={chooseProfile} chooseEdition={chooseEdition} shellLayout={shellLayout} chooseShell={chooseShell} visibility={visibility} plate={plate} bayPicker={bayPicker} pickedFinish={finish?.id} changeFinish={selectFinish} active={inCatalog&&!resolving&&!route.die} {...{p,full,setFull,selected,setSelected,siteIndex}}/></ViewBoundary>
   <ProductInfo caseLayout={caseLayout} chooseProfile={chooseProfile} chooseEdition={chooseEdition} shellLayout={shellLayout} chooseShell={chooseShell} visibility={visibility} finish={finish?.id} plate={plate} choosePlate={choosePlate} bayPicker={bayPicker} products={products} variants={p.family?all.filter(x=>x.family===p.family):[]} {...{select,p,selected,setSelected,tab,setTab,partQuery,setPartQuery,share,review,def}}>
    {p.draft?<div className="actions reviewActions"><button className="primary" onClick={()=>location.hash='#live/'+p.id}>{msgText('shell.backToLivePreview')}</button><button className="filter" onClick={()=>location.hash='#workshop/'+p.id+'/model'}>{msgText('shell.viewWorkOrder')}</button></div>:<div className="actions">
     <button className="primary" onClick={()=>chosen?(setCompareType(p.type),setModal('compare')):toggleCompare(p.id)}>{chosen?<Check/>:<Plus/>}{(chosen?msgText('shell.viewComparison'):msgText('shell.compare2'))}</button>
     <button className="toBuild" title={msgText('shell.addToBuild')} onClick={()=>{previous.current.catalog=location.hash||'#'+p.id;location.hash=buildPath('add',p.id,finish?.id,caseLayout,shellLayout?.bare)}}><PcCase/>{msgText('shell.build')}</button>
     <IconBtn title={(saved?msgText('shell.removeFromFavorites'):msgText('shell.favoriteThisModel'))} className={'save '+(saved?'saved':'')} onClick={()=>toggleFav(p.id)}><Heart fill={saved?'currentColor':'none'}/></IconBtn>
    </div>}
   </ProductInfo>
   <section className="shelf" aria-label={msgText('shell.switchModel')}>
    <div className="shelfHead">
     <h2>{$t(cats[p.type])}{locale==='zh-CN'?'型号':''} <small>{list.length}</small></h2>
     <button aria-label={msgText('shell.filterModels')} title={msgText('shell.filterModels')} className={'filter '+(filtered?'lit':'')} onClick={()=>setModal('filter')}><SlidersHorizontal/>{msgText('shell.filter')}{(filtered?msgText('shell.of'):$t(''))}</button>
     {(p.drive||p.module)&&<button className="filter atlasOpen" onClick={()=>setModal('atlas')}><Network/>{msgText('shell.componentMap')}</button>}
     {filtered&&<button className="link clear" onClick={()=>setFiltered(null)}>{msgText('shell.clear')}</button>}
     <button className="link all" onClick={()=>setModal('catalog')}>{msgText('shell.allModels')}<ChevronRight/></button>
     {overflow&&<div className="shelfNav" aria-label={msgText('shell.browseModels')}><IconBtn title={msgText('shell.scrollLeft')} disabled={!prev} onClick={()=>page(-1)}><ChevronLeft/></IconBtn><IconBtn title={msgText('shell.scrollRight')} disabled={!next} onClick={()=>page(1)}><ChevronRight/></IconBtn></div>}
    </div>
    <label className="shelfQuick"><Search/><input type="search" aria-label={msgText('phrases.searchThisCategory')} placeholder={msgText('phrases.searchThisCategory')} value={term} onChange={e=>searchShelf(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')searchShelf('');if(e.key==='Enter'&&list.length&&!e.nativeEvent.isComposing)select(list[0],filtered)}}/></label>
     {!list.length&&term&&wide&&<button className="shelfEmpty link" onClick={()=>searchShelf('')}>{msgText('phrases.noResultsClearSearch')}</button>}
     <div className="track" ref={track} onKeyDown={browseButtons}>
     {list.map(x=><button aria-pressed={p===x} title={$t(x.name)} key={x.id} className={'product '+(p===x?'chosen':'')} onClick={()=>select(x,filtered)}>
      {/* Cache the entire active shelf while online, including its horizontal overflow. */}
      <img src={asset(x)} loading="eager" decoding="async" alt=""/><span><small>{$t(x.brand)}{$t(x.variant&&' · '+x.variant)}</small><b>{$t(x.name)}</b></span>
     </button>)}
    </div>
   </section>
  </main></>}
  {inCatalog&&route.die&&microscope(p)&&<ViewBoundary key={p.id+'/die'}><React.Suspense fallback={<div className="paneBusy">{msgText('shell.openingChipView')}</div>}><DieLens p={p} dieId={route.die} onDie={id=>{history.replaceState(null,'','#'+p.id+'/die/'+id);navigate(currentArea());setActive(fromHash())}} close={()=>{history.replaceState(null,'',catalogPath(p,selected,siteIndex));navigate(currentArea());requestAnimationFrame(()=>(document.querySelector('.quickLens')||document.querySelector('.microEntry'))?.focus({preventScroll:true}))}}/></React.Suspense></ViewBoundary>}
  {!!modal&&<Dialogs manage={studio?manage:null} key={modal} mate={route.mate} {...{modal,setModal,p,select,toggleFav,favorite,toggleCompare,compare,compareType,setCompareType,notify,installApps,apps,install,asset}}/>}
  {toast&&<div className="notice" role="status">{$t(toast)}</div>}
 </div>
}
