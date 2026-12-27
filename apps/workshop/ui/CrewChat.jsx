import { $t, getLocale } from '@partscope/i18n'
import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {ArrowDown,ArrowUp,ArrowUpRight,Box,Check,CheckCheck,ChevronDown,ChevronRight,FileImage,ImagePlus,LoaderCircle,MessagesSquare,Paperclip,RotateCw,Square,User,Workflow,X} from 'lucide-react'
import {get,post} from './api'
import {fourStep,preferredRole,recipients} from './crewWorkflow.mjs'
import {createPortal} from 'react-dom'
import {mergeAlerts,failureStatus} from './MessageStatus.mjs'
const ChangeViewer=React.lazy(()=>import('./ChangeViewer'))
const supported=/^image\/(png|jpeg|webp)$/
const clock=at=>new Date(at).toLocaleTimeString(getLocale(),{hour:'2-digit',minute:'2-digit',hour12:false})
const stamp=at=>new Date(at).toLocaleString(getLocale(),{hour12:false})
const label=(phases,r)=>phases[r]?.label||'工坊助手'
const draftCache=new Map()
const remember=(key,value)=>{
 draftCache.delete(key)
 if(value.note||value.images?.length)draftCache.set(key,value)
 if(draftCache.size>10)draftCache.delete(draftCache.keys().next().value)
}
function inline(s){
 return s.split(/(\*\*[^*\n]+\*\*|\x60[^\x60]+\x60|\[[^\]]+\]\([^\)\n]+\)|https:\/\/[^\s\]）)。，、]+)/).map((bit,i)=>{
  if(bit.startsWith('**')&&bit.endsWith('**'))return <b key={i}>{$t(bit.slice(2,-2))}</b>
  if(bit.startsWith('\x60')&&bit.endsWith('\x60'))return <code key={i}>{$t(bit.slice(1,-1))}</code>
  const a=bit.match(/^\[([^\]]+)\]\((.+)\)$/)
  const url=a?a[2]:bit
  if(/^https:\/\/[^\s]+$/.test(url))return <a key={i} href={url} target="_blank" rel="noopener noreferrer">{$t(a?.[1]||bit)}<ArrowUpRight/></a>
  return a?a[1]:bit
 })
}
const Markdown=React.memo(function Markdown({text}){
 const lines=String(text||'').replace(/\r/g,'').trim().split('\n')
 const result=[]
 for(let i=0;i<lines.length;i++){
  const s=lines[i].trim()
  if(!s)continue
  if(s[0]==='|'&&lines[i+1]?.match(/^\s*\|[-:\s|]+\|\s*$/)){
   const rows=[s];i++
   while(i+1<lines.length&&lines[i+1].trim().startsWith('|'))rows.push(lines[++i].trim())
   result.push(<div className="cc-table" key={i}><table><tbody>{rows.map((row,j)=><tr key={j}>{row.replace(/^\||\|$/g,'').split('|').map((v,k)=><td key={k}>{$t(inline(v.trim()))}</td>)}</tr>)}</tbody></table></div>)
  }else if(s.startsWith('#'))result.push(<strong key={i}>{$t(inline(s.replace(/^#+\s*/,'')))}</strong>)
  else result.push(<p key={i}>{$t(inline(s.replace(/^[-*] /,'• ')))}</p>)
 }
 return result
})
function Response({text,short=false}){
 const [full,expand]=useState(false)
 const long=short&&text?.length>460
 const body=long&&!full?text.slice(0,384).replace(/\n[^\n]*$/,'')+'…':text
 return <div className="cc-copy"><Markdown text={body}/>{long&&<button type="button" className="cc-small" onClick={()=>expand(!full)}>{$t(full?'收起详情':'查看完整报告')}<ChevronDown/></button>}</div>
}
function Thumb({file,index,remove,preview}){
 const [src,set]=useState()
 useEffect(()=>{const u=URL.createObjectURL(file);set(u);return ()=>URL.revokeObjectURL(u)},[file])
 return <div className="cc-chip">
  <button type="button" className="cc-open" title={$t('查看图片 '+(index+1))} onClick={()=>preview({src})}><img alt={$t('附件 '+(index+1))} src={src}/></button>
  <button type="button" aria-label={$t('移除图片 '+(index+1))} onClick={remove}><X/></button>
 </div>
}
function CameraArt({src,point,preview,width,height}){
 return <button type="button" className="cw-attachment" aria-label={$t("查看原图")} onClick={()=>preview({src,point})}>
  <img width={width} height={height} src={src} loading="lazy" alt={$t("对话附图")}/>{point&&<i style={{left:point[0]*100+'%',top:point[1]*100+'%'}}/>}
 </button>
}
function PictureViewer({photo,close}){
 const ref=useRef()
 useEffect(()=>{const el=ref.current;if(photo&&!el.open)el.showModal();if(!photo&&el.open)el.close()},[photo])
 return <dialog ref={ref} className="cc-viewer" onClose={close} onClick={e=>{if(e.currentTarget===e.target)close()}}>
  <button className="cc-close" type="button" aria-label={$t("关闭大图")} onClick={close}><X/></button>
  {photo&&<div className="cw-attachment"><img alt={$t("查看对话原图")} src={photo.src}/>{photo.point&&<i style={{left:photo.point[0]*100+'%',top:photo.point[1]*100+'%'}}/>}</div>}
 </dialog>
}
function Receipt({m,p,phases,action,busy}){
 const [arm,set]=useState(false)
 const t=p.tasks[m.route]
 const state=m.delivery
 const held=state==='confirm'||state==='queued'&&(!['running','queued'].includes(p.state)||!['running','queued'].includes(t?.state))
 const prior=state==='queued'&&t?.state==='queued'?Object.values(p.tasks).filter(v=>v.state==='running'&&v.role!==m.route).map(v=>label(phases,v.role)):[]
 const text=held?'等待确认':({queued:prior.length?'排队中 · '+prior.join('、')+'进行中':'待工位接收',sent:'工位已接收',checked:'该轮完成，待复验',withdrawn:'已撤回'})[state]
 if(!state)return null
 return <div className="cc-receipt" data-status={held?'held':state}>
  {state==='sent'||state==='checked'?<CheckCheck/>:<Workflow/>}
  <span>{$t(label(phases,m.route))} · {$t(text)}{$t(m.receipt?' · '+clock(m.receipt):'')}</span>
  {held&&t&&!['signed','cancelled'].includes(p.state)&&<button type="button" className="cc-small" disabled={busy} onClick={()=>arm?action('confirm',{id:m.id}):set(true)}>{$t(arm?'确认重开此工序及后续检查':'从此处返工')}</button>}
  {['queued','confirm'].includes(state)&&<button type="button" className="cc-small" disabled={busy} onClick={()=>action('withdraw',{id:m.id})}>{$t("撤回交办")}</button>}
 </div>
}
function CheckResult({value:r,live,job,title:product}){
 const [diff,compare]=useState(null)
 if(!r)return null
 const link=t=>{
  const seq=t.seq||r.seq
  const anchor=t.saved?'&source=saved&frame='+t.asset:seq?'&step='+seq+'&frame='+(t.asset||r.asset):''
  return live&&t.triangles?live+'/part/'+encodeURIComponent(t.id)+'?view='+(t.id==='IO_SHIELD'?'pull':'detail')+anchor:null
 }
 const current=r.reviewIssues?.some(v=>!v.older)
 const title=r.status==='unseated'?'装配错位 · 待返修':r.status==='partial'?'分件预览 · 待整机复验':r.status==='verified'&&!r.reviewIssues?.length?'逐项复验通过':r.status==='missing'?'仍有缺件':r.status==='preview'?'预览已更新 · 待复验':current?'验收已退回':r.reviewIssues?.length?'已有新版 · 待复验':r.status==='pending'?'检入版待复验':'等待装配'
 return <section className="cc-checked" data-state={r.status} aria-label={$t("本条意见复验")}>
  <header><b>{$t(title)}</b>{r.asset&&<span title={$t(r.asset)}>{$t(r.seq?'预览帧 '+r.seq:'检入 r'+r.rev)}</span>}</header>
  {r.position&&<p className="cc-warning">{$t(r.position)}</p>}
  {r.relay&&<details className="cc-relay">
   <summary title={$t(stamp(r.relay.received))}>{$t("原话已转交 · 建模工位于")} {$t(clock(r.relay.received))} {$t("接收")}</summary>
   <small>{$t("该回执记录的是转交时间，原始留言未留回执。")}</small>
   {r.relay.followup&&<p><time title={$t(stamp(r.relay.followup.at))}>{$t(clock(r.relay.followup.at))}</time>　{$t(r.relay.followup.text)}</p>}
  </details>}
  {r.expected.map(t=>{
   const seq=t.seq||r.seq
   const position=t.saved?'检入 r'+r.rev:seq?'帧 '+seq:'有实体'
   const href=link(t)
   const text=<><span>{$t(t.label)}</span>{t.triangles?<small title={$t("从当前 GLB 的有效场景回读")}>{$t(position)} · {t.triangles.toLocaleString()} {$t("面")}</small>:<em>{$t(r.seq?'本帧未包含':'未检测到实体')}</em>}</>
   return href?<a key={t.id} href={href} title={$t('查看 '+t.label+' 特写')}>{$t(text)}<ArrowUpRight size={14}/></a>:<div key={t.id}>{$t(text)}</div>
  })}
  {r.baseline&&live&&<button type="button" className="cc-showdiff" aria-haspopup="dialog" onClick={()=>compare({...r,links:Object.fromEntries(r.expected.map(t=>[t.id,link(t)]))})}>
   <Box/>{$t("反馈前后对比")} <small>r{$t(r.baseline.rev)} → {$t(r.seq?'帧 '+r.seq:'r'+r.rev)}</small>
  </button>}
  {$t(diff&&createPortal(<React.Suspense fallback={null}><ChangeViewer job={job} title={$t(product)} request={diff} close={()=>compare(null)}/></React.Suspense>,document.body))}
  {!!r.reviewIssues?.length&&<details className="cc-verdict">
   <summary>{$t("查看")} {r.reviewIssues.length} {$t("项复查记录")}</summary>
   {r.reviewIssues.map((v,i)=><div key={v.at+'-'+i} data-older={v.older}>
    <header><b>{$t(v.older?'旧版记录':'本版检查')}{$t(v.rev?' · r'+v.rev:'')}</b><time title={$t(stamp(v.at))}>{$t(clock(v.at))}</time></header>
    <small>{$t(r.expected.find(t=>t.id===v.part)?.label||v.part)}　·　{$t(({collect:'补充资料与尺寸',layout:'复查配准与标注',build:'修改模型',deliver:'复查交付',teardown:'补实物图',model:'修改模型',annotate:'复查标注',stock:'复核公共件'})[v.role]||'重新核查')}</small>
    <p>{$t(v.issue)}</p>
    {v.older&&<small>{$t(v.role==='teardown'&&v.unchanged?'原记录所需的实拍仍待补充。':'原记录保留至新版独立复验。')}</small>}
   </div>)}
  </details>}
  {r.inspection&&!r.reviewIssues?.length?<p>{$t(r.inspection.review)}<br/>{$t(r.inspection.limits)}</p>:r.expected.length>0&&<small>{$t("实体检查仅核对零件是否存在。形状、位置和开孔另行复验。")}</small>}
 </section>
}
function Operator({entry:e,p,phases,preview,busy,action,live}){
 const {m,f}=e
 const context=f?.context||m?.context
 return <article className="cc-row cc-mine" data-msg={e.id} data-by="user">
  <div className="cc-bubble">
   {!!m?.media?.length&&<div className="cc-images">{m.media.map((v,i)=><CameraArt key={i} {...v} src={'/api/crew/'+p.key+'/photo?item='+m.id+'&index='+i} preview={preview} point={i===0?context?.point:undefined}/>)}</div>}
   {context?.image&&<div className="cc-images"><CameraArt src={'/api/crew/'+p.key+'/image?item='+f.id} preview={preview} point={context.point}/></div>}
   {context&&<small className="cw-annotation">r{$t(context.rev)} · {$t(context.seq?'帧 '+context.seq:'检入版')}{$t(context.part&&' · '+context.part.label)}</small>}
   {e.text&&<p>{$t(e.text)}</p>}
  </div>
  <small className="cc-meta"><time title={$t(stamp(e.at))}>{$t(clock(e.at))}</time>{f&&<span>{$t(label(phases,f.role))} · {$t(f.reworkedAt?'工序完成，待复核':f.sentAt?'已交给工位':f.id?'已记录':'历史反馈')}</span>}{m&&<span><Check/>{$t("已发送")}{$t(m.mode==='ask'?(fourStep(p)?' · 仅聊天':' · 仅讨论'):m.target?' · '+label(phases,m.target):'')}</span>}</small>
  {m&&<Receipt p={p} m={m} phases={phases} busy={busy} action={action}/>}
  <CheckResult live={live} job={p.key} title={$t(p.name||p.query)} value={p.responses?.find(v=>m?v.key===m.id:['model','build'].includes(f?.role)&&v.kind==='feedback'&&(f.id?v.key===f.id:v.at===f.at))}/>
 </article>
}
function Agent({entry:e,phases,busy,action,live,p}){
 const m=e.m,pending=['queued','writing'].includes(m?.state)
 if(e.kind==='frame'){
  const seq=e.detail?.seq
  return <div className="cc-frame"><Box/><span>{$t(seq?'帧 '+seq+'　':'')}{$t(e.detail?.label||e.text)}</span>{live&&<a href={live}>{$t("查看预览")}<ArrowUpRight/></a>}</div>
 }
 const who=m?'工坊助手':e.by==='supervisor'?'制作协调':e.by==='legacy'?'历史意见':label(phases,e.legacyRole&&phases[e.legacyRole]?e.legacyRole:e.role)
 const {label:badge,past,alert,since}=failureStatus(p,e)
 if(past)return <details className="cc-history" data-kind={e.kind}>
  <summary><ChevronRight/><b>{$t(who)}</b><time title={$t(stamp(e.at))}>{$t(clock(e.at))}</time><span>{$t(badge)}{$t(since?'　'+clock(since):'')}</span></summary>
  <div><small>{$t("当时的记录")}</small><Response text={e.text} short/></div>
 </details>
 return <article className={'cc-row cc-agent'+(alert?' cc-alert':'')} data-kind={e.kind} data-by="agent">
  <div className="cc-title"><i>{pending?<LoaderCircle className="cw-spin"/>:m?<MessagesSquare/>:<Box/>}</i><b>{$t(who)}</b><time title={$t(stamp(e.at))}>{$t(clock(e.at))}</time>
   {badge&&<span>{$t(badge)}</span>}{e.kind==='research'&&<span>{$t("专项取证")}</span>}{e.kind==='finding'&&<span>{$t("补证结果")}</span>}
   {e.guide&&<span>{$t(label(phases,e.guide.route))} · {$t(e.guide.receipt?'已接收 '+clock(e.guide.receipt):'排队中')}</span>}
  </div>
  <Response text={e.text} short={!m}/>
  {e.guide&&<CheckResult live={live} job={p.key} title={$t(p.name||p.query)} value={p.responses?.find(v=>v.kind==='relay'&&v.key===e.guide.id)}/>}
  {pending&&!e.text&&<div className="cc-thinking">{$t(m.state==='queued'?'等待上一条回复':'正在查看工单和消息')}<i/></div>}
  {m?.state==='failed'&&<p className="cc-warning" role="alert">{$t(m.error)}</p>}
  {['failed','stopped'].includes(m?.state)&&<button type="button" disabled={busy} className="cc-small" onClick={()=>action('retryReply',{id:m.id})}><RotateCw/>{$t(m.state==='failed'?'重新回复':'已停止，再试一次')}</button>}
 </article>
}
function stitch(p,previous){
 const all=new Map()
 for(const e of [...previous.events,...(p.timeline?.items||[])])all.set(e.id,e)
 for(const [i,f] of (p.feedback||[]).entries()){
  if(f.chatId)continue
  const by=f.by||'legacy',id='f-'+(f.id||i)
  all.set(id,{id,kind:'feedback',by,at:f.at,text:f.note,f,role:f.role})
 }
 for(const m of [...previous.chat,...(p.chat?.items||[])]){
  if(m.mode==='guide'){
   all.set(m.id,{id:m.id,at:m.at,by:'supervisor',kind:'guide',text:m.note.replace(/^工坊调度 · /,''),guide:m})
   continue
  }
  all.set(m.id,{id:m.id,at:m.at,by:'user',text:m.note,m})
  all.set('reply-'+m.id,{id:'reply-'+m.id,at:m.finished||m.at,kind:'reply',text:m.answer,m})
 }
 return mergeAlerts([...all.values()].sort((a,b)=>a.at.localeCompare(b.at)))
}
function Compose({p,phases,replyTo,ship,images,files,remove,preview,input,note,edit,busy,action,warning}){
 const [target,route]=useState(''),[mode,choose]=useState('auto')
 const pick=useRef()
 const active=['running','queued'].includes(p.state)
 const options=recipients(p,phases)
 const closed=['signed','cancelled'].includes(p.state)
 useEffect(()=>{
  if(replyTo?.role&&!closed){
   route(replyTo.role)
   choose('edit')
   if(typeof replyTo.note==='string'&&replyTo.note&&note.length+replyTo.note.length<4000){
    edit(prev=>prev.includes(replyTo.note)?prev:[prev,replyTo.note].filter(Boolean).join('\n'))
   }
   input.current?.focus()
  }
 },[replyTo])
 useEffect(()=>{if(closed&&mode==='edit')choose('ask')},[closed,mode])
 const to=options.find(t=>t.role===target)?.role||''
 const pending=p.chat?.items?.find(m=>m.state==='writing'||m.state==='queued')
 const direct=mode==='edit'&&to&&!closed
 const reopen=direct&&(!active||!['running','queued'].includes(p.tasks[to]?.state))
 const canSend=!busy&&(note.trim()||images.length)&&(mode!=='edit'||to&&!closed)
 const submit=()=>{if(canSend)ship({target:to,mode,restart:!!reopen})}
 useLayoutEffect(()=>{
  const el=input.current
  el.style.height='auto';el.style.height=Math.min(el.scrollHeight,162)+'px'
 },[note])
 return <div className="cc-bottom">
  {warning&&<div className="cc-warning" role="alert">{$t(warning)}</div>}
  <form className="cc-compose" onSubmit={e=>{e.preventDefault();submit()}}>
   {images.length>0&&<div className="cc-chips">{images.map((img,i)=><Thumb file={img} key={i} index={i} preview={preview} remove={()=>remove(i)}/>)}</div>}
   <textarea rows={1} ref={input} maxLength={4000} placeholder={$t("给 Agent 发消息，或直接粘贴图片…")} aria-label={$t("给建模 Agent 发消息")} value={note} onChange={e=>edit(e.target.value)}
    onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){e.preventDefault();submit()}}}/>
   {direct&&<div className="cc-intent" data-reopen={!!reopen} role="status"><Workflow size={14}/><span>{$t(label(phases,to))}　{$t(reopen?'发送后立即重开本工序及后续检查，保留历史版本。':p.tasks[to]?.state==='queued'?'原话和图片随工单排队，前置工序通过后接收。':'原话和图片发给当前工位，接收后显示回执。')}</span></div>}
   <footer>
    <input type="file" hidden ref={pick} multiple accept="image/png,image/jpeg,image/webp" onChange={e=>{files([...e.target.files]);e.target.value=''}}/>
    <button type="button" className="cc-clip" aria-label={$t("添加图片")} title={$t("添加图片，也可直接粘贴或拖入")} onClick={()=>pick.current.click()}><ImagePlus/></button>
    <label className="cc-select" title={$t("指定收件工位")}><select aria-label={$t("收件工位")} value={to} onChange={e=>{route(e.target.value);if(!e.target.value&&mode==='edit')choose('auto')}}>
     <option value="">{$t(fourStep(p)?'不指定步骤':'自动分派')}</option>{options.map(t=><option key={t.role} value={t.role}>{$t(label(phases,t.role))}{$t(t.state==='running'?' · 在岗':t.state==='queued'?' · 排队中':'')}</option>)}
    </select><ChevronDown/></label>
    <label className="cc-select" title={$t("仅讨论不会派发返工")}><select aria-label={$t("消息意图")} value={mode} onChange={e=>{
     if(e.target.value==='edit'&&!to){
      const active=options.find(t=>t.state==='running'||t.state==='blocked')
      const preferred=options.find(t=>t.role===preferredRole(p))
      route(((fourStep(p)?active:null)||preferred||active||options.findLast(t=>/model/i.test(t.role))||options.at(-1))?.role||'')
     }
     choose(e.target.value)
    }}><option value="auto">{$t(fourStep(p)?'自动分派':'对话')}</option><option value="ask">{$t(fourStep(p)?'仅聊天':'仅讨论')}</option>{options.length>0&&!closed&&<option value="edit">{$t(fourStep(p)?'定向返工':'直接交办')}</option>}</select><ChevronDown/></label>
    <small className="cc-hint">{$t(mode==='edit'?(fourStep(p)?'定向返工':'直接交办'):mode==='ask'?'只回答，不改模型':'Shift + Enter 换行')}</small>
    {pending&&<button type="button" disabled={busy} aria-label={$t("停止回复")} title={$t("只停止对话回复")} className="cc-stop" onClick={()=>action('stopReply',{id:pending.id})}><Square/></button>}
    <button type="submit" className="cc-send" disabled={!canSend} aria-label={$t("发送消息")} title={$t("发送 Enter")}>{busy?<LoaderCircle className="cw-spin"/>:<ArrowUp/>}</button>
   </footer>
  </form>
 </div>
}
export function Chat({p,phases,replyTo,live,action,busy,activity,refresh,notice}){
 const cache=draftCache.get(p.key)
 const [note,edit]=useState(cache?.note||''),[images,set]=useState(cache?.images||[]),[photo,view]=useState(null)
 const [error,warn]=useState(''),[pending,send]=useState(false),[hover,drag]=useState(false)
 const [lookup,find]=useState(false)
 const [old,history]=useState({chat:[],events:[]}),[loading,page]=useState(false),[away,detach]=useState(false)
 const thread=useRef(),input=useRef(),locked=useRef(false),sticky=useRef(true),nonce=useRef(),prev=useRef(null)
 const items=useMemo(()=>stitch(p,old),[p,old])
 const eventsBefore=old.eventsBefore??p.timeline?.before
 const messagesBefore=old.messagesBefore??p.chat?.before
 const more=eventsBefore||messagesBefore
 const own=items.filter(q=>q.by==='user')
 const latest=own.at(-1)
 const toUser=e=>{
  const el=thread.current?.querySelector('[data-msg="'+e.id+'"]')
  if(el){sticky.current=false;el.scrollIntoView({block:'center'});el.classList.add('cc-focus');setTimeout(()=>el.classList.remove('cc-focus'),2200)}
  find(false)
 }
 const bottom=()=>{const el=thread.current;if(el)el.scrollTop=el.scrollHeight;sticky.current=true;detach(false)}
 useLayoutEffect(()=>{remember(p.key,{note,images});nonce.current=null},[p.key,note,images])
 useLayoutEffect(()=>{
  const el=thread.current
  if(prev.current){el.scrollTop=prev.current.top+el.scrollHeight-prev.current.height;prev.current=null;return}
  if(sticky.current)bottom()
 },[items,notice])
 useEffect(()=>{
  const el=thread.current,redraw=()=>{if(sticky.current)bottom()}
  el.addEventListener('load',redraw,true)
  const obs=new ResizeObserver(redraw);obs.observe(el)
  return ()=>{obs.disconnect();el.removeEventListener('load',redraw,true)}
 },[])
 const append=list=>{
  if(!list.length)return
  if(list.some(f=>!supported.test(f.type))){warn('请使用 PNG、JPEG 或 WebP 图片。');return}
  const all=[...images,...list]
  if(all.length>6||all.some(f=>f.size>12*1024**2)||all.reduce((s,f)=>s+f.size,0)>24*1024**2){warn('每条最多 6 张图片，每张不超过 12 MiB，总计不超过 24 MiB。');return}
  warn('');set(all);input.current?.focus()
 }
 async function ship({target,mode,restart}){
  if(locked.current||(!note.trim()&&!images.length))return
  locked.current=true;send(true);warn('')
  if(!nonce.current)nonce.current=crypto.randomUUID()
  const key=p.key
  try{
   await post('crew/'+key+'/chat',{target,mode,restart,nonce:nonce.current,note:note.trim(),lengths:images.map(f=>f.size)},images.length?new Blob(images):null)
   if(draftCache.get(key)?.note===note&&draftCache.get(key)?.images===images)remember(key,{})
   edit(v=>v===note?'':v);set(v=>v===images?[]:v);refresh();bottom();input.current?.focus()
  }catch(e){warn(e.message)}
  finally{send(false);locked.current=false}
 }
 async function earlier(){
  if(loading)return
  page(true)
  try{
   const [a,b]=await Promise.all([eventsBefore?get('crew/'+p.key+'/timeline?before='+eventsBefore):null,messagesBefore?get('crew/'+p.key+'/chat?before='+messagesBefore):null])
   const el=thread.current
   if(!el)return
   prev.current={height:el.scrollHeight,top:el.scrollTop}
   history({events:[...(a?.items||[]),...old.events],chat:[...(b?.items||[]),...old.chat],eventsBefore:a?.before||0,messagesBefore:b?.before||0})
  }catch(e){warn(e.message)}finally{page(false)}
 }
 return <div className="cc-chat" data-drop={hover}
  onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();drag(true)}}}
  onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))drag(false)}}
  onDrop={e=>{if(!e.dataTransfer.files.length)return;e.preventDefault();drag(false);append([...e.dataTransfer.files])}}
  onPaste={e=>{const list=[...e.clipboardData.items].filter(q=>q.kind==='file').map(q=>q.getAsFile()).filter(Boolean);if(list.length){e.preventDefault();append(list)}}}>
  {!!own.length&&<div className="cc-question">
   <button type="button" className="cc-questionText" title={$t("定位到你发的上一条消息")} onClick={()=>toUser(latest)}><MessagesSquare/><b>{$t("最近留言")}</b><span>{$t(latest.text||'图片消息')}</span><time>{$t(clock(latest.at))}</time></button>
   <button type="button" className="cc-showMine" onClick={()=>find(!lookup)} aria-expanded={lookup} title={$t("查看我的消息")}>{$t("我的消息 ·")} {own.length}<ChevronDown/></button>
   {lookup&&<div className="cc-myList">{[...own].reverse().map(e=><button type="button" onClick={()=>toUser(e)} key={e.id}><time>{$t(clock(e.at))}</time><span>{$t(e.text||'图片消息')}</span></button>)}</div>}
  </div>}
  <div className="cc-scroll" ref={thread} role="log" aria-label={$t("建模对话")} aria-live="off" onScroll={e=>{
   const t=e.currentTarget;sticky.current=t.scrollHeight-t.clientHeight-t.scrollTop<64;detach(!sticky.current)
  }}>
   <div className="cc-stream">
    {!!more&&<button type="button" className="cc-earlier" disabled={loading} onClick={earlier}>{$t(loading?'正在读取…':'查看更早的消息')}</button>}
    {!more&&<div className="cc-opener"><MessagesSquare/><strong>{$t(p.name)}</strong><span>{$t(stamp(p.created))} {$t("开始制作")}</span></div>}
    {items.map(e=>e.by==='user'?<Operator entry={e} p={p} live={live} phases={phases} preview={view} key={e.id} busy={busy} action={action}/>:<Agent entry={e} p={p} phases={phases} key={e.id} busy={busy} action={action} live={live}/>)}
    {$t(notice)}{$t(activity)}
   </div>
  </div>
  {away&&<button className="cc-jump" type="button" onClick={bottom} title={$t("回到最新消息")}><ArrowDown/>{$t("最新消息")}</button>}
  <Compose p={p} phases={phases} replyTo={replyTo} ship={ship} images={images} files={append} remove={i=>{set(images.filter((_,j)=>j!==i));warn('')}} preview={view} input={input} note={note} edit={edit} busy={pending||busy} action={action} warning={error}/>
  {hover&&<div className="cc-drop"><FileImage/>{$t("松开添加到这条消息")}</div>}
  <PictureViewer photo={photo} close={()=>view(null)}/>
 </div>
}
