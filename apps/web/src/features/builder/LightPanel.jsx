import { $t } from '@partscope/i18n'
import React from 'react'
import { Aperture, CirclePower, Link2, Link2Off, Pause, Play, RotateCcw, ArrowLeftRight } from 'lucide-react'
import { title } from '@partscope/fit/inventory'
import { basisWords } from '@partscope/renderer/studio/rgb-atlas'
import { effects, motion } from '@partscope/renderer/studio/rgb-preset'
import { connection,studioPreset } from '@partscope/renderer/assembly/sync'
import {PixelEditor,usePixelScreen} from '../PixelDisplay.jsx'
import './light-panel.css'

function Range({label,value,min=0,max=100,step=1,onChange,unit='%'}) {
  return <label className="lightTrack">
   {$t(label)}<input type="range" aria-label={$t(label)} min={min} max={max} step={step} value={value} onChange={e=>onChange(+e.target.value)}/>
   <output>{$t(value)}{$t(unit)}</output>
  </label>
}
function Ink({label,color,change}){
 return <label className="studioInk" title={$t(label)}>
   <i style={{background:color}}/><b>{color.toUpperCase()}</b>
   <input type="color" value={color} aria-label={$t(label)} onChange={e=>change(e.target.value)}/>
 </label>
}
function Device({device:d,state,adjust}){
 const mode=connection(state,d.id)
 const set=value=>{
   const devices={...state.devices}
   if(value==='sync')delete devices[d.id]
   else devices[d.id]=value
   adjust({devices})
 }
 return <li data-lamp={d.role} data-routing={mode}>
   <div>
    <b>{$t(title[d.role])}{$t(d.count>1?' × '+d.count:'')}</b>
    <span title={$t(d.name)}>{$t(d.name)}</span>
    <select aria-label={$t(title[d.role]+'灯光')} value={mode} onChange={e=>set(e.target.value)}>
      {state.sync&&<option value="sync">{$t("同步")}</option>}
      <option value="local">{$t("单件")}</option><option value="off">{$t("关闭")}</option>
    </select>
   </div>
   <details><summary>{$t([basisWords[d.basis], d.summary].filter(Boolean).join(' · ')||'查看灯区')}</summary>
     <p>{$t(d.groups.map(g=>g.name+(g.count?' × '+g.count:'')).join(' / '))}</p>
     {d.notes&&<p>{$t(d.notes)}</p>}
   </details>
 </li>
}

