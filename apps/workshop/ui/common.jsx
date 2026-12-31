import { $t, msgText } from '@partscope/i18n'
import React,{useContext,createContext,useRef,useEffect,useState} from 'react'
import {ArrowRight,Check,TriangleAlert,ChevronRight,X,Info,LoaderCircle,PanelRightClose,ExternalLink,Download,Search,FileImage,FileText,FileDigit,CircuitBoard,KeyRound,CheckCircle2,ArrowUpRight,Undo2} from 'lucide-react'
import {docImage,grab,fmt} from './api'
export const Desk=createContext(null)
export const useDesk=()=>useContext(Desk)
export function IconBtn({icon:Icon,label,children,className='',active,...props}){
 return <button type="button" title={$t(label)} aria-label={$t(label)} className={'iconBtn '+(active?'on ':'')+className} {...props}>{Icon?<Icon size={17}/>:children}</button>
}
export function Button({icon:Icon,kind='',block,children,className='',type='button',...props}){
 return <button type={type} className={['btn',kind,block?'full':'',className].join(' ')} {...props}>{Icon&&<Icon size={16}/>} {children}</button>
}
export function DownloadBtn({url,name,...props}){
 const {notify}=useDesk()
 return <Button icon={Download} onClick={()=>grab(url,name).catch(e=>notify(e.message,'error'))} {...props}/>
}
export function Ext({url,children,className='external',...rest}){
 return url?<a className={className} href={url} target="_blank" rel="noopener noreferrer" {...rest}>{children}<ArrowUpRight size={14}/></a>:null
}
export function Spinner({children}){return <div className="spinRow" role="status"><LoaderCircle size={17} className="spin"/>{$t(children||'正在读取')}</div>}
export function Modal({title,onClose,children,className='',narrow,footer}){
 const ref=useRef()
 useEffect(()=>{
  const d=ref.current
  d.showModal()
  return ()=>d.close()
 },[])
 return <dialog ref={ref} className={'modal '+className+(narrow?' small':'')} aria-label={$t(title)}
  onCancel={e=>{e.preventDefault();onClose()}} onClick={e=>{if(e.target===e.currentTarget){const b=ref.current.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)onClose()}}}>
  <header><h2>{$t(title)}</h2><IconBtn icon={X} label="关闭" onClick={onClose}/></header>
  <div className="modalBody">{children}</div>
  {footer&&<footer>{$t(footer)}</footer>}
 </dialog>
}
export function Field({label,hint,children,wide,required,className=''}){return <label className={'field '+(wide?'span ':'')+className}>
 {label&&<span>{$t(label)}{required&&<i> *</i>}</span>}{children}{hint&&<small>{$t(hint)}</small>}
</label>}
export function Input({label,hint,wide,required,value,onChange,textarea,type='text',...rest}){
 const El=textarea?'textarea':'input'
 return <Field {...{label,hint,wide,required}}><El type={textarea?undefined:type} value={value??''} required={required}
  onChange={e=>onChange?.(e.target.value)} {...rest}/></Field>
}
export function Select({label,hint,wide,options={},empty,required,value,onChange,children,...rest}){
 const menu=Array.isArray(options)?options:Object.entries(options)
 return <Field {...{label,hint,wide,required}}><select value={value??''} onChange={e=>onChange(e.target.value)} required={required} {...rest}>
  {empty!=null&&<option value="">{$t(empty)}</option>}
  {menu.map(([v,name])=><option value={v} key={v}>{$t(name)}</option>)}{children}
 </select></Field>
}
export function SourceSelect({filter=()=>true,empty='选择已归档资料',...rest}){
 const {doc}=useDesk()
 return <Select empty={empty} options={doc.sources.filter(s=>!s.quarantine&&filter(s)).map(s=>[s.id,s.label])} {...rest}/>
}
export function fields(obj,setObj){
 return key=>({value:obj[key]??'',onChange:v=>setObj(o=>({...o,[key]:v}))})
}
export function Numeric({step='any',...rest}){
 return <Input type="number" step={step} inputMode="decimal" {...rest}/>
}
export function Toggle({checked,onChange,children,...props}){
 return <label className="toggle"><input type="checkbox" checked={!!checked} onChange={e=>onChange(e.target.checked)} {...props}/><span>{children}</span></label>
}
export function Tabs({value,onChange,options,className='',label='切换显示'}){
 return <div className={'segments '+className} role="group" aria-label={$t(label)}>{(Array.isArray(options)?options:Object.entries(options)).map(([v,title])=>
 <button key={v} type="button" onClick={()=>onChange(v)} aria-pressed={value===v} className={value===v?'on':''}>{$t(title)}</button>)}</div>
}
export function Pill({type='',children}){return <span className={'pill '+type}>{children}</span>}
export function Note({type='',children,icon:Icon}){
 const I=Icon||(type==='warn'?TriangleAlert:type==='ok'?CheckCircle2:Info)
 return <div className={'note '+type}><I size={16}/><div>{children}</div></div>
}
export function SearchBox({value,onChange,placeholder,children,onKeyDown,...rest}){
 return <div className="searchbox"><Search size={16}/><input value={value} onChange={e=>onChange(e.target.value)} aria-label={$t(placeholder)} placeholder={$t(placeholder)} onKeyDown={onKeyDown} {...rest}/>
  {value&&<IconBtn label="清除搜索" icon={X} onClick={()=>onChange('')}/>}{children}</div>
}
export function Stat({label,children,detail}){return <div className="stat"><span>{$t(label)}</span><strong>{children}</strong>{detail&&<small>{$t(detail)}</small>}</div>}
export function KeyVal({k,children,mono}){return <div className="kv"><span>{$t(k)}</span><b className={mono?'mono':''}>{children||'—'}</b></div>}
export function Section({title,action,children,className=''}){return <section className={'chunk '+className}>
 {title&&<div className="chunkHead"><h3>{$t(title)}</h3>{$t(action)}</div>}{children}</section>}
