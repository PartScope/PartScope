import FinishPicker from '../FinishPicker.jsx'
import React,{useEffect,useMemo,useState} from 'react'
import {Check,RotateCw,ChevronRight,ChevronDown,ArrowDownToLine,ArrowUpFromLine,Plus,Layers,AlertCircle,LockKeyhole,Fan,Trash2,Search,X} from 'lucide-react'
import {fanGroup,fanExhaust,fanAccessory} from '@partscope/fit/cooling'
import {evaluate} from '@partscope/fit/selection'
import {applyFanKit,pairedSpeed,selectedFans,withFans} from '@partscope/fit/fan-bank'
import {fanFaceName,stockFanAt,toggleStockFan} from './fan-face.js'
import './fan-picker.css'

const nmm=n=>Math.round(n*100)/100
function choices(result,config){
 const h=result.v.chassis
 const seats=h.mounts.fans.map(s=>result.fit.case?.rear?.fans?.find(r=>r.id===s.id)||s)
 const swap=result.v.cooler?.swapMount
 if(swap&&config.fanSlot==='cooler')seats.push({id:'cooler',size:swap.diameter,owner:'cooler',label:'CPU 散热器 · 下置风扇',pitch:swap.pitch})
 return seats.map(s=>{
   let lock,role
   const rig=result.fit.case
   if(!result.unplaced.has('cooler')&&rig.loop?.fanIds.includes(s.id)){lock=rig.loop.label+' 冷排';role='cooler'}
   else if(rig.gpuLoop?.fanIds?.includes(s.id)){lock='显卡冷排';role='gpu'}
   else if(rig.powerMount?.blocks?.includes(s.id)){lock=rig.powerMount.label+' 电源架';role='psu'}
   else if(rig.removeSideBracket&&h.groups?.sideBracket?.includes(s.owner)){lock='散热器需拆侧架';role='cooler'}
   return {...s,lock,role}
 })
}
function groupSeats(seats,selected){
 const groups=[]
 for(const s of seats){
   const key=fanGroup(s)
   let g=groups.find(g=>g.key===key)
   if(!g){g={key,seats:[],name:fanFaceName(s)};groups.push(g)}
   g.seats.push(s)
 }
 for(const g of groups){
   g.locked=g.seats.every(s=>s.lock)
   g.used=selected.filter(o=>g.seats.some(s=>s.id===o.slot))
 }
 return groups
}

