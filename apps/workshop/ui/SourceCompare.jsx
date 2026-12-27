import { $t } from '@partscope/i18n'
import React,{useEffect,useMemo,useState} from 'react'
import {ChevronLeft,ChevronRight,Columns2,FileImage,Info,LockKeyhole,RefreshCw,ScanSearch,X} from 'lucide-react'
import {Button,IconBtn,Empty,Ext,Inspector,KeyVal,Note,Pill,Section,Spinner,useDesk} from './common'
import {docImage,get,when} from './api'
import {Plane,useBitmap} from './Canvas'
import {useVisible} from './visibility'
import {compareIndex,externalURL,isCompareTarget,resolveCompare} from './SourceCompareData'
import css from './SourceCompare.css?inline'

export function useCompareSources(id,rev,target){
 const visible=useVisible(),[packet,set]=useState(),[n,retry]=useState(0)
 useEffect(()=>{
  if(!visible||!id)return
  let timer,loading=false
  const ctl=new AbortController()
  async function read(){
   if(loading||document.hidden||ctl.signal.aborted)return
   loading=true
   clearTimeout(timer)
   try{
    const payload=await get('crew/compare?project='+encodeURIComponent(id),ctl.signal)
    if(payload?.id!==id||!Array.isArray(payload.items))throw Error('补充参考不属于该项目')
    if(!ctl.signal.aborted)set({id,payload})
   }catch(e){
    if(!ctl.signal.aborted)set({id,error:e.message})
   }finally{
    loading=false
    if(!ctl.signal.aborted)timer=setTimeout(read,30000)
   }
  }
  read()
  document.addEventListener('visibilitychange',read)
  return ()=>{ctl.abort();clearTimeout(timer);document.removeEventListener('visibilitychange',read)}
 },[id,rev,n,visible])
 const payload=packet?.id===id?packet:null
 const index=useMemo(()=>compareIndex(id,payload?.payload),[id,payload])
 const current=resolveCompare(index,target),count=index.items.length
 const enabled=!!isCompareTarget(target)&&(!!count||!payload||!!payload.error)
 return {current,items:index.items,count,enabled,error:payload?.error,pending:!payload,
  refresh:()=>{set(null);retry(v=>v+1)}}
}
export const CompareStyle=()=> <style>{css}</style>

function Panel({url,name,side,reference,station}){
 const {img,pending,error}=useBitmap(url)
 return <section className="cmpPanel" data-side={side} data-reference={!!reference} aria-label={$t(side+' '+name)}>
  {img?<Plane label={name+'，拖动平移，滚轮缩放'} resetKey={url} rect={{w:img.naturalWidth,h:img.naturalHeight}}
   pad={24} draw={c=>{c.imageSmoothingQuality='high';c.drawImage(img,0,0)}}/>:
   pending?<Spinner>{$t("正在读取图片")}</Spinner>:<Empty icon={FileImage} title={$t("此图暂不可用")} desc={error}/>}
  <div className="cmpStamp"><b>{$t(side)}</b>{$t(station?'工位原片':reference?'非同版参考':'本工单已归档')}</div>
 </section>
}

