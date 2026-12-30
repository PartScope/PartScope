import {changeRotor} from '@partscope/fit/cooling-fans'
import {PsuForm} from '@partscope/fit/specs-power'
import {CardLayout,DriveForm} from '@partscope/fit/specs-storage'
import { $t } from '@partscope/i18n'
import {useLocale} from '@partscope/i18n/react'
import FinishPicker from '../FinishPicker.jsx'
import ExpansionPicker from './ExpansionPicker.jsx'
import {GpuControls,GpuSockets} from './GpuPicker.jsx'
import {gpuEditor,changeGpuModel,extraGpuIssue} from './gpu-choice.js'
import StoragePicker from './StoragePicker.jsx'
import {storageText} from './storage-text.js'
import MemoryPicker from './MemoryPicker.jsx'
import {availableDriveSlot,mismatch} from '@partscope/fit/storage'
import CoolingFans from './CoolingFans.jsx'
import {fanSites} from '@partscope/fit/cooling-fans'
import FanPicker from './FanPicker.jsx'
import {browseButtons} from '../../shared/navigation.js'
import {routesFor} from './Routing.jsx'
import {RouteProgress} from './route-progress.js'
import CablePanel from './CablePanel.jsx'
import LightPanel from './LightPanel.jsx'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {Fan,AlertCircle,Check,ChevronRight,CircleCheck,ExternalLink,Info,Search,Trash2,TriangleAlert,X} from 'lucide-react'
import {asset} from '../../platform/preview.js'
import {exampleFor,roles,title} from '@partscope/fit/inventory'
import {moduleOptions,radiatorChoices} from '@partscope/fit/cooling'
import {rearOptions,powerPositions,matchesPowerPosition} from '@partscope/fit/case-fit'
import {sideSamples,sideStack} from '@partscope/fit/side-stack'
import './mounts.css'
import {CaseEditionSelect,CaseProfilePicker} from '../atlas/CaseProfile.jsx'
import {caseEditions,caseProfiles,changeCaseEdition,changeCaseProfile} from '@partscope/fit/case-profiles'
import {caseCandidate,encode,evaluate,replace} from '@partscope/fit/selection'
const stamps={bad:'冲突',warn:'有影响',check:'需核实',ok:'匹配',note:'提示'}
function Stamp({level}){
 const Icon=level==='ok'?CircleCheck:level==='bad'?AlertCircle:level==='warn'?TriangleAlert:Info
 return <span className={'fitStamp lvl-'+level}><Icon/>{$t(stamps[level])}</span>
}
export function Photo({row,Icon}){
 return row?.product&&(!row.product.trial||row.product.cover)?<img className="fitThumb" decoding="async" src={asset(row.product)} alt=""/>:<span className="refPiece"><Icon/>{row&&<small>{$t("规格")}</small>}</span>
}
function Ref({url,children}){return url&&/^https?:/.test(url)?<a className="fitRef" href={url} target="_blank" rel="noreferrer">{children}<ExternalLink/></a>:null}
function StackStudy({result,edit}){
 const {stack:s}=result.fit.case
 const h=result.v.chassis,samples=sideSamples.filter(row=>sideStack(h,row))
 if(!samples.length)return null
 return <section className="stackStudy">
  <div className="fitOptions" role="group" aria-label={$t("侧冷排试尺")}>
   <span>{$t("侧冷排试尺")}</span>
   <button aria-pressed={!s} onClick={()=>edit({sideTest:null})}>{$t("关")}</button>
   {samples.map(row=><button key={row.id} aria-pressed={s?.sample.id===row.id} onClick={()=>edit({sideTest:row.id})}>{$t(row.span)}</button>)}
  </div>
  {s&&<div className="stackChecks" data-hits={s.hits.length}>
   <header><strong>{$t(s.sample.name)}</strong><Ref url={s.sample.url}>{$t("规格")}</Ref></header>
   <p>{$t(s.sample.size.join(' × '))} {$t("mm · 含扇厚")} {$t(s.depth)} mm</p>
   <p>{$t(s.spacer?'按 '+s.fan+' mm 扇框试算':s.single?'沿用所选单扇':'沿用所选双扇')}{$t(Number.isFinite(s.limit)?' · CPU 侧约余 '+s.limit+' mm':'')}</p>
   <p className={s.hits.length||s.mismatch?'stackAlert':''}>{$t(s.summary)}</p>
   <p>{$t("仅测外廓，未计水嘴、泵和管线。试尺不加入清单。")}</p>
  </div>}
 </section>
}
function Clearances({result,choose}){
 const data=result.fit.case
 if(!data)return null
 const {chassis:h}=result.v
 return <section className="caseFit" aria-label={$t("机箱净空")}>
  <header><strong>{$t(h.revision)} · {$t(CardLayout.is(h.layout,CardLayout.DIRECT)?'显卡直插':'转接布局')}</strong><Ref url={h.manual}>{$t("装配手册")}</Ref></header>
  {data.metrics.length>0&&<><p><span>{$t("安装尺寸 / 限值")}</span><span>{$t("余量 · mm")}</span></p>
   {data.metrics.map(({label,key,free,used,limit,comment})=>
    <button key={label} onClick={()=>choose(key)} title={$t(comment||'更换'+title[key])} data-limit={label} className={free<0?'over':free<1?'flush':''}>
     <span>{$t(label)}</span><i><b style={{width:Math.min(100,used/limit*100)+'%'}}/></i>
     <span>{$t(used)} / {$t(limit)}</span><strong>{free>0?'+':''}{$t(free)}</strong>
    </button>)}
   {data.radiatorGap&&<p className="mountGap" data-power-gap={data.radiatorGap.gap}><span>{$t("冷排总成至")}{$t(data.radiatorGap.bracket)}</span><strong>{$t(data.radiatorGap.gap===0?'模型接触':(Math.round(data.radiatorGap.gap*100)/100)+' mm')}</strong></p>}
   {data.stockFanGaps?.map(({role,seat,label,gap})=><p className="mountGap" key={role+'/'+seat} data-stock-gap={gap}>
     <span>{$t(role==='gpu'?'显卡':'')}{$t("冷排至")}{$t(label)} {$t("· 实模")}</span>
     <strong style={gap<1?{color:gap===0?'#ff9e85':'#f5ba77'}:undefined}>{$t(gap===0?'模型接触':(Math.round(gap*100)/100)+' mm')}</strong>
   </p>)}
   {data.metrics.some(a=>a.comment)&&<small>{$t(data.metrics.filter(a=>a.comment).map(a=>a.label+a.comment).join(' · '))}</small>}
  </>}
 </section>
}
function Daughtercard({card,selection,edit}){
 if(!card||!selection)return null
 return <div className="fitOptions" role="group" aria-label={$t(card.name)}>
   <span>{$t(card.name)}</span>
   {[[false,'装入'],[true,'取下']].map(([omit,label])=><button key={label} aria-pressed={selection.omitted===omit} onClick={()=>edit({omitCard:omit})}>{$t(label)}</button>)}
   {selection.reason?<small>{selection.reason}</small>:selection.omitted?<small>{$t("竖卡已取下。")}{$t(card.removal)}</small>:selection.uses.length>0&&<small>{$t("已选硬盘使用该竖卡。")}</small>}
  </div>
}
function AdjustableHub({hub,edit}){
 const {offset,adjustment:range}=hub
 const [draft,setDraft]=useState(offset)
 const value=useRef(offset)
 function preview(i,n){
   const next=value.current.map((v,k)=>i===k?n:v)
   value.current=next;setDraft(next)
 }
 function commit(){
   if(value.current.some((n,j)=>offset[j]!==n))edit({hubOffset:value.current.some(Boolean)?value.current:undefined})
 }
 return <div className="hubPose">
   <div><strong>{$t(hub.label)}</strong><button disabled={!offset.some(Boolean)} onClick={()=>edit({hubOffset:undefined})}>{$t("复位")}</button></div>
   {['左右','上下','前后'].map((text,i)=>range.max[i]>range.min[i]&&
     <label key={text}><span>{$t(text)}</span><input aria-label={$t('集线器'+text+'位移')} type="range" min={range.min[i]} max={range.max[i]} step="1"
       value={draft[i]} onChange={e=>preview(i,+e.target.value)} onPointerUp={commit} onKeyUp={commit} onBlur={commit}
       onPointerCancel={()=>{value.current=offset;setDraft(offset)}}/>
      <output>{$t(draft[i]===0?'原位':[['左','右'],['下','上'],['后','前']][i][draft[i]>0?1:0]+'移 '+Math.abs(draft[i])+' mm')}</output></label>)}
   <small>{$t(range.note)} <Ref url={range.source}>{$t("磁吸说明")}</Ref></small>
 </div>
}
function SlideControl({slide:s,slides,edit}){
 const [draft,setDraft]=useState(s.offset)
 const value=useRef(s.offset)
 function setOffset(n){
   const pairs=slides.filter(x=>x.manual&&x.id!==s.id).map(x=>[x.id,x.offset])
   if(n!==undefined)pairs.push([s.id,n])
   edit({slideOffsets:pairs.length?pairs:undefined})
 }
 function commit(){
   if(value.current!==s.offset)setOffset(value.current)
 }
 return <div className="hubPose">
   <div><strong>{$t(s.label)}</strong><button disabled={!s.manual} onClick={()=>setOffset()}>{$t("恢复自动")}</button></div>
   <label><span>{$t(s.manual?'手动':'自动')}</span>
     <input type="range" aria-label={$t(s.label)+$t('位移')} min={s.minimum} max={s.travel} step="0.1"
       disabled={s.minimum>=s.travel} value={draft}
       onChange={e=>{value.current=+e.target.value;setDraft(value.current)}}
       onPointerUp={commit} onKeyUp={commit} onBlur={commit}
       onPointerCancel={()=>{value.current=s.offset;setDraft(s.offset)}}/>
     <output>{+draft.toFixed(2)} / {s.travel} mm</output>
   </label>
   <small>{$t("主板宽")} {+s.width.toFixed(2)} mm · {$t(s.limited?'滑轨已到限位':s.allowance>s.minimum?'供电过线建议 '+s.automatic+' mm':'最小位移 '+(+s.minimum.toFixed(2))+' mm')} <Ref url={s.source}>{$t("拆装说明")}</Ref></small>
 </div>
}
function CaseAccessories({result,edit}){
 const h=result.v.chassis,hub=h?.fanHub,panels=h?.removable||[]
 const slides=result.fit.case?.boardSlides||[]
 if(!hub?.adjustment&&!panels.length&&!slides.length)return null
 const items=h.caseParts?.removed||[],selected=items.map(p=>p.id)
 const used=new Set((result.fit.storage?.units||[]).map(u=>u.position||u.choice?.slot))
 for(const r of result.fit.storage?.adapters||[])for(const s of r.stack||[])used.add(s.id)
 return <details className="caseFittings"><summary><b>{$t("机箱附件")}</b><span>{$t(selected.length?'已取下 '+selected.length+' 个盘托':slides.length?'按主板宽度调整':hub?.adjustment?'集线器与盘托':'拆装盘托')}</span></summary>
   {slides.map(s=><SlideControl key={[s.id,s.offset,s.manual].join('/')} slide={s} slides={slides} edit={edit}/>)}
   {hub?.adjustment&&<AdjustableHub key={hub.id+'/'+hub.offset.join('/')} hub={hub} edit={edit}/>}
   {panels.length>0&&<div className="trayControls">
      {items.some(p=>p.forCable)&&<small>{$t("已为电源线的弯折空间自动取下空盘托。")}</small>}
      {panels.map(p=>{
        const occupied=p.bays.some(k=>used.has('case/'+k))
        const off=selected.includes(p.id)
        const patch=off?selected.filter(k=>k!==p.id):[...selected,p.id]
        return <div key={p.id}><span>{$t(p.label)}</span><button title={$t(occupied?'先移走托盘上的设备':p.note)}
          aria-label={$t((off?'装回':'取下')+p.label)} disabled={occupied&&!off} onClick={()=>edit({removedTrays:patch.length||panels.some(t=>t.cableClearance)?patch:undefined})}>
          {$t(off?'装回':occupied?'已装盘':'取下')}</button></div>
      })}
      <small>{$t("取下空盘托后会同时释放背线空间并停用对应盘位。")}<Ref url={panels[0].source}>{$t("拆装说明")}</Ref></small>
   </div>}
 </details>
}
function RiserBracket({result,edit}){
 const seat=result.fit.case?.riser
 if(!seat)return null
 const h=result.v.chassis
 return <div className="fitOptions" role="group" aria-label={$t("显卡转接座")}>
  <span>{$t("显卡转接座")}</span>
  {h.mounts.gpu.riser.positions.map(o=><button key={o.id} data-riser={o.id} aria-pressed={o.id===seat.id}
    onClick={()=>edit({riserMount:o.id})} title={$t(o.note)}>{$t(o.label)}</button>)}
  <Ref url={seat.url||h.manual}>{$t("装配依据")}</Ref>
  <small>PCIe {$t(seat.gen)}.0 ×{$t(seat.lanes)} {$t("· 从第")} {$t(seat.firstSlot+1)} {$t("个挡片位起，可用")} {$t(seat.capacity)} {$t("槽。")}{$t(seat.note)}</small>
 </div>
}
function PowerBracket({result,edit,config,showGuide}){
 const frame=result.v.chassis
 const choices=powerPositions(frame)
 const position=result.fit.case?.powerMount
 const guide=showGuide&&Array.isArray(frame?.assemblyGuide)?frame.assemblyGuide.filter(g=>g&&typeof g.label==='string'&&Array.isArray(g.steps)&&g.steps.every(s=>typeof s==='string')):[]
 const psu=result.v.psu
 const list=psu?.factor?choices.filter(o=>matchesPowerPosition(o,psu)):choices
 const pinned=config.psuMount
 const invalid=position&&(!list.some(o=>o.id===position.id)||pinned&&pinned!==position.id)
 const adapter=psu&&PsuForm.has(frame?.power,PsuForm.ATX)&&!PsuForm.has(frame.power,psu.factor)&&PsuForm.has([PsuForm.SFX,PsuForm.SFX_L],psu.factor)
 const mode=invalid||result.unplaced.has('psu')||result.issues.some(i=>i.keys.includes('psu')&&i.keys.includes('chassis')&&i.level==='bad')?'挂位不匹配':position?.adapter?'转接框试装':adapter?'需 ATX 转接框':position?.estimatedFace?'孔位待核':frame?.mounts?'原生安装':'规格参考'
 if(!frame?.power?.length&&!guide.length)return null
 return <section className="powerBracket" aria-label={$t('电源支架')}>
  {!!frame.power?.length&&<div className="powerSpec">
   <span>{$t('机箱支持')} <strong>{frame.power.join(' / ')}</strong></span>
   {psu?.factor&&<span data-ready={mode==='原生安装'}>{psu.factor} · {psu.size?.[0]} mm · {$t(mode)}</span>}
  </div>}
  {position&&<>
   <div className="powerPositions" role="group" aria-label={$t(frame?.mounts?.psu?.positionLabel||'电源挂位')}>
    <header><strong>{$t(frame?.mounts?.psu?.positionLabel||'电源挂位')}</strong><Ref url={position.url||frame.manual}>{$t('安装依据')}</Ref></header>
    {list.length>0&&choices.length>1&&<button data-position="auto" aria-pressed={!pinned&&!invalid}
      onClick={()=>edit({psuMount:undefined})}>{$t('自动匹配')}</button>}
    {list.map(o=><button key={o.id} data-position={o.id} aria-pressed={o.id===position.id&&!invalid&&(!psu||!!pinned||choices.length===1)}
      onClick={()=>edit({psuMount:o.id})} title={$t(o.note)}>{$t(o.label)}</button>)}
   </div>
   {invalid?<p role="status">{$t(list.length?'已保存的挂位不适用，请重新选择。':'没有符合此规格和深度的挂位。')}</p>:
    <p>{!pinned&&choices.length>1&&<b>{$t(position.label)} · </b>}{$t(position.note)}</p>}
  </>}
  {!!guide.length&&<details className="frameGuide"><summary>{$t("装配步骤与实拍")}</summary>
   {guide.map((row,i)=><section key={i}>
    <header><strong>{$t(row.label)}</strong><Ref url={row.url}>{$t(typeof row.ref==='string'?row.ref:'看实拍')}</Ref></header>
    <ol>{row.steps.map((item,n)=><li key={n}>{$t(item)}</li>)}</ol>
   </section>)}
  </details>}
 </section>
}
function FactoryFans({result,edit}){
 const seats=result.v.chassis?.mounts?.fans?.filter(f=>f.installed?.length)||[]
 const absent=result.fit.case?.removedFans || []
 if(!seats.length)return null
 return <div className="fitOptions" role="group" aria-label={$t("原装风扇")}>
   <span>{$t("原装风扇")}</span>
   {seats.map(f=>{
     const off=absent.includes(f.id)
     return <button key={f.id} data-stock-fan={f.id} aria-pressed={off}
      onClick={()=>edit({removedFans:off?absent.filter(id=>id!==f.id):[...absent,f.id]})}>
      {$t(off?'装回':'拆下')} {$t(f.label)}</button>
   })}
   <small>{$t("另选的风扇或冷排占用同一孔位时，会自动替换原装扇。")}</small>
 </div>
}
const millimetres=x=>Number(x.toFixed(2))+' mm'
function RailFit({mount,pose,edit}){
 const [drag,set]=useState(null)
 if(!mount||(mount.ok&&!pose))return null
 if(!mount.ok)return <div className="railSeat invalid"><span>{$t(mount.reason)}</span>
   {mount.ranges.length>0&&<button onClick={()=>edit({railOffset:undefined})}>{$t("重新对孔")}</button>}</div>
 if(mount.clamp)return <div className="railSeat"><div>
   <strong>{$t("弹簧夹持")} · {millimetres(mount.clamp.total)}</strong>
   <span>{$t("夹持范围")} {mount.clamp.min}–{millimetres(mount.clamp.max)}</span>
  </div></div>
 const spans=mount.ranges.map(([a,b])=>[Math.ceil(a*100)/100,Math.floor(b*100)/100]).filter(([a,b])=>a<=b)
 const idx=spans.findIndex(([a,b])=>mount.slide>=a-.0001&&mount.slide<=b+.0001)
 const [min,max]=spans[idx]||[mount.slide,mount.slide]
 const change=v=>{set(null);if(Math.abs(v-mount.slide)>.00001)edit({railOffset:v||undefined})}
 const release=e=>change(+e.currentTarget.value)
 return <div className="railSeat">
  <div><strong>{mount.screws.length} {$t("孔对齐")}</strong><span>{$t("最小侧隙")} {$t(millimetres(mount.clearance))}</span></div>
  {spans.length>1&&<label>{$t("可选行程")}<select aria-label={$t("冷排滑动区间")} value={idx} onChange={e=>{const [a,b]=spans[+e.target.value];change(Math.round((a+b)*50)/100)}}>
    {spans.map(([a,b],i)=><option key={i} value={i}>{$t(a)} {$t("至")} {$t(millimetres(b))}</option>)}</select></label>}
  <label><span>{$t("沿轨偏移")}</span>
   <input type="range" aria-label={$t("冷排沿轨偏移")} min={min} max={max} step=".01" disabled={min===max} value={drag??mount.slide}
     onChange={e=>set(Number(e.target.value))} onKeyUp={release} onPointerUp={release} onBlur={e=>{if(drag!=null)release(e)}} onPointerCancel={()=>set(null)}/>
   <output>{$t(millimetres(drag??mount.slide))}</output>
   <button disabled={mount.slide===0&&drag==null} onClick={()=>{set(null);edit({railOffset:undefined})}}>{$t("复位")}</button>
  </label>
  <details><summary>{$t(min)} {$t("至")} {$t(max)} {$t("mm · 安装步骤与紧固件")}</summary>
   <ol>{pose.steps?.map(text=><li key={text}>{$t(text)}</li>)}</ol>
   <p>{$t("夹持面")} {$t(millimetres(mount.sheet))}{$t(mount.washer?'，垫片 '+millimetres(mount.washer.height):'')}{$t("，试配螺钉伸入")} {$t(millimetres(mount.depth))}{$t("，距排芯")} {$t(millimetres(mount.tipGap))}{$t("。螺纹与长度请以厂家扣具为准。")}</p>
  </details>
 </div>
}
function RailOptions({loop,fit,edit,v,gpu=false}){
   const rails=radiatorChoices(v.chassis,loop)
   const chosen=gpu?fit.case?.gpuLoop:fit.case?.loop
   const fixture=gpu?fit.case?.gpuLoopFit:fit.case?.loopFit
   return <>
     {!!rails.length&&<label>{$t("安装位")}<select aria-label={$t(gpu?'显卡冷排位置':'冷排位置')} value={chosen?.id||''} onChange={e=>edit({rail:e.target.value,railOffset:undefined})}>
       {!chosen&&<option value="">{$t("选择冷排位")}</option>}{rails.map(o=><option key={o.id} value={o.id}>{$t(o.label)}</option>)}
     </select></label>}
     {chosen&&<><span>{$t("水室")}</span>{[false,true].map(f=><button key={String(f)} aria-pressed={chosen.flip===f} onClick={()=>edit({flipRail:f,railOffset:undefined})}>{$t(f?'调转 180°':'标准方向')}</button>)}
     <small>{$t("管长")} {$t(loop.hoses[0]?.nominal??loop.hoses[0]?.length)} mm{$t(loop.hoses[0]?.nominal&&' · 有效段约 '+Math.round(loop.hoses[0].length)+' mm')} {$t("· 转弯限制和路径见「管线」")}</small></>}
     <RailFit key={chosen?.id+':'+chosen?.flip} mount={fixture} pose={chosen} edit={edit}/>
   </>
}
function FanHeight({slide:s,config,edit}){
 const limit=Math.min(200,Math.ceil((s.max-s.auto)/s.step))
 const stops=Array.from({length:limit+1},(_,i)=>Math.min(s.max,+(s.auto+i*s.step).toFixed(6))).filter(Boolean)
 const lift=n=>n?'+'+n+' mm':$t('原位')
 const update=value=>{
  const towerLifts={...config.towerLifts}
  if(value)towerLifts[s.id]=Number(value)
  else delete towerLifts[s.id]
  edit({towerLifts:Object.keys(towerLifts).length?towerLifts:undefined})
 }
 return <label className="towerLift"><span>{$t(s.label)}</span>
  <select aria-label={$t(s.label)+$t('抬高量')} value={s.manual?s.raise:''} onChange={e=>update(e.target.value)}>
   <option value="">{$t("自动")} · {lift(s.auto)}</option>
   {stops.map(n=><option key={n} value={n}>{lift(n)}</option>)}
  </select>
 </label>
}
function TowerControls({fit,config,tower,edit}){
 const pose=tower.frontFit||tower.airFit
 const single=pose?.single??!!config.singleFan
 function choose(singleFan){
  const rotors=pose?changeRotor(config,'cooler',pose.site).rotors:config.rotors
  edit({singleFan,rotors})
 }
 return <>
  {tower.dual&&<div className="fitOptions"><span>{$t("风扇布局")}</span>
   <button aria-pressed={single} onClick={()=>choose(true)}>{$t("中央单风扇")}</button>
   <button aria-pressed={!single} onClick={()=>choose(false)}>{$t("双风扇")}</button>
   <small>{fit.raise>0&&<>{$t("前风扇上移")} {fit.raise} mm · </>}{$t("总高")} {fit.air} mm</small>
  </div>}
  {pose?.slides?.length>0&&<div className="fitOptions"><span>{$t("风扇高度")}</span>
   <small>{$t("总高")} {fit.air} mm</small>
   {pose.slides.map(s=><FanHeight key={s.id} slide={s} config={config} edit={edit}/>)}
   <small>{$t("自动避让内存。可再抬高风扇，为出线留出空间。")}</small>
  </div>}
  {pose?.positions.length>1&&<div className="fitOptions"><span>{$t("扣具安装位置")}</span>
   {pose.positions.map(p=><button key={p.id} aria-pressed={pose.position===p.id} onClick={()=>edit({coolerPosition:p.id})}>{!p.offset.some(Boolean)?$t("居中安装"):p.offset[0]===0&&p.offset[2]===0&&p.offset[1]<0?<>{$t("向下偏移")} {-p.offset[1]} mm</>:p.offset[0]>0&&!p.offset[1]&&!p.offset[2]?<>{$t("向右偏移")} {p.offset[0]} mm</>:p.offset.join(' / ')+' mm'}</button>)}
   <Ref url={tower.manual}>{$t("依据")}</Ref>
  </div>}
 </>
}
function Options({config,result,edit,k,choose}){
 const english=useLocale()==='en'
 const {rows,v,fit}=result
 const isDisk=(k==='drive'||k==='second')&&DriveForm.is(v[k]?.form,DriveForm.M2)
 const own=isDisk&&fit.storage.units.find(t=>t.role===k)
 const disk=own?.m2,choices=isDisk&&fit.storage.positions.filter(b=>b.m2)
 const format=isDisk&&storageText(fit)
 const rear=rearOptions(v.chassis)
 const reverseFan=!!rear[0]?.fans?.length&&!rear[0].moves?.some(m=>m.ids?.includes('ac-inlet'))
 const inlet=rear.length>0&&fit.case&&<div className="fitOptions" role="group" aria-label={$t(reverseFan?'后扇框':'后板交流入口')}>
   <span>{$t(reverseFan?'后扇框':'交流入口')}</span>
   <button aria-pressed={!fit.case.rear} onClick={()=>edit({rearMount:undefined})}>{$t(reverseFan?'外置':'下置')}</button>
   {rear.map(r=><button key={r.id} aria-pressed={fit.case.rear?.id===r.id} onClick={()=>edit({rearMount:r.id})}>{$t(r.label)}</button>)}
   <Ref url={fit.case.rear?.url||rear[0]?.url||v.chassis.manual}>{$t("后架图")}</Ref>
 </div>
 if(k==='chassis'&&fit.case)return <>{$t(inlet)}<RiserBracket {...{result,edit}}/><PowerBracket {...{result,edit,config}} showGuide/><CaseAccessories key={config.chassis+config.caseProfile} {...{result,edit}}/><FactoryFans {...{result,edit}}/><Clearances {...{result,choose}}/><StackStudy {...{result,edit}}/></>
 const extension=<><Daughtercard card={v.board?.extension} selection={fit.extension} edit={edit}/>
  {fit.expansion?.accessories?.map(ex=><Daughtercard key={ex.id} card={ex} selection={{...ex,omitted:!ex.requested}} edit={({omitCard})=>edit({boardCards:{...config.boardCards,[ex.id]:!omitCard}})}/>)}</>
 if(k==='cooler'&&v.cooler?.radiator){
   const loop=v.cooler.radiator
   const options=moduleOptions(v.cooler.modules)
   const turns=v.cooler.mountTurns||[0]
   const center=v.cooler.contact||[0,0]
   const [x,y]=(loop.hoses||[]).reduce(([x,y],{from})=>from?[x+from[0]-center[0],y+from[1]-center[1]]:[x,y],[0,0])
   const home=Math.round(Math.atan2(y,x)*2/Math.PI)
   const auto=config.pumpTurn==null&&config.coolerTurn==null
   const direction=n=>$t(['朝内存','朝上','朝后板','朝显卡'][((n??turns[0])+home+4)%4])
   return <>
    {!!options.length&&<div className="fitOptions" role="group" aria-label={$t(v.cooler.modules.label)}><span>{$t(v.cooler.modules.label)}</span>
     {options.map(o=><button key={o.id} aria-pressed={o.id===fit.insert?.id} onClick={()=>edit({insert:o.id})}>{$t(o.label)}</button>)}
    </div>}
    <div className="fitOptions" role="group" aria-label={$t("水冷安装")}>
     {turns.length>1&&<><span>{$t("冷头出管")}</span>
       <button aria-pressed={auto} onClick={()=>edit({pumpTurn:undefined,coolerTurn:undefined})}>{english?'Auto':'自动'}{auto&&<> · {direction(fit.coolerTurn)}</>}</button>
       {turns.map(n=><button key={n} aria-pressed={!auto&&fit.coolerTurn===n} onClick={()=>edit({pumpTurn:n,coolerTurn:undefined})}>{direction(n)}</button>)}
       {auto&&fit.pumpAutoClearance&&<small>{english?'The pump was rotated to clear the motherboard components.':'已自动旋转冷头，避开主板上的器件。'}</small>}</>}
     <small>{$t("冷头高")} {+v.cooler.size[2].toFixed(2)} mm · {$t(loop.span)} {$t("mm 冷排 · 排体")} {$t(loop.size.join(' × '))} {$t("mm · 含扇")} {+loop.stackDepth.toFixed(2)} mm</small>
     <RailOptions {...{loop,fit,edit,v}}/>
    </div>
    <FactoryFans {...{result,edit}}/>
    {$t(extension)}
   </>
 }
 if(k==='cooler'&&fit.coolerTurn!=null)return <>
    {(v.cooler?.dual||v.cooler?.airFit)&&<TowerControls {...{fit,config,edit}} tower={v.cooler}/>}
    {v.cooler?.mountTurns?.includes(2)&&<div className="fitOptions" role="group" aria-label={$t("散热器朝向")}>
      <span>{$t("散热器朝向")}</span>
      {[[0,'正装'],[2,'反装 180°']].map(([n,label])=><button key={n} aria-pressed={fit.coolerTurn===n} onClick={()=>edit({coolerTurn:n})}>{$t(label)}</button>)}
      <Ref url={v.cooler.orientationUrl}>{$t("依据")}</Ref>
      <small>{$t(fit.coolerAuto?'自动避让竖卡 · ':fit.coolerAutoClearance?'自动避让主板 · ':'')}{$t(v.cooler.swapMount?(fit.coolerTurn?'弯管朝内存':'弯管朝后置 I/O')+' · '+(fit.case?.swapFan||v.cooler.changedFans?'自定义下置扇':'原配风扇下置'):fit.coolerTurn?'反装 180°':'标准朝向')}{$t(fit.extension?.coolerGap>0?' · 竖卡净距约 '+fit.extension.coolerGap+' mm':fit.extension?.omitted?' · 竖卡已取下':fit.extension?.coolerCheck==='bounds'?fit.extension.coolerClear?' · 竖卡外廓分离（估算）':' · 按外廓估算':'')}</small>
    </div>}
    {$t(extension)}
    {$t(inlet)}
    {fit.coolerMemory?.length>0&&<small className="fitRamGap">{$t("散热器净距 ·")} {$t(fit.coolerMemory.map(m=>m.id+' '+m.gap+' mm').join(' / '))}</small>}
   </>
 if(k==='board'||k==='cooler'&&fit.extension?.coolerHits.length>0)return extension
 if(k==='gpu'&&v.gpu?.radiator&&fit.case){
   const field={rail:'gpuRail',flipRail:'flipGpuRail',railOffset:'gpuRailOffset'}
   const change=values=>edit(Object.fromEntries(Object.entries(values).map(([k,v])=>[field[k],v])))
   return <>
    <RiserBracket {...{result,edit}}/>
    <div className="fitOptions" role="group" aria-label={$t("显卡水冷安装")}>
      <small>{$t("显卡冷排")} {$t(v.gpu.radiator.span)} {$t("mm · 含扇")} {$t(millimetres(v.gpu.radiator.stackDepth))}</small>
      <RailOptions loop={v.gpu.radiator} fit={fit} edit={change} v={v} gpu/>
      {fit.case.gpuFeed&&<small>{$t("显卡供电口轴线至侧板")} {$t(fit.case.gpuFeed.distance)} mm</small>}
    </div>
    <FactoryFans {...{result,edit}}/>
   </>
 }
 if(k==='gpu'&&fit.case?.riser)return <RiserBracket {...{result,edit}}/>
 if(k==='gpu'&&fit.case?.gpuFeed)return <div className="fitOptions">
   <span>{$t("插座轴线至侧板")} {$t(fit.case.gpuFeed.distance)} mm</span>
   <Ref url={v.gpu.installationUrl||rows.gpu.url}>{$t("安装图")}</Ref>
   <small>{$t("从供电口中心沿插接方向测至侧板内侧。请另核对接头长度、卡扣和线束弯曲空间。")}</small>
  </div>
 if(k==='memory'&&v.memory)return <MemoryPicker {...{result,config,edit}}/>
 if(k==='drive'&&v.drive&&!isDisk){
  const own=fit.storage.units.find(t=>t.role==='drive')
  const bays=fit.storage.positions.filter(p=>!p.m2)
  return <div className="fitOptions"><label>{$t("安装位置")}
    <select aria-label={$t("系统盘安装位置")} value={config.driveSlot||''} onChange={e=>edit({driveSlot:e.target.value})}>
     <option value="">{$t("自动选择")}{$t(own?.label?' · '+own.label:'')}</option>
     {config.driveSlot==='pending'&&<option value="pending">{$t("待分配")}</option>}
     {bays.map(p=>{
       const reason=p.taken&&p.taken!=='system'?'已占用':mismatch(p,v.drive)
       return <option key={p.id} value={p.id} disabled={!!reason}>{$t([p.location,p.label,reason].filter(Boolean).join(' · '))}</option>})}
    </select></label>
    <button onClick={()=>choose('second')}>{$t("管理盘位和转接架")}</button>
    {own?.reason&&<small>{$t(own.reason)}</small>}
  </div>
 }
 if(isDisk&&choices?.length)return <div className="fitOptions"><label>{$t("安装位置")}
  <select aria-label={$t(title[k]+'安装位置')} value={config[k+'Slot']||''} onChange={e=>edit({[k+'Slot']:e.target.value})}>
   <option value="">{$t("自动选择")}{format(disk?' · '+own.label:'')}</option>
   {choices.map(bay=>{
     const d=bay.m2
     const reason=bay?.taken&&bay.taken!=='system'?'已占用':mismatch(bay,v[k])
     if(bay.card)return <option key={bay.id} value={bay.id} disabled={!!reason}>{format([bay.label,bay.location,reason].filter(Boolean).join(' · '))}</option>
     return <option key={d.name} value={d.name} disabled={!!reason}>{$t(d.name)} · Gen{$t(d.gen)} ×{$t(d.width)}{d.sata?' / SATA':''}{$t(bay?.group==='rack'?' · 扩展卡':'')}{$t(reason?' · '+reason:'')}</option>
   })}
  </select></label>
  {disk&&<small>{$t([disk.slot.origin,disk.link].filter(Boolean).join(' · '))}</small>}
  {own?.install&&<small>{$t(own.install)}</small>}
  {disk?.split&&<label>{$t("通道分配")}<select value={config.fullM2?'full':'split'} onChange={e=>edit({fullM2:e.target.value==='full'})}>
   <option value="split">{$t("自动 · 盘 ×2 + USB4 ×2")}</option><option value="full">{$t("盘 ×4 · 关闭 USB4 高速")}</option>
  </select></label>}</div>
 if(k==='psu'&&(!fit.case?.psu||result.unplaced.has('psu')))return <><PowerBracket {...{result,edit,config}}/>{$t(fit.extension?.hits.length>0&&extension)}</>
 if(k==='psu'&&fit.case?.psu && v.psu && !result.unplaced.has('psu')){
   const c=fit.case
   return <>
   <PowerBracket {...{result,edit,config}}/>
   <div className="fitOptions" role="group" aria-label={$t("电源安装间距")}>
     <span>{$t("电源安装间距")}</span><Stamp level={c.powerMount?.adapter||c.powerMount?.estimatedFace?'check':result.issues.some(i=>i.keys.includes('psu')&&i.level==='bad')?'bad':'ok'}/>
     <Ref url={v.chassis.manual}>{$t("支架图")}</Ref>
     {Number.isFinite(c.boardPsuGap)&&<small>{$t("主板边缘至电源")} {$t(c.boardPsuGap)} mm{$t(c.nearestPart&&c.nearestPart!=='PCB'?'，'+(v.board?.extension?.members.includes(c.nearestPart)?'竖卡':'附件')+'最近处约 '+c.psuGap+' mm':'')}。</small>}
     <small>{$t(Number.isFinite(c.cableGap)?'模组出线空间约 '+c.cableGap+' mm。':Number.isFinite(c.gpuPsuGap)?'电源与显卡垂直间距 '+c.gpuPsuGap+' mm。':'')}{$t("此处仅量外壳。走线见「管线」。")}</small>
   </div>
   {$t(extension)}
   </>
 }
 if(k==='cooler'&&(v.cooler?.dual||v.cooler?.airFit))return <TowerControls {...{fit,config,edit}} tower={v.cooler}/>
 return null
}
const formNames=[
 ['atx','standardatx','标准板','标准大板','大板'],
 ['eatx','extendedatx','扩展atx','扩展型atx','超大板','大板'],
 ['microatx','matx','μatx','uatx','小板','中板'],
 ['miniitx','mitx','itx','迷你itx','迷你板'],
 ['deepminiitx','deepitx','加长itx','深版itx','itx','miniitx'],
]
const formTerms=new Set(formNames.flat())
const compact=value=>value.normalize('NFKC').toLowerCase().replace(/×/g,'x').replace(/[^\p{L}\p{N}]/gu,'')
function searchTerms(query,board){
 const words=query.trim().split(/[\s,，、/·]+/u).map(compact).filter(Boolean)
 // Preserve "micro ATX" as one form even when another filter follows.
 if(board)for(let i=0;i<words.length;i++){
   for(let n=Math.min(3,words.length-i);n>1;n--){
     const form=words.slice(i,i+n).join('')
     if(formTerms.has(form)){words.splice(i,n,form);break}
   }
 }
 return words
}
function searchIndex(row){
 const {product:p={},info={}}=row
 const board=row.role==='board'
 const shape=board&&typeof info.shape==='string'?compact(info.shape):''
 const forms=board?formNames.find(group=>group.includes(shape))||[shape]:[]
 const brands=[row.brand,p.brand,p.cn].filter(s=>typeof s==='string'&&s).map(compact)
 const fields=[row.name,row.id,row.sub,p.name,p.sku,p.variant,p.chip,p.socket,info.type,info.moduleType,
   ...[p.tags,p.keywords].filter(Array.isArray).flat(),...forms,...brands].filter(s=>typeof s==='string'&&s).map(compact)
 const matches=word=>board&&formTerms.has(word)?forms.includes(word):fields.some(s=>s.includes(word))
 return term=>{
   const word=board?term.replace(/主板$/,''):term
   return matches(word)||brands.some(b=>word.startsWith(b)&&matches(word.slice(b.length)))
 }
}
function removedHardware(active,test){
 const limits=test.fit.case?.gpuClearance
 if(active!=='gpu'||!limits?.removed.length)return
 return {level:'check',label:'需拆下'+limits.removed.map(o=>o.label).join('、'),
   text:'拆下后限长 '+limits.length+' mm，限高 '+limits.width+' mm。'+limits.removed.map(o=>o.note).filter(Boolean).join(' '),
   url:test.v.chassis.manual}
}
function Pick({index,active,config,result,edit,change,icons,choose,recent,sort,gpuFocus}){
 const format=storageText(result.fit)
 const [query,setQuery]=useState(''),[hide,filter]=useState(false)
 const [factor,setFactor]=useState('')
 const filterFactor=active==='psu'?factor:''
 const factors=active==='psu'?[...new Set(index.groups.psu.map(r=>r.info.factor).filter(Boolean))].sort():[]
 const [fanHost,openFans]=useState(null)
 const [gpuKey,setGpuKey]=useState(gpuFocus?.key)
 const [slotPanel,showSlots]=useState(false)
 const selectGpu=key=>{setGpuKey(key);setQuery('');filter(false);showSlots(false);openFans(null)}
 useEffect(()=>{if(active==='gpu')selectGpu(gpuFocus?.key)},[active,gpuFocus])
 const editor=useMemo(()=>active==='gpu'?gpuEditor(config,result,gpuKey):null,[active,config,result,gpuKey])
 const {current,secondary,adding}=editor||{}
 const selectedId=editor?current?.id:config[active]
 const remove=()=>{
  change(editor?changeGpuModel(index,config,editor,''):replace(config,active,'',index))
  if(editor)selectGpu('gpu')
 }
 const apply=choice=>{
  change(choice)
  if(adding){
   selectGpu(secondary?choice.gpus.at(-1).key:'gpu')
   showSlots(true)
  }
 }
 const options=useMemo(()=>index.groups[active].map((row,i)=>{
  const selected=selectedId===row.id
  const candidate=!selected&&active==='chassis'?caseCandidate(index,config,row.id):null
  const choice=selected?config:editor?changeGpuModel(index,config,editor,row.id):candidate?.choice||replace(config,active,row.id,index)
  if(active==='drive'&&!selected){
    const slot=availableDriveSlot(result.fit.storage,row.info,'system')
    if(slot)choice.driveSlot=slot
  }
  const test=selected?result:candidate?.test||evaluate(index,choice)
  const shell=active==='chassis'&&test.v.chassis?.activeProfile?test.v.chassis:null
  const relevant=test.issues.filter(item=>item.keys.includes(active))
  let issue=relevant.find(item=>item.level==='bad')||relevant.find(item=>item.level==='warn')||removedHardware(active,test)||relevant.find(item=>item.source==='observedContact')||relevant.find(item=>item.level!=='note')||relevant[0]
  if(active==='psu' && issue?.source!=='observedContact' && test.fit.case?.psu && !test.fit.case.powerMount?.adapter && !test.fit.case.powerMount?.estimatedFace && !test.unplaced.has('psu') && !relevant.some(i=>i.level==='bad'||i.level==='warn')) {
    const free=test.fit.case.boardPsuGap
    issue={level:'ok',label:row.info.factor+' · 符合机箱规格'+(Number.isFinite(free)&&free>=0?' · 板边距 '+free+' mm':''),text:'电源规格与机箱支架匹配。线材和其他部件详见装机检查。'}
  }
  if(active==='psu' && issue?.level!=='bad' && issue?.level!=='warn'){
    const ps=test.fit.case?.powerMount
    const source=relevant.find(i=>i.label==='需 ATX 转接框'||i.label==='SFX 支架孔位待核')
    if(!test.unplaced.has('psu')&&source)issue=source
    if(test.unplaced.has('psu')&&ps)issue=relevant.find(i=>i.label==='电源安装孔位待核实'||i.label==='超出已校核的支架深度')||issue
  }
  if(secondary)issue=extraGpuIssue(test,current)
  const level=issue?.level||'none'
  const weight=selected?-1:level==='bad'?4:level==='warn'?2:level==='check'?1:0
  return {row,choice,selected,issue,level,weight,i,shell,order:row.product?.installOrder||0,matches:searchIndex(row)}
 }),[index,active,config,result,editor,selectedId,secondary,current])
 const terms=searchTerms(query,active==='board')
 const complete=terms.join('')
 const found=options.filter(({matches,row})=>(!filterFactor||PsuForm.same(row.info.factor,filterFactor))&&(matches(complete)||terms.every(matches)))
 const shown=hide?found.filter(({level})=>level!=='bad'):found
 shown.sort((a,b)=>(recent?b.order-a.order:a.weight-b.weight)||a.i-b.i)
 const hidden='已隐藏 '+(found.length-shown.length)+' 款冲突'
 const h=active==='chassis'?result.v.chassis:null
 const profile=h?.activeProfile?{options:caseProfiles(h),active:h.activeProfile,edition:h.activeEdition,editions:caseEditions(h)}:null
 const sample=profile?.active.example&&exampleFor(index,config.chassis,config.finishes?.chassis,profile.active.id,profile.edition?.id)
 const canApply=sample&&roles.every(k=>!sample[k]||index.groups[k]?.some(item=>item.id===sample[k]))&&encode(sample)!==encode(config)
 const row=editor?current?.row:result.rows[active],issues=result.issues.filter(i=>i.keys.includes(active))
 const sites=!secondary&&['cooler','gpu'].includes(active)?fanSites(row?.info):[]
 const altered=result.fit.rotors?.filter(u=>u.owner===active&&!u.reason).length||0
 if(sites.length&&fanHost===row.id)return <CoolingFans key={row.id} {...{sites,index,result,config,change,Photo}} owner={active} back={()=>openFans(null)}/>
 const extraIssue=secondary&&current&&extraGpuIssue(result,current)
 const alert=adding?null:secondary?(extraIssue?.level==='bad'?extraIssue:null):issues.find(v=>v.level==='bad')||issues.find(v=>v.level==='warn')||removedHardware(active,result)||issues.find(v=>v.source==='observedContact')||issues.find(v=>v.level==='check'&&!(active==='psu'&&v.label.startsWith('电源模组出线空间')))
 const above=profile&&alert?.level==='bad'
 if(editor&&current&&slotPanel)return <GpuSockets {...{editor,result,config,change,choose,remove}} close={()=>showSlots(false)} riser={<RiserBracket {...{result,edit}}/>}/>
 const warning=alert&&<div className={'fitWarning lvl-'+alert.level} role={above?'alert':undefined}><span>{format(alert.label)}</span>{format(alert.text)}<Ref url={alert.url}>{$t("依据")}</Ref></div>
 return <>
  <div className="fitFixed">
   <div className="fitPickerTitle"><b>{$t(title[active])}</b><small aria-live="polite">{(hide||filterFactor||terms.length>0)&&shown.length+' / '}{options.length} {$t("款")}</small>
    {row?.product?.trial?<Ref url={row.url}>{$t("规格来源")}</Ref>:row?.product?<a className="fitRef" href={'#'+row.id+(profile?'/profile/'+profile.active.id:'')+(profile?.edition?'/edition/'+profile.edition.id:'')+(!secondary&&config.finishes?.[active]?'/finish/'+config.finishes[active]:'')}>{$t("查看图鉴")}<ChevronRight/></a>:row&&<Ref url={row.url}>{$t("规格来源")}</Ref>}
    {selectedId&&<button title={$t('移除'+title[active])} onClick={remove}><Trash2/></button>}
   </div>
   {editor&&<GpuControls editor={editor} select={selectGpu} showSlots={()=>showSlots(true)}/>}
    {factors.length>1&&<div className="psuFactors" role="group" aria-label={$t('电源规格')}>
     {['',...factors].map(f=><button key={f} data-factor={f} aria-pressed={filterFactor===f}
      onClick={()=>setFactor(f)}>{f||$t('全部')}</button>)}
    </div>}
   {profile?.edition?<CaseEditionSelect profile={profile} choose={id=>change(changeCaseEdition(config,h,id))}/>: <FinishPicker place="fitFinish" spec={secondary?undefined:row?.product?.rig?.finishes} value={config.finishes?.[active]} change={id=>edit({finishes:{...config.finishes,[active]:id===row.product.rig.finishes.default?undefined:id}})}/>}
   {!!sites.length&&<button className="rotorEntry" aria-label={$t("更换风扇")} onClick={()=>openFans(row.id)}>
      <Fan/>{$t("更换风扇")}<small>{$t(sites[0].radiator?'冷排':sites.length===1?sites[0].label:'塔体')} · {sites.length} {$t("个扇位")}{$t(altered?' · 已改 '+altered:'')}</small><ChevronRight/>
   </button>}
   {profile&&<CaseProfilePicker profile={profile} choose={id=>change(changeCaseProfile(config,h,id))} onExample={canApply?()=>change(sample):undefined}/>}
   {above&&warning}
   {!secondary&&!adding&&<Options {...{config,result,edit,choose}} k={active}/>}
   {!above&&warning}
   <div className="fitPickTools">
    <div className="fitFind"><label><Search/><input type="text" placeholder={$t('搜索'+title[active]+'、品牌或规格')} aria-label={$t('搜索'+title[active])} value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button aria-label={$t("清空搜索")} onClick={()=>setQuery('')}><X/></button>}</label></div>
    <div className="fitPickOrder">
     <div role="group" aria-label={$t("配件排序")}>
      <button aria-pressed={!recent} onClick={()=>sort(false)}>{$t("适配优先")}</button>
      <button aria-pressed={recent} onClick={()=>sort(true)} title={$t("按型号首次上架顺序排列，版本更新不改变顺序")}>{$t("最近上架")}</button>
     </div>
     <button className="fitFilter" title={$t("隐藏已知硬冲突，未核实的型号仍保留")} aria-label={$t("隐藏冲突")} aria-description={$t(hide?hidden:undefined)} aria-pressed={hide} onClick={()=>filter(!hide)}><span>{hide&&<Check/>}</span>{$t(hide?hidden:'隐藏冲突')}</button>
    </div>
   </div>
  </div>
  <div className="fitChoices" key={query+hide+recent+filterFactor+(gpuKey||'')} aria-label={$t(title[active]+'选项')}>
   {shown.map(({row,choice,selected,issue,level,shell})=><button key={row.id} data-option={row.id} aria-pressed={selected} className="fitChoice" onClick={()=>{if(!selected)apply(choice)}}>
    <Photo row={row} Icon={icons[active]}/>
    <span className="fitMeta"><small>{$t(row.brand)}{$t(row.product?.variant?' · '+row.product.variant:'')}</small>
     <strong>{$t(row.name)}</strong><span>{shell?<>{$t(shell.activeProfile.label)} · GPU ≤ {shell.maxGpu} mm · CPU ≤ {shell.maxAir} mm</>:$t(row.sub)}</span>
     {issue&&<span className={'fitSummary lvl-'+level} title={format(issue.text)}><Stamp level={level}/>{format(issue.label)}</span>}
    </span>
    {selected&&<Check/>}
   </button>)}
   {!shown.length&&<div className="nothingFit">{$t("没有符合条件的选件")}<button onClick={()=>{setQuery('');filter(false);setFactor('')}}>{$t("显示全部")}</button></div>}
  </div>
 </>
}
function Checks({result,choose,report,config,setCheck,routeProgress}){
 const {issues,missing,counts}=result
 const format=storageText(result.fit)
 return <section className="fitChecks">
  {report?.config===config&&report.error&&<p role="alert">{$t(report.error)} {$t("可返回 3D 试装重试。")}</p>}
  {report?.config===config&&report.routing&&<p role="status"><RouteProgress channel={routeProgress} config={config} fallback={$t('正在计算管线')} details/></p>}
  <p>{$t(counts.bad?'有 '+counts.bad+' 处硬冲突，点击对应项替换。':result.fit.intersections?.length?'有需要复核的模型交线，见下方标记。':'已选件之间未发现已知硬冲突。')}{$t("检查依据为厂商资料及尺寸估算，不代替实机装配、散热测试和 BIOS 验证。")}</p>
  {routesFor(report,config).filter(r=>!r.ok).map(r=><article key={r.name} className="fitIssue lvl-warn"><div><Stamp level="warn"/><strong>{$t(r.name)} {$t(r.unassessed?'待核实':'未接通')}</strong></div><p>{$t(r.reason)}</p><div><button onClick={()=>setCheck('routing')}>{$t("检查管线")}<ChevronRight/></button></div></article>)}
  {routesFor(report,config).filter(r=>r.ok&&(r.elbow||r.sourceElbow)).map(r=><article key={r.name} className="fitIssue lvl-warn"><div><Stamp level="warn"/><strong>{$t(r.name)} · {$t(r.sourceElbow?.rim&&!r.elbow?'风扇侧出线':'需配弯头')}</strong></div><p>{$t(r.straightIssue)}</p><div><button onClick={()=>setCheck('routing')}>{$t('检查管线')}<ChevronRight/></button></div></article>)}
  <Clearances {...{result,choose}}/>
  {missing.length>0&&<div className="fitMissing">{$t("待选")} {missing.map(k=><button key={k} onClick={()=>choose(k)}>{$t(title[k])}<ChevronRight/></button>)}</div>}
  {issues.map(({level,keys,label,text,url,jump},i)=><article key={i} className={'fitIssue lvl-'+level}>
   <div><Stamp level={level}/><strong>{format(label)}</strong></div>
   <p>{format(text)}</p>
   <div>{keys.map(k=><button className={jump===k?'mainJump':''} key={k} onClick={()=>choose(k)}>{$t(title[k])}<ChevronRight/></button>)}<Ref url={url}>{$t("依据")}</Ref></div>
  </article>)}
 </section>
}
export default function Selector(props){
 const {check,setCheck,result,active}=props
 const [recentFor,setRecentFor]=useState(()=>props.initialRecent&&!check?active:null)
 const receivedOrder=useRef(!!recentFor)
 useEffect(()=>{
   // Navigation may switch the active category one render after mounting.
   if(props.initialRecent&&!check&&!receivedOrder.current){
     receivedOrder.current=true
     setRecentFor(active)
   }else if(recentFor&&(check||active!==recentFor))setRecentFor(null)
 },[active,check,recentFor,props.initialRecent])
 const failures=routesFor(props.report,props.config).filter(r=>!r.ok).length
 const count=result.counts.bad+result.counts.check+result.counts.warn+failures
 return <aside className="fitPanel" aria-label={$t("选择与检查")}>
  <div className="fitTabs" onKeyDown={browseButtons} role="group" aria-label={$t("配置工具")}>
   <button aria-pressed={!check} onClick={()=>setCheck(false)}>{$t("挑选配件")}</button>
   <button aria-pressed={check===true} onClick={()=>setCheck(true)}>{$t("装机检查")} {!!count&&<em>{$t(count)}</em>}</button>
   <button className="routeTab" aria-label={$t("管线")} aria-pressed={check==='routing'} onClick={()=>setCheck('routing')}>{$t("管线")}{!!failures&&<em title={$t(failures+' 条未接通或待核实')}>{$t(failures)}</em>}</button>
   <button aria-pressed={check==='lighting'} onClick={props.openLights}>{$t("影棚灯光")}</button>
  </div>
  {check==='routing'?<CablePanel {...props}/>:check==='lighting'?<LightPanel {...props}/>:check?<Checks {...props}/>:active==='aic'||active==='bay'?<ExpansionPicker {...props} Photo={Photo} key={active}/>:active==='second'?<StoragePicker {...props} Photo={Photo}/>:active==='fan'&&result.v.chassis?.mounts?.fans?.length?<FanPicker {...props} Photo={Photo} key={props.config.chassis}/>:<Pick {...props} key={active} recent={recentFor===active} sort={v=>setRecentFor(v?active:null)}/>}
 </aside>
}
