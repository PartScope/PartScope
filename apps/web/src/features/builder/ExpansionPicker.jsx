import React,{useEffect,useState} from 'react'
import {ArrowLeft,ArrowUpRight,Check,ChevronRight,CircuitBoard,HardDrive,Plus,Server,Trash2,TriangleAlert} from 'lucide-react'
import {reviseCard,cardConflict,slotWarning} from '@partscope/fit/expansion'
import {pinStorage,rackReason,reviseRack,rackLimit} from '@partscope/fit/storage'
import {stackAt} from '@partscope/fit/optical'
import './expansion.css'

export default function ExpansionPicker({active,index,result,config,change,choose,Photo}){
 const board=active==='aic'
 const Icon=board?CircuitBoard:Server
 const label=board?'扩展卡':'光驱扩展'
 const {expansion,storage}=result.fit
 const parts=board?expansion.cards:storage.adapters.filter(a=>a.spec?.row||!a.spec)
 const catalog=board?index.groups.aic:storage.catalog.flatMap(r=>r.row?[r.row]:[])
 const seats=board?expansion.slots:storage.positions.filter(p=>p.group==='chassis'&&p.formats.includes('5.25'))
 const [model,pick]=useState(''),[editing,edit]=useState(''),[message,announce]=useState('')
 const instance=parts.find(p=>p.key===editing)
 const selected=catalog.find(p=>p.id===(instance?.id||model))
 const spec=board?null:storage.catalog.find(r=>r.id===selected?.id)
 const reset=()=>{edit('');pick('')}
 const atLimit=board?parts.length>=16:storage.adapters.length>=rackLimit
 const changePart=(item,note)=>{
   const base=pinStorage(config,storage)
   const update=board?reviseCard(base,editing,item):reviseRack(base,editing,item)
   change(update);announce(note);reset()
 }
 const location=instance?.socket?.id||instance?.slot
 const mount=(s)=>{
    const name=board?s.id:s.label
    changePart({id:selected.id,slot:s.id},selected.name+' · '+name+' 已选')
 }
 const parent=board?'board':'chassis'
 const host=board?'主板':'机箱'
 const row=result.rows[parent]
 const available=seats.filter(s=>board?!expansion.occupied.some(o=>o.position===s.position)&&!s.disabled:!s.taken&&!s.disabled)
 useEffect(()=>{if(editing&&!instance)reset()},[editing,instance])
 return <section className="diskDesk xDevices" aria-label={label+'管理'} onKeyDown={e=>{if(e.key==='Escape')reset()}}>
 <header className="diskHead">
    {(instance||selected)&&<button onClick={reset} aria-label={'返回'+label}><ArrowLeft/></button>}
    <b>{instance?'调整安装位':selected?'选择安装位':label}</b>
    <small>{parts.length} 件</small>
 </header>
 <div className="diskBody" key={editing+'-'+model}>
   <div className="diskToast" role="status">{message}</div>
   <button className="xHost" onClick={()=>choose(parent)}>
     <span className="bayRowMain"><b>{row?.name||'选择'+host}</b>
       <small>{seats.length?(board?'PCIe 插槽':'5.25″ 光驱位')+' · '+available.length+' / '+seats.length+' 空闲':row?(board?'未登记可用的插槽基准':'没有已登记的外露光驱位'):'等待'+host+'提供安装位'}</small>
     </span><ChevronRight/>
   </button>
   {!board&&!!seats.length&&<div className="xStack">{seats.map((s,i)=><div key={s.id} data-filled={!!s.taken} data-off={!!s.disabled}>
     <span>{i+1}</span><b title={s.label}>{s.label}</b><small title={s.disabled||s.by}>{s.disabled||s.by||'空闲'}</small></div>)}</div>}
   {!board&&!!seats.length&&row?.info.storage?.note&&<p className="diskHint">{row.info.storage.note}</p>}
   {!board&&seats.some(s=>s.blocked)&&<button className="diskLink" onClick={()=>choose('fan')}>调整风扇位置<ChevronRight/></button>}
   {!board&&[...new Set(seats.map(s=>s.blockedBy).filter(Boolean))].map(k=>
     <button key={k} className="diskLink" onClick={()=>choose(k)}>调整{k==='gpu'?'显卡':'CPU 散热器'}位置<ChevronRight/></button>)}
   {board&&!!seats.length&&<div className="xStack">{seats.map(s=>{
      const claim=expansion.occupied.find(e=>e.position===s.position)
      return <div key={s.id} data-filled={!!claim||!!s.disabled}><span>{s.position}</span><b>{s.id}</b><small>{s.disabled||claim?.name||('×'+s.mechanical+' · '+(s.lanes?'接线 ×'+s.lanes:'通道待核'))}</small></div>
   })}</div>}
   {!instance&&!selected?<>{!!parts.length&&<>
    <div className="bayTitle"><b>已选清单</b><span>点击调整</span></div>
    {parts.map(p=>{
      const item=p.row||p.spec?.row
      const children=storage.positions.filter(s=>board?s.card===p.key:s.rack===p.key)
      return <div className="xSelected" key={p.key}>
       <button className="bayRow" data-device={p.key} onClick={()=>{edit(p.key);announce('')}}>
         <Photo row={item} Icon={Icon}/><span className="bayRowMain"><b>{item?.name||p.id}</b>
         <small className={p.reason?'xCaution':''}>{p.reason||p.socket?.id||p.parent||'待选位'}</small>
         {p.frontGap!=null&&<small className="xCaution">邻架净距约 {p.frontGap} mm，请实测公差</small>}</span>
         {p.reason?<TriangleAlert/>:<ChevronRight/>}
       </button>
       {!!children.length&&!p.reason&&<button className="diskLink" onClick={()=>choose({role:'second',[board?'card':'rack']:p.key})}>
       <HardDrive/>管理硬盘 · {children.filter(x=>x.taken).length} / {children.length} 已用<ChevronRight/></button>}
      </div>
    })}</>}
    <div className="bayTitle"><b>添加{label}</b><span>{catalog.length} 款</span></div>
    {catalog.map(p=><button key={p.id} className="bayRow xChoice" disabled={atLimit} onClick={()=>{pick(p.id);announce('')}} data-choice={p.id}>
      <Photo row={p} Icon={Icon}/><span className="bayRowMain"><em>{p.brand}</em><b>{p.name}</b><small>{p.sub}</small></span><Plus/>
    </button>)}
    {!catalog.length&&<p className="diskHint">请先安装含有{label}数据的模型包。</p>}
    <p className="diskHint">{board?'插槽长度、主板接线和机箱挡片分别检查。插得下的卡仍需核对上行接口和固件。':'双位盘笼需占用相邻开口。先安装盘笼，再到扩展安装位选择各托盘的硬盘和协议。'}</p>
   </>:<>
     <div className="diskLead">{selected?.name||instance?.id}</div>
     {selected&&<>
      <p className="diskHint">{selected.sub}</p>
      <a className="diskLink" href={'#'+selected.id}>查看图鉴<ArrowUpRight/></a>
      <p className="diskHint">{board?selected.info.hostNote:spec?.note}</p>
      {!board&&spec?.width&&spec.height&&<p className="diskHint">宽 {spec.width} × 高 {spec.height} × 深 {spec.depth} mm</p>}
      <div className="bayGroup">{seats.map(s=>{
        const current=location===s.id&&!instance?.reason
        const reason=board?cardConflict(s,selected.info,expansion,editing):rackReason(s,spec,storage.positions,editing)
        const warning=board&&!reason&&slotWarning(s,selected.info,expansion)
        const specLine=board?'机械 ×'+s.mechanical+(s.open?' 开放式':'')+' · '+(s.lanes?(s.gen?'PCIe '+s.gen+'.0 ':'')+'×'+s.lanes:'通道待核'):'从正面装入'
        const stack=board?null:stackAt(storage.positions,s,spec?.span||1)
        const text=board?s.id+' · 第 '+s.position+' 挡':stack?.map(x=>x.label).join(' + ')||s.label
        return <button key={s.id} className="bayRow" data-target={s.id} disabled={current||!!reason} onClick={()=>mount(s)}>
           <span className="bayRowMain"><b>{text}</b><small>{current?'当前安装位 · ':''}{specLine}</small>
             {(reason||warning||s.laneNote)&&<small className="slotNote">{reason||warning||s.laneNote}</small>}
             {!board&&!reason&&s.note&&<small>{s.note}</small>}</span>
           {current?<Check/>:reason?<TriangleAlert/>:<Plus/>}
        </button>
      })}</div>
      {!seats.length&&<button className="diskWide" onClick={()=>choose(parent)}>选择其他{host}<ChevronRight/></button>}
      {!instance&&<button className="diskLink" onClick={()=>changePart({id:selected.id,slot:board?'pending':undefined},'已保留型号，稍后可指定安装位')}>先加入清单，稍后选位</button>}
     </>}
     {instance&&<button className="diskWide diskRemove" onClick={()=>changePart(null,'已移除，所装的硬盘保留在清单中')}><Trash2/>移除此件，保留硬盘</button>}
   </>}
 </div>
 </section>
}