function Evidence({item,name}){
 return <>
  <Section title={$t(item.caption||name)}>
   <h3>{$t(item.title)}</h3>
   {(item.page||item.url)&&<p className="dim">{$t(new URL(item.page||item.url).hostname)}{$t(item.at&&Number.isFinite(Date.parse(item.at))?' · 记录于 '+when(item.at):'')}</p>}
   {(item.page||item.url)&&<Ext url={item.page||item.url}>{$t(item.page?'阅读原评测':'打开原始来源')}</Ext>}
   {!!item.page&&!!item.url&&item.url!==item.page&&<Ext url={item.url}>{$t("原图链接")}</Ext>}
  </Section>
  <Section title={$t("适用范围")}><p>{$t(item.limit||'仅作外形对照，不能据此确定本型号的尺寸、用料或电气连接。')}</p></Section>
  <Section title={$t("观察记录")}><p>{$t(item.finding||'尚无观察记录。')}</p></Section>
  <Section>
   {item.size&&<KeyVal k="原图尺寸" mono>{$t(item.size.join(' × '))} px</KeyVal>}
   <details className="details"><summary>{$t("图片指纹")}</summary><code>{item.hash}</code></details>
  </Section>
 </>
}
export function CompareInspector({compare}){
 return <Inspector className="cmpMeta" title={$t("补充参考")} tag={<Pill type="sand"><LockKeyhole size={12}/>{$t("只读")}</Pill>}>
  <Note type="warn">{$t(compare.current?.station?'重建时采集的原片。样本型号和用途见观察记录，原工单的装配与审批保持不变。':'这些资料来自其他版本，仅供比较。不会计入本工单的归档、规格和审批。')}</Note>
  {compare.current&&<Evidence item={compare.current} name="当前参考图"/>}
 </Inspector>
}
export function CompareButtons(){
 const {setDrawer}=useDesk()
 return <Button icon={Info} className="cmpDrawer" onClick={()=>setDrawer('right')}>{$t("查看适用范围")}</Button>
}
export function CompareSources({compare}){
 const {doc,go}=useDesk()
 const {current:a,items,count}=compare
 const [paired,split]=useState(false),[second,select]=useState(''),[mobile,show]=useState('A')
 const archived=useMemo(()=>doc.sources.filter(s=>s.format==='image'&&!s.quarantine),[doc.sources])
 const others=items.filter(s=>s.hash!==a?.hash)
 const alt=archived.find(s=>'s-'+s.id===second),ref=others.find(i=>i.hash===second)
 const companion=a?.page&&others.find(i=>i.page===a.page)
 const saved=alt||(!ref&&!companion&&archived[0]),extra=!saved&&(ref||companion||others[0])
 const b=saved||extra,dual=!!(paired&&b)
 const navigate=hash=>{show('A');go('sources',hash?'compare~'+hash:'compare')}
 if(compare.pending)return <Spinner>{$t("读取补充参考")}</Spinner>
 if(compare.error)return <Empty title={$t("暂时无法读取补充参考")} desc={compare.error}>
  <Button icon={RefreshCw} onClick={compare.refresh}>{$t("重新读取")}</Button></Empty>
 if(!a)return <Empty title={$t("这条参考已更新")} desc="未找到链接对应的图片。">
  <Button onClick={()=>navigate('')}>{$t("查看现有参考")}</Button></Empty>
 const link=a.page||a.url
 return <section className="cmpDesk" aria-label={$t("补充参考比较")}>
  <div className="cmpTools">
   <div className="cmpStep">
    <IconBtn label="上一张补充参考" icon={ChevronLeft} disabled={a.rank===0} onClick={()=>navigate(items[a.rank-1].hash)}/>
    <span aria-live="polite">{$t(a.rank+1)} / {$t(count)}</span>
    <IconBtn label="下一张补充参考" icon={ChevronRight} disabled={a.rank+1===count} onClick={()=>navigate(items[a.rank+1].hash)}/>
   </div>
   <select aria-label={$t("选择补充参考")} value={a.hash} title={$t(a.title)} onChange={e=>navigate(e.target.value)}>
    {items.map(s=><option key={s.hash} value={s.hash}>{$t(s.caption)}</option>)}
   </select>
   {!!b&&<Button className="cmpMode" icon={dual?X:Columns2} aria-pressed={dual} onClick={()=>{show('B');split(!dual)}}>
    {$t(dual?'结束对照':'并排对照')}</Button>}
  </div>
  <div className="cmpFinding">
   <ScanSearch size={16}/>
   <div><span>{$t(a.station?'工位原片':'仅供比对')}</span>{$t(a.limit||'不同版本的资料不能用作本型号的事实依据。')}</div>
   {link&&<Ext url={link}>{$t(a.page?'原评测':'原始来源')}</Ext>}
  </div>
  {dual&&<div className="cmpPartner">
   <label htmlFor="cmpSecond">{$t("对照图 B")}</label>
   <select id="cmpSecond" aria-label={$t("选择对照图 B")} value={saved?'s-'+b.id:b.hash} title={$t(b.title||b.label)} onChange={e=>{show('B');select(e.target.value)}}>
    {archived.length>0&&<optgroup label="本工单已归档图片">
     {archived.map(s=><option value={'s-'+s.id} key={s.id}>{$t(s.label)}</option>)}
    </optgroup>}
    {others.length>0&&<optgroup label={others.some(t=>t.station)?'补充参考':'其他版本参考'}>
     {others.map(s=><option value={s.hash} key={s.hash}>{$t(s.caption)}</option>)}
    </optgroup>}
   </select>
   {extra?<button className="link" onClick={()=>{select(a.hash);navigate(extra.hash)}}>{$t("交换参考")}</button>:
    <button className="link" onClick={()=>go('sources',saved.id)}>{$t("查看归档")}</button>}
  </div>}
  {dual&&<div className="cmpMobile" role="group" aria-label={$t("对照视图")}>
   {[['A','参考图 A'],['B','对照图 B'],['both','双图']].map(([id,label])=>
    <button type="button" key={id} aria-pressed={id===mobile} onClick={()=>show(id)}>{$t(label)}</button>)}
  </div>}
  <div className={'cmpGallery'+(dual?' split':'')} data-pane={mobile}>
   <Panel side="A" url={a.image} name={a.caption} reference station={a.station}/>
   {dual&&<Panel side="B" url={saved?docImage(doc.id,saved):extra.image} name={b.caption||b.label} reference={!saved} station={extra?.station}/>}
  </div>
  <div className="cmpBelow" data-pane={dual?mobile:'A'}>
   {a.finding&&<p className="cmpA"><b>A</b>{$t(a.finding)}</p>}
   {dual&&extra&&<p className="cmpB"><b>B</b>{$t([extra.finding,extra.limit].filter(Boolean).join('　'))}
    {extra.page&&<Ext url={extra.page}>{$t("原评测")}</Ext>}</p>}
   {dual&&saved&&externalURL(saved.url)&&<Ext url={externalURL(saved.url)}>{$t("图 B 的归档来源")}</Ext>}
  </div>
 </section>
}
