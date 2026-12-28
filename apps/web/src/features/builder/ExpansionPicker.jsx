import {DriveSize} from '@partscope/fit/specs-storage'
import { $t } from '@partscope/i18n'
import React,{useEffect,useState} from 'react'
import {ArrowLeft,ArrowUpRight,Check,ChevronRight,CircuitBoard,HardDrive,Plus,Server,Trash2,TriangleAlert} from 'lucide-react'
import {reviseCard,cardConflict,cardInfo,cardSummary,slotWarning} from '@partscope/fit/expansion'
import {pinStorage,rackReason,reviseRack,rackLimit,tailSupportNote} from '@partscope/fit/storage'
import {stackAt} from '@partscope/fit/optical'
import {gpuAtSlot} from './gpu-choice.js'
import './expansion.css'

export default function ExpansionPicker({active,index,result,config,change,choose,Photo}){
 const board=active==='aic'
 const Icon=board?CircuitBoard:Server
 const label=board?'扩展卡':'光驱扩展'
 const {expansion,storage}=result.fit
 const parts=board?expansion.cards:storage.adapters.filter(a=>a.spec?.row||!a.spec)
 const catalog=board?index.groups.aic:storage.catalog.flatMap(r=>r.row?[r.row]:[])
 const seats=board?expansion.slots:storage.positions.filter(p=>p.group==='chassis'&&DriveSize.has(p.formats,DriveSize.D525))
 const [model,pick]=useState(''),[editing,edit]=useState(''),[message,announce]=useState('')
 const instance=parts.find(p=>p.key===editing)
 const selected=catalog.find(p=>p.id===(instance?.id||model))
 const spec=board?null:storage.catalog.find(r=>r.id===selected?.id)
 const [pendingBare,setPendingBare]=useState(false)
 const reset=()=>{edit('');pick('');setPendingBare(false)}
 const stock=board?selected?.info:null
 const exposed=cardInfo(stock,true)
 const removable=!!stock&&exposed!==stock
 const bare=removable&&(instance?!!instance.bare:pendingBare)
 const currentInfo=bare?exposed:stock
 // Only a card that was already added commits immediately. A new choice
 // remains a preview until the user selects a socket or adds a pending card.
 const chooseShell=next=>{
   if(!removable||bare===next)return
   if(instance){
     change(reviseCard(pinStorage(config,storage),instance.key,{id:instance.id,slot:instance.slot,bare:next}))
   }else setPendingBare(next)
   announce('shell')
 }
 const picked=slot=>({id:selected.id,slot,...(bare?{bare:true}:{})})
 const atLimit=board?parts.length>=16:storage.adapters.length>=rackLimit
 const changePart=(item,note)=>{
   const base=pinStorage(config,storage)
   const update=board?reviseCard(base,editing,item):reviseRack(base,editing,item)
   change(update);announce(note);reset()
 }
 const location=instance?.socket?.id||instance?.slot
 const mount=(s)=>{
    const name=board?s.id:s.label
    changePart(picked(s.id),{part:selected.name,slot:name})
 }
 const parent=board?'board':'chassis'
 const host=board?'主板':'机箱'
 const row=result.rows[parent]
 const frontOnly=board&&seats.some(s=>s.side==='rear')
 const front=frontOnly?seats.filter(s=>s.side!=='rear'):seats
 const available=front.filter(s=>{
   if(!board)return !s.taken&&!s.disabled
   if(frontOnly&&currentInfo)return !cardConflict(s,currentInfo,expansion,editing)
   return !s.disabled&&!expansion.occupied.some(o=>o.side===s.side&&o.position===s.position)
 })
 const status=message==='shell'?(removable?(bare?'已拆下外壳':'已装回外壳'):''):message
 useEffect(()=>{if(editing&&!instance)reset()},[editing,instance])
 return <section className="diskDesk xDevices" aria-label={$t(label+'管理')} onKeyDown={e=>{if(e.key==='Escape')reset()}}>
 <header className="diskHead">
    {(instance||selected)&&<button onClick={reset} aria-label={$t('返回'+label)}><ArrowLeft/></button>}
    <b>{$t(instance?'调整安装位':selected?'选择安装位':label)}</b>
    <small>{parts.length===1?$t('1 件'):<>{parts.length} {$t("件")}</>}</small>
 </header>
 <div className="diskBody" key={editing+'-'+model}>
   <div className="diskToast" role="status">{status?.part?<>{$t('已选')} · {$t(status.part)} · {$t(status.slot)}</>:$t(status)}</div>
   <button className="xHost" onClick={()=>choose(parent)}>
     <span className="bayRowMain"><b>{$t(row?.name||'选择'+host)}</b>
       <small>{frontOnly?<>{$t('正面扩展位')} · {available.length} / {front.length} {$t('可选')}</>:$t(seats.length?(board?'PCIe 插槽':'5.25″ 光驱位')+' · '+available.length+' / '+seats.length+' 空闲':row?(board?'未登记可用的插槽基准':'没有已登记的外露光驱位'):'等待'+host+'提供安装位')}</small>
     </span><ChevronRight/>
   </button>
   {!board&&!!seats.length&&<div className="xStack">{seats.map((s,i)=><div key={s.id} data-filled={!!s.taken} data-off={!!s.disabled}>
     <span>{i+1}</span><b title={$t(s.label)}>{$t(s.label)}</b><small title={$t(s.disabled||s.by)}>{$t(s.disabled||s.by||'空闲')}</small></div>)}</div>}
   {!board&&!!seats.length&&row?.info.storage?.note&&<p className="diskHint">{$t(row.info.storage.note)}</p>}
   {!board&&seats.some(s=>s.blocked)&&<button className="diskLink" onClick={()=>choose('fan')}>{$t("调整风扇位置")}<ChevronRight/></button>}
   {!board&&[...new Set(seats.map(s=>s.blockedBy).filter(Boolean))].map(k=>
     <button key={k} className="diskLink" onClick={()=>choose(k)}>{$t("调整")}{$t(k==='gpu'?'显卡':'CPU 散热器')}{$t("位置")}<ChevronRight/></button>)}
   {board&&!!seats.length&&<div className="xStack">{seats.map(s=>{
      const claim=expansion.occupied.find(e=>e.side===s.side&&e.position===s.position)
      const gpu=gpuAtSlot(expansion,s,claim)
      return <div key={s.id} data-side={s.side||'front'} data-filled={!!gpu||!!claim||!!s.disabled}><span>{$t(s.position)}</span><b>{s.side==='rear'&&$t('背面')+' · '}{s.id}</b>{gpu?<button className="gpuJump" data-gpu-instance={gpu.key} onClick={()=>choose({role:'gpu',key:gpu.key})}
        title={$t('调整显卡位置')+' · '+$t(gpu.row?.name||gpu.id)}><small>{$t(gpu.row?.name||gpu.id)}</small><ChevronRight/></button>:<small>{$t(s.disabled||claim?.name||('×'+s.mechanical+' · '+(s.lanes?'接线 ×'+s.lanes:'通道待核')))}</small>}</div>
   })}</div>}
   {!instance&&!selected?<>{!!parts.length&&<>
    <div className="bayTitle"><b>{$t("已选清单")}</b><span>{$t("点击调整")}</span></div>
    {parts.map(p=>{
      const item=p.row||p.spec?.row
      const children=storage.positions.filter(s=>board?s.card===p.key:s.rack===p.key)
      const activeBays=board&&p.bare?children.filter(s=>!s.disabled):children
      return <div className="xSelected" key={p.key}>
       <button className="bayRow" data-device={p.key} onClick={()=>{edit(p.key);announce('')}}>
         <Photo row={item} Icon={Icon}/><span className="bayRowMain"><b>{$t(item?.name||p.id)}</b>
         <small className={p.reason?'xCaution':''}>{$t(p.reason||p.socket?.id||p.parent||'待选位')}</small>
         {board&&p.bare&&<small className="xBareBadge">{$t('已拆壳')} · {Number(p.row.info.length.toFixed(2))} mm</small>}
         {p.frontGap!=null&&<small className="xCaution">{$t("邻架净距约")} {$t(p.frontGap)} {$t("mm，请实测公差")}</small>}</span>
         {p.reason?<TriangleAlert/>:<ChevronRight/>}
       </button>
       {!!children.length&&!activeBays.length&&!p.reason&&<span className="xCardBays"><HardDrive/>{$t('已拆下盘架，装回外壳后可用')}</span>}
       {activeBays.some(s=>s.tailNote)&&!p.reason&&<span className="xCardBays"><TriangleAlert/>{$t('盘尾需独立支撑')}</span>}
       {!!activeBays.length&&!p.reason&&<button className="diskLink" onClick={()=>choose({role:'second',[board?'card':'rack']:p.key})}>
       <HardDrive/>{$t("管理硬盘 ·")} {activeBays.filter(x=>x.taken).length} / {activeBays.length} {$t("已用")}<ChevronRight/></button>}
      </div>
    })}</>}
    <div className="bayTitle"><b>{$t(board?'添加扩展卡':'添加光驱扩展')}</b><span>{catalog.length===1?$t('1 款'):<>{catalog.length} {$t("款")}</>}</span></div>
    {catalog.map(p=><button key={p.id} className="bayRow xChoice" disabled={atLimit} onClick={()=>{setPendingBare(false);pick(p.id);announce('')}} data-choice={p.id}>
      <Photo row={p} Icon={Icon}/><span className="bayRowMain"><em>{$t(p.brand)}</em><b>{$t(p.name)}</b><small>{$t(p.sub)}</small></span><Plus/>
    </button>)}
    {!catalog.length&&<p className="diskHint">{$t("请先安装含有")}{$t(label)}{$t("数据的模型包。")}</p>}
    <p className="diskHint">{$t(board?'插槽长度、主板接线和机箱挡片分别检查。插得下的卡仍需核对上行接口和固件。':'双位盘笼需占用相邻开口。先安装盘笼，再到扩展安装位选择各托盘的硬盘和协议。')}</p>
   </>:<>
     <div className="diskLead">{$t(selected?.name||instance?.id)}</div>
     {selected&&<>
      <p className="diskHint">{$t(bare?cardSummary(currentInfo):selected.sub)}</p>
      {removable&&<div className="xShell" role="group" aria-label={$t('扩展卡外壳')}>
       <div className="xShellHead"><b>{$t('外壳')}</b>{expansion.maxLength>0&&Number.isFinite(expansion.maxLength)&&<small>{$t('安装位限长')} {Number(expansion.maxLength.toFixed(2))} mm</small>}</div>
       <div className="xShellModes">{[false,true].map(off=>{
         const length=(off?exposed:stock).length
         const over=length>expansion.maxLength
         return <button type="button" key={String(off)} data-card-shell={off?'off':'on'} aria-pressed={off===bare} onClick={()=>chooseShell(off)}>
           <span>{$t(off?'拆壳':'带壳')}{off===bare&&<Check size={14}/>}</span>
           <small className={over?'xCaution':''}>{Number(length.toFixed(2))} mm</small>
         </button>
       })}</div>
      </div>}
      <a className="diskLink" href={'#'+selected.id+(bare?'/shell/off':'')}>{$t("查看图鉴")}<ArrowUpRight/></a>
      <p className="diskHint">{$t(board?currentInfo.hostNote:spec?.note)}</p>
      {bare&&currentInfo.drives?.some(d=>d.needsTailSupport&&d.shellOffTailSupport===undefined)&&<p className="diskHint">{$t(tailSupportNote)}</p>}
      {!board&&spec?.width&&spec.height&&<p className="diskHint">{$t("宽")} {$t(spec.width)} {$t("× 高")} {$t(spec.height)} {$t("× 深")} {$t(spec.depth)} mm</p>}
      <div className="bayGroup">{seats.map(s=>{
        const current=location===s.id&&!instance?.reason
        const reason=board?cardConflict(s,currentInfo,expansion,editing):rackReason(s,spec,storage.positions,editing)
        const warning=board&&!reason&&slotWarning(s,currentInfo,expansion)
        const specLine=board?'机械 ×'+s.mechanical+(s.open?' 开放式':'')+' · '+(s.lanes?(s.gen?'PCIe '+s.gen+'.0 ':'')+'×'+s.lanes:'通道待核'):'从正面装入'
        const stack=board?null:stackAt(storage.positions,s,spec?.span||1)
        const text=board?(s.side==='rear'?'背面 · ':'')+s.id+' · 第 '+s.position+' 挡':stack?.map(x=>x.label).join(' + ')||s.label
        return <button key={s.id} className="bayRow" data-target={s.id} disabled={current||!!reason} onClick={()=>mount(s)}>
           <span className="bayRowMain"><b>{$t(text)}</b><small>{$t(current?'当前安装位 · ':'')}{$t(specLine)}</small>
             {(reason||warning||s.laneNote)&&<small className="slotNote">{$t(reason||warning||s.laneNote)}</small>}
             {!board&&!reason&&s.note&&<small>{$t(s.note)}</small>}</span>
           {current?<Check/>:reason?<TriangleAlert/>:<Plus/>}
        </button>
      })}</div>
      {!seats.length&&<button className="diskWide" onClick={()=>choose(parent)}>{$t("选择其他")}{$t(host)}<ChevronRight/></button>}
      {!instance&&<button className="diskLink" onClick={()=>changePart(picked(board?'pending':undefined),'已保留型号，稍后可指定安装位')}>{$t("先加入清单，稍后选位")}</button>}
     </>}
     {instance&&<button className="diskWide diskRemove" onClick={()=>changePart(null,'已移除，所装的硬盘保留在清单中')}><Trash2/>{$t("移除此件，保留硬盘")}</button>}
   </>}
 </div>
 </section>
}
