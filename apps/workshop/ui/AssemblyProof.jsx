import { $t, msgText } from '@partscope/i18n'
import React,{useState,useEffect,useRef} from 'react'
import {Boxes,Scan,FileCheck2,Radio,Focus,Eye,Check,ArrowLeft,ExternalLink,RefreshCcw,ArrowRight,Upload,Layers,ChevronRight,ChevronLeft} from 'lucide-react'
import {useDesk,Main,Inspector,Button,IconBtn,Section,KeyVal,Pill,Note,Spinner,Ext} from './common'
import {get} from './api'
import {useVisible} from './visibility'

const local=import.meta.env.MODE==='studio'
const num=v=>String(Math.round(v*1000)/1000)
export function ProofEntry(){
 const {doc,go,tab}=useDesk()
 if(tab!=='model'||doc.sandbox||!doc.factory&&doc.model&&!doc.recipe)return null
 return <Button kind={doc.factory?'primary':''} icon={Scan} onClick={()=>go('model','proof')}>{(doc.factory?msgText('workshop.physicalLocationAndAssemblyRecords'):msgText('workshop.physicalAssembly'))}</Button>
}
function Frame({source,sites,hit,select}){
 const [zoom,focus]=useState(false),[marks,mark]=useState(true)
 const points=source.registration?.points||[]
 const bounds=sites.map(q=>q.box).concat(points.map(q=>[...q.px,0,0]))
 const [x,y,w,h]=hit?.box||[0,0,source.width,source.height]
 const start=j=>Math.min(...bounds.map(b=>b[j]))
 const end=j=>Math.max(...bounds.map(b=>b[j]+b[j+2]))
 const margin=Math.min(source.width,source.height)*.035
 const box=zoom&&hit?[x-w*.25-10,y-h*.25-10,w*1.5+20,h*1.5+20]:bounds.length?[start(0)-margin,start(1)-margin,end(0)-start(0)+2*margin,end(1)-start(1)+2*margin]:[0,0,source.width,source.height]
 const order=sites.slice().sort((a,b)=>b.box[2]*b.box[3]-a.box[2]*a.box[3])
 return <div className="proofViewer">
  <svg viewBox={box.join(' ')} role="img" aria-label={msgText('workshop.andPhysicalReferencePoints', source.label)} preserveAspectRatio="xMidYMid meet">
   <image href={source.image} width={source.width} height={source.height}/>
   {marks&&order.map(q=><rect key={q.id} className={hit===q?'on':''} vectorEffect="non-scaling-stroke"
    x={q.box[0]} y={q.box[1]} width={q.box[2]} height={q.box[3]} onClick={()=>select(q)}>
    <title>{q.id}</title></rect>)}
   {marks&&!zoom&&points.map(({px,check},i)=><circle key={i} cx={px[0]} cy={px[1]} r={box[2]*.004} fill={check?'#fbd37f':'#88edcf'} stroke="#102e36" vectorEffect="non-scaling-stroke"/>)}
  </svg>
  <div className="proofActions">
   <button aria-pressed={marks} onClick={()=>mark(!marks)}><Eye size={15}/>{msgText('workshop.pointBox')}</button>
   <button aria-pressed={zoom} disabled={!hit} onClick={()=>focus(!zoom)}><Focus size={15}/>{(zoom?msgText('workshop.fullView'):msgText('workshop.localMagnification'))}</button>
  </div>
 </div>
}
function SiteView({data:d}){
 const [sample,pick]=useState(d.sources.find(s=>s.registration)?.id||d.sources[0].id)
 const [active,choose]=useState(''),[query,search]=useState('')
 const photos=d.sources.filter(s=>s.registration&&s.image)
 const source=photos.find(q=>q.id===sample)||photos[0]
 const sites=d.parts.filter(v=>v.proof===source?.id&&v.box)
 const hit=sites.find(v=>v.id===active)||sites.find(q=>q.id!==d.parts[0]?.id)||sites[0]
 const fit=d.report.registrations.find(q=>q.source===source?.hash)
 const name=v=>d.families.find(f=>f.id===v.family)?.name||v.family
 const filtered=sites.filter(v=>(v.id+' '+v.family+' '+name(v)).toLowerCase().includes(query.trim().toLowerCase()))
 const selected=useRef()
 const select=v=>{choose(v.id);search('')}
 useEffect(()=>{
  const el=selected.current,box=el?.parentElement
  if(el&&box&&(el.offsetTop<box.scrollTop||el.offsetTop+el.offsetHeight>box.scrollTop+box.clientHeight))box.scrollTop=el.offsetTop-box.clientHeight*.38
 },[hit])
 if(!source)return <Note type="warn">{msgText('workshop.noCalibratedReferenceImageAvailable')}</Note>
 const pos=sites.indexOf(hit)
 return <>
  <div className="proofSources">{photos.map(s=><button key={s.id} aria-pressed={source===s} onClick={()=>{pick(s.id);choose('');search('')}}>{$t(s.label?.replace(/^原片 · /,''))}</button>)}</div>
  <Frame key={source.id} {...{source,sites,hit,select}}/>
  <div className="proofCaption">
   <span><i/>{msgText('workshop.markPoint')}　<i/>{msgText('workshop.independentVerificationPoint')}</span>
   {fit&&<span>{msgText('workshop.maximumVerificationError')} <b>{$t(num(fit.check))} mm</b></span>}
   <Ext url={source.url}>{msgText('workshop.referenceOriginalImage')}</Ext>
  </div>
  <div className="proofChooser">
   <input aria-label={msgText('workshop.filterPhysicalLocationPoints')} placeholder={msgText('workshop.filterPoints', sites.length)} value={query} onChange={e=>search(e.target.value)}/>
   <span>{hit&&<><b>{hit.id}</b>　{$t(num(hit.x))} × {$t(num(hit.y))} mm</>}</span>
   <IconBtn label="上一个点位" icon={ChevronLeft} disabled={pos<=0} onClick={()=>select(sites[pos-1])}/>
   <IconBtn label="下一个点位" icon={ChevronRight} disabled={pos<0||pos===sites.length-1} onClick={()=>select(sites[pos+1])}/>
  </div>
  <div className="siteGrid">
   {filtered.map(v=><button key={v.id} className="sitePick" ref={v===hit?selected:null} aria-pressed={v===hit} onClick={()=>choose(v.id)}><span>{v.id}</span><small>{$t(name(v))}</small></button>)}
   {!filtered.length&&<p>{msgText('workshop.thisOriginalPhotoHasNoValidPoint')}</p>}
  </div>
 </>
}
function Locks({data:d}){
 return <div className="proofFlow">{d.inventory.rows.map(r=>{
  const lock=d.locked.find(a=>a.family===r.family)
  const family=d.families.find(a=>a.id===r.family)
  return <article key={r.family}>
   <div><h3>{$t(r.name)}　× {$t(r.instances)}</h3><Pill type={lock?'ok':'sand'}>{(lock?msgText('workshop.alreadyLocked'):(r.matches.length?msgText('workshop.toBeSelected'):msgText('workshop.missingParts')))}</Pill></div>
   <p>{$t(r.footprint)}　·　{$t(r.size.join(' × '))} mm</p>
   <code>{$t(lock?.key||r.matches.map(q=>q.key).join('、')||'待匹配精确版本')}</code>
   {lock&&<p title={lock.sha256}>SHA-256　{$t(lock.sha256.slice(0,20))}…</p>}
   {family?.limitations&&<p>{$t(family.limitations)}</p>}
   {!!r.rejected?.length&&<details><summary>{msgText('workshop.unusedVersion')}</summary>{r.rejected.slice(0,8).map(q=><p key={q.key}>{$t(q.key)}　{$t(q.why.join('、'))}</p>)}</details>}
  </article>
 })}</div>
}
function Checks({data:d}){
 const r=d.receipt
 return <div className="proofFlow">
  {r&&<article>
   <div><h3>{msgText('workshop.geometricReview')}</h3><Pill type={r.deviations?.length?'sand':'ok'}>{(r.deviations?.length?msgText('workshop.keepTolerance'):msgText('workshop.caliperPassesThrough'))}</Pill></div>
   <p>{$t(r.vertices)} {msgText('workshop.oneGridSamplingPoint')}　{$t(r.bores)} {msgText('workshop.drillHoleClearance')}　{$t(r.candidates)} {msgText('workshop.groupCollisionCandidates')}</p>
   <code>GLB　{$t(r.asset)}</code>
   {r.gauges.map(g=><p key={g.id}>{g.type.toUpperCase()}　·　{$t(g.contacts)} {msgText('workshop.oneContactPosition')}　{$t(g.rays)} {msgText('workshop.laneDetectionRay')}{(g.pitch?msgText('workshop.mmSpacing2', g.pitch):$t(''))}</p>)}
   {r.deviations?.map(q=><Note type="warn" key={q.id}>{q.id}　{msgText('workshop.physicalItem')} {$t(q.observed)} {msgText('workshop.mmReferenceBoundary')} {$t(q.limit)} {msgText('workshop.mmDifference')} {$t(q.overlap)} mm。{$t(q.note)}</Note>)}
  </article>}
  {d.report.registrations.map(f=><article key={f.source}><h3>{$t(d.sources.find(s=>s.hash===f.source)?.label)}</h3><p>{$t(f.points)} {msgText('workshop.aBenchmarkAndVerificationPointFitRms')} {$t(f.rms)} {msgText('workshop.mmIndependentVerificationOfMaximumDeviation')} {$t(f.check)} mm</p></article>)}
  <article><h3>{msgText('workshop.evidenceBoundary')}</h3><p>{$t(d.scope)}</p>
  {d.missing.map(v=><p key={v.name}><b>{$t(v.name)}</b>　{$t(v.reason)}</p>)}</article>
 </div>
}
export function AssemblyProof(){
 const {doc,go,snap,busy,run}=useDesk()
 const [data,load]=useState(),[fail,problem]=useState(''),[mode,show]=useState(0),[trial,prepare]=useState()
 const file=useRef()
 const visible=useVisible()
 useEffect(()=>{
  if(!visible)return
  const ctl=new AbortController()
  get('factory/'+doc.id+'?rev='+snap.rev,ctl.signal).then(d=>{if(!ctl.signal.aborted){load(d);problem('')}}).catch(e=>{if(!ctl.signal.aborted)problem(e.message)})
  return()=>ctl.abort()
 },[doc.id,snap.rev,visible])
 const stale=busy||data?.rev!==snap.rev
 const act=async(op,args={},label='处理中')=>{
  if(stale)return
  problem('')
  try{
   const promise=run(op,args,null,{factory:true,propagate:true,label})
   if(op==='preview'&&local)location.hash='#live/'+doc.id
   const result=await promise
   if(result&&op==='submit')prepare()
   return result
  }catch(e){problem(e.message)}
 }
 async function trialFile(e){
  const f=e.target.files[0];e.target.value=''
  if(!f)return
  try{
   prepare()
   if(f.size>8*1024*1024)throw Error('请只导入清单文件，原片通过资料页归档')
   const data=JSON.parse(await f.text()),plan=data.plan||data
   const result=await act('check',{plan},'检查实物清单')
   if(result)prepare({result,plan})
  }catch(e){problem(e.message)}
 }
 const report=data?.report,locked=!!data?.freeze,approved=!!doc.approval
 const canLock=report&&!report.missing&&data.inventory.suggested.length===report.families
 return <>
  <Main className="assemblyProof">
   <div className="proofBar">
    <Button icon={ArrowLeft} onClick={()=>go('model')}>{msgText('workshop.model')}</Button>
    {report&&['对照原图','版本清单','量规检查'].map((v,i)=><button key={v} aria-pressed={mode===i} onClick={()=>show(i)}>{$t(v)}</button>)}
   </div>
   {fail&&<Note type="warn">{$t(fail)}</Note>}
   {!data&&!fail?<Spinner>{msgText('workshop.loadPhysicalEvidence')}</Spinner>:!report?<div className="proofStart">
    <Layers size={36}/><h2>{msgText('workshop.startFromOriginalComponentsFromTheSame')}</h2>
    <p>{msgText('workshop.archiveFrontAndRearViewsSlotCover')}</p>
    <Button icon={ArrowRight} onClick={()=>go('sources')}>{msgText('workshop.openDocumentation')}</Button>
   </div>:!visible?null:mode===0?<SiteView data={data}/>:mode===1?<Locks data={data}/>:<Checks data={data}/>}
  </Main>
  <Inspector title={msgText('workshop.physicalAssembly')} tag={<Pill>r{$t(snap.rev)}</Pill>} footer={
   <div className="stack tight">
    {!locked&&report&&<><Button icon={RefreshCcw} onClick={()=>act('rescan',{},'检索公共件')} disabled={stale||approved}>{msgText('workshop.reFetchPublicComponents')}</Button>
    <Button kind="primary" icon={Boxes} disabled={stale||!canLock||approved} onClick={()=>act('lock',{bindings:data.inventory.suggested},'锁定精确版本')}>{msgText('workshop.lockAllMatches')}</Button></>}
    {locked&&<><Button kind="primary" icon={Radio} disabled={stale||approved||!!data.issues.length} onClick={()=>act('preview',{},'生成实时预览')}>{(local?msgText('workshop.reassembleAndPreviewInRealTime'):msgText('workshop.generateAssemblyPreview'))}</Button>
     {!data.receipt&&<Button icon={FileCheck2} disabled={stale||approved||!!data.issues.length} onClick={()=>act('checkin',{},'检查量规并检入')}>{msgText('workshop.checkInForReviewAndRevision')}</Button>}</>}
    {data?.ready&&local&&<Button icon={ExternalLink} onClick={()=>{location.hash='#'+doc.id}}>{msgText('workshop.viewInHardwareAtlas')}</Button>}
   </div>}>
   <Section title={msgText('workshop.productionProgress')}>
    {data?.steps.map(q=><div className={'proofStep '+q.state} key={q.key}><i>{q.state==='done'&&<Check size={11}/>}</i>{$t(q.label)}</div>)}
    {report&&<>
     <KeyVal k="实物点位">{$t(report.count)} {msgText('builder.locations')}</KeyVal>
     <KeyVal k="公共件">{$t(report.families)} {msgText('workshop.seedMissing')} {$t(report.missing)} {msgText('workshop.seed')}</KeyVal>
     <KeyVal k="显微图">{$t(report.microscopy)} {msgText('workshop.aDie')}</KeyVal>
    </>}
    {data?.issues.map((issue,i)=><Note type="warn" key={i}>{$t(issue)}</Note>)}
    {data?.receipt?.deviations?.map(q=><Note type="warn" key={q.id}>{$t(q.note)} {msgText('atlas.deviation')} {$t(q.overlap)} mm。</Note>)}
   </Section>
   <Section title={msgText('workshop.studioTools')}>
    <Button block icon={Boxes} onClick={()=>go('stock','assembly')}>{msgText('workshop.commonComponentLibraryAndAgent')}</Button>
    {!approved&&<><input hidden type="file" accept=".json" aria-label={msgText('workshop.importAssemblyList')} ref={file} onChange={trialFile}/>
     <Button block icon={Upload} disabled={stale} onClick={()=>file.current.click()}>{msgText('workshop.estimateAssemblyList')}</Button>
     {trial&&<><p className="dim">{trial.plan.parts.length} {msgText('workshop.aPointLocation2')} {trial.plan.families.length} {msgText('workshop.addComponentSubmitAndThenRetrieveAgain')}</p>
     <Button block kind="primary" disabled={stale} onClick={()=>act('submit',{plan:trial.plan},'提交清单')}>{msgText('workshop.usingEstimationList')}</Button></>}
    </>}
   </Section>
  </Inspector>
 </>
}