export default function FanPicker({result,index,config,change,choose,fanFocus,Photo,edit}){
 const selected=selectedFans(config,result)
 const all=choices(result,config)
 const groups=groupSeats(all,selected)
 const [where,setWhere]=useState(fanFocus?.id||selected[0]?.slot)
 const [batch,select]=useState([])
 const [query,search]=useState('')
 const [hide,hideBad]=useState(false)
 const [more,expand]=useState(false)
 useEffect(()=>{if(fanFocus?.id){setWhere(fanFocus.id);select([])}},[fanFocus])
 const active=all.find(s=>s.id===where)||all.find(s=>!s.lock&&!s.installed?.length)||all[0]
 const group=groups.find(g=>g.seats.includes(active))
 const slots=group.seats.filter(s=>s.size===active.size)
 const sizes=[...new Set(group.seats.map(s=>s.size))]
 const find=s=>selected.find(o=>o.slot===s.id)
 const current=find(active)
 const cooler=active.id==='cooler'
 const row=index.lookup.get(current?.id)
 const picked=slots.filter(s=>s.id===active.id||batch.includes(s.id))
 const targetIds=picked.map(s=>s.id)
 const chosen=selected.filter(o=>targetIds.includes(o.slot))
 const locked=picked.find(s=>s.lock)
 const same=chosen.length>0&&chosen.every(c=>c.id===current?.id)
 const accessory=same&&fanAccessory(row?.info)
 const kits=result.v.chassis?.fanKits
 const kitOptions=useMemo(()=>kits?.map(kit=>{
   const plan=applyFanKit(config,result,kit)
   const missing=kit.items.find(o=>!index.lookup.get(o.id)?.product)
   const locked=kit.items.map(o=>all.find(s=>s.id===o.slot)).find(s=>s?.lock)
   const probe=!missing&&!locked&&!plan.active?evaluate(index,plan.value):null
   const blocked=probe?.fit.fanSet?.find(u=>u.blocked&&kit.items.some(o=>o.slot===u.choice.slot))
   return {...plan,kit,issue:missing?'缺少风扇模型 '+missing.id:locked?locked.label+' 已装'+locked.lock:blocked?.reason}
 }),[config,index,result,kits])
 const chosenQ=chosen[0]?.quarter||0
 const notice=result.fit.fanSet?.find(u=>u.notice&&!u.blocked&&targetIds.includes(u.choice.slot))?.notice
 const speed=pairedSpeed(result.v.chassis,current)
 const stock=stockFanAt(active,config.removedFans)
 const errors=(result.fit.fanSet||[]).filter(e=>e.blocked)
 const orphan=selected.filter(o=>!all.some(s=>s.id===o.slot))
 const otherSize=group.used.filter(o=>!slots.some(s=>s.id===o.slot))
 const move=s=>{setWhere(s.id);select([]);search('')}
 const region=g=>move(g.seats.find(s=>find(s))||g.seats.find(s=>s.installed?.length)||g.seats[0])
 const chooseMany=()=>select(batch.length?[]:slots.filter(s=>!s.lock&&s.id!==active.id).map(s=>s.id))
 const apply=list=>change(withFans(config,list))
 const without=ids=>selected.filter(o=>!ids.includes(o.slot))
 const patch=add=>apply(selected.map(o=>targetIds.includes(o.slot)?{...o,...add}:o))
 const selectAir=exhaust=>patch({reverse:(active.flow==='exhaust')!==exhaust})
 const commit=fn=>apply([...without(targetIds),...picked.map(fn)])
 const remove=()=>apply(without(targetIds))
 const byId=new Map(index.groups.fan.map(r=>[r.id,r]))
 const options=useMemo(()=>{
   if(locked||otherSize.length)return []
   return index.groups.fan.filter(r=>r.info.diameter===active.size && (!cooler||result.v.cooler.swapMount?.fans?.includes(r.id))).map((r,i)=>{
     const next=(s,strip=false)=>{
       const old=find(s)
       return {...(old?.id===r.id?old:{}),id:r.id,slot:s.id,quarter:old?.quarter,reverse:!!old?.reverse,bare:strip||!!(old?.bare&&old?.id===r.id)}
     }
     const probe=strip=>{
       const alt=withFans(config,[...without(targetIds),...picked.map(s=>next(s,strip))])
       return evaluate(index,alt).fit.fanSet?.find(f=>f.blocked&&targetIds.includes(f.choice.slot))?.reason
     }
     const included=same&&row?.id===r.id&&chosen.length===picked.length
     let bad=probe(false)
     const accessory=fanAccessory(r.info)
     const strip=!!(bad&&accessory&&!probe(true))
     const note=strip?'安装时取下'+accessory.label:!r.product?'仅尺寸参考':!r.info.pitch?'孔距待核实':null
     if(strip)bad=null
     return {r,bad,strip,included,note,rank:included?-1:bad?4:r.product?0:1,i,assign:s=>next(s,strip)}
   }).sort((a,b)=>a.rank-b.rank||a.i-b.i)
 },[config,index,result,active.id,targetIds.join('|')])
 const shown=options.filter(({r,bad})=>(!hide||!bad)&&query.toLowerCase().trim().split(/\s+/).every(t=>[r.name,r.id,r.brand,r.sub,r.product?.cn].join(' ').toLowerCase().includes(t)))
 const error=errors.find(e=>targetIds.includes(e.choice.slot))?.reason||(!config.fans&&current&&result.unplaced.has('fan')&&result.issues.find(a=>a.level==='bad'&&a.keys.includes('fan'))?.label)
 const selectable=slots.filter(s=>!s.lock)
 const listTitle=(seats)=>seats.map(s=>s.label).join('、')
 return <div className="fanPanel">
  <div className="fanDesk">
   <div className="fitPickerTitle">
    <b>机箱风扇</b>
    <button type="button" className="fanAll" aria-expanded={more} onClick={()=>expand(!more)} disabled={!selected.length}>已选 {selected.length} 把 <ChevronDown/></button>
    <small aria-live="polite">{errors.length>0?errors.length+' 把未装入':''}</small>
    {row?.product&&!row.product.trial&&<a className="fitRef" href={'#'+row.id}>图鉴<ChevronRight/></a>}
   </div>
   {!!kitOptions?.length&&<details className="fanKits">
      <summary><Fan size={15}/>随箱风扇 · 推荐布局<ChevronDown size={14}/></summary>
      {kitOptions.map(({kit,issue,value,changed,active})=><div key={kit.id}>
        <button onClick={()=>{change(value);move(all.find(s=>s.id===kit.items[0].slot)||all[0])}} aria-pressed={active}
         disabled={!!issue||active} data-kit={kit.id}>
         <span>{kit.label}</span><b>{active?'已应用':changed?'调整 '+changed+' 位':'装入 '+kit.items.length+' 把'}</b>
        </button>
        <small className={issue?'kitErr':''}>{issue||kit.note||'保留其他位置的风扇。'} <a href={kit.source} target="_blank" rel="noreferrer">依据 ↗</a></small>
      </div>)}
    </details>}
   {(more||orphan.length>0)&&<div className="fanReview" aria-label="已选风扇">
    {selected.map(o=>{const s=all.find(k=>k.id===o.slot);const fail=errors.find(e=>e.choice.slot===o.slot)
      return <div key={o.slot}><button onClick={()=>{if(s){move(s);expand(false)}}}><span>{s?.label||'未匹配挂位'}</span>
       <strong>{byId.get(o.id)?.name||o.id} {pairedSpeed(result.v.chassis,o)?.variant}</strong>{fail&&<em>{fail.reason}</em>}</button>
       <button title={'移除'+(s?.label||o.slot)} onClick={()=>apply(without([o.slot]))}><Trash2/></button></div>})}
    {selected.length>1&&<button className="fanClear" onClick={()=>{apply([]);expand(false);select([])}}>清空选配风扇</button>}
   </div>}
   <div className="fanFaces" role="group" aria-label="风扇安装面">
    {groups.map(g=><button key={g.key} data-face={g.key} aria-pressed={group===g} onClick={()=>region(g)} title={g.locked?g.seats[0].lock:g.name}>
     {g.name}{g.locked?<LockKeyhole/>:g.used.length?<span>{g.used.length}</span>:g.seats.some(s=>s.installed?.length&&!config.removedFans?.includes(s.id))?<i>原</i>:null}
    </button>)}
   </div>
   <div className="fanSize" role="group" aria-label="扇框尺寸">
    {sizes.map(size=><button key={size} data-size={size} aria-pressed={active.size===size} onClick={()=>move(group.seats.find(s=>s.size===size))}>
      {size}{size===active.size?' mm':''}</button>)}
    {selectable.length>1&&<button className="fanBatch" aria-pressed={picked.length===selectable.length} onClick={chooseMany}><Layers/>{batch.length?'单选':'全选 '+selectable.length+' 位'}</button>}
   </div>
   <div className="fanSeats" role="group" aria-label="风扇位置">
    {slots.map((s,i)=>{
      const o=find(s),r=byId.get(o?.id),fail=errors.some(e=>e.choice.slot===s.id)
      const exhaust=fanExhaust(s,{reverseFan:o?.reverse})
      const Direction=exhaust?ArrowUpFromLine:ArrowDownToLine
      const activeStock=!o&&!s.lock&&!otherSize.length&&stockFanAt(s,config.removedFans)?.removed===false
      const label=o?(r?.name||o.id):s.lock?'已占用':activeStock?'原装扇':'空位'
      return <button key={s.id} data-seat={s.id} aria-pressed={picked.includes(s)} className={fail?'hasError':''} title={s.label+' · '+(s.lock||label)}
       aria-label={s.label+' · '+label}
       onClick={e=>{
         if(e.shiftKey&&!s.lock&&active!==s)select(batch.includes(s.id)?batch.filter(k=>k!==s.id):[...batch,s.id])
         else move(s)
       }}>
       <span><b>{String.fromCharCode(65+i)}</b>{fail?<AlertCircle/>:s.lock?<LockKeyhole/>:o||activeStock?<Fan/>:<Plus/>}
       {(o||activeStock)&&!cooler&&<Direction/>}</span>
       <strong>{label}</strong>
      </button>})}
   </div>
   {locked?<div className="fanHint"><LockKeyhole/><span>{locked.lock}占用{group.name}孔位</span><button onClick={()=>choose(locked.role)}>调整<ChevronRight/></button></div>
    :otherSize.length?<div className="fanHint"><AlertCircle/><span>本组支架已装 {otherSize.length} 把其他尺寸风扇</span><button onClick={()=>apply(without(otherSize.map(o=>o.slot)))}>移除本组</button></div>
    :<div className="fanStatus">
     <span>{picked.length>1?'已选 '+picked.length+' 个位置，将一起更换':cooler?'另配 '+result.v.cooler.swapMount?.clip+' 扣具':active.label+(active.outside?' · 外侧固定':'')+(active.pitch?' · 孔距 '+active.pitch:'')}</span>
     {stock&&!current&&<button data-stock-fan={stock.id} aria-pressed={stock.removed}
      onClick={()=>edit({removedFans:toggleStockFan(active,config.removedFans)})}>{stock.removed?'装回':'拆下'}原装扇</button>}
    </div>}
   {!!chosen.length&&<div className="fanControls" role="group" aria-label="已选风扇选项">
     {!cooler&&[false,true].map(ex=><button key={String(ex)} aria-pressed={chosen.every(o=>fanExhaust(active,{reverseFan:o.reverse})===ex)} onClick={()=>selectAir(ex)}>{ex?<ArrowUpFromLine/>:<ArrowDownToLine/>}{ex?'排风':'进风'}</button>)}
     {!cooler&&<button title="沿扇轴转动 90°，风向保持不变" onClick={()=>patch({quarter:(chosenQ+1)%4})}><RotateCw/>线位 {chosen.every(o=>(o.quarter||0)===chosenQ)?chosenQ*90+'°':'多种'}</button>}
     {!cooler&&same&&!!row?.info?.removableKeys?.length&&<button aria-pressed={chosen.every(o=>o.detachKeys)} onClick={()=>patch({detachKeys:!chosen.every(o=>o.detachKeys)})}>{chosen.every(o=>o.detachKeys)?'装回锁键':'拆下锁键'}</button>}
     {same&&!chosen.some(o=>o.bare)&&row?.info?.modules?.options?.map(m=><button key={m.id} aria-pressed={chosen.every(o=>(o.insert||row.info.modules.default)===m.id)} onClick={()=>patch({insert:m.id})}>{m.label}</button>)}
     {accessory&&<button className="fanAccessory" aria-pressed={chosen.every(o=>!o.bare)} title={accessory.label+' · 保留厚 '+nmm(row.info.thickness)+' mm，取下厚 '+row.info.nominal+' mm'}
       onClick={()=>patch({bare:chosen.some(o=>!o.bare)})}><span>{chosen.every(o=>!o.bare)&&<Check/>}</span>{accessory.label}</button>}
     <button type="button" className="fanRemove" title={'移除'+listTitle(picked)} aria-label="移除选中位置的风扇" onClick={remove}><Trash2/>{chosen.length>1?'×'+chosen.length:''}</button>
   </div>}
   {same&&<FinishPicker place="fitFinish" title={chosen.length>1?'所选配色':'配色'} spec={row?.product?.rig?.finishes} value={current?.finish}
       mixed={chosen.some(o=>o.finish!==current?.finish)}
       change={id=>patch({finish:id===row.product.rig.finishes.default?undefined:id})}/>}
   {!error&&!locked&&notice&&<div className="fanHint" role="status"><AlertCircle/><span>{notice}</span></div>}
   {speed&&chosen.length===1&&<small className="fanPairInfo">配对扇 {speed.variant}{speed.rpmOffset?' · 转速偏移约 '+(speed.rpmOffset>0?'+':'')+speed.rpmOffset+' RPM':''}</small>}
   {error&&!locked&&<div className="fanHint fanErr"><AlertCircle/>{error}</div>}
  </div>
  {!locked&&!otherSize.length?<><div className="fitFind fanSearch">
    <label><Search/><input type="search" placeholder={'搜索 '+active.size+' mm 风扇'} aria-label="搜索机箱风扇" value={query} onChange={e=>search(e.target.value)}/>{query&&<button aria-label="清除搜索" onClick={()=>search('')}><X/></button>}</label>
    <button className="fitFilter" aria-pressed={hide} onClick={()=>hideBad(!hide)}><span>{hide&&<Check/>}</span>隐藏冲突</button>
   </div>
   <div className="fitChoices" key={active.id+query+hide} aria-label="机箱风扇选项">
    {shown.map(({r,bad,note,assign,included,strip})=><button key={r.id} data-option={r.id} className="fitChoice" aria-pressed={included} disabled={!!bad} title={bad||r.name}
     onClick={()=>{if(!included||strip)commit(assign)}}>
     <Photo row={r} Icon={Fan}/><span className="fitMeta">
     <small>{r.brand}{r.product?.assembly?.hash?' · 实体模型':r.product?.recipe?' · 参数模型':''}</small><strong>{r.name}</strong>
     <span>{r.info.diameter} × {nmm((strip||(included&&current?.bare))?r.info.nominal:r.info.thickness)} mm{r.info.pitch?' · 孔距 '+r.info.pitch:''}{r.info.rpm?' · '+r.info.rpm+' RPM':''}</span>
     {(bad||note)&&<span className={'fitSummary lvl-'+(bad?'bad':'check')}>{bad||note}</span>}</span>
     {included?<Check/>:!bad?<Plus/>:<AlertCircle/>}
    </button>)}
    {!shown.length&&<div className="nothingFit">{options.length?'当前筛选没有结果':'暂无该安装规格的风扇'}{(query||hide)&&<button onClick={()=>{search('');hideBad(false)}}>显示全部</button>}</div>}
   </div></>:<div className="fanAlternates">
    {groups.filter(g=>g!==group&&!g.locked).map(g=><button key={g.key} onClick={()=>region(g)}><Fan/>{g.name}<span>{g.used.length?g.used.length+' 把已选':'切换安装面'}</span><ChevronRight/></button>)}
   </div>}
 </div>
}
