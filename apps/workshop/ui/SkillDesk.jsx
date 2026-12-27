import { $t, getLocale } from '@partscope/i18n'
import React,{useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Plus,ArrowLeft,Search,ListFilter,RefreshCw,ArrowUpRight,Box,Check,ChevronDown,Clock3,FileImage,FileSearch,ImagePlus,Layers3,MessageCircle,Radio,Send,X} from 'lucide-react'
import {Modal,Select,Input,Button,Spinner,useDesk} from './common'
import {get,post} from './api'
import {revealSelection,usePanelFocus} from './navigation'
import './skill-desk.css'
const states={queued:'等候分配',assigned:'核对资料',building:'制作中',proof:'影棚复核',staged:'待你复核',review:'复核中',changes:'待修改',released:'已上图鉴',paused:'已暂停'}
const sequence=n=>String(n).padStart(2,'0')
const clock=s=>new Date(s).toLocaleTimeString(getLocale(),{hour:'2-digit',minute:'2-digit'})
function LoadError({message,retry}){
 return <div className="sd-loadError" role="alert"><span>{$t(message)}</span><button type="button" onClick={retry}><RefreshCw/>{$t("重试")}</button></div>
}
function Proof({src,label}){
 const [failed,fail]=useState('')
 return <a className="sd-proof" target="_blank" rel="noreferrer" href={src}>
  {failed===src?<small>{$t("预览加载失败，点击打开原图")}</small>:<img alt={$t(label)} src={src} onError={()=>fail(src)}/>}
  <span><FileImage/>{$t(label)}<ArrowUpRight/></span>
 </a>
}
function Thread({row,project,single}){
 const [box,setBox]=useState({}),[text,edit]=useState(''),[file,attach]=useState(),[photo,url]=useState(''),[error,fail]=useState(''),[saving,busy]=useState(false),[epoch,update]=useState(0),[past,history]=useState(null)
 const upload=useRef(),body=useRef(),form=useRef(),following=useRef(true)
 const [records,review]=useState(false),[loadError,report]=useState('')
 const reload=()=>{report('');update(n=>n+1)}
 const api='crew/'+row.id+'/'
 const preview=!!(row.frame||row.parts)
 useEffect(()=>{
   const pending=new AbortController()
   get(api+'desk',pending.signal).then(v=>{
    if(!pending.signal.aborted){setBox(v);report('')}
   }).catch(e=>{if(!pending.signal.aborted)report(e.message)})
   return ()=>pending.abort()
 },[api,row.at,epoch])
 useEffect(()=>{if(!file){url('');return}const path=URL.createObjectURL(file);url(path);return()=>URL.revokeObjectURL(path)},[file])
 useLayoutEffect(()=>{
  const messages=body.current
  const follow=()=>{if(following.current&&messages.clientHeight)messages.scrollTop=messages.scrollHeight}
  follow()
  const observer=new ResizeObserver(follow)
  observer.observe(messages)
  messages.addEventListener('load',follow,true)
  return ()=>{observer.disconnect();messages.removeEventListener('load',follow,true)}
 },[box.messages?.length,records])
 function paste(f){
   if(!f||saving)return
   if(!['image/jpeg','image/webp','image/png'].includes(f.type)||f.size>12*1024*1024)return fail('请选择 12 MB 以内的 PNG、JPEG 或 WebP 截图')
   fail('');attach(f)
 }
 async function send(e){
   e.preventDefault()
   if(!text.trim()&&!file||saving)return
   busy(true);fail('')
   try{
    const bytes=file?await file.arrayBuffer():undefined
    await post(api+'notes',{body:text.trim()},bytes)
    following.current=true;update(i=>i+1);edit('');attach();form.current?.focus()
   }catch(e){fail(e.message)}finally{busy(false)}
 }
 async function archive(){
  if(past){history(null);return}
  try{
   const data=await get('crew/'+row.job+'/chat')
   history((data.items||data.rows||data.messages||[]).slice(-22))
  }catch(e){fail(e.message)}
 }
 const proofs=[['sheet','六视角'],['compare','实物对照']].filter(([k])=>k==='sheet'?row.proof:row.comparison)
 const blocks=[['证据',row.references>0],['结构清单',row.plan],['模型',row.asset],['影棚',row.proof],['对照',row.comparison]]
 return <section className="sd-product" data-records={records}>
   <header className="sd-title">
    <div className="sd-name"><p><span>{$t("工位")} {$t(sequence(row.slot))}</span><span className="sd-state" data-state={row.state}>{$t(states[row.state]||row.state)}</span></p><h2>{$t(row.name)}</h2></div>
    <nav aria-label={$t("项目链接")}>
     <a href={project(row.id,'sources')}><FileSearch/>{$t("证据库")} {$t(row.references)}</a>
     {row.supplement>0&&<a href={project(row.id,'sources/compare')}><FileImage/>{$t("工位原片")} {$t(row.supplement)}</a>}
     {row.catalog&&<a href={'#'+row.id}>{$t("硬件图鉴")}<ArrowUpRight/></a>}
     {preview&&!single&&<a className="sd-main" href={'#live/'+row.id}><Box/>{$t(row.parts?'查看模型':'查看交接帧')}<ArrowUpRight/></a>}
    </nav>
   </header>
   <div className="sd-tabs" role="group" aria-label={$t("工位内容")}>
    <button type="button" aria-pressed={!records} onClick={()=>review(false)}><MessageCircle/>{$t("工位对话")}</button>
    <button type="button" aria-pressed={records} onClick={()=>review(true)}><Layers3/>{$t("工位记录")}</button>
   </div>
   <div className="sd-center">
    <div className="sd-chat">
     <article ref={body} tabIndex={0} aria-label={$t("工位对话")} aria-live="polite" onScroll={e=>{const el=e.currentTarget;following.current=el.scrollHeight-el.scrollTop-el.clientHeight<64}}>
      {row.focus&&<div className="sd-msg"><strong><Layers3/>{$t("制作重点")}</strong><p>{$t(row.focus)}</p></div>}
      <div className="sd-msg"><strong>{row.active?<Radio/>:<Clock3/>}{$t(states[row.state]||row.state)} {row.at&&<time>{$t(clock(row.at))}</time>}</strong>
       <p>{$t(row.state==='queued'?'等待独立 Agent 接手。现有工作会保留在本工位。':row.note)}</p>
       {!!row.parts&&<p>{row.parts.toLocaleString()} {$t("个分件 ·")} {row.triangles?.toLocaleString()} {$t("个三角面 · 帧")} {$t(row.frame)}</p>}
       {row.scope&&<p>{$t(row.scope)}</p>}
      </div>
      {!box.messages&&!loadError&&<Spinner>{$t("正在读取工位对话")}</Spinner>}
      {loadError&&<LoadError message={loadError} retry={reload}/>}
      {box.messages?.map(m=><div key={m.id} className="sd-msg" data-mine={m.role==='user'}><strong><MessageCircle/>{$t(m.role==='user'?'你的反馈':'建模 Agent')}<time>{$t(clock(m.at))}</time></strong>
       {m.body&&<p>{$t(m.body)}</p>}
       {m.image&&<a className="sd-marked" target="_blank" rel="noreferrer" href={'/api/'+api+'attachment?item='+m.id}><img loading="lazy" src={'/api/'+api+'attachment?item='+m.id} alt={$t("问题参考图")}/>{m.context?.point&&<i aria-label={$t("问题位置")} style={{left:m.context.point[0]*100+'%',top:m.context.point[1]*100+'%'}}/>}</a>}
       {m.role==='user'&&<small>{$t(m.readAt?'已读取 · '+clock(m.readAt):'已保存到工位，等待读取')}</small>}
      </div>)}
     </article>
     <form aria-busy={saving} onSubmit={send} onPaste={e=>{const f=e.clipboardData.files[0];if(f){e.preventDefault();paste(f)}}}>
      {error&&<p role="alert">{$t(error)}</p>}
      {file&&<div className="sd-pasted"><img alt={$t("待发送截图")} src={photo}/><button type="button" disabled={saving} onClick={()=>attach()} aria-label={$t("撤下附图")}><X/></button></div>}
      <textarea ref={form} readOnly={saving} maxLength={8000} aria-label={$t("给建模 Agent 的反馈")} value={text} rows={2} placeholder={$t("描述问题或粘贴截图，标明部件和需要修改的位置…")} onChange={e=>edit(e.target.value)} onKeyDown={e=>{if(!e.nativeEvent.isComposing&&e.key==='Enter'&&(e.metaKey||e.ctrlKey))send(e)}}/>
      <footer><input type="file" hidden accept="image/webp,image/jpeg,image/png" ref={upload} onChange={e=>{paste(e.target.files[0]);e.target.value=''}}/>
       <button type="button" disabled={saving} onClick={()=>upload.current?.click()}><ImagePlus/>{$t("附图")}</button><small>{$t("Ctrl + Enter 发送")}</small>
       <button className="sd-main" disabled={saving||!file&&!text.trim()}><Send/>{$t(saving?'保存中':'发送反馈')}</button>
      </footer>
     </form>
    </div>
    <aside className="sd-report">
     <h3>{$t("工位记录")}</h3>
     {loadError&&<LoadError message={loadError} retry={reload}/>}
     <dl>{blocks.map(([name,has])=><div key={name}><dt>{$t(name)}</dt><dd data-ok={!!has}>{$t(has?<><Check/>{$t("已有")}</>:'待生成')}</dd></div>)}</dl>
     {row.frame>0&&!row.parts&&<span className="sd-muted">{$t("交接帧")} {$t(row.frame)} {$t("· 原修订 r")}{$t(row.rev)}</span>}
     {proofs.map(([k,label])=><Proof key={k} src={'/api/'+api+k+'?v='+row.at} label={label}/>)}
     {['plan','review'].map(k=>box[k]&&<details key={k}><summary>{$t(k==='plan'?'制作计划与依据':'自查记录')}<ChevronDown/></summary><p>{$t(box[k])}</p></details>)}
     {row.job?.startsWith('run-')&&<><button className="sd-old" onClick={archive}>{$t(past?'收起旧记录':'交接前的对话')}<ChevronDown/></button>{past&&<div className="sd-oldlog">{$t(past.length?past.map((m,i)=><p key={i}>{$t(m.text||m.body||m.title||m.message)}</p>):'没有更早的对话。')}</div>}</>}
    </aside>
   </div>
 </section>
}
export function activeSlot(team,selected){
 return team.slots.find(r=>r.job===selected)||team.slots.find(r=>r.id===selected)||team.slots.find(r=>r.active)||team.slots[0]
}
function AddStation({close,link}){
 const {base}=useDesk()
 const [category,choose]=useState('board'),[name,edit]=useState(''),[focus,brief]=useState('')
 const [busy,lock]=useState(false),[error,warn]=useState('')
 async function submit(event){
  event.preventDefault()
  if(!name.trim()||busy)return
  lock(true)
  try{
   const row=await post('crew/slots/create',{category,name:name.trim(),focus})
   close()
   location.hash=link(row.job)
  }catch(e){warn(e.message);lock(false)}
 }
 return <Modal title={$t("新建建模工单")} onClose={close} narrow>
  <form className="stack" onSubmit={submit}>
   <Input label="完整型号" placeholder={$t("填写品牌、型号和容量或版本")} autoFocus required maxLength={170} value={name} onChange={edit}/>
   <Select label="产品类型" value={category} onChange={choose} options={Object.entries(base.recipes).filter(([k])=>k!=='fixture').map(([k,v])=>[k,v.label])}/>
   <Input label="制作重点（选填）" value={focus} onChange={brief} maxLength={500} placeholder={$t("例如拆解图、接口特写和灯光位置")}/>
   <p className="dim">{$t("提交后会占用一个固定工位。你可以在工位对话中补充资料和截图。")}</p>
   {error&&<p role="alert">{$t(error)}</p>}
   <Button kind="primary" type="submit" disabled={busy||!name.trim()}>{$t(busy?'正在建单…':'加入固定工位')}</Button>
  </form>
 </Modal>
}
const normalize=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu,'')
function StationList({team,item,show,link,close}){
 const [term,search]=useState(''),[state,filter]=useState('')
 const list=useRef()
 const slot=term.normalize('NFKC').trim().match(/^(?:工位\s*)?(\d{1,2})(?:\s*号(?:工位)?)?$/)
 const query=term.trim().split(/\s+/).map(normalize).filter(Boolean)
 const matching=team.slots.filter(r=>{
  if(state&&state!==r.state)return false
  if(slot)return Number(r.slot)===Number(slot[1])
  const fields=[r.name,r.sku,r.id,r.job,states[r.state],'工位'+sequence(r.slot),r.slot+'号'].map(normalize)
  return query.every(part=>fields.some(field=>field.includes(part)))
 })
 const counts=new Map()
 for(const r of team.slots)counts.set(r.state,(counts.get(r.state)||0)+1)
 if(state&&!counts.has(state))counts.set(state,0)
 useLayoutEffect(()=>{
  list.current.scrollTop=0
  revealSelection(list.current)
 },[item.id,show,state,term])
 function clear(){search('');filter('')}
 return <nav className="sd-queue" aria-label={$t("固定工位")} id="stationDirectory">
  <div className="sd-listTitle"><h2>{$t("固定工位")}</h2><span role="status">{matching.length===team.slots.length?team.slots.length:matching.length+' / '+team.slots.length}</span>
   <button type="button" className="sd-close" aria-label={$t("关闭工位列表")} onClick={close}><X/></button>
  </div>
  <div className="sd-filters">
   <label><Search/><input value={term} onChange={e=>search(e.target.value)} placeholder={$t("搜索型号或工位号")} aria-label={$t("搜索型号或工位号")}/>
    {term&&<button type="button" aria-label={$t("清除工位搜索")} onClick={()=>search('')}><X/></button>}
   </label>
   <label><ListFilter/><select aria-label={$t("筛选工位状态")} value={state} onChange={e=>filter(e.target.value)}>
    <option value="">{$t("全部状态")}</option>
    {Array.from(counts,([k,n])=><option key={k} value={k}>{$t(states[k]||k)} ({n})</option>)}
   </select></label>
  </div>
  <div className="sd-list" ref={list}>
   {matching.map(r=><a key={r.job} aria-current={r.job===item.job?'page':undefined} data-active={r.active} onClick={close} href={link(r.job)}>
    <b>{$t(sequence(r.slot))}</b>
    <span><strong>{$t(r.name)}</strong><small><span className="sd-state" data-state={r.state}>{$t(states[r.state]||r.state)}</span>{r.references>0&&<span>{$t(r.references)} {$t("份资料")}</span>}</small></span>
   </a>)}
   {!matching.length&&<div className="sd-noMatch"><p>{$t("没有匹配的工位")}</p><button type="button" onClick={clear}>{$t("清除筛选")}</button></div>}
  </div>
 </nav>
}
export function SkillDesk({team,selected,link,back,error,retry,...props}){
 const [adding,add]=useState(false),[show,open]=useState(false)
 const capacity=team.capacity??team.concurrency
 const available=team.slots.length<capacity
 const item=activeSlot(team,selected)
 const root=useRef()
 const close=useCallback(()=>open(false),[])
 usePanelFocus(root,show,'.sd-queue',close)
 useEffect(()=>close(),[item?.id,close])
 useEffect(()=>{
  const narrow=matchMedia('(max-width:760px)')
  narrow.addEventListener('change',close)
  return ()=>narrow.removeEventListener('change',close)
 },[close])
 return <div className="crew sd" data-open={show} ref={root}>
  {adding&&<AddStation close={()=>add(false)} link={link}/>}
  <header className="sd-head">
   <button className="sd-back" onClick={back} aria-label={$t("项目目录")} title={$t("项目目录")}><ArrowLeft/><span>{$t("项目目录")}</span></button>
   <h1>{$t("自动建模队列")}</h1>
   {item&&<button className="sd-switch" type="button" aria-expanded={show} aria-controls="stationDirectory" onClick={()=>open(!show)}>{$t("切换工位")} {$t(sequence(item.slot))}<ChevronDown/></button>}
   <span className="sd-count" title={$t('固定工位已用 '+team.slots.length+' 个，共 '+capacity+' 个')}>{team.slots.length} / {$t(capacity)} {$t(available?'固定工位':'工位已满')}</span>
   <div className="sd-totals">
    <span data-running={!!team.active}>{$t("进行中")} <b>{$t(team.active)}</b></span><span>{$t("等待")} <b>{$t(team.queued)}</b></span>
    <span>{$t("批处理并发")} <b>{$t(team.concurrency)}</b></span><span>{$t("子 Agent 上限")} <b>{$t(team.sessionAgents)}</b></span>
   </div>
   {available&&item&&<button className="sd-add sd-main" onClick={()=>add(true)}><Plus/>{$t("新建工单")}</button>}
  </header>
  {error&&<LoadError message={error} retry={retry}/>}
  {!item?<section className="sd-first">
   <Layers3/><h2>{$t("开始第一个建模任务")}</h2>
   <p>{$t("为一个型号保留独立工位，集中查看资料、模型预览和复核记录。")}</p>
   {available&&<button className="sd-add sd-main" onClick={()=>add(true)}><Plus/>{$t("新建工单")}</button>}
  </section>:<div className="sd-grid">
   <StationList team={team} item={item} show={show} link={link} close={close}/>
   <Thread key={item.id} row={item} {...props}/>
  </div>}
 </div>
}