export default function LightPanel({studio:s, report, result,config,adjust,setCheck}){
 const current=report?.config===config
 const list=current?report.devices:[]
 const actual=list.filter(d=>d.profile)
 const links=actual.filter(d=>connection(s,d.id)==='sync')
 const pixel=usePixelScreen(config.chassis,result.v.chassis?.pixelDisplay)
 const active=s.power&&s.brightness&&links.length>0
 const spare=Object.keys(result.rows).filter(role=>result.rows[role]&&
   !actual.some(d=>d.role===role)&&!report?.waiting?.includes(role))
 const isPlaying=motion(s.mode)
 const dual=['flow','gradient','chase'].includes(s.mode)
 const changed=Object.keys(s.devices).length>0
 return <section aria-label={$t("整机影棚")} className="benchStudio">
  <div className="lightPart">
   <div className="lightHeading">
     <h3><i className="rgbSeal"/>{$t("神光同步")}</h3>
     <button className="lightPower" role="switch" aria-label={$t("整机灯光总开关")} aria-checked={s.power} onClick={()=>adjust({power:!s.power})}><CirclePower/>{$t(s.power?'开启':'关闭')}</button>
   </div>
   <div className="routeMode">
     <button aria-pressed={s.sync} onClick={()=>adjust({sync:true})}><Link2/>{$t("整机同步")}</button>
     <button aria-pressed={!s.sync} onClick={()=>adjust({sync:false})}><Link2Off/>{$t("沿用单件")}</button>
   </div>
   <p className="studioHint" aria-live="polite">{$t(!current||report.waiting.length?'正在识别已装入的灯区…':!actual.length?'已装入的配件没有可调灯区。':!s.power?'已关闭所有接入的模拟灯区。':!s.sync?'跟随图鉴中各单件的灯效和分区。':links.length?links.length+' 类配件同步 · '+links.map(d=>title[d.role]).join('、'):'在下方把设备设为「同步」。')}</p>
   {actual.length>0&&<>
    {s.sync&&<fieldset disabled={!s.power} className="lightStyles">
      <div className="modes">{['solid','gradient','breath','flow','spectrum','chase','native'].map(mode=>
       <button key={mode} aria-pressed={s.mode===mode} onClick={()=>adjust({mode,paused:false})}>{$t(effects[mode])}</button>)}
       <button title={$t("重置灯效和配色")} aria-label={$t("重置灯效和配色")} onClick={()=>{const {mode,from,to,speed,reverse,paused,bloom,brightness}=studioPreset();adjust({mode,from,to,speed,reverse,paused,bloom,brightness})}}><RotateCcw/></button></div>
      {!['native','spectrum'].includes(s.mode)&&<div className="studioDye">
       <Ink label="灯光主色" color={s.from} change={from=>adjust({from})}/>
       {dual&&<><button title={$t("交换两端颜色")} onClick={()=>adjust({from:s.to,to:s.from})}><ArrowLeftRight/></button>
       <Ink label="灯光辅色" color={s.to} change={to=>adjust({to})}/></>}
       {!dual&&['#ff4f54','#ffbf5c','#f8faff','#27ffcb','#4585ff','#ab6dff'].map(c=><button key={c} aria-label={$t('选择 '+c)} className="quickDye" style={{'--dye':c}} onClick={()=>adjust({from:c})}/>)}
      </div>}
    </fieldset>}
    <Range label="亮度" value={s.brightness} onChange={brightness=>adjust({brightness})}/>
    <Range label="溢光" value={s.bloom} max={150} onChange={bloom=>adjust({bloom})}/>
    {s.sync&&isPlaying&&<><Range label="速度" value={s.speed} min={10} max={200} onChange={speed=>adjust({speed})}/>
    <div className="lightPlay">
      <button disabled={!active} onClick={()=>adjust({paused:!s.paused})}>{s.paused?<Play/>:<Pause/>}{$t(s.paused?'继续':'暂停')}</button>
      {s.mode!=='breath'&&<button aria-pressed={s.reverse} onClick={()=>adjust({reverse:!s.reverse})}><ArrowLeftRight/>{$t("反向")}</button>}
    </div></>}
   </>}
  </div>
  {pixel&&<div className="lightPart"><PixelEditor key={config.chassis} master={s.power} screen={pixel}/></div>}
  <div className="lightPart">
   <div className="lightHeading"><h3>{$t("已装配件")} <small>{actual.length} {$t("类可调")}</small></h3>
     {changed&&<button onClick={()=>adjust({devices:{},sync:true})}>{$t("恢复同步")}</button>}</div>
   {!!actual.length&&<ul className="lightingDevices">{actual.map(d=><Device key={d.role} device={d} state={s} adjust={adjust}/>)}</ul>}
   {!!spare.length&&<details className="spareParts"><summary>{$t("未接入灯效 ·")} {spare.length} {$t("类")}</summary>
   {spare.map(role=>{
     const row=result.rows[role]
     const why=result.unplaced.has(role)?'未安装':report?.bad.includes(role)?'加载失败':list.some(d=>d.role===role)?'无可调灯区数据':report?.proxies.includes(role)?'仅尺寸参考':'当前视图未装入'
     return <p key={role} title={$t(row.name)}><span>{$t(title[role])} · {$t(row.name)}</span><b>{$t(why)}</b></p>
   })}</details>}
  </div>
  <div className="lightPart">
   <div className="lightHeading"><h3><Aperture/>{$t("摄影棚")}</h3><button onClick={()=>adjust({ev:0,yaw:0})}>{$t("重置布光")}</button></div>
   <div className="routeMode">{[['studio','原模影棚'],['compact','轻量预览']].map(([id,label])=><button key={id} aria-pressed={s.quality===id} onClick={()=>adjust({quality:id})}>{$t(label)}</button>)}</div>
   <Range label="曝光" min={-1.5} max={1.5} step={0.1} unit=" EV" value={s.ev} onChange={ev=>adjust({ev})}/>
   <Range label="光位" min={-180} max={180} unit="°" value={s.yaw} onChange={yaw=>adjust({yaw})}/>
   <p className="studioHint">{$t(s.quality==='studio'?'原始模型 · 斜视 65 mm · 正视与测量为平行投影。':'优先简化网格，保留灯区原模，关闭屏幕空间遮蔽和反弹光。')}{$t("切换画质会重新载入场景。")}</p>
  </div>
  <p className="studioFoot">{$t("仅网页模拟，偏好保存在本机。整机设置不会改写图鉴的单件配色。")}</p>
  <button className="backToView" onClick={()=>setCheck(false)}>{$t("返回试装")}</button>
 </section>
}
