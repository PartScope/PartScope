import { $t, getLocale } from '@partscope/i18n'
import {Billing} from './Billing'
import React,{useEffect,useState,useRef} from 'react'
import {Bot,Boxes,Search,ZoomIn,Cpu,CornerDownLeft,ChevronLeft,ChevronRight,ArrowRight,Check,AlertTriangle,BookOpen,Link2,RefreshCcw,Send,RotateCcw,Layers,Download,ScanLine,LibraryBig,LoaderCircle} from 'lucide-react'
import {Button,IconBtn,DownloadBtn,Spinner,useDesk,SearchBox,Note,Empty} from './common'
import {get,post,nfmt,fmt,when,searchKey} from './api'
import {useVisible} from './visibility'
import {mountStage} from '../lib/stage'
const dims=r=>r?.size?.map(v=>fmt(v,3)).join(' × ')+' mm'
const names={model_search:'检索',model_match:'候选匹配',model_preview:'预览',model_info:'查阅器件',model_add:'加入公共库',model_bind:'绑定到项目',model_generate:'参数化建模',model_download:'下载 STEP',model_extract:'提取本机模型',model_refresh_index:'刷新 KiCad 目录',model_staged:'查看候选'}
const modeName={finished:'已完成',running:'正在执行',failed:'失败',archived:'历史操作'}
const asset=r=>'/api/models/asset?key='+encodeURIComponent(r.key)
const time=t=>new Date(t).toLocaleTimeString(getLocale(),{hour12:false})
const nothing=<div className="stkBlank"><Boxes size={36}/><b>{$t("尚未选择器件")}</b></div>
function Package({row}){
 const visible=useVisible()
 const el=useRef(),stage=useRef()
 const [image,picture]=useState(''),[mode,setMode]=useState('model'),[error,fail]=useState('')
 const {notify}=useDesk()
 useEffect(()=>{
  if(!visible||mode!=='model'||!row?.key)return
  let active=true
  const [width,height,depth]=row.size
  const doc={id:'stock-part',sku:row.key,dimensions:{width,height,depth},components:[{id:'body',label:row.footprint,size:row.size,center:[width/2,height/2,0],hotspot:false,explode:[0,0,0]}]}
  try{
   stage.current=mountStage(el.current,asset(row),doc,o=>{if(active&&o.error)fail(o.error)})
  }catch(e){fail(e.message)}
  return ()=>{active=false;stage.current?.close();stage.current=null}
 },[row?.key,visible,mode])
 useEffect(()=>{
  if(mode==='sheet'&&!image)post('models/tool/model_preview',{key:row.key,view:'sheet'}).then(r=>picture(r.image)).catch(e=>{notify(e.message,'error');setMode('model')})
 },[mode])
 return <figure className="stkRender">
  <div className="stkScene" style={{visibility:mode==='model'?'visible':'hidden'}} ref={el}/>
  {mode==='sheet'?(image?<img src={image} alt={$t(row.footprint+' 四视图')}/>:<Spinner>{$t("正在生成四视图")}</Spinner>):error?<p>{$t(error)}</p>:null}
  <div><button aria-pressed={mode==='model'} onClick={()=>setMode('model')}>3D</button><button aria-pressed={mode==='sheet'} onClick={()=>setMode('sheet')}>{$t("四视图")}</button></div>
  {mode==='model'&&<button className="stkReset" title={$t("复位视角")} onClick={()=>stage.current?.act('view','angle')}><RotateCcw size={15}/></button>}
 </figure>
}
function Explainer({row,request,refs}){
 const {go}=useDesk()
 if(!row)return nothing
 return <aside className="stkInfo">
  {row.key?<Package key={row.key} row={row}/>:<div className="stkPending"><Download size={29}/><strong>{$t("KiCad 上游候选")}</strong><p>{$t("Agent 下载 STEP 后，会按真实几何核对尺寸和安装方向。")}</p></div>}
  <div className="stkMeta">
   <h3>{$t(row.title||row.footprint)}</h3>
   <code>{$t(row.key||row.footprint)}</code>
   <dl>
    <dt>{$t("来源")}</dt><dd>{$t(row.source==='kicad'||row.candidate?'KiCad':'工坊')} · {row.origin?.toUpperCase()||'STEP'}</dd>
    {row.size&&<><dt>{$t("尺寸")}</dt><dd>{$t(dims(row))}</dd></>}
    {!!row.pins&&<><dt>{$t("触点")}</dt><dd>{$t(row.pins)} {$t("位")}{$t(row.pitch?' · '+row.pitch+' mm 节距':'')}</dd></>}
    {row.mount&&<><dt>{$t("安装")}</dt><dd>{row.mount.toUpperCase()}</dd></>}
    {row.license&&<><dt>{$t("许可")}</dt><dd>{$t(row.license)}</dd></>}
    {!!refs?.length&&<><dt>{$t("本项目")}</dt><dd>{refs.length} {$t("处")}</dd></>}
   </dl>
   <div className="actions wrap"><Button icon={Bot} kind="primary" onClick={()=>request(row)}>{$t(row.key?'请 Agent 核对':'交给 Agent 预览与入库')}</Button>
    {row.key&&<DownloadBtn name={row.key+'.glb'} url={asset(row)}>GLB</DownloadBtn>}</div>
   {!!refs?.length&&<div className="stkRefs">{Array.from(new Set(refs.map(r=>r.owner))).map(id=><button key={id} onClick={()=>go('model',id)} title={$t("在检入模型中查看")}>{id}<ArrowRight size={12}/></button>)}</div>}
  </div>
 </aside>
}
function Catalog({bindings,request,focus}){
 const {notify}=useDesk()
 const [query,search]=useState(focus?.footprint||''),[origin,source]=useState(focus?'library':'all'),[mount,filter]=useState(''),[page,paginate]=useState(1)
 const [data,results]=useState(null),[row,select]=useState(focus)
 const [busy,pending]=useState(false)
 const inspector=useRef()
 useEffect(()=>{
  let alive=true
  const timer=setTimeout(()=>{
   pending(true)
   post('models/search',{q:query,origin,mount:mount||undefined,page,limit:30}).then(r=>{
    if(!alive)return
    results(r)
    select(last=>r.results.find(c=>last&&(last.key||last.candidate)===(c.key||c.candidate))||r.results[0])
   }).catch(e=>notify(e.message,'error')).finally(()=>{if(alive)pending(false)})
  },query?215:0)
  return ()=>{alive=false;clearTimeout(timer)}
 },[query,page,origin,mount])
 return <section className="stockPane stkBrowse">
  <div className="stkSearch">
   <div className="stkFilters">
    <SearchBox value={query} onChange={v=>{search(v);paginate(1)}} placeholder={$t("封装名、料号、尺寸或类别")}/>
    <select value={origin} onChange={e=>{source(e.target.value);paginate(1)}} aria-label={$t("范围")}>
     <option value="all">{$t("全部来源")}</option><option value="library">{$t("已入库")}</option><option value="kicad">{$t("KiCad 索引")}</option><option value="local">{$t("自建模型")}</option></select>
    <select value={mount} onChange={e=>{filter(e.target.value);paginate(1)}} aria-label={$t("安装方式")}>
     <option value="">{$t("安装方式")}</option><option value="smd">SMT</option><option value="tht">{$t("插件")}</option></select>
   </div>
   <div className="stkList" key={page+'-'+query} aria-busy={busy}>
    {data?.results.map(v=><button key={v.key||v.candidate} aria-pressed={row===v} onClick={()=>{select(v);if(innerWidth<850)inspector.current.scrollIntoView({block:'nearest'})}}>
     <span className={'stkTag'+(v.key?' resident':'')}>{$t(v.key?'在库':'KiCad')}</span>
     <span><b>{$t(v.footprint)}</b><small>{$t(v.key?v.title:v.category)} {$t(v.pins?' · '+v.pins+' 位':'')}</small></span>
     <ChevronRight size={15}/>
    </button>)}
    {data&&!data.total&&<div className="stkBlank"><Search/><strong>{$t("库中没有匹配结果")}</strong>
     <Button icon={Bot} onClick={()=>request({missing:true,footprint:query})}>{$t("让 Agent 查找或建模")}</Button></div>}
   </div>
   <div className="stkPage"><span>{$t(busy?'查询中…':(nfmt(data?.total||0)+' 条结果'))}</span>
    <IconBtn icon={ChevronLeft} label="上一页" disabled={page===1||busy} onClick={()=>paginate(page-1)}/><b>{$t(page)}</b><IconBtn icon={ChevronRight} label="下一页" disabled={!data?.hasMore||busy} onClick={()=>paginate(page+1)}/></div>
  </div>
  <div ref={inspector} className="stkFocus"><Explainer row={row} request={request} refs={bindings.entries.filter(o=>o.key===row?.key)}/></div>
 </section>
}
function Locks({bindings,visit}){
 const {doc,go}=useDesk()
 const [pick,select]=useState(''),[q,find]=useState('')
 const rows=bindings.entries.filter(r=>(!pick||r.key===pick)&&searchKey([r.owner,r.instance,r.key].join(' ')).includes(searchKey(q)))
 if(!bindings.entries.length)return <div className="stkBlank"><Link2 size={31}/><b>{$t("这个项目还未装配公共器件")}</b><Button onClick={()=>go('bom')}>{$t("查看零件清单")}</Button></div>
 return <section className="stockPane stkLocks">
  <div className="stkLockHead">
   <SearchBox value={q} onChange={find} placeholder={$t("位号、实例编号、模型版本")}/>
   <select value={pick} aria-label={$t("按模型版本筛选")} onChange={e=>select(e.target.value)}>
    <option value="">{$t("全部")} {bindings.locks.length} {$t("种版本")}</option>
    {bindings.locks.map(m=><option key={m.key} value={m.key}>{$t(m.key)}</option>)}
   </select>
   <span>{$t(nfmt(rows.length))} {$t("处 · mm")}</span>
  </div>
  <div className="stkTable">
  <table><thead><tr><th>{$t("所属分件")}</th><th>{$t("实例")}</th><th>{$t("锁定版本")}</th><th>{$t("安装面")}</th><th>X</th><th>Y</th><th>Z</th><th>{$t("角度")}</th></tr></thead><tbody>
   {rows.map(x=><tr key={x.instance} title={$t(x.note)}><td><button onClick={()=>go('bom',x.owner)}>{$t(x.owner)}</button></td><td>{$t(x.instance)}</td>
    <td><button onClick={()=>visit(x.key)}>{$t(x.key)}</button></td><td>{$t(x.side==='back'?'背':'正')}</td>
    {[x.x,x.y,x.z].map((a,i)=><td key={i}>{$t(fmt(a,3))}</td>)}<td>{$t(fmt(x.angle))}°</td></tr>)}
  </tbody></table>
  </div>
  <div className="stkFoot">{doc.model?.stock?.digest===bindings.digest?<><Check size={15}/>{$t("已按材料抽查")} {$t(nfmt(doc.model.stock.samples))} {$t("个顶点，检入模型与锁定版本一致。")}</>:<>{$t("装配清单已更新，等待在下次检入时核对实体。")}</>}</div>
 </section>
}
const samples=[
 ['复用 0402','查询已入库的 0402 电容，打开四视图，核对实体外形和本地版本。'],
 ['查找排针','检索双排 2×6、间距 2.00 mm 的直立插件排针，使用无护框版本。先查公共库，缺少时下载 KiCad STEP，检查四视图和许可后再加库。'],
 ['自建缺针件','查找一排 7 位、2.54 mm 间距、缺 2 和 6 脚、白色、针宽 0.62 mm、板上高 8.46 mm、板下 3 mm 的直立排针。找不到时按这些参数建模，预览核对后加库。']
]
function Steps({item,visit}){
 const logs=item?.log||[]
 if(!item)return <div className="stkBlank"><ScanLine/><strong>{$t("尚无执行记录")}</strong><p>{$t("执行后可查看检索结果、工具操作和模型预览。")}</p></div>
 const hero=logs.findLast(a=>a.preview),added=logs.findLast(a=>a.success&&a.name==='model_add')
 return <>
  {hero&&<a className="stkProof" href={'/api/models/proof/'+item.job+'?key='+hero.preview} target="_blank" rel="noreferrer"><img src={'/api/models/proof/'+item.job+'?key='+hero.preview} alt={$t('Agent 核验的 '+hero.footprint)}/><ZoomIn size={15}/></a>}
  {added&&<button className="stkAdded" onClick={()=>visit(added.key)}><Check size={16}/><span>{$t(added.key)}</span><ArrowRight size={15}/></button>}
  <ol className="stkSteps">{logs.map((r,i)=><li className={r.success?'':'stkFail'} key={i}>
   {r.success?<Check size={14}/>:<AlertTriangle size={14}/>}
   <b>{$t(names[r.name]||r.name)}</b><time>{$t(time(r.at))}</time>
   <span>{$t(r.error||r.footprint||r.query||r.key||r.code||'')}{$t(r.found!=null?' · '+r.found+' 项':'')}{$t(r.size?' · '+dims(r):'')}</span>
  </li>)}</ol>
  {item.status==='running'&&<Spinner>{$t("Agent 正在执行")}</Spinner>}
  {item.error&&<Note type="error">{$t(item.error)}</Note>}
  {item.message&&<div className="stkResult">{item.message.split('\n').map((s,i)=>{
   if(/^\s*\|[\s:|-]+\|\s*$/.test(s)||!s.trim())return null
   const clean=t=>t.replaceAll('**','').replaceAll(String.fromCharCode(96),'').replace(/^#+ /,'')
   if(s.trim().startsWith('|'))return <div className="stkKv" key={i}>{s.trim().slice(1,-1).split('|').map((v,j)=><span key={j}>{$t(clean(v.trim()))}</span>)}</div>
   return s.startsWith('#')?<h4 key={i}>{$t(clean(s))}</h4>:<p key={i}>{$t(clean(s))}</p>
  })}</div>}
 </>
}
function Agent({request,change,home,visit,refresh}){
 const {doc,base,notify,reload,snap}=useDesk()
 const assembling=request.assembly===true
 const visible=useVisible()
 const {job,owner='',permission='add',online=true,extract=false,prompt=''}=request
 const [status,show]=useState(null),[starting,setStarting]=useState(false)
 const running=starting||status?.status==='running'
 const panel=useRef()
 const parts=doc.bom.parts.filter(q=>q.physical)
 const picked=parts.find(q=>q.id===owner)
 useEffect(()=>{
  if(!job||!visible)return
  let disposed=false,timer=null,live=false
  const ctl=new AbortController()
  const watch=async()=>{
   try{
    const state=await get('models/jobs/'+job,ctl.signal)
    if(disposed)return
    show(state)
    if(state.status==='running'){live=true;timer=setTimeout(watch,1100)}
    else if(live||state.status==='finished'&&request.started===job){
     if(state.log.some(s=>s.success&&['model_bind','model_assembly_acquire','model_assembly_submit','model_assembly_rescan','model_assembly_lock'].includes(s.name)))reload()
     refresh()
    }
   }catch(e){if(!disposed)notify(e.message,'error')}
  }
  watch()
  return ()=>{disposed=true;ctl.abort();clearTimeout(timer)}
 },[job,visible])
 async function start(e){
  e.preventDefault()
  if(!prompt.trim()||running||permission==='bind'&&!picked)return
  setStarting(true)
  try{
   const result=await post('models/agent',{prompt,project:owner||assembling?doc.id:undefined,owner:owner||undefined,bind:permission==='bind',online,
    assemble:assembling,recipeRev:assembling?snap.rev:undefined,references:assembling&&!!request.references,
    write:permission!=='read',add:['add','bind'].includes(permission),extract:!!(owner&&extract&&permission!=='read')})
   show(result);change({job:result.job,started:result.job});refresh()
   if(innerWidth<850)panel.current?.scrollIntoView({block:'nearest'})
  }catch(e){notify(e.message,'error')}finally{setStarting(false)}
 }
 const jobs=home.recent.filter(v=>v.job!==job)
 if(job)jobs.unshift(home.recent.find(v=>v.job===job)||{job,at:status?.at||Date.now()})
 return <section className="stockPane stkAgent">
  <form onSubmit={start}>
   <header><Bot size={21}/><h2>{$t(assembling?'实物装配任务':'器件任务')}</h2><span>{$t(base.requested)}</span></header>
   <p>{$t(assembling?'仅使用当前工程。先取证和核对型号，再检索公共库、复核候选和装配。可生成实时预览，不能检入或签核。':'描述要找的封装和结构。Agent 优先复用本机版本，缺件时可下载公开模型或按尺寸创建。')}</p>
   <Billing probe/>
   <label>{$t("应用到")}<select aria-label={$t("任务零件")} value={assembling?'@assembly':owner} onChange={e=>{const a=e.target.value==='@assembly';change({owner:a?'':e.target.value,assembly:a,extract:false,references:false,...(a||!e.target.value&&permission==='bind'?{permission:'read'}:{})})}}>
    <option value="">{$t("跨项目公共库")}</option>{!doc.sandbox&&<option value="@assembly">{$t("实物装配 ·")} {$t(doc.identity.name)} · r{$t(snap.rev)}</option>}{parts.map(p=><option key={p.id} value={p.id}>{p.id}　{$t(p.name)}</option>)}
   </select></label>
   {picked&&<div className="stkPicked"><Cpu size={16}/><b>{$t(picked.name)}</b> {$t([picked.w,picked.h,picked.d].map(v=>fmt(v)).join(' × '))} mm</div>}
   <label>{$t("任务描述")}<textarea value={prompt} maxLength={2200} required rows={5} placeholder={$t("例如找 2 × 6 直立排针，间距 2 mm，无护框。核对针数、安装方向和尺寸后入库。")} onChange={e=>change({prompt:e.target.value})}/></label>
   {assembling?<div className="stkChips"><button type="button" onClick={()=>change({permission:'read',prompt:'核对本修订的取证、装配锁、实物点位、触点数与保留偏差。请给出能由工具复现的检查结果。'})}>{$t("复核型号与接口")}</button><button type="button" onClick={()=>change({prompt:'检查当前工单。缺件先检索并预览，再按授权范围处理。重新匹配后如只有一个精确解就锁定并生成实时装配预览，逐视图复核。'})}>{$t("检查并装配")}</button></div>:<div className="stkChips">{samples.map(([title,prompt],i)=><button type="button" key={i} onClick={()=>change({prompt,permission:i?'add':'read',owner:'',extract:false})}>{$t(title)}</button>)}</div>}
   <label>{$t("允许操作")}<select aria-label={$t("操作范围")} value={permission} onChange={e=>change({permission:e.target.value})}>
    <option value="read">{$t("检索与预览")}</option>
    <option value="draft">{$t(assembling?'允许提交清单、锁定与预览':'下载、建模与预览')}</option>
    <option value="add">{$t(assembling?'允许装配及核对后加库':'核对后允许加库')}</option>
    {picked&&<option value="bind">{$t("允许加库并绑定到")} {picked.id}</option>}
   </select></label>
   {assembling&&<label className="stkOption"><input type="checkbox" checked={!!request.references} onChange={e=>change({references:e.target.checked})}/>{$t("允许读取本批次已归档的公开实物原图")}</label>}
   {permission!=='read'&&<label className="stkOption"><input type="checkbox" checked={online} onChange={e=>change({online:e.target.checked})}/>{$t(assembling?'允许获取公开图纸、原件和 KiCad 模型':'允许从 KiCad 官方库获取 STEP')}</label>}
   {permission!=='read'&&!!owner&&doc.model&&<label className="stkOption"><input type="checkbox" checked={extract} onChange={e=>change({extract:e.target.checked})}/>{$t("允许从已检入 GLB 提取指定分件，保留在本机")}</label>}
   <footer><small>{$t("每次独立会话。任务文本、所选件信息和预览会交给模型处理。发布需另行验收。")}</small>
    <Button icon={Send} kind="primary" type="submit" disabled={running||!prompt.trim()}>{$t(running?'执行中':'执行任务')}</Button></footer>
  </form>
  <aside ref={panel} className="stkActivity">
   <header><h3>{$t("工具记录")}</h3>{job&&<select value={job} aria-label={$t("查看器件任务")} onChange={e=>change({job:e.target.value})}>
    {jobs.map(v=><option key={v.job} value={v.job}>{$t(when(v.at))} · {$t(v.job.slice(-5))}</option>)}</select>}
    {status&&<span className={'stkState '+status.status}>{$t(modeName[status.status])}</span>}
   </header>
   <div className="stkLog" aria-live="polite"><Steps item={status} visit={visit}/></div>
  </aside>
 </section>
}
export default function Stock(){
 const {doc,target,notify,go}=useDesk()
 const [tab,set]=useState('agent'),[focus,open]=useState(null)
 const [task,save]=useState(target==='assembly'?{assembly:true,permission:'read',prompt:'复核装配版本与资料。对照实物点位、接口量规与锁定的公共件，标明证据缺口。'}:{owner:target,permission:target?'read':'add',prompt:target?'为 '+target+' 查找安装方向、外形和尺寸匹配的公共件，核对当前库中的版本并预览。':''})
 const change=args=>save(s=>({...s,...args}))
 const [home,read]=useState(),[bindings,update]=useState(),[err,error]=useState('')
 const refresh=()=>Promise.all([get('models/home'),get('models/bindings/'+doc.id)]).then(([r,b])=>{
  read(r);update(b);error('')
  if(r.recent.length)save(s=>({...s,job:s.job||r.recent[0].job}))
 }).catch(e=>error(e.message))
 useEffect(()=>{refresh()},[doc.stock?.digest])
 const visit=async key=>{
  let row=home.assets.find(v=>v.key===key)
  if(!row)try{const m=await get('models/home');read(m);row=m.assets.find(v=>v.key===key)}catch(e){notify(e.message,'error')}
  if(!row){notify('公共库暂未找到该版本','error');return}
  open(row);set('catalog')
 }
 const assign=row=>{
  change({permission:row.key?'read':'add',
   prompt:row.key?'核对 '+row.key+' 的型号适用范围、外形尺寸和安装方向，打开四视图。':row.missing?'检索 '+row.footprint+'，找不到时请报告所需的封装参数。':'查找 '+row.footprint+'。先检查公共库，再从 KiCad 获取 STEP，核实四视图、尺寸、针位和授权后加库。'})
  set('agent')
 }
 return <section className="stock">
  <div className="stkTitle">
   <LibraryBig size={24}/><h1>{$t("公共器件库")}</h1>
   {home&&<span title={$t('KiCad '+home.revision)}>{$t("已入库")} {$t(nfmt(home.assets.length))} {$t("件　·　KiCad 索引")} {$t(nfmt(home.total))}</span>}
   <button onClick={()=>target==='assembly'?go('model','proof'):go('bom',target)}><ChevronLeft size={14}/>{$t(target==='assembly'?'回到实物装配':'回到零件')}</button>
  </div>
  <nav className="stockNav">{[['agent','器件 Agent'],['catalog','模型检索'],['locks','项目装配']].map(([id,label])=><button key={id} aria-pressed={tab===id} onClick={()=>{open(null);set(id)}}>{$t(label)}{id==='locks'&&!!bindings?.count&&<small>{$t(nfmt(bindings.count))}</small>}</button>)}
   <IconBtn label="刷新器件库" icon={RefreshCcw} onClick={refresh}/></nav>
  {err?<Note type="error">{$t(err)}</Note>:!home?<Spinner/>:tab==='locks'?<Locks bindings={bindings} visit={visit}/>:tab==='catalog'?<Catalog bindings={bindings} request={assign} focus={focus}/>:<Agent request={task} change={change} home={home} refresh={refresh} visit={visit}/>}
 </section>
}

