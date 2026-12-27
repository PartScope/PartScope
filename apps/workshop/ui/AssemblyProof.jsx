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
 return <Button kind={doc.factory?'primary':''} icon={Scan} onClick={()=>go('model','proof')}>{doc.factory?'实物点位与装配记录':'实物装配'}</Button>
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
  <svg viewBox={box.join(' ')} role="img" aria-label={source.label+'与实物点位'} preserveAspectRatio="xMidYMid meet">
   <image href={source.image} width={source.width} height={source.height}/>
   {marks&&order.map(q=><rect key={q.id} className={hit===q?'on':''} vectorEffect="non-scaling-stroke"
    x={q.box[0]} y={q.box[1]} width={q.box[2]} height={q.box[3]} onClick={()=>select(q)}>
    <title>{q.id}</title></rect>)}
   {marks&&!zoom&&points.map(({px,check},i)=><circle key={i} cx={px[0]} cy={px[1]} r={box[2]*.004} fill={check?'#fbd37f':'#88edcf'} stroke="#102e36" vectorEffect="non-scaling-stroke"/>)}
  </svg>
  <div className="proofActions">
   <button aria-pressed={marks} onClick={()=>mark(!marks)}><Eye size={15}/>点位框</button>
   <button aria-pressed={zoom} disabled={!hit} onClick={()=>focus(!zoom)}><Focus size={15}/>{zoom?'完整视图':'局部放大'}</button>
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
 if(!source)return <Note type="warn">没有可用的标定原片。</Note>
 const pos=sites.indexOf(hit)
 return <>
  <div className="proofSources">{photos.map(s=><button key={s.id} aria-pressed={source===s} onClick={()=>{pick(s.id);choose('');search('')}}>{s.label?.replace(/^原片 · /,'')}</button>)}</div>
  <Frame key={source.id} {...{source,sites,hit,select}}/>
  <div className="proofCaption">
   <span><i/>标定点　<i/>独立核对点</span>
   {fit&&<span>最大核对误差 <b>{num(fit.check)} mm</b></span>}
   <Ext url={source.url}>参考原图</Ext>
  </div>
  <div className="proofChooser">
   <input aria-label="筛选实物点位" placeholder={'筛选 '+sites.length+' 个点位'} value={query} onChange={e=>search(e.target.value)}/>
   <span>{hit&&<><b>{hit.id}</b>　{num(hit.x)} × {num(hit.y)} mm</>}</span>
   <IconBtn label="上一个点位" icon={ChevronLeft} disabled={pos<=0} onClick={()=>select(sites[pos-1])}/>
   <IconBtn label="下一个点位" icon={ChevronRight} disabled={pos<0||pos===sites.length-1} onClick={()=>select(sites[pos+1])}/>
  </div>
  <div className="siteGrid">
   {filtered.map(v=><button key={v.id} className="sitePick" ref={v===hit?selected:null} aria-pressed={v===hit} onClick={()=>choose(v.id)}><span>{v.id}</span><small>{name(v)}</small></button>)}
   {!filtered.length&&<p>这张原片没有符合条件的点位</p>}
  </div>
 </>
}
function Locks({data:d}){
 return <div className="proofFlow">{d.inventory.rows.map(r=>{
  const lock=d.locked.find(a=>a.family===r.family)
  const family=d.families.find(a=>a.id===r.family)
  return <article key={r.family}>
   <div><h3>{r.name}　× {r.instances}</h3><Pill type={lock?'ok':'sand'}>{lock?'已锁定':r.matches.length?'待选择':'缺件'}</Pill></div>
   <p>{r.footprint}　·　{r.size.join(' × ')} mm</p>
   <code>{lock?.key||r.matches.map(q=>q.key).join('、')||'待匹配精确版本'}</code>
   {lock&&<p title={lock.sha256}>SHA-256　{lock.sha256.slice(0,20)}…</p>}
   {family?.limitations&&<p>{family.limitations}</p>}
   {!!r.rejected?.length&&<details><summary>未采用的版本</summary>{r.rejected.slice(0,8).map(q=><p key={q.key}>{q.key}　{q.why.join('、')}</p>)}</details>}
  </article>
 })}</div>
}
function Checks({data:d}){
 const r=d.receipt
 return <div className="proofFlow">
  {r&&<article>
   <div><h3>几何复核</h3><Pill type={r.deviations?.length?'sand':'ok'}>{r.deviations?.length?'保留偏差':'量规通过'}</Pill></div>
   <p>{r.vertices} 个网格采样点　·　{r.bores} 处孔位净空　·　{r.candidates} 组碰撞候选</p>
   <code>GLB　{r.asset}</code>
   {r.gauges.map(g=><p key={g.id}>{g.type.toUpperCase()}　·　{g.contacts} 个接触位　·　{g.rays} 条检测射线{g.pitch?'　·　'+g.pitch+' mm 间距':''}</p>)}
   {r.deviations?.map(q=><Note type="warn" key={q.id}>{q.id}　实物 {q.observed} mm，参考界限 {q.limit} mm，相差 {q.overlap} mm。{q.note}</Note>)}
  </article>}
  {d.report.registrations.map(f=><article key={f.source}><h3>{d.sources.find(s=>s.hash===f.source)?.label}</h3><p>{f.points} 个基准与核对点　·　拟合 RMS {f.rms} mm　·　独立核对最大偏差 {f.check} mm</p></article>)}
  <article><h3>证据边界</h3><p>{d.scope}</p>
  {d.missing.map(v=><p key={v.name}><b>{v.name}</b>　{v.reason}</p>)}</article>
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
    <Button icon={ArrowLeft} onClick={()=>go('model')}>模型</Button>
    {report&&['对照原图','版本清单','量规检查'].map((v,i)=><button key={v} aria-pressed={mode===i} onClick={()=>show(i)}>{v}</button>)}
   </div>
   {fail&&<Note type="warn">{fail}</Note>}
   {!data&&!fail?<Spinner>载入实物证据</Spinner>:!report?<div className="proofStart">
    <Layers size={36}/><h2>从同一批次的原件开始</h2>
    <p>在资料中归档正反面、揭盖实物、结构图与微距照片。清单按原件指纹记录每一个点位。旧模型保留在原修订，已有独立模型的项目请使用新工程。</p>
    <Button icon={ArrowRight} onClick={()=>go('sources')}>打开资料</Button>
   </div>:!visible?null:mode===0?<SiteView data={data}/>:mode===1?<Locks data={data}/>:<Checks data={data}/>}
  </Main>
  <Inspector title="实物装配" tag={<Pill>r{snap.rev}</Pill>} footer={
   <div className="stack tight">
    {!locked&&report&&<><Button icon={RefreshCcw} onClick={()=>act('rescan',{},'检索公共件')} disabled={stale||approved}>重新检索公共件</Button>
    <Button kind="primary" icon={Boxes} disabled={stale||!canLock||approved} onClick={()=>act('lock',{bindings:data.inventory.suggested},'锁定精确版本')}>锁定全部匹配项</Button></>}
    {locked&&<><Button kind="primary" icon={Radio} disabled={stale||approved||!!data.issues.length} onClick={()=>act('preview',{},'生成实时预览')}>{local?'重新装配并实时预览':'生成装配预览'}</Button>
     {!data.receipt&&<Button icon={FileCheck2} disabled={stale||approved||!!data.issues.length} onClick={()=>act('checkin',{},'检查量规并检入')}>检入待复核修订</Button>}</>}
    {data?.ready&&local&&<Button icon={ExternalLink} onClick={()=>{location.hash='#'+doc.id}}>在硬件图鉴中查看</Button>}
   </div>}>
   <Section title="制作进度">
    {data?.steps.map(q=><div className={'proofStep '+q.state} key={q.key}><i>{q.state==='done'&&<Check size={11}/>}</i>{q.label}</div>)}
    {report&&<>
     <KeyVal k="实物点位">{report.count} 处</KeyVal>
     <KeyVal k="公共件">{report.families} 种 · 缺 {report.missing} 种</KeyVal>
     <KeyVal k="显微图">{report.microscopy} 枚裸片</KeyVal>
    </>}
    {data?.issues.map((issue,i)=><Note type="warn" key={i}>{issue}</Note>)}
    {data?.receipt?.deviations?.map(q=><Note type="warn" key={q.id}>{q.note} 偏差 {q.overlap} mm。</Note>)}
   </Section>
   <Section title="工坊工具">
    <Button block icon={Boxes} onClick={()=>go('stock','assembly')}>公共器件库与 Agent</Button>
    {!approved&&<><input hidden type="file" accept=".json" aria-label="导入装配清单" ref={file} onChange={trialFile}/>
     <Button block icon={Upload} disabled={stale} onClick={()=>file.current.click()}>试算装配清单</Button>
     {trial&&<><p className="dim">{trial.plan.parts.length} 个点位 · {trial.plan.families.length} 种零件。提交后重新检索，原修订仍可恢复。</p>
     <Button block kind="primary" disabled={stale} onClick={()=>act('submit',{plan:trial.plan},'提交清单')}>采用试算清单</Button></>}
    </>}
   </Section>
  </Inspector>
 </>
}
