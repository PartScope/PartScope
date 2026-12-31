import {ModelList} from './ModelList.jsx'
import {compareSheet} from '@partscope/fit/catalog-fields'
import { $t, msgText } from '@partscope/i18n'
import React,{useEffect,useRef,useState} from 'react'
import {Community} from './Community.jsx'
import {CodeXml,Search,X,Check,Plus,Heart,Columns2,ArrowUpRight,Trash2,ChevronRight,ArrowLeft,Library,Calculator,Download,LayoutGrid,MonitorDown,CircleHelp,Microchip,MoveRight,PackageOpen,ExternalLink,MousePointer2,Keyboard,Rotate3D,ListFilter,ArrowDownUp} from 'lucide-react'
import {browseButtons} from '../shared/navigation.js'
import {usePager} from '../shared/usePager.js'
import {PairLens} from '../features/atlas/PairLens.jsx'
import SiliconAtlas from '../features/atlas/SiliconAtlas.jsx'
import products,{byId,match,cats} from '../platform/data.js'
import OfflineModels from '../platform/OfflineModels.tsx'
import {IconBtn} from '../features/atlas/Stage.jsx'

const titles={pair:'用料对照',atlas:'用料图谱',catalog:'全部型号',search:'搜索硬件',favorites:'收藏夹',compare:'对比台',filter:'筛选型号',apps:'微应用',help:'使用帮助',install:'安装到设备',open:'开源与共创',more:'更多功能',add:'选择对比型号',share:'分享链接'}
const tools=[
 {name:'内存延迟计算器',desc:'用传输速率和 CL 估算 CAS 延迟。',id:'latency',icon:<Calculator/>},
 {name:'PCIe 带宽计算器',desc:'查看不同代际和通道数的单向理论带宽。',id:'bandwidth',icon:<Microchip/>}
]
function Calc({id}){
 const [rate,setRate]=useState(6000),[cl,setCl]=useState(30),[gen,setGen]=useState(5),[lanes,setLanes]=useState(16)
 const ram=id==='latency',value=ram?cl*2000/rate:2**gen*lanes*128/130/8
 return <section className="calc">
 {ram?<>
  <label>{msgText('shell.dataRateMtS')}<input type="number" min="1" value={rate} onChange={e=>setRate(e.target.value)}/></label>
  <label>{msgText('shell.casLatencyCl')}<input type="number" min="1" value={cl} onChange={e=>setCl(e.target.value)}/></label>
 </>:<>
  <label>{msgText('shell.pcieGeneration')}<select value={gen} onChange={e=>setGen(e.target.value)}>{[3,4,5].map(i=><option key={i} value={i}>PCIe {i}.0</option>)}</select></label>
  <label>{msgText('shell.lanes')}<select value={lanes} onChange={e=>setLanes(e.target.value)}>{[1,2,4,8,16].map(i=><option key={i} value={i}>×{i}</option>)}</select></label>
 </>}
 <output>{(!Number.isFinite(value)||value<=0?msgText('shell.enterAPositiveNumber'):$t(value.toFixed(2)+(ram?' ns':' GB/s')))}</output>
 <p>{(ram?msgText('shell.casLatency2000ClDataRateActual'):msgText('shell.assumes128b130bEncodingBeforeProtocolOverhead'))}</p>
 </section>
}
export default function Dialogs(props){
 const {modal,setModal,p,select,toggleFav,favorite,toggleCompare,compare,installApps,apps,install,asset}=props
 const dialog=useRef(),input=useRef(),results=useRef()
 const columns=usePager(modal+props.compareType+compare.join(','),true)
 const [q,search]=useState(''),[filters,filter]=useState({}),[diff,differences]=useState(false),[tool,openTool]=useState(null),[error,warn]=useState('')

 const adding=modal==='add'
 const scope=adding||modal==='filter'||modal==='catalog'
 const {compareType,setCompareType}=props
 const saved=compare.map(byId).filter(Boolean)
 const groupsOfModels=[...new Set([p.type,...saved.map(x=>x.type)])].filter(type=>type>=0)
 const kind=groupsOfModels.includes(compareType)?compareType:p.type
 const compared=saved.filter(x=>x.type===kind)
 const [cat,setCat]=useState(adding?kind:scope?p.type:-1)
 const [details,setDetails]=useState(false)
 const title=adding?'添加型号':titles[modal]
 const label=scope||modal==='compare'?$t(cats[modal==='compare'?kind:cat])+' · '+$t(title):$t(title)
 const [narrow,setNarrow]=useState(()=>matchMedia('(max-width: 880px)').matches)
 useEffect(()=>{
  const screen=matchMedia('(max-width: 880px)')
  const update=()=>setNarrow(screen.matches)
  screen.addEventListener('change',update)
  return ()=>screen.removeEventListener('change',update)
 },[])
 const close=()=>setModal(adding?'compare':'')
 useEffect(()=>{
  const d=dialog.current;d.showModal();input.current?.focus()
  return ()=>d.close()
 },[])
 const matchCategory=products.filter(x=>(cat===-1||cat===x.type)&&(modal!=='favorites'||favorite.includes(x.id))&&(!adding||!compare.includes(x.id)))
 const specific=cat===4?[['外形','form'],['主控厂商','maker'],['颗粒来源','memory'],['介质','cell'],['总线','bus'],['产品品牌','brand'],['容量','capacity'],['资料','grade']]:
  cat===3?[['内存规格','generation'],['颗粒来源','memory'],['裸片','die'],['单颗密度','cell'],['颗粒组织','rank'],['单条容量','capacity'],['供电芯片','pmic'],['品牌','brand']]:
  cat===2?[['品牌','brand'],['图形核心','gpuModel'],['显存位宽','bus'],['显存料号','memoryCode'],['散热方式','cooling']]:
  cat===5?[['品牌','brand'],['尺寸','diameter'],['厚度','bladeDepth'],['轴承','bearing'],['叶数','bladeCount'],['风向','orientation']]:
  cat===6?[['品牌','brand'],['规格','factor'],['额定功率','watts'],['机身长度','depth'],['显卡线','gpu16Type']]:
  cat===8?[['品牌','brand'],['适用插座','sockets'],['装配高度','air']]:
  cat===7?[['品牌','brand'],['主板规格','formats'],['电源规格','power'],['风扇尺寸','fanSizes'],['侧装冷排','sideRad']]:
  cat<0?[]:cat>8?[['品牌','brand'],['外形','form'],['总线','bus']]:[['品牌','brand'],[cat===1?'架构':'芯片组','chip'],['处理器插槽','socket']]
 const valuesFor=(x,key)=>{
  if((cat===6||cat===8)&&key!=='brand'){
    const i=x.rig?.info||{}
    if(key==='sockets')return i.sockets||[]
    if(key==='depth'||key==='air'){const dim=i.size?.[key==='air'?2:0];return dim?[dim+' mm']:[]}
    if(key==='watts')return i.watts?[i.watts+' W']:[]
    return [i[key]]
  }
  return cat===7&&key!=='brand'?(x.chassis?.[key]||[]).map(s=>typeof s==='number'?s+' mm':s):[x[key]]
 }
 const options=specific.map(([label,key])=>[label,key,Array.from(new Set(matchCategory.flatMap(x=>valuesFor(x,key)).filter(Boolean)))])
 const advanced=modal==='catalog'||narrow||cat===8||cat===6||cat===7||cat===2||cat===4||cat===3||cat===5
 const found=matchCategory.filter(x=>match(x,q)&&Object.entries(filters).every(([key,value])=>!value||valuesFor(x,key).includes(value)))
 const groups=products.filter(x=>(modal!=='favorites'||favorite.includes(x.id))&&(!adding||!compare.includes(x.id))&&match(x,q))
 const stats=groups.reduce((s,p)=>{s[p.type]=(s[p.type]||0)+1;return s},{})
 const choices=['全部',...cats].map((name,i)=>({name,id:i-1,count:i?(stats[i-1]||0):groups.length})).filter(c=>c.id<0||products.some(x=>x.type===c.id))
 const changeCategory=id=>{setCat(id);filter({})}
 useEffect(()=>{if(results.current)results.current.scrollTop=0},[cat,q,filters])
 function navigateResults(e){
   if(e.nativeEvent.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return
   if(e.key==='Enter'&&e.target===input.current&&found.length){e.preventDefault();choose(found[0]);return}
   if(!['ArrowUp','ArrowDown'].includes(e.key)||!found.length)return
   const rows=[...results.current.querySelectorAll('.result>button:first-child')]
   const i=rows.indexOf(e.target)
   if(i<0&&e.target!==input.current)return
   const next=e.key==='ArrowDown'?rows[i+1]:rows[i<0?rows.length-1:i-1]
   e.preventDefault()
   const target=next||input.current
   target.focus({preventScroll:true})
   if(next)next.scrollIntoView({block:'nearest'})
 }
 const matrix=modal==='compare'?compareSheet(compared):[]
 const rows=matrix.filter(f=>!!f.section===details&&(!diff||f.different))
 const choose=item=>{
  if(adding){toggleCompare(item.id);setModal('compare')}
  else if(modal==='filter')select(item,found.map(x=>x.id))
  else select(item)
 }
 function changeCompare(id){
  if(!compare.includes(id)&&saved.filter(x=>x.type===byId(id)?.type).length>=4){warn('对比台已有 4 款，请先移除一款。');return}
  toggleCompare(id);warn('')
 }
 const menus=[['compare',<Columns2/>],['favorites',<Heart/>],['apps',<LayoutGrid/>],['install',<MonitorDown/>],['open',<CodeXml/>],['help',<CircleHelp/>]]
 return <dialog ref={dialog} className={'dialog dlg-'+modal} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===dialog.current)close()}} aria-label={label}>
 <div className="inner">
 <div className="dialogTitle">{(tool||adding)&&<IconBtn title={msgText('shell.back')} onClick={()=>tool?openTool(null):close()}><ArrowLeft/></IconBtn>}<h2>{tool?$t(tool.name):label}</h2>
 <IconBtn title={msgText('shell.close')} onClick={()=>setModal('')}><X/></IconBtn></div>
 {modal==='pair'&&<PairLens mate={props.mate} {...{p,select,asset,setModal,notify:props.notify}}/>}
 {modal==='atlas'&&<SiliconAtlas {...{p,select,asset,compare:compare.filter(k=>byId(k)?.type===p.type),setModal,changeCompare,error}}/>}
 {['catalog','search','filter','favorites','add'].includes(modal)&&<>
 <div className="input"><Search/><input aria-label={msgText('shell.searchQuery')} ref={input} value={q} placeholder={(narrow?msgText('shell.modelBrandOrSpec'):msgText('shell.searchModelsBrandsChipsetsOrSpecs'))} onChange={e=>search(e.target.value)} onKeyDown={navigateResults} aria-controls="hardware-results"/>{q&&<IconBtn title={msgText('shell.clearSearch')} onClick={()=>{search('');input.current.focus()}}><X/></IconBtn>}</div>
 {!scope&&(narrow?<label className="categorySelect">
   <ListFilter/><span>{msgText('shell.category')}</span>
   <select aria-label={msgText('shell.filterCategories')} value={cat} onChange={e=>changeCategory(Number(e.target.value))}>
     {choices.map(({name,id,count})=><option key={id} value={id}>{$t(name)} · {count}</option>)}
   </select>
 </label>:<div className="pills categoryChoices" onKeyDown={browseButtons} aria-label={msgText('shell.filterCategories')}>
   {choices.map(({name,id,count})=><button key={id} aria-pressed={cat===id} onClick={()=>changeCategory(id)}>{$t(name)}<small aria-hidden="true">{count}</small></button>)}
 </div>)}
 {(modal==='filter'||modal==='catalog')&&advanced?<div className="componentFilters">
 {options.filter(o=>o[2].length>1).map(([label,key,values])=><label key={key} className={filters[key]?'active':''}><small>{$t(label)}</small>
  <select aria-label={$t(label)} value={filters[key]||''} onChange={e=>filter({...filters,[key]:e.target.value})}>
   <option value="">{msgText('shell.all')}</option>
   {values.map(value=><option key={value} value={value}>{$t(value)}</option>)}
  </select>
 </label>)}
 </div>:(modal==='filter'||modal==='catalog')&&<div className="filterGrid">
 {options.filter(o=>o[2].length>1).map(([label,key,values])=><div className="pills" key={key}><span>{$t(label)}</span>
 {['',...values].map(x=><button key={x} aria-pressed={(filters[key]||'')===x} onClick={()=>filter({...filters,[key]:x})}>{$t(x||'全部')}</button>)}
 </div>)}
 </div>}
 <div className="resultSummary"><p className="resultcount" aria-live="polite">{$t(error||('共 '+found.length+' 款硬件'))}</p>
  {found.length>0&&<small aria-hidden="true">{msgText('shell.browseEnterOpen')}</small>}
  {modal!=='filter'&&(q||(!scope&&cat!==-1)||Object.values(filters).some(Boolean))&&<button className="link lit" onClick={()=>{filter({});if(!scope)setCat(-1);search('');input.current.focus()}}>{msgText('shell.reset')}</button>}
 </div>
 {scope?<ModelList key={cat} items={found} type={cat} current={p.id} {...{asset,adding,choose,compare,favorite,changeCompare,toggleFav,results,navigateResults}}
 empty={<div className="empty"><PackageOpen/><b>{(modal==='favorites'&&!favorite.length?msgText('shell.noFavoritesYet'):msgText('shell.noMatchingHardware'))}</b>
 <button className="link lit" onClick={()=>{if(modal==='favorites'&&!favorite.length)setModal('search');else {search('');filter({});if(!scope)setCat(-1)}}}>{(modal==='favorites'&&!favorite.length?msgText('shell.browseAllModels'):msgText('shell.clearSearchAndFilters'))}</button></div>}/>:
 <div className="results" id="hardware-results" ref={results} onKeyDown={navigateResults}>
 {found.map(x=><div key={x.id} className="result">
 <button onClick={()=>choose(x)}><img src={asset(x)} alt="" loading="lazy" decoding="async"/><div><b>{$t(x.name)}{$t(x.variant&&' · '+x.variant)}</b><small>{$t(cats[x.type])} · {$t(x.cn)}　{$t(x.tags.join('  /  '))}</small>
  {x.drive?<small className="chipSummary">{$t(x.ctl)}　·　{$t(x.flash)}</small>:x.insights&&<small className="chipSummary">{$t(x.insights.map(a=>a[2]).join('　·　'))}</small>}</div>{adding&&<Plus/>}</button>
 {!adding&&<><IconBtn title={(favorite.includes(x.id)?msgText('shell.removeFromFavorites'):msgText('shell.favorite'))} className={favorite.includes(x.id)?'lit':''} onClick={()=>toggleFav(x.id)}><Heart fill={favorite.includes(x.id)?'currentColor':'none'}/></IconBtn>
 <IconBtn title={(compare.includes(x.id)?msgText('shell.removeFromComparison'):msgText('shell.compare2'))} className={compare.includes(x.id)?'lit':''} onClick={()=>changeCompare(x.id)}>{compare.includes(x.id)?<Check/>:<Columns2/>}</IconBtn></>}
 </div>)}
 {!found.length&&<div className="empty"><PackageOpen/><b>{(modal==='favorites'&&!favorite.length?msgText('shell.noFavoritesYet'):msgText('shell.noMatchingHardware'))}</b>
 <button className="link lit" onClick={()=>{if(modal==='favorites'&&!favorite.length)setModal('search');else {search('');filter({});if(!scope)setCat(-1)}}}>{(modal==='favorites'&&!favorite.length?msgText('shell.browseAllModels'):msgText('shell.clearSearchAndFilters'))}</button></div>}
 </div>
 }
 {modal==='catalog'&&<div className="catalogFoot">
  <button className="link" type="button" onClick={()=>setModal('search')}><Search/>{msgText('phrases.searchAllCategories')}</button>
  <button className="link lit" type="button" onClick={()=>{setCompareType(p.type);setModal('compare')}}><Columns2/>{msgText('shell.compare')} · {saved.filter(x=>x.type===p.type).length}/4</button>
 </div>}
 {modal==='filter'&&<div className="bottom"><button className="link" onClick={()=>{filter({});search('')}}>{msgText('shell.resetFilters')}</button><button className="primary" disabled={!found.length} onClick={()=>choose(found.includes(p)?p:found[0])}>{msgText('shell.show')} {found.length} {msgText('shell.models')}</button></div>}
 </>}
 {modal==='compare'&&<>
 {groupsOfModels.length>1&&<div className="compareCats" role="group" aria-label={msgText('shell.category')}>
   {groupsOfModels.map(t=><button key={t} type="button" aria-pressed={t===kind} onClick={()=>{setCompareType(t);differences(false);setDetails(false)}}>
    {$t(cats[t])}<small>{saved.filter(x=>x.type===t).length}</small>
   </button>)}
 </div>}
 {compared.length>0&&<div className="compareScope" role="group" aria-label={msgText('phrases.comparisonFields')}>
  <button type="button" onClick={()=>setDetails(false)} aria-pressed={!details}>{msgText('phrases.standardSpecs')} <small>{matrix.filter(r=>!r.section).length}</small></button>
  {matrix.some(r=>r.section)&&<button type="button" onClick={()=>setDetails(true)} aria-pressed={details}>{msgText('phrases.moreDetails')} <small>{matrix.filter(r=>r.section).length}</small></button>}
 </div>}

 <div className="compareHead"><button className="labelSwitch" aria-pressed={diff} onClick={()=>differences(!diff)}>{msgText('shell.differencesOnly')}<span className="toggle"/></button>
 {columns.overflow&&<div className="shelfNav" aria-label={msgText('shell.scrollComparisonColumns')}><IconBtn title={msgText('shell.previousModels')} disabled={!columns.prev} onClick={()=>columns.page(-1)}><ArrowLeft/></IconBtn><IconBtn title={msgText('shell.nextModels')} disabled={!columns.next} onClick={()=>columns.page(1)}><ChevronRight/></IconBtn></div>}
 <button className="link lit" disabled={compared.length>=4} onClick={()=>setModal('add')}><Plus/>{msgText('shell.addModel')}{compared.length}/4）</button></div>
 {compared.length>0?<div className="tableWrap" ref={columns.ref}>
 <table><thead><tr><th>{msgText('shell.specifications2')}</th>{compared.map(x=><th key={x.id}><IconBtn title={msgText('phrases.remove6', x.name, (x.variant?' '+x.variant:''))} onClick={()=>toggleCompare(x.id)}><X/></IconBtn><button onClick={()=>select(x)}><img alt="" src={asset(x)}/>{$t(x.name)}{$t(x.variant&&' · '+x.variant)}</button></th>)}</tr></thead>
 <tbody>{rows.map(({key,label,values,targets,section,required,different})=><tr key={key} data-field={key} data-diff={different}>
 <td>{section&&<small>{ $t(section) }</small>}{$t(label)}{required&&<span className="requiredDot" title={msgText('phrases.requiredField')} aria-label={msgText('phrases.requiredField')}/>}</td>
 {values.map((v,i)=>{
  const product=compared[i],target=targets[i]
  return <td key={product.id} className={v==='—'?'dim':''}>{target!=null&&product.parts?.[target]?.[0]?<button className="specLink" onClick={()=>select(product,null,target)} title={msgText('phrases.locate', product.parts[target][0])}>{$t(v)}<ArrowUpRight/></button>:$t(v)}</td>
 })}</tr>)}</tbody></table>
 {!rows.length&&<div className="empty">{(compared.length===1?msgText('shell.addAnotherPartToCompareSpecifications'):msgText('shell.theseSpecificationsMatch'))}</div>}
 </div>:<div className="empty"><Columns2/><b>{msgText('shell.chooseAModelToCompare2')}</b><p>{msgText('shell.compareUpToFourPartsAtOnce')}</p><button className="link lit" onClick={()=>toggleCompare(p.id)}>{msgText('shell.addThisModel')}</button></div>}
 {compared.length>0&&<div className="specLegend"><span className="requiredDot"/>{msgText('phrases.requiredField')}<span>—</span>{msgText('phrases.notProvided')}</div>}
 </>}
 {modal==='apps'&&(tool?<Calc id={tool.id}/>:<div className="utilities">
 <p>{msgText('shell.installedToolsAreSavedInThisBrowser')}</p>{import.meta.env.MODE!=='studio'&&<OfflineModels/>}{tools.map(t=>{
 const done=installApps.includes(t.id)
 return <section key={t.id}>{$t(t.icon)}<div><b>{$t(t.name)}</b><p>{$t(t.desc)}</p></div>
 {done&&<IconBtn title={msgText('phrases.eject', t.name)} onClick={()=>apps(installApps.filter(a=>a!==t.id))}><Trash2/></IconBtn>}
 <button className="filter lit" onClick={()=>done?openTool(t):apps([...installApps,t.id])}>{(done?msgText('shell.open'):msgText('shell.install'))}</button></section>})}
 </div>)}
 {modal==='help'&&<div className="utilities">
 <section><Rotate3D/><div><b>{msgText('shell.orbitAndZoom')}</b><p>{msgText('shell.dragOrUseArrowKeysToRotate')}</p></div></section>
 <section><MousePointer2/><div><b>{msgText('shell.inspectAPart')}</b><p>{msgText('shell.hoverToSeeDetailsSelectALabel')}</p></div></section>
 <section><Keyboard/><div><b>{msgText('shell.findHardware')}</b><p>{msgText('shell.pressCtrlKOrToSearchThen')}</p></div></section>
 </div>}
 {modal==='open'&&<Community/>}
 {modal==='more'&&<div className="utilities">{props.manage&&<button onClick={props.manage}><PackageOpen/>{msgText('shell.modelPackages')}<ChevronRight/></button>}{menus.map(([k,icon])=><button key={k} onClick={()=>k==='install'?install():setModal(k)}>{$t(icon)}{$t(titles[k])}<ChevronRight/></button>)}</div>}
 {modal==='install'&&<div className="utilities">
 <section><MonitorDown/><div><b>{(matchMedia('(display-mode: standalone)').matches?msgText('shell.alreadyRunningInItsOwnWindow'):msgText('shell.installPartscope'))}</b><p>{(location.protocol==='file:'?msgText('shell.toInstallTheAppOpenTheHosted'):$t(''))}{msgText('shell.openTheSiteOverHttpsOrLocalhost')}</p></div></section>
 {import.meta.env.MODE==='studio'?<p>{msgText('shell.thisVersionUsesTheLocalLibraryKeep')}</p>:<OfflineModels/>}</div>}
 {modal==='share'&&<div className="utilities"><p>{msgText('shell.selectAndCopyThisLink')}</p><input aria-label={msgText('shell.shareLink')} readOnly value={location.href.includes('#')?location.href:location.href+'#'+p.id} onFocus={e=>e.target.select()}/></div>}
 </div>
 </dialog>
}

