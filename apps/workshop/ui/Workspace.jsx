import { $t } from '@partscope/i18n'
import {useLocale} from '@partscope/i18n/react'
import '@partscope/i18n/studio'
import '@partscope/i18n/style.css'
import {recipeFor} from '../rules/contract.mjs'
import { WorkPhoto } from './covers'
import PagedRow from './PagedRow'
import {steps} from './crewWorkflow.mjs'
import Crew,{crewLink} from './Crew'
import {Billing} from './Billing'
import React,{useState,useRef,useEffect,useLayoutEffect,lazy,Suspense,useCallback} from 'react'
import {Ellipsis,ListTodo} from 'lucide-react'
import {revealSelection,usePanelFocus} from './navigation'
import {useVisible} from './visibility'
import {Search,Radio,Check,Plus,ChevronDown,BookOpen,Layers2,TriangleAlert,Boxes,FolderClosed,PanelRight,MonitorCog,History,HardDrive,SlidersHorizontal,ChevronRight,Menu,PanelLeft,RotateCcw,X,ArrowRight,FileText,CircuitBoard,FlaskConical,ArrowUpRight,ChevronLeft,RefreshCcw,ShieldCheck,PackageCheck,Database,Activity,ArrowDownToLine,BookText,LibraryBig,Settings,Globe,Upload,ClipboardList,GalleryVerticalEnd,Server,ExternalLink,Trash2} from 'lucide-react'
import {boot,get,post,when,byteLabel,searchKey,saveFile} from './api'
import {Desk,useDesk,IconBtn,Button,SearchBox,Spinner,Modal,Note,Pill,KeyVal,Input,Select,Field,fields,Section,Ext,Issues} from './common'
import {Identity,Facts} from './Specs'
import {Sources} from './Sources'
import {Points} from './Points'
import {Align,Assembly} from './Layout'
import {Release} from './Delivery'
const Model=lazy(()=>import('./Model'))
const Stock=lazy(()=>import('./Stock'))
const registry={identity:Identity,sources:Sources,board:Points,facts:Facts,align:Align,bom:Assembly,model:Model,review:Model,release:Release,stock:Stock}
const stages={identity:'型号',sources:'资料',board:'点位图',facts:'规格',align:'配准',bom:'零件',model:'模型',review:'验收',release:'交付',stock:'公共器件库'}
function route(app){
 const t=location.hash.slice(1).split('/')
 if(t[0]==='workshop')t.shift()
 if(t[0]==='crew')return {id:'',tab:'crew',target:/^(run|skill)-[a-f0-9]+$/.test(t[1])||app.projects.some(p=>p.id===t[1])?t[1]:''}
 const candidate=app.projects.find(p=>p.id===t[0])||app.projects.find(p=>p.id==='gpu'&&p.board)||app.projects.find(p=>p.sandbox)||app.projects[0]
 const id=candidate?.id||''
 const tab=id===t[0]&&Object.hasOwn(stages,t[1])?t[1]:candidate?.sandbox?'model':candidate?.board?'board':candidate?.photos?'sources':'identity'
 let target=''
 try{target=decodeURIComponent(t[2]||'')}catch{}
 return {id,tab,target}
}
const local=import.meta.env.MODE==='studio'
const linkFor=(id,tab,target='')=>(local?'#workshop/':'#')+id+'/'+tab+(target?'/'+encodeURIComponent(target):'')
function Rail({q,setQ}){
 const {doc,tab,base,projects,go,setModal,setDrawer,drawer}=useDesk()
 const list=useRef()
 const cats=['board','cpu','gpu','ram','ssd','fan']
 const findSample=p=>base.samples?.find(s=>s.id===p.id&&s.category===p.category)
 const all=projects.filter(p=>!p.sandbox)
 const items=all.filter(p=>{
  const s=findSample(p)
  const label=searchKey([p.id,p.name,p.sku,p.manufacturer,p.variant,recipeFor(p.category,base.recipes).label,s?.batch,s?.form,s?.controller,s?.memory,s?.mediumMark,s?.controllerMark,s?.powerMark,s?.cacheMark,s?.extra?.controller].join(' '))
  return q.trim().split(/\s+/).every(v=>label.includes(searchKey(v)))
 }).sort((a,b)=>cats.indexOf(a.category)-cats.indexOf(b.category)||a.name.localeCompare(b.name))
 useLayoutEffect(()=>{
  if(q)list.current.scrollTop=0
  revealSelection(list.current)
 },[doc.id,q,drawer,projects.length])
 function row(p){
  const active=doc.id===p.id
  return <a className={'proj'+(active?' selected':'')} key={p.id} title={$t(p.name)} href={linkFor(p.id,active?tab:p.sandbox||findSample(p)?'model':p.board?'board':p.photos?'sources':'identity')} aria-current={active?'page':undefined} onClick={()=>setDrawer('')}>
    <span><WorkPhoto project={p} fallback={p.sandbox?<FlaskConical size={19}/>:<Boxes size={18}/>}/></span>
    <div><small>{$t(p.sandbox?'工具演练':p.manufacturer||recipeFor(p.category,base.recipes).label)}</small><b>{$t(p.name)}</b></div>
    {p.signed?<Check size={14} aria-label={$t("已验收")}/>:p.board&&!p.sandbox?<i title={$t("含点位文件")} aria-label={$t("含点位文件")}/>:null}
   </a>
 }
 return <nav className="rail" aria-label={$t("项目目录")}>
  <div className="brand">{!local&&<img src="./mark.svg" alt=""/>}<h2>{$t(local?'项目目录':'PartScope')}</h2>
   <Button icon={Plus} className="newProject" title={$t("手动新建项目")} onClick={()=>setModal('new')}>{$t("新建项目")}</Button>
   <IconBtn icon={X} label="收起目录" onClick={()=>setDrawer('')}/>
  </div>
  <div className="railTools">
   <SearchBox value={q} onChange={setQ} placeholder={$t("搜索型号、主控或颗粒")}/>
   <a className="railQueue" href={crewLink()}><ListTodo size={16}/>{$t("自动建模队列")}<ChevronRight size={14}/></a>
  </div>
  <div className="railHeading"><span>{$t("项目库")}</span><span role="status">{items.length===all.length?all.length:items.length+' / '+all.length}</span></div>
  <div className="projList" ref={list}>{items.map(row)}{!items.length&&<div className="emptyProjects"><p>{$t(q?'没有匹配的型号':'还没有正式项目')}</p>{q?<Button kind="plain" onClick={()=>setQ('')}>{$t("清除搜索")}</Button>:<Button kind="plain" onClick={()=>setModal('new')}>{$t("新建项目")}</Button>}</div>}</div>
  <div className="railFoot">{projects.filter(p=>p.sandbox).map(row)}
   <button type="button" aria-current={tab==='stock'?'page':undefined} onClick={()=>go('stock')}><LibraryBig size={16}/><span>{$t("公共器件库")}</span><ChevronRight size={14}/></button>
   <button type="button" onClick={()=>setModal('tools')}><Database size={16}/><span>{$t("本机资料库")}</span><ChevronRight size={14}/></button>
  </div>
 </nav>
}
const pagesByStep={collect:['identity','sources','board','facts'],layout:['align','bom'],build:['model'],deliver:['review','release']}
function WorkshopSteps(){
 const {go,doc,tab}=useDesk()
 const current=steps.find(t=>pagesByStep[t.role].includes(tab))
 const tools=current&&pagesByStep[current.role]
 const open=page=>({href:linkFor(doc.id,page),onClick:e=>{if(!e.metaKey&&!e.ctrlKey&&!e.shiftKey){e.preventDefault();go(page)}}})
 return <PagedRow name="工坊步骤" className="stepTabs" current={tab}>
  {steps.map((s,i)=><a key={s.role} {...open(s.page)} aria-current={s===current?'step':undefined} title={$t(s.name)}>
   <span>0{i+1}</span><b className="toolStep">{$t(s.name)}</b><b className="toolShort">{$t(s.short)}</b>
  </a>)}
  {tools?.length>1&&<div className="stepTools" role="group" aria-label={$t(current.name+'工具')}>
   {tools.map(id=><a key={id} {...open(id)} aria-current={id===tab?'page':undefined}>{$t(stages[id])}</a>)}
  </div>}
 </PagedRow>
}
function Header(){
 const {doc,tab,go,policy,snap,base,setDrawer,setModal,busy}=useDesk()
 const i=doc.identity
 const four=snap.workshop?.workflow===4||doc.model?.workflow===4
 return <header className="header">
  <div className="pageBar">
   <IconBtn icon={Menu} label="打开目录" className="showMenu" onClick={()=>setDrawer('left')}/>
   <div className="breadcrumb"><span>{$t(recipeFor(doc.category,base.recipes).label)}</span><ChevronRight size={14}/><b>{$t(i.name)}</b>{doc.sandbox&&<Pill type="sand">{$t("演练")}</Pill>}</div>
   <button className="revision" onClick={()=>setModal('history')} title={$t("修订与恢复")} aria-label={$t('查看项目修订 r'+snap.rev)}><History size={14}/>r{$t(String(snap.rev).padStart(2,'0'))}</button>
   <span className="flex"/>
   {busy&&<Spinner>{$t(busy)}</Spinner>}
   {snap.workshop?.key&&<a className="toWorker" href={crewLink(snap.workshop.key)} title={$t("打开当前型号的工单对话")} aria-label={$t("工单对话")}><Activity size={15}/><span>{$t("工单对话")}</span></a>}
   {local&&<Button kind="ghost" icon={Radio} title={$t("跟随本项目的实时模型")} aria-label={$t("实时预览")} onClick={()=>location.hash='#live/'+doc.id}><span className="live-link">{$t("实时预览")}</span></Button>}
   <IconBtn className="guideBtn" label="工作规范与帮助" icon={BookOpen} onClick={()=>setModal('guide')}/>
   <IconBtn className="projectMore" label="更多项目操作" icon={Ellipsis} onClick={()=>setModal('more')}/>
   <Button kind="ghost gateBtn" icon={snap.audit.ready?ShieldCheck:ClipboardList} onClick={()=>setModal('checks')} aria-label={$t("查看全部检查")}>
    <span>{$t(snap.audit.ready?'已验收':four?'人工检查':snap.doc.model?'未验收':'检查')}</span>{!four&&snap.audit.issues.length>0&&<small>{snap.audit.issues.length}</small>}</Button>
   {tab!=='stock'&&<IconBtn label="打开检查器" className="showInspector" icon={PanelRight} onClick={()=>setDrawer('right')}/>}
  </div>
  {four?<WorkshopSteps/>:<PagedRow name="工坊步骤" className="stepTabs" current={tab}>{snap.audit.stages.map((s,i)=>
   <a key={s.id} title={$t(s.help)} aria-current={tab===s.id?'step':undefined} href={linkFor(doc.id,s.id)} onClick={e=>{e.preventDefault();go(s.id)}}>
    <span className={!s.count?'done':''}>{$t(!s.count?<Check size={12} strokeWidth={2.5}/>:String(i+1).padStart(2,'0'))}</span>{$t(stages[s.id])}
   </a>)}</PagedRow>}
 </header>
}
function ProjectTools({close}){
 const {snap,setModal}=useDesk()
 return <Modal title={$t("项目操作")} onClose={close} narrow>
  <div className="stack">
   {snap.workshop?.key&&<a className="btn" href={crewLink(snap.workshop.key)}><Activity size={16}/>{$t("工单对话")}</a>}
   <Button icon={History} onClick={()=>setModal('history')}>{$t("修订与恢复 r")}{$t(String(snap.rev).padStart(2,'0'))}</Button>
   <Button icon={BookOpen} onClick={()=>setModal('guide')}>{$t("工作规范与帮助")}</Button>
  </div>
 </Modal>
}
function NewItem({close}){
 const {base,create,busy}=useDesk()
 const [u,set]=useState({category:'board',name:'',manufacturer:'',sku:'',variant:''})
 const bind=fields(u,set)
 return <Modal title={$t("新建制作项目")} onClose={close} narrow>
  <form className="stack" onSubmit={async e=>{e.preventDefault();if(!busy&&u.name.trim())await create({category:u.category,identity:u})}}>
   <Select label="产品类型" options={Object.entries(base.recipes).filter(([k])=>k!=='fixture').map(([k,v])=>[k,v.label])} {...bind('category')}/>
   <Input label="完整型号" autoFocus placeholder={$t("例如 ROG STRIX X870E-E GAMING WIFI")} required {...bind('name')}/>
   <div className="fields"><Input label="厂商" {...bind('manufacturer')}/><Input label="SKU" {...bind('sku')}/></div>
   <Input label="版本范围" placeholder={$t("容量、是否 OC、散热器版本等")} {...bind('variant')}/>
   <Note>{$t(recipeFor(u.category,base.recipes).inspect)}</Note>
   <Button type="submit" kind="primary" disabled={!!busy||!u.name.trim()}>{$t(busy||'建立项目')}</Button>
  </form>
 </Modal>
}
function HistoryModal({close}){
 const {doc,snap,run,notify}=useDesk(),[rows,setRows]=useState([]),[armed,arm]=useState(null)
 useEffect(()=>{get('projects/'+doc.id+'/history').then(setRows).catch(e=>notify(e.message,'error'))},[])
 return <Modal title={$t("项目修订")} onClose={close}>
  <Note>{$t("恢复操作会新建一条修订，保留现有历史并撤销签核。已生成的展示包不受影响。")}</Note>
  <div className="historyList">{rows.map(x=><div key={x.rev}><b className="mono">r{$t(x.rev)}</b><div><strong>{$t(x.note)}</strong><small>{$t(when(x.at))}　{$t(x.digest.slice(0,12))}</small></div>
   {x.rev===snap.rev?<Pill type="ok">{$t("当前")}</Pill>:armed===x.rev?<Button kind="danger" onClick={async()=>{if(await run('restore',{from:x.rev}))close()}}>{$t("确认恢复")}</Button>:<Button kind="plain" icon={RotateCcw} onClick={()=>arm(x.rev)}>{$t("恢复")}</Button>}
  </div>)}</div>
 </Modal>
}
function Checks({close}){
 const {snap,go}=useDesk()
 return <Modal title={$t("交付检查")} onClose={close} className="wide">
  <div className="checksList">{snap.audit.stages.map((s,i)=><section key={s.id}>
   <button type="button" onClick={()=>go(s.id)}><span>{$t(String(i+1).padStart(2,'0'))}</span><b>{$t(s.label)}</b>
    {s.count?<Pill type="sand">{$t(s.count)} {$t("项待处理")}</Pill>:<Pill type="ok">{$t("通过")}</Pill>}<ChevronRight size={15}/></button>
   {s.count>0&&<Issues stage={s.id} max={3}/>}
   {snap.audit.warnings.filter(m=>m.stage===s.id).slice(0,4).map((m,j)=><p key={j}>{$t(m.message)}</p>)}
  </section>)}</div>
 </Modal>
}
function Tools({close}){
 const {base,projects,notify}=useDesk()
 const [result,setResult]=useState(),[busy,setBusy]=useState('')
 async function run(key){
  setResult(null);setBusy(key)
  try{setResult({key,r:await post(key)})}catch(e){setResult({error:e.message})}finally{setBusy('')}
 }
 const r=result?.r
 return <Modal title={$t("本机资料库")} onClose={close}>
  <div className="stack">
   <div className="infoRow"><Database/><div><b>{projects.length} {$t("个项目 · SQLite")}</b><p>{$t("资料在本机，工作台仅通过回环地址提供服务。")}</p></div></div>
   <Note>{$t("备份会在资料库旁创建独立目录，含全部私有原件与历史。请勿把备份放进公开站点。")}</Note>
   <div className="actions wrap"><Button kind="primary" icon={HardDrive} disabled={!!busy} onClick={()=>run('backup')}>{$t("备份到本机")}</Button>
    <Button icon={Check} disabled={!!busy} onClick={()=>run('check')}>{$t("检查完整性")}</Button>
    <Button icon={MonitorCog} disabled={!!busy} onClick={()=>run('probe')}>{$t("检测 AI 连接")}</Button></div>
   {busy&&<Spinner>{$t("正在执行，请稍候")}</Spinner>}
   {r&&result.key==='probe'&&<Billing result={r}/>}
   {r&&(result.key==='probe'?<Note type={r.available?'ok':'warn'}>{$t(r.requested)} {$t(r.available?'已连接'+(r.image?' · 支持图片':''):'不可用，保留人工核对')}</Note>:
    <Note type="ok">{$t(r.path?'已备份':'校验通过')} · {$t(r.objects)} {$t("项资料，")}{$t(r.changes)} {$t("条修订，")}{$t(byteLabel(r.bytes))}{r.path&&<p className="mono selectable">{r.path}</p>}</Note>)}
   {result?.error&&<Note type="warn">{$t(result.error)}</Note>}
   <Section title={$t("恢复与迁移")}><p className="dim">{$t("恢复命令只写入新目录，并逐项验证指纹。启动前可用 PARTSCOPE_LIBRARY 指定资料库目录。")}</p><code className="code">{$t("node ps.mjs restore-library \"备份路径\" \"新目录\"")}</code></Section>
   <div className="subtle">PartScope Workshop {base.version}　·　{base.policy.version}</div>
  </div>
 </Modal>
}
function Guide({close}){
 const {policy,go}=useDesk()
 return <Modal title={$t("制作规程")} onClose={close} className="wide">
  <div className="guideGrid">{policy.stages.map(([id,label,text],i)=><button key={id} onClick={()=>go(id)}><b><span>0{i+1}</span>　{$t(label)}</b><small>{$t(text)}</small></button>)}</div>
  <div className="actions wrap">{['操作手册','建模与交付规范','点位来源','Blender制作','交付接口'].map(v=><Ext key={v} url={'/manual/'+v+'.md'}>{$t(v)}</Ext>)}</div>
 </Modal>
}
export function Workshop({base,queueProject}){
 useLocale()
 const [projects,setProjects]=useState(base.projects)
 const [query,search]=useState('')
 const appRef=useRef(),active=useVisible()
 const directory=useRef(base.projects)
 directory.current=projects
 const [where,setWhere]=useState(()=>route(base))
 const {id,tab,target}=where
 const [snap,setSnap]=useState(),[loadError,setError]=useState(''),[busy,setBusy]=useState(''),[toast,setToast]=useState(null)
 const [modal,setModal]=useState(''),[drawer,setDrawer]=useState(''),[reload,refresh]=useState(0)
 const closeDrawer=useCallback(()=>setDrawer(''),[])
 usePanelFocus(appRef,!!drawer&&active,drawer==='left'?'.rail':'.inspector',closeDrawer)
 useEffect(()=>{
  if(!drawer)return
  const media=matchMedia(drawer==='left'?'(max-width:1140px)':'(max-width:1010px)')
  media.addEventListener('change',closeDrawer)
  return ()=>media.removeEventListener('change',closeDrawer)
 },[drawer,closeDrawer])
 const state=useRef({}),timer=useRef(),pending=useRef(false)
 const notify=useCallback((text,type='ok')=>{clearTimeout(timer.current);setToast({text,type});timer.current=setTimeout(()=>setToast(null),type==='error'?8600:3300)},[])
 useEffect(()=>()=>clearTimeout(timer.current),[])
 const close=()=>setModal('')
 const go=useCallback((next,key='',projectId=id)=>{
  if(!Object.hasOwn(stages,next))return
  setDrawer('');setModal('');location.hash=linkFor(projectId,next,key);setWhere({id:projectId,tab:next,target:key})
 },[id])
 useEffect(()=>{
  const changed=()=>{
   if(local&&location.hash!=='#workshop'&&!location.hash.startsWith('#workshop/'))return
   const a=route({...base,projects:directory.current})
   setWhere(old=>old.id===a.id&&old.tab===a.tab&&old.target===a.target?old:a)
   setModal('');setDrawer('')
  }
  window.addEventListener('hashchange',changed)
  return ()=>window.removeEventListener('hashchange',changed)
 },[base])
 useEffect(()=>{
  if(!id)return
  const ctl=new AbortController()
  state.current.id=id
  setError('')
  get('projects/'+id,ctl.signal).then(r=>{
   if(ctl.signal.aborted)return
   state.current.rev=r.rev;setSnap(r);document.title=r.doc.identity.name+' · PartScope '+$t('建模工坊')
  }).catch(e=>{if(!ctl.signal.aborted)setError(e.message)})
  return ()=>ctl.abort()
 },[id,reload])
 // Pull the worker's newest verified revision while browsing. Leave open
 // editors and unsaved inputs intact until they are closed.
 useEffect(()=>{
  if(!local||!active||!id||modal||drawer||busy)return
  const ctl=new AbortController()
  let next=0,reading=false,t
  function sync(){
   if(ctl.signal.aborted||reading||state.current.id!==id||!next||next<=state.current.rev)return
   if(!location.hash.startsWith('#workshop/'+id+'/')||document.hidden||pending.current||
    appRef.current?.getRootNode().querySelector('dialog[open],input:focus,select:focus,textarea:focus,[contenteditable=true]:focus')){
    t=setTimeout(sync,1400);return
   }
   reading=true
   Promise.all([get('projects/'+id,ctl.signal),get('projects',ctl.signal)]).then(([data,updated])=>{
    if(!ctl.signal.aborted&&state.current.id===id&&!pending.current&&data.rev>state.current.rev){
     state.current.rev=data.rev
     directory.current=updated;setProjects(updated);setSnap(data)
    }
   }).catch(()=>{}).finally(()=>{
    reading=false
    if(!ctl.signal.aborted&&next>state.current.rev)t=setTimeout(sync,1000)
   })
  }
  const s=new EventSource('/api/live/'+encodeURIComponent(id)+'/events')
  s.onmessage=e=>{
   if(ctl.signal.aborted)return
   const row=JSON.parse(e.data)
   if(row.id===id&&row.rev>(state.current.rev||0)){
    next=row.rev;clearTimeout(t);t=setTimeout(sync,420)
   }
  }
  return ()=>{ctl.abort();s.close();clearTimeout(t)}
 },[id,modal,drawer,busy,tab,active])
 async function create(params){
  setBusy('正在建档')
  try{
   const r=await post('projects',params)
   const updated=await get('projects')
   directory.current=updated
   setProjects(updated)
   search('')
   go('identity','',r.doc.id)
  }catch(e){notify(e.message,'error')}
  finally{setBusy('')}
 }
 async function run(op,params={},data=null,options={}){
  if(pending.current){notify('上一步还在保存，请稍候','error');return null}
  if(id!==state.current.id){notify('已切换项目，请重新选择','error');return null}
  setBusy(options.label||({ai:'提取中',page:'处理 PDF',publish:'生成中',fetch:'采集中',source:'归档中',model:'校验中'})[op]||'保存中')
  pending.current=true
  try{
   const response=await post((options.factory?'factory/':options.sample?'samples/':'projects/')+id+'/'+op,{...params,rev:state.current.rev},data)
   if(options.factory&&op==='check')return response
   if((options.sample||options.factory)&&op==='preview'){
    if(id===state.current.id)notify('预览已生成，保留原检入版')
    return response
   }
   const r=options.sample||options.factory?await get('projects/'+id):response
   if(id===state.current.id){
    state.current.rev=r.rev;setSnap(r)
    const doc=r.doc
    setProjects(pr=>pr.map(p=>p.id!==id?p:{...p,...doc.identity,rev:r.rev,at:r.at,photos:doc.sources.length,parts:doc.bom.parts.length,board:doc.sources.find(s=>s.board)?.board.counts.references,signed:r.audit.ready,hasModel:!!doc.model}))
    if(!options.quiet)notify(r.message||'已保存')
   }
   return r
  }catch(e){
   if(e.code==='STALE')notify(e.message,'stale')
   else if(!options.quiet)notify(e.message,'error')
   if(options.propagate)throw e
   return null
  }finally{pending.current=false;setBusy('')}
 }
 const ctx={reload:()=>refresh(t=>t+1),base,policy:base.policy,snap,doc:snap?.doc,projects,where,tab,target,go,run,create,notify,setModal,modal,setDrawer,drawer,busy}
 const syncDirectory=pid=>{
  if(queueProject)queueProject.current=pid||''
  if(!pid)return
  if(directory.current.some(p=>p.id===pid))return
  get('projects').then(updated=>{directory.current=updated;setProjects(updated)}).catch(()=>{})
 }
 const returnProject=()=>{const dest=state.current.id||projects.find(o=>o.id===queueProject?.current)?.id||projects.find(o=>!o.sandbox)?.id
  if(dest){location.hash=linkFor(dest,'identity');return}
  setModal('new')
 }
 const Page=registry[tab]
 const ModalPage={new:NewItem,history:HistoryModal,tools:Tools,checks:Checks,guide:Guide,more:ProjectTools}[modal]
 return <Desk.Provider value={ctx}>
  {tab==='crew'?<Crew selected={target} notifyProjects={syncDirectory} back={returnProject}/>:(!id||loadError)?<div className="fatal">
    {!id?<><FolderClosed/><h2>{$t("建立第一个项目")}</h2><p>{$t("提交自动建模工单，或手动填写型号、收集资料。")}</p><Button kind="primary" icon={ListTodo} onClick={()=>location.hash=crewLink()}>{$t("自动建模队列")}</Button><Button icon={Plus} onClick={()=>setModal('new')}>{$t("手动新建项目")}</Button></>:
     <><TriangleAlert/><h2>{$t("项目加载失败")}</h2><p role="alert">{$t(loadError)}</p><Button kind="primary" icon={RefreshCcw} onClick={()=>refresh(v=>v+1)}>{$t("重新打开")}</Button><a className="link" href={crewLink()}>{$t("查看自动建模队列")}</a></>}
   </div>:!snap||snap.doc.id!==id?<div className="fatal"><Spinner>{$t("正在打开项目")}</Spinner></div>:<div ref={appRef} className={'application '+(drawer?'drawer-'+drawer:'')}>
    <Rail q={query} setQ={search}/><Header/>
    <main className="work" key={id+'/'+tab}><Suspense fallback={<div className="fatal"><Spinner>{$t("准备三维检视")}</Spinner></div>}><Page/></Suspense></main>
    {drawer&&<div className="drawerCurtain" onClick={()=>setDrawer('')}/>}
   </div>}
  {ModalPage&&<ModalPage close={close}/>}
  {toast&&<Toast toast={toast} reload={()=>{setToast(null);refresh(v=>v+1)}} close={()=>setToast(null)}/>}
 </Desk.Provider>
}
function Toast({toast,reload,close}){
 const ref=useRef()
 useEffect(()=>{if(ref.current?.showPopover&&!ref.current.matches(':popover-open'))ref.current.showPopover()},[toast])
 return <div popover="manual" ref={ref} role="status" className={'toast '+toast.type}>
  {toast.type==='ok'?<Check size={18}/>:<TriangleAlert size={17}/>}<span>{$t(toast.text)}</span>
  {toast.type==='stale'&&<Button onClick={reload}>{$t("刷新")}</Button>}<IconBtn icon={X} label="关闭通知" onClick={close}/>
 </div>
}
export class Failure extends React.Component{
 state={err:null}
 static getDerivedStateFromError(err){return {err}}
 render(){return !this.state.err?this.props.children:<section className="fatal"><h2>{$t("工作区未能加载")}</h2><p>{$t(this.state.err.message)}</p><Button onClick={()=>location.reload()}>{$t("刷新")}</Button></section>}
}
