import { $t } from '@partscope/i18n'
import React,{useState} from 'react'
import {ChevronLeft, Check, Fan, RotateCcw, RotateCw, ArrowLeftRight, Layers, MinusCircle} from 'lucide-react'
import {evaluate} from '@partscope/fit/selection'
import {fanAccessory} from '@partscope/fit/cooling'
import {replacement,changeRotor} from '@partscope/fit/cooling-fans'
import {selectedFans,withFans} from '@partscope/fit/fan-bank'
import FinishPicker from '../FinishPicker.jsx'
import './cooling-fans.css'

const mm=n=>Number(n.toFixed(3))+' mm'
const find=(units,key)=>units.find(u=>u.site?.id===key)
const tag=u=>!u?'原装':u.reason?'未换装':u.off?'空位':u.row?.name
function propose(site,row){
 const bare=!!fanAccessory(row.info)
 const stock=replacement(site,row,{id:row.id})
 if(!stock.reason)return stock
 if(!bare)return stock
 const simple=replacement(site,row,{id:row.id,bare:true})
 return simple.reason?stock:{...simple,bare:true}
}

export default function CoolingFans({sites,index,owner,result,config,change,back,Photo}){
 const [focus,select]=useState(sites[0].id)
 const content=React.useRef(null)
 const reveal=()=>content.current?.scrollTo({top:0,behavior:'instant'})
 const sitesOf=result.fit.rotors?.filter(u=>u.owner===owner)||[]
 const active=sites.find(s=>s.id===focus)||sites[0],unit=find(sitesOf,active.id)
 const choice=unit?.choice,row=unit?.row
 const legacy=owner==='cooler'&&config.fanSlot==='cooler'
 const source=legacy?withFans(config,selectedFans(config,result).filter(f=>f.slot!=='cooler')):config
 const edit=(update,seats=[active.id])=>{change(changeRotor(source,owner,seats,update));reveal()}
 const all=sites.map(s=>s.id)
 const compatible=index.groups.fan.filter(row=>row.product&&[active,...active.mounts||[]].some(s=>s.size===row.info.diameter))
   .map(row=>({row,fit:propose(active,row)})).sort((a,b)=>!!a.fit.reason-!!b.fit.reason)
 const any=compatible.filter(o=>!o.fit.reason).length
 const accessory=row&&fanAccessory(row.info)
 const other=accessory&&replacement(active,row,{...choice,bare:!choice.bare})
 const batch=React.useMemo(()=>sites.length>1&&choice?evaluate(index,changeRotor(source,owner,all,choice)).fit.rotors?.filter(u=>u.owner===owner):null,[config,index,choice,owner,sites])
 const batchIssue=batch?.find(u=>u.reason)?.reason
 const canBatch=batch?.length===sites.length&&!batchIssue
 const note=unit?.reason||unit?.note
 const same=choice&&sites.every(s=>{
   const c=find(sitesOf,s.id)?.choice
   return c&&['id','bare','finish','reverse','quarter','detachKeys'].every(key=>choice[key]===c[key])
 })
 const rotor=choice&&!unit.off&&row
 const head=result.v[owner],loop=head.radiator
 const target=owner==='gpu'?'显卡冷排':loop?'CPU 冷排':'CPU 散热器'
 const clips=active.mounts?.filter(m=>m.clip)
 const sameSize=clips?.some(m=>m.size===active.size)
 const instructions=active.note||(active.radiator?'更换风扇保留冷排与水管，按新厚度重新检查机箱净空。':
   clips?.length?'原装 '+active.size+' mm 风扇使用随附扣夹。'+clips.map(m=>m.size===active.size&&m.note?m.note:'改装 '+m.size+' mm 风扇需另配 '+m.clip+' 固定夹。').join(''):
   '请核对风扇的固定方式、安装厚度和出线方向。')
 return <section className="rotorPane" aria-label={$t(target+'换扇')}>
  <div className="rotorHeader">
    <button onClick={back} aria-label={$t("返回散热选项")}><ChevronLeft/></button>
    <div><b>{$t(target)}{$t("换扇")}</b><small>{$t(result.rows[owner].name)}</small></div>
    {(legacy||sitesOf.length>0)&&<button onClick={()=>edit(null,all)}><RotateCcw/>{$t("全部还原")}</button>}
  </div>
  <div className="rotorSeats" role="group" aria-label={$t("风扇安装位")}>
   {sites.map(s=>{
    const u=find(sitesOf,s.id)
    const name=legacy?'旧方案 · 已换扇':tag(u)
    return <button key={s.id} onClick={()=>{select(s.id);reveal()}} aria-pressed={active===s} data-rotor={s.id} title={$t(s.label+' · '+name)}>
     <span>{$t(s.label)}</span><small>{$t(name)}</small>
    </button>
   })}
  </div>
  <div className="rotorContent" ref={content}>
    <div className="rotorSummary">
      <div><b>{$t(active.label)}</b>{loop&&<span>{$t("总厚")} {$t(mm(loop.stackDepth))}</span>}</div>
      <small>{$t([active,...active.mounts||[]].map(s=>(sameSize?s.size+' × '+mm(s.stockThickness):mm(s.size))+' · 孔距 '+mm(s.pitch)).join(' ／ '))}</small>
      <div className="fitOptions">
        <button aria-pressed={!choice&&!legacy} onClick={()=>edit(null)}>{$t("原装扇")}</button>
        <button aria-pressed={!!unit?.off} onClick={()=>edit({id:'off'})}><MinusCircle/>{$t("拆下")}</button>
        {sites.length>1&&<button disabled={!canBatch||same} title={$t(batchIssue)} onClick={()=>edit(choice,all)}><Layers/>{$t("应用到全部")}</button>}
      </div>
      {rotor&&<>
       <strong>{$t(row.name)}</strong>
       <FinishPicker spec={row.product?.rig?.finishes} value={choice.finish} change={finish=>edit({...choice,finish})} title={$t("扇框配色")}/>
       <div className="fitOptions">
        <button aria-pressed={!!choice.reverse} onClick={()=>edit({...choice,reverse:!choice.reverse})}><ArrowLeftRight/>{$t(choice.reverse?'反向送风':'原风向')}</button>
        <button onClick={()=>edit({...choice,quarter:((choice.quarter||0)+1)%4})}><RotateCw/>{$t("线位")} {(choice.quarter||0)*90}°</button>
        {!!row.info.removableKeys?.length&&<button aria-pressed={!!choice.detachKeys} onClick={()=>edit({...choice,detachKeys:!choice.detachKeys})}>{$t(choice.detachKeys?'装回锁键':'拆下锁键')}</button>}
        {accessory&&<button disabled={!!other.reason&&!unit.reason} title={$t(other.reason)} aria-pressed={!choice.bare}
         onClick={()=>edit({...choice,bare:!choice.bare})}>{$t(choice.bare?'已拆':'保留')}{$t(accessory.label)}</button>}
       </div>
       {batchIssue&&!same&&!unit.reason&&<small>{$t("全部换装受限 ·")} {$t(batchIssue)}</small>}
       {other?.reason&&!unit.reason&&<small>{$t(other.reason)}</small>}
      </>}
      {unit?.off?<p>{$t("风扇及随扇紧固件已取下。请在使用前确认散热能力。")}</p>:
       note?<p role="status" className={unit.reason?'rotorError':''}>{$t(unit.reason?note+'。仍显示原装扇。':note)}</p>
       :<p>{$t(legacy?'选择新风扇会替换旧方案的下置风扇。':instructions)}</p>}
    </div>
    <div className="rotorCount">{$t("同尺寸风扇")} <span>{$t(any)} {$t("款可试装")}</span></div>
    {compatible.map(({row:r,fit})=>{
     const selected=choice?.id===r.id
     const f=selected&&!unit.reason?unit:fit
     return <button key={r.id} className="fitChoice" data-rotor-fan={r.id} aria-pressed={selected}
       disabled={!!fit.reason} onClick={()=>{if(!selected||unit.reason)edit({id:r.id,bare:fit.bare})}}>
       <Photo row={r} Icon={Fan}/>
       <span className="fitMeta"><small>{$t(r.brand)}{$t(r.product.assembly?.hash?' · 实体模型':r.product.recipe?' · 参数模型':'')}</small><strong>{$t(r.name)}</strong>
       <span>{$t(r.info.diameter)} × {$t(mm(f.depth||r.info.thickness))}{$t(f.mount?.clip?' · '+f.mount.clip:'')}
       {$t((selected?choice.bare:fit.bare)?' · 拆'+fanAccessory(r.info)?.label:'')}</span>
       {fit.reason&&<span>{$t(fit.reason)}</span>}</span>{selected&&<Check/>}
     </button>
    })}
    {!compatible.length&&<div className="nothingFit">{$t("未安装此尺寸的风扇模型包")}</div>}
  </div>
 </section>
}