export function Main({title,subtitle,actions,children,className=''}){return <section className={'workspace '+className}>
 {title&&<header className="spaceTitle"><div><h1>{$t(title)}</h1>{subtitle&&<p>{$t(subtitle)}</p>}</div><div className="actions">{$t(actions)}</div></header>}{children}</section>}
export function Inspector({title,tag,children,footer,className=''}){
 const {setDrawer}=useDesk()
 return <aside className={'inspector '+className}>
  <header><h2>{$t(title)}</h2>{$t(tag)}<IconBtn label="收起检查器" className="closeSide" icon={PanelRightClose} onClick={()=>setDrawer('')}/></header>
  <div className="inspectBody">{children}</div>{footer&&<footer>{$t(footer)}</footer>}
 </aside>
}
export function Next({to,label}){
 const {tab,policy,go}=useDesk()
 const next=policy.stages[policy.stages.findIndex(x=>x[0]===tab)+1]
 return <Button block kind="primary" onClick={()=>go(to||next?.[0]||'release')}>{$t(label||'继续 · '+(next?.[1]||'交付'))}<ArrowRight size={16}/></Button>
}
export function Issues({stage,max=6,onFix}){
 const {snap:{audit},tab,go}=useDesk()
 const messages=audit.issues.filter(i=>i.stage===(stage||tab))
 const [all,setAll]=useState(false)
 return !messages.length?<Note type="ok">{msgText('workshop.theCheckForThisStepHasPassed')}</Note>:<div className="issueList">
  {messages.slice(0,all?120:max).map((m,i)=><button key={i} type="button" onClick={()=>onFix?onFix(m):go(m.stage,m.target)}><span/>{$t(m.message)}<ChevronRight size={14}/></button>)}
  {messages.length>max&&<button className="link" onClick={()=>setAll(!all)}>{(all?msgText('builder.collapse'):msgText('workshop.showMore', (messages.length-max)))}</button>}
 </div>
}
export function Empty({title,desc,icon:Icon=FileText,children}){
 return <div className="empty"><Icon size={32} strokeWidth={1.45}/><h2>{$t(title)}</h2><p>{$t(desc)}</p><div className="actions">{children}</div></div>
}
export function Thumb({s}){
 const {doc}=useDesk()
 const I={image:FileImage,board:CircuitBoard,report:FileDigit}[s.format]||FileText
 return s.format==='image'?<img className="refThumb" loading="lazy" alt="" src={docImage(doc.id,s.id)}/>:<span className={'refThumb file '+s.format}><I size={21}/></span>
}
export function ShortSource({s,action}){
 const {go,policy}=useDesk()
 return s?<button type="button" className="shortSource" onClick={action||(()=>go('sources',s.id))}><Thumb s={s}/><div><b>{$t(s.label)}</b><small>{$t(policy.owners[s.owner])} · {$t(policy.roles[s.role])}</small></div><ChevronRight size={15}/></button>:null
}
export function Queue({items,select,active}){
 return <div className="queue">{items.map(s=><button title={$t(s.label)} key={s.id} aria-pressed={active===s.id} onClick={()=>select(s.id)}><Thumb s={s}/><small>{$t(s.label)}</small></button>)}</div>
}
export function useLoad(fn,keys){
 const [out,set]=useState({pending:true})
 useEffect(()=>{
  let mounted=true
  const ctl=new AbortController()
  set({pending:true})
  Promise.resolve().then(()=>fn(ctl.signal)).then(value=>{if(mounted)set({value,pending:false})}).catch(err=>{if(mounted)set({error:err.message})})
  return ()=>{mounted=false;ctl.abort()}
 },keys)
 return out
}
