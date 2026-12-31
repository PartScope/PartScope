import { $t, msgText } from '@partscope/i18n'
import {recipeFor} from '../rules/contract.mjs'
import PagedRow from './PagedRow'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {CircuitBoard,Network,ArrowRight,Settings2,Layers3,Focus,FlipHorizontal2,Search,SearchCheck,Check,MousePointerClick,View,Plus,Crosshair,Scan,ChevronRight,ChevronDown,TriangleAlert,X,Copy,FileDown,Locate,MapPin,Maximize,PenLine,Hexagon,Unplug,FileInput,Download,ArrowUpRight,Upload,FolderOpen,Microscope,ScanSearch,Router} from 'lucide-react'
import {Button,Tabs,Main,Inspector,Next,Issues,Section,ShortSource,Select,SourceSelect,IconBtn,Input,Empty,Stat,KeyVal,Pill,Ext,Spinner,useLoad,Note,Toggle,Modal,SearchBox,useDesk,fields} from './common'
import {get,sourceUrl,fmt,nfmt,searchURL,saveFile,searchKey} from './api'
import {Plane,atText} from './Canvas'
import {paintBoard,pick,pinBounds,mechanic,group} from './boardPaint'
import {project} from '../lib/spatial'
import {accessOf} from '../lib/access'
import {traceAnchor} from '../lib/tracing'
const faces={front:'正面',back:'背面',both:'双面'}
const typeNames={mechanical:'机械位置候选',unplaced:'DNP · 未装',bga:'多焊盘封装',chip:'芯片候选',io:'连接器候选',blank:'缺少料号',other:'器件'}
const decisionLabels={bound:'已核对版本',pending:'独立参考',absent:'记录缺口'}
const linkNote=(link)=>link.boardNo||link.revision?[link.boardNo,link.revision&&'Rev '+link.revision].filter(Boolean).join(' · '):''
export function BoardCheck({s,close}){
 const {doc,run,go,busy}=useDesk()
 const initial=doc.board
 const [o,set]=useState({...initial,source:s?.id||'',mode:!s?'absent':initial.source===s?.id?initial.mode:'bound'})
 const bind=fields(o,set),d=doc.identity
 const ok=s?.boardNo&&s?.revision&&searchKey(s.boardNo)===searchKey(d.boardNo)&&searchKey(s.revision)===searchKey(d.revision)
 return <Modal title={msgText('workshop.relationshipBetweenPointFileAndProject')} onClose={close} narrow>
  <form className="stack" onSubmit={async e=>{e.preventDefault();if(await run('board',o))close()}}>
   <Select label="处理方式" options={s?{pending:'保留独立参考',bound:'绑定为同版点位文件',absent:'没有可靠同版文件'}:{pending:'暂不判定',absent:'没有可靠同版文件'}} {...bind('mode')}/>
   {o.mode==='bound'&&<>
    <div className="comparisonBox"><KeyVal k="项目板号">{$t(d.boardNo||'未填写')} · {$t(d.revision||'未确认')}</KeyVal><KeyVal k="文件板号">{$t(s.boardNo||'未填写')} · {$t(s.revision||'未确认')}</KeyVal></div>
    {!ok&&<Note type="warn">{msgText('workshop.needToVerifyAndFillInThe')}<div className="actions"><button type="button" className="link" onClick={()=>go('identity')}>{msgText('workshop.verifyProject')}</button><button type="button" className="link" onClick={()=>go('sources',s.id)}>{msgText('workshop.verifyFile')}</button></div></Note>}
    <SourceSelect label="独立比对资料" required filter={v=>!['board','report'].includes(v.format)} {...bind('proof')}/>
    <p className="dim">{msgText('workshop.confirmPcbSilkScreenBoardEdgesKey')}</p>
   </>}
   {o.mode==='absent'&&<Note>{msgText('workshop.keepTheOriginalFileForReferenceAnd')}</Note>}
   <Input label={o.mode==='bound'?'比对记录':o.mode==='pending'?'待查内容':'缺失原因和替代证据'} textarea rows="4" required={o.mode!=='pending'} {...bind('note')}/>
   <Button type="submit" kind="primary" disabled={!!busy||o.mode==='bound'&&!ok}>{msgText('workshop.saveDecision')}</Button>
  </form>
 </Modal>
}
export function BoardLinks({onCollect}){
 const {doc,go,run,base,notify,busy}=useDesk()
 const rank=l=>base.allowedHosts.includes(new URL(l.url).hostname)?0:accessOf(l)?.rank||5
 const links=doc.links.filter(q=>q.role==='board').sort((a,b)=>rank(a)-rank(b))
 return <div className="evidenceLinks">
 {links.map(l=>{
  const exists=doc.sources.find(s=>s.url===l.url)
  const can=base.allowedHosts.includes(new URL(l.url).hostname)
  const access=accessOf(l)
  return <article key={l.id}>
   <div className="actions wrap"><Ext url={l.page||l.url}>{(l.url==='https://t.me/schematicslaptop/18022'?msgText('workshop.telegramOriginalPost18022'):$t(l.title))}</Ext>
    <Pill type={exists||can?'ok':'sand'}>{(exists?msgText('workshop.originalPartsFromThisMachine'):(can?msgText('workshop.canBeDirectlyAccessed'):$t(access?.label||'仅线索')))}</Pill></div>
   <small className="mono">{$t(new URL(l.url).hostname.replace(/^www\./,''))}{$t(linkNote(l)&&' · '+linkNote(l))}</small>
   {(access||l.note)&&<p>{$t(access?.info||l.note)}</p>}
   {access?.sha&&<details className="details"><summary>{msgText('workshop.viewTheFingerprintOfTheCompressedPackage')}</summary><p className="mono dim" style={{overflowWrap:'anywhere'}}>{$t(access.sha)}</p></details>}
   {exists?<Button icon={CircuitBoard} onClick={()=>go('board',exists.id)}>{msgText('workshop.viewLocalFiles')}</Button>:can?
    <Button kind="primary" disabled={!!busy} icon={Download} onClick={async()=>{
     const r=await run('fetch',{link:l.id})
     if(r){onCollect?.(r.target);go('board',r.target)}
    }}>{msgText('workshop.acquireAndParse')}</Button>:<div className="actions wrap">
    <Button kind="small" icon={FileInput} onClick={()=>go('sources','archive:'+l.id)}>{msgText('workshop.importAlreadyAcquiredFiles')}</Button>
    {access?.ref&&<Ext url={access.ref}>{$t(access.caption)}</Ext>}</div>}
  </article>
 })}
 <Ext url={searchURL(doc)}>{msgText('workshop.searchByModelAndBoardNumber')}</Ext></div>
}
function Unbound({choose}){
 const {go,doc,base}=useDesk()
 return <><Main title={msgText('workshop.placementMap')} subtitle="读取坐标、脚位与网络" className="noBoard">
  <div className="introPaper"><div className="introDrawing"><CircuitBoard strokeWidth={.9} size={118}/><i/><i/><i/></div>
  <div><small>BOARDVIEW　/　{$t(doc.identity.manufacturer)}</small>
  <h2>{(doc.links.some(l=>l.role==='board')?msgText('workshop.pendingAcquisitionOfSameVersionPositionMap'):msgText('workshop.noEngineeringFileYet'))}</h2>
  <p>{msgText('workshop.supportsPlainTextGencadKicadPcbAnd')}</p>
  <div className="actions wrap"><Button kind="primary" icon={Upload} onClick={()=>go('sources','add-board')}>{msgText('workshop.importPointMap')}</Button><a className="btn" href="/api/sample/board.csv" download>{msgText('workshop.downloadTableTemplate')}</a></div></div></div>
  <div className="pageContent"><Section title={msgText('workshop.foundClues')}><BoardLinks/></Section></div>
 </Main><Inspector title={msgText('workshop.versionReview')} footer={<Next/>}>
  <Section title={$t(doc.identity.name)}><p className="dim">{$t(recipeFor(doc.category,base.recipes).inspect)}</p>
  <KeyVal k="板号">{$t(doc.identity.boardNo)}</KeyVal><KeyVal k="硬件修订">{$t(doc.identity.revision)}</KeyVal>
  <Button block onClick={choose} icon={PenLine}>{(doc.board.mode==='absent'?msgText('workshop.modifyNotchRecord'):msgText('workshop.noFilesRecordedForThisVersion'))}</Button>
  {doc.board.note&&<Note>{$t(doc.board.note)}</Note>}</Section>
  <Section title={msgText('workshop.thisStepCheck')}><Issues/></Section>
 </Inspector></>
}
export function Points(){
 const {doc,target}=useDesk()
 const boards=doc.sources.filter(s=>s.format==='board')
 const [id,set]=useState(boards.some(s=>s.id===target)?target:doc.board.source)
 useEffect(()=>{if(boards.some(s=>s.id===target))set(target)},[target])
 const s=boards.find(s=>s.id===id)||boards[0]
 const [dialog,open]=useState(false)
 return <>{s?<LoadMap key={s.id+s.data} {...{boards,s,set,choose:()=>open(true)}}/>:<Unbound choose={()=>open(true)}/>}
 {dialog&&<BoardCheck s={s} close={()=>open(false)}/>}</>
}
function LoadMap(props){
 const {doc}=useDesk(),{s}=props
 const {pending,value,error}=useLoad(signal=>get('projects/'+doc.id+'/source/'+s.id+'/board',signal),[s.id])
 if(pending||error)return <Main>{error?<Empty title={msgText('workshop.originalNotLoaded')} desc={error}/>:<Spinner>{msgText('workshop.indexingComponentsAndPads')}</Spinner>}</Main>
 return <MapView {...props} b={value}/>
}
function MapView({b,s,boards,set,choose}){
 const {doc,snap,policy,go,target,setDrawer,notify,run}=useDesk()
 const bound=doc.board.source===s.id&&doc.board.mode==='bound'
 const calibrated=bound&&doc.align[s.id]&&!snap.audit.issues.some(i=>['align','board'].includes(i.stage)&&(i.target===s.id||i.stage==='board'))
 const anchor=calibrated&&traceAnchor(doc,snap.audit)
 const [side,setSide]=useState('front'),[flipped,flip]=useState(true)
 const [q,setQ]=useState(''),[filter,filterBy]=useState('all'),[net,selectNet]=useState(''),[selected,setSel]=useState(''),[pin,pickPin]=useState('')
 const [layers,showLayers]=useState(false),[labels,showLabels]=useState(true),[pads,showPads]=useState(true),[traces,showTraces]=useState(true),[layer,showLayer]=useState('all')
 const [full,setFull]=useState(false),[toolbox,setTool]=useState(false),[advanced,setAdvanced]=useState(false)
 const pl=useRef(),hover=useRef(),tip=useRef(),readout=useRef(),boxRef=useRef(),search=useRef()
 const index=useMemo(()=>new Map(b.parts.map(p=>[p.ref,p])),[b])
 const p=index.get(selected)
 const groupName=p&&typeNames[group(p)]
 const a=doc.align[s.id],unit=b.unit==='mm'?'mm':'原始单位'
 const count=b.counts,sample=s.boardNo==='CG14745BS'&&index.has('G1_T')
 const query=searchKey(q)
 const sets=useMemo(()=>{
  const z=new Map()
  for(const part of b.parts)for(const pad of part.pins)if(pad.net){
   let n=z.get(pad.net)
   if(!n){n=[];z.set(pad.net,n)}
   n.push({p:part,a:pad})
  }
  return z
 },[b])
 const tracesList=useMemo(()=>[...new Set(b.routes.map(r=>r.layer).filter(Boolean))],[b])
 const parts=useMemo(()=>b.parts.filter(p=>side==='both'||p.side===side),[side,b])
 const matches=useMemo(()=>{
  if(!query)return []
  const refs=b.parts.filter(p=>searchKey([p.ref,p.value,p.footprint].join(' ')).includes(query)).map(p=>({key:p.ref,description:p.value,kind:'part'}))
  const nets=b.nets.filter(n=>searchKey(n.name).includes(query)).map(n=>({key:n.name,description:n.pins+' 个焊盘',kind:'net'}))
  const rank=p=>searchKey(p.key)===query?0:searchKey(p.key).startsWith(query)?1:2
  return [...nets,...refs].sort((m,n)=>rank(m)-rank(n)||m.key.localeCompare(n.key,undefined,{numeric:true})).slice(0,70)
 },[query,b])
 const end=sets.get(net)||[],segments=net?b.routes.filter(x=>x.net===net):[]
 const marked=useMemo(()=>{
  if(filter==='all')return null
  return new Set(b.parts.filter(p=>filter==='gddr'?/GDDR[567]/i.test(p.value):filter==='mechanic'?mechanic(p):filter==='unknown'?!p.value:filter==='chip'?['bga','chip'].includes(group(p)):false).map(p=>p.ref))
 },[filter,b])
 const draw=(c,v)=>paintBoard(c,v,b,{parts,selection:selected,net,subset:marked,labels,pins:pads,showRoutes:traces,layer,hovered:hover.current})
 function fit(list,larger=.045){
  const floor=Math.max(b.bounds.w,b.bounds.h)*larger
  pl.current.fit(pinBounds(list,floor),54)
 }
 function selectPart(part,zoom=true,keep=false,newPin=''){
  if(!part)return
  setSel(part.ref);setQ('');setFull(false);pickPin(newPin)
  if(!keep){selectNet('');filterBy('all')}
  if(part.side!=='unknown'&&part.side!==side&&side!=='both')setSide(part.side)
  if(part.side==='unknown')setSide('both')
  if(zoom)fit([part],.023)
 }
 function setNetwork(n,ref='',padNo='',zoom=true){
  const ends=sets.get(n)||[]
  if(!ends.length)return
  selectNet(n);setQ('');filterBy('all');pickPin(padNo)
  const target=ends.find(e=>e.p.ref===ref)||ends[0]
  setSel(target.p.ref)
  const sides=new Set(ends.map(e=>e.p.side))
  if(sides.size>1||sides.has('unknown'))setSide('both')
  else setSide(target.p.side)
  if(zoom)fit(ends.map(e=>e.a),.052)
 }
 function match(m){if(m)m.kind==='net'?setNetwork(m.key):selectPart(index.get(m.key))}
 function reset(){
  selectNet('');setSel('');setQ('');pickPin('');filterBy('all')
  setFull(false);pl.current.fit()
 }
 useEffect(()=>{
  if(target&&index.has(target))selectPart(index.get(target))
  else if(target&&sets.has(target))setNetwork(target)
 },[target])
 function onTap(p,s){
  const result=pick(parts,p,s,selected)
  if(!result){setSel('');selectNet('');pickPin('');return}
  if(result.pin?.net)setNetwork(result.pin.net,result.p.ref,result.pin.num,false)
  else selectPart(result.p,false,!!marked)
  if(window.innerWidth<=1010)setDrawer('right')
 }
 function onHover(pt,s,xy){
  const a=tip.current
  if(!a)return
  const hit=pt&&pick(parts,pt,s,selected)
  hover.current=hit
  if(pt)readout.current.textContent=fmt(pt[0])+' , '+fmt(pt[1])+'  '+unit
  a.hidden=!hit
  if(hit){
   const part=hit.p
   const tag=hit.nearest?('  /  '+hit.nearest.num+'   '+(hit.nearest.net||'无网名')):''
   a.textContent=part.ref+tag
   a.style.left=Math.max(8,Math.min(xy[0]+13,boxRef.current.offsetWidth-a.offsetWidth-14))+'px'
   a.style.top=(xy[1]<60?xy[1]+19:xy[1]-38)+'px'
  }
 }
 function showGroup(kind){
  filterBy(kind===filter?'all':kind)
  selectNet('');pickPin('');setSel('');setFull(false);pl.current.fit()
  if(kind==='gddr')setSide('front')
 }
 const groups=[...(sample?[['gddr','显存']]:[]),['chip','芯片'],['mechanic','固定点'],['unknown','缺少料号']]
 return <><Main className="boardWork">
  <header className="mapBar">
   <div className="findPart" ref={search}>
    <SearchBox value={q} onChange={v=>{setQ(v);showLayers(false)}} placeholder={msgText('workshop.positionPartNumberOrUsername')} onKeyDown={e=>{if(e.key==='Enter')match(matches[0]);if(e.key==='Escape')setQ('')}}/>
    {query&&<div className="finder">{matches.length?matches.map(m=><button key={m.kind+m.key} onClick={()=>match(m)}>{m.kind==='part'?<CircuitBoard size={16}/>:<Network size={16}/>}<b>{$t(m.key)}</b><span>{$t(m.description||'缺少料号')}</span></button>):<p>{msgText('workshop.noMatchingRecords')}</p>}</div>}
   </div>
   <Tabs options={faces} value={side} onChange={k=>{setSide(k);setSel('');pickPin('')}}/>
   <div className="layerTools"><IconBtn icon={Settings2} label="显示设置" active={layers} onClick={()=>{showLayers(!layers);setQ('')}}/>
    {layers&&<div className="pop stack"><Toggle checked={labels} onChange={showLabels}>{msgText('workshop.showPositionNumber')}</Toggle>
    <Toggle checked={pads} onChange={showPads}>{msgText('workshop.pad')}</Toggle><Toggle checked={flipped} onChange={flip}>{msgText('workshop.reviewRearMirrorView')}</Toggle>
    {!!b.routes.length&&<><Toggle checked={traces} onChange={showTraces}>{msgText('workshop.linesAndViaHolesWithinTheFile')}</Toggle>
    <Select value={layer} onChange={showLayer} options={[[ 'all','所有铜层'],...tracesList.map(n=>[n,n])]}/></>}
    <Button onClick={()=>showLayers(false)}>{msgText('workshop.completed2')}</Button></div>}
   </div>
  </header>
  <div className="mapSurface" ref={boxRef}>
   <Plane ref={pl} draw={draw} rect={b.bounds} pad={36} resetKey={s.id} onHover={onHover} onTap={onTap} mirror={side==='back'&&flipped} label="交互点位图">
    <div className="mapRibbon">
     <div><small>{$t(b.format)}</small><b>{$t(s.boardNo||s.label)}{s.revision&&<em>REV {$t(s.revision)}</em>}</b></div>
     <div className="mapScale">{(side==='both'?msgText('workshop.frontViewOverlay'):(side==='back'&&flipped?msgText('workshop.rearViewMirror'):$t(faces[side])))} <i/> {(b.unit==='raw'&&!calibrated?msgText('workshop.uncalibrated'):(calibrated?msgText('workshop.calibrated'):msgText('workshop.fileUnitMm')))}</div>
    </div>
    <div className="tip" ref={tip} hidden/>
    <div className="coords" ref={readout}>X , Y　{$t(unit)}</div>
    {(net||p||marked)&&<button className="cancelFocus" onClick={reset}><X size={13}/>{$t(net||selected||('已选 '+marked.size+' 条'))}</button>}
   </Plane>
  </div>
  <div className="pointsFoot">
   <PagedRow name="点位分类" className="chipRow" current={filter}>{groups.map(([k,t])=><button key={k} onClick={()=>showGroup(k)} className={k===filter?'on':''}><i className={k}/>{$t(t)}</button>)}
    {sample&&<button className="traceLink" onClick={()=>setNetwork('FBA_D_33')}><Network size={14}/>{msgText('workshop.trackFbaD33')}</button>}</PagedRow>
   <span className="subtle hoverHint">{msgText('workshop.clickToSelectComponentThenClickPad')}</span>
  </div>
 </Main>
 <Inspector title={(net?msgText('workshop.networkTracing'):(p?msgText('workshop.componentInspection'):(marked?msgText('workshop.filterResults'):msgText('workshop.pointFile'))))} tag={
  p||net||marked?<IconBtn icon={X} label="清除选中" onClick={reset}/>:<Pill type={bound?'ok':'sand'}>{(bound?msgText('workshop.alreadyBound'):msgText('workshop.independentReference'))}</Pill>}
  footer={<div className="stack tight">
   {p&&anchor&&(net||doc.bom.parts.some(q=>q.physical&&q.ref===p.ref))&&<Button kind="primary" block icon={Scan} onClick={()=>go('model',net?'net:'+net:doc.bom.parts.find(q=>q.ref===p.ref&&q.physical).id)}>{(net?msgText('workshop.verifyOn3dModel'):msgText('workshop.view3dCloseUp'))}</Button>}
   {p&&<Button kind={anchor?'':'primary'} onClick={()=>calibrated?go('bom','ref:'+p.ref):bound?go('align',s.id):choose()} block icon={calibrated?Plus:Crosshair}>
    {(calibrated?((doc.bom.parts.some(q=>q.physical&&q.ref===p.ref)?msgText('workshop.locateInPartsList'):(mechanic(p)?msgText('workshop.establishANoEntryZoneHere'):msgText('workshop.addComponentByThisPositionNumber')))):(bound?msgText('workshop.firstCalibrateCoordinates'):msgText('workshop.verifyFileVersion')))}</Button>}
   {!p&&<Button kind="primary" icon={bound?Crosshair:SearchCheck} block onClick={bound?()=>go('align',s.id):choose}>{(bound?msgText('workshop.viewCalibration'):msgText('workshop.verifyFileVersion'))}</Button>}
   <Button block kind="plain" onClick={()=>go('facts')}>{msgText('workshop.continueVerifyingSpecifications')} <ArrowRight size={14}/></Button></div>}>
  {!!net&&<Section title={$t(net)} className="networkPane" action={<IconBtn icon={Scan} label="定位全部端点" onClick={()=>fit(end.map(t=>t.a),.052)}/>}>
   <div className="lineLegend"><i/> {$t(nfmt(end.length))} {msgText('workshop.onePad')} {(segments.length?msgText('workshop.documentedCableSegments', segments.length):msgText('workshop.showOnlySameNetworkRelationships'))}</div>
   <div className="netList">{end.slice(0,full?end.length:16).map(({a,p:row},i)=><button className={selected===row.ref&&(!pin||pin===a.num)?'on':''} key={i}
    onClick={()=>selectPart(row,true,true,a.num)}><span>{$t(row.ref)}</span><b>{$t(a.num||'—')}</b><small>{$t(faces[row.side]||'面别未知')}</small><ChevronRight size={13}/></button>)}</div>
   {end.length>16&&!full&&<button className="link" onClick={()=>setFull(true)}>{msgText('workshop.viewAll')} {$t(nfmt(end.length))} {msgText('workshop.aEndpoint')}</button>}
   <button className="link" onClick={()=>{selectNet('');pickPin('')}}>{msgText('workshop.exitNetworkTracking')}</button>
  </Section>}
  {p&&<PartSummary key={p.ref} {...{p,index,fit,a,calibrated,bound,unit,s,groupName,pin,net,setNetwork,selectPart,notify}}/>}
  {!p&&marked&&<Section title={$t(groups.find(([k])=>k===filter)?.[1]+' · '+nfmt(marked.size))}>
   {filter==='mechanic'&&<Note>{msgText('workshop.retainTheOriginalPartNumbersForFront')}</Note>}
   <div className="netList">{[...marked].slice(0,full?marked.size:32).map(ref=><button key={ref} onClick={()=>selectPart(index.get(ref),true,true)}>
    <span>{$t(ref)}</span><small>{$t(faces[index.get(ref).side]||'未知')}</small><ChevronRight size={13}/></button>)}</div>
    {marked.size>32&&!full&&<button className="link" onClick={()=>setFull(true)}>{msgText('workshop.expandAllResults')}</button>}
  </Section>}
  {!p&&!net&&!marked&&<>
   <Section title={$t(s.boardNo||b.format)} action={<button className="link" onClick={()=>go('sources',s.id)}>{msgText('workshop.source')} <ArrowUpRight size={13}/></button>}>
    {boards.length>1?<Select value={s.id} onChange={set} options={boards.map(q=>[q.id,q.label])}/>:<p className="dim filename">{$t(s.label)}</p>}
    <div className="statGrid"><Stat label="位号">{$t(nfmt(count.references))}</Stat><Stat label="焊盘">{$t(nfmt(count.pads))}</Stat><Stat label="具名网络">{$t(nfmt(count.nets))}</Stat><Stat label="铜线段">{$t(nfmt(count.segments))}</Stat></div>
    <div className="splitLegend"><span>{msgText('atlas.front')} {$t(nfmt(count.front))}</span><span>{msgText('builder.back')} {$t(nfmt(count.back))}</span></div>
    <div className="splitLine"><span style={{width:count.front/count.references*100+'%'}}/></div>
    {!!count.unknown&&<p>{$t(count.unknown)} {msgText('workshop.unitNumberFaceUnknown')}</p>}
   </Section>
   <Section title={msgText('workshop.evidenceScope2')}>
    <div className="proofLine"><Check size={15}/> {$t(policy.lanes[b.level])}</div>
    {!count.segments?<Note type="warn">{msgText('workshop.noActualCopperTraceRecordsWhenSelecting')}</Note>:
    <Note>{msgText('workshop.onlyDrawTheSegmentsAndViaPoints')}</Note>}
    <KeyVal k="文件单位">{(b.unit==='mm'?msgText('workshop.millimeter'):msgText('workshop.notDeclared'))}</KeyVal>
    <KeyVal k="待核对料号">{$t(nfmt(count.unlabelled))}</KeyVal>
    <KeyVal k="未具名焊盘">{$t(nfmt(count.pads-count.connectedPads))}</KeyVal>
    <button className="link" onClick={()=>setAdvanced(!advanced)}>{(advanced?msgText('builder.collapse'):msgText('workshop.viewAnalysisRecord'))}<ChevronDown size={14}/></button>
    {advanced&&<div className="resolution">{b.warnings.map((w,i)=><p key={i}>{$t(w)}</p>)}<p>{$t(b.sourceNote)}</p><code>{s.hash}</code>
     <p>{b.version} {msgText('workshop.reParseCausesPointPositionChangesRequiring')}</p><Button onClick={()=>run('reparse',{source:s.id})}>{msgText('workshop.reParseWithOriginalParts')}</Button></div>}
   </Section>
   {sample&&<Section title={msgText('workshop.differencesFromThePreviousDraft')}>
    <p className="dim">{msgText('workshop.eightGpuMemoryPadLocationsAreDistributed')}</p>
    <button className="link" onClick={()=>showGroup('gddr')}>{msgText('workshop.viewEightLocations')} <ArrowRight size={14}/></button>
   </Section>}
   <Section title={msgText('workshop.projectRelationships')}>
    <KeyVal k="项目板号">{$t(doc.identity.boardNo||'未确认')}</KeyVal>
    <KeyVal k="修订">{$t(doc.identity.revision||'未确认')}</KeyVal>
    {doc.board.note&&<p className="dim">{$t(doc.board.note)}</p>}
    <div className="actions wrap"><button className="link" onClick={choose}>{msgText('workshop.changeMatchStatus')}</button><button className="link" onClick={()=>go('sources','add-board')}>{msgText('workshop.importOtherLocations')}</button></div>
   </Section></>}
 </Inspector></>
}
function PartSummary({p,index,fit,a,calibrated,bound,unit,s,groupName,pin,net,setNetwork,selectPart,notify}){
 const {doc,go,run}=useDesk()
 const [q,setQ]=useState(''),[more,expand]=useState(false)
 const anchor=a&&calibrated?project(a.H,[p.x,p.y]):null
 const mate=/_[TB]$/.test(p.ref)&&index.get(p.ref.slice(0,-1)+(p.ref.endsWith('_T')?'B':'T'))
 const same=mate&&Math.hypot(p.x-mate.x,p.y-mate.y)<.002
 const pads=q?p.pins.filter(a=>searchKey(a.net+' '+a.num).includes(searchKey(q))):p.pins
 const add=async()=>{
  const r=await run('fact',{fact:{field:'位号 '+p.ref,value:p.value,source:s.id,ref:p.ref,quote:p.ref,level:'observed'}})
  if(r)go('facts',r.target)
 }
 return <><Section title={$t(p.ref)} action={<IconBtn icon={Focus} label="定位器件" onClick={()=>fit([p],.024)}/>}>
  <div className="actions wrap"><Pill>{$t(faces[p.side]||'面别未知')}</Pill><Pill>{$t(groupName)}</Pill></div>
  {p.value?<p className="partValue">{$t(p.value)}</p>:<Note>{msgText('workshop.thisLocationNumberDoesNotExplicitlyState')}</Note>}
  {same&&mechanic(p)&&<Note>{msgText('builder.and')} <button className="link" onClick={()=>selectPart(mate)}>{$t(mate.ref)}</button> {msgText('workshop.sameCoordinatePleaseVerifyTheSameFixed')}</Note>}
  <KeyVal k="封装记录" mono>{$t(p.footprint)}</KeyVal>
  <KeyVal k="焊盘数">{msgText('workshop.items2', p.pins.length)}</KeyVal>
  <KeyVal k="原始中心" mono>{$t(fmt(p.x))} , {$t(fmt(p.y))}</KeyVal>
  <KeyVal k="焊盘外包" mono>{$t(fmt(p.w))} × {$t(fmt(p.h))}</KeyVal>
  <KeyVal k="单位">{$t(unit)}</KeyVal>
  {anchor&&<KeyVal k="项目中心" mono>{$t(fmt(anchor[0]))} , {$t(fmt(anchor[1]))} mm</KeyVal>}
  {p.value&&<button className="link" onClick={add}>{msgText('workshop.addSpecificationsToBeReviewed')} <Plus size={14}/></button>}
 </Section>
 <Section title={msgText('workshop.pinsAndNets', p.pins.length)}>
  {p.pins.length>10&&<SearchBox value={q} onChange={setQ} placeholder={msgText('workshop.filterNeedleNumberUsername')}/>}
  <div className="pinList">{pads.slice(0,more?pads.length:40).map((a,i)=>
   <button disabled={!a.net} className={a.net===net&&a.net&&(!pin||pin===a.num)?'on':''} key={i}
    onClick={()=>setNetwork(a.net,p.ref,a.num)}><b>{$t(a.num||'—')}</b><span>{$t(a.net||'未具名')}</span>{a.net&&<Network size={13}/>}</button>)}
  </div>
  {!pads.length&&<p className="dim">{msgText('workshop.noMatchingPad')}</p>}
  {!more&&pads.length>40&&<button className="link" onClick={()=>expand(true)}>{msgText('workshop.expandAll')} {$t(nfmt(pads.length))} {msgText('workshop.aPad')}</button>}
 </Section>
 </>}
