import { $t } from '@partscope/i18n'
import React,{useRef,useState} from 'react'
import {Workflow,Pin,X,ChevronDown} from 'lucide-react'
import {post} from './api'

export function SeatPicker({catalog,rows,refresh,used,compact=false}){
 const modal=useRef(null)
 const [error,warn]=useState(''),[changes,change]=useState({}),[saving,lock]=useState(false)
 const max=catalog?.seatCapacity||8, fixed=rows.filter(r=>r.reserved)
 const jobs=Array.from({length:max},(_,i)=>{
  const slot=i+1
  const live=rows.find(r=>r.seat?.slot===slot),pin=fixed.find(r=>r.reserved===slot)
  return {slot,live,pin,holder:pin||live}
 })
 async function apply(slot){
  const request=changes[slot]
  if(saving||!request)return
  warn('');lock(true)
  try{
   const {key,expected}=request
   await post('crew/'+(key||expected)+'/reserve',{slot:key?slot:0,expected})
   change(v=>({...v,[slot]:null}));refresh()
  }catch(e){warn(e.message);refresh()}finally{lock(false)}
 }
 return <>
  <button type="button" className={'seatEntry'+(compact?' miniPins':'')} onClick={()=>{change({});warn('');modal.current.showModal()}} aria-label={$t("指定并发工位")} aria-haspopup="dialog">
   <Workflow/>{$t(compact?'工位':<>{$t("固定工位")} {$t(catalog?.seats??'…')} / {$t(max)} · {$t(used)} {$t("个线程")}</>)}<ChevronDown/>
  </button>
  <dialog className="seatDialog" ref={modal} aria-label={$t("指定并发工位")} onClick={e=>{if(e.target===modal.current)modal.current.close()}}>
   <section>
    <header><div><h2>{$t("指定并发工位")}</h2><p>{$t("已指定")} {fixed.length} / {$t(max)}　{$t("·　当前执行")} {$t(used)} {$t("个线程")}</p></div><button onClick={()=>modal.current.close()} aria-label={$t("关闭工位设置")}><X/></button></header>
    <div className="seatInfo">{$t("指定后跨工序、重试和补证保留。改派时先保存当前工序。暂停、取消或进入交付复核时释放。")}</div>
    {error&&<p role="alert">{$t(error)}</p>}
    {jobs.map(({slot,live,pin,holder})=>{
     const edit=changes[slot],expected=holder?.key||''
     const value=edit?.key??pin?.key??''
     const dirty=edit&&edit.key!==(pin?.key||'')
     const status=live?.draining?'交接中':live?.state==='blocked'?'待补证':live?.running?.length?'执行中':live?'等待执行':'空闲'
     const brief=live?.draining?live.name+' 保存后交接':live?.running?.map(k=>catalog.phases[k]?.label).join('、')||live?.name||'按队列补位'
     return <div key={slot} className="seatRow" data-slot={slot}>
      <b>{$t(String(slot).padStart(2,'0'))}</b>
      <div><select aria-label={$t(slot+' 号工位产品')} value={value} disabled={saving} onChange={e=>{const key=e.target.value;change(m=>({...m,[slot]:{key,expected}}))}}>
       <option value="">{$t("自动补位")}{$t(!pin&&live?' · '+live.name:'')}</option>
       {rows.filter(q=>['running','queued','blocked'].includes(q.state)&&(!q.seat||q.seat.slot===slot)&&(!q.reserved||q.reserved===slot)).map(q=><option key={q.key} value={q.key}>{$t(q.name)}</option>)}
      </select>
      <p title={$t(brief)}><i data-running={!!live?.running?.length}/>{$t(status)}　{$t(brief)}</p></div>
      {dirty?<button className="applySeat" disabled={saving} onClick={()=>apply(slot)}>{$t(value?'指定':'解除')}</button>:pin?<button className="seatPinned" title={$t("选择自动补位即可解除")} onClick={()=>change(m=>({...m,[slot]:{key:'',expected}}))}><Pin/>{$t("已指定")}</button>:<span>{$t("自动")}</span>}
     </div>
    })}
   </section>
  </dialog>
 </>
}
