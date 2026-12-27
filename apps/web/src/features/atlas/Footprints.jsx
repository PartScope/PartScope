import { $t } from '@partscope/i18n'
import React from 'react'
import {driveOptions,sizeText,accepts,widthOf,lengthOf,channelLabel,sataLabel} from '@partscope/renderer/boards/board'
import {indexFor} from '@partscope/renderer/boards'
import {X,ArrowLeft} from 'lucide-react'
import {MapButton} from './Fabric.jsx'
import {PartEye} from './PartVisibility.jsx'

export function Footprints({visibility,selected,mode,focus,select,single,length,setLength,tracking,channel,setChannel,session,onTrace,onMap,diagram}){
 const m2=mode==='m2',ram=mode==='dimm'
 const {def,edges}=session
 const slots=m2?def.drives.filter(c=>!single||single.name===c.name):(ram?def.memory.slots:def.sataNames).map(name=>({name}))
 const sizes=m2?driveOptions(def,single):[]
 const shown=m2?slots.filter(c=>accepts(c,length)):[]
 return <>
  <svg className="footprints" aria-label={$t("插座与安装区域")} style={{visibility:diagram?'hidden':''}}>
   {slots.map((c,i)=><g key={c.name} data-foot={m2?c.n:i} className="foot" style={{display:m2&&!shown.includes(c)?'none':'',opacity:tracking&&((ram&&channel&&channel!==c.name[0])||(m2&&edges[c.key]?.off))?.54:1}}>
    {m2&&<>
     <polygon className="drive"/>
     {c.lengths.map(mm=><g key={mm} className="lengthLine" data-mm={mm} style={{display:length&&mm!==lengthOf(length)?'none':''}}>
       <line/><circle r="3.6"/><text textAnchor="middle">{$t(String(widthOf(length))+mm)}</text>
     </g>)}
    </>}
    <polygon className="socket"/>
    <g className="socketTag" role={m2&&!single||ram&&tracking?'button':undefined} tabIndex={m2&&!single||ram&&tracking?0:undefined}
      aria-label={$t(m2&&!single?'查看 '+c.name+' 特写':ram&&tracking?'追踪 '+c.name:undefined)}
      onKeyDown={e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();e.currentTarget.dispatchEvent(new MouseEvent('click',{bubbles:true}))}}}
      onClick={()=>{if(m2&&!single)select(indexFor(def,c.part));if(ram&&tracking)setChannel(channel===c.name[0]?'':c.name[0])}}>
     <rect x={c.name.length>6?-36:-25} y="-11.5" width={c.name.length>6?72:50} height="23" rx="5"/><text y="4" textAnchor="middle">{$t(c.name)}</text>
    </g>
   </g>)}
  </svg>
  {!tracking&&!diagram&&<section className="frosted groupGuide" aria-label={$t("接口分布")}>
   <div className="groupTop">
    {single&&<button className="returnGroup" onClick={()=>select(indexFor(def,'m2all'))}><ArrowLeft/>{$t("全部插座")}</button>}
    <b>{$t(single?single.name:m2?'M.2 安装区':ram?(def.memory.generation||'DDR5')+' 内存插槽':'SATA 6 Gb/s')}</b>
    {single&&<button className="returnGroup refocus" onClick={focus}>{$t("特写")}</button>}
    <PartEye visibility={visibility} index={selected} caption/>
    <MapButton onClick={onMap}/>
    <button className="returnGroup" onClick={onTrace}>{$t("追踪通道")}</button>
    <span>{$t(m2?length?shown.length+' 个匹配':'共 '+slots.length+' 个':ram?slots.length+' 条 · '+channelLabel(def.memory):slots.length+' 个 · '+sataLabel(def))}</span>
    {m2&&def.storageRef&&<a href={def.storageRef[1]} target="_blank" rel="noreferrer">{$t("手册 p.")}{$t(def.storageRef[0])}</a>}
    <button className="closeGroup" aria-label={$t("关闭标注")} onClick={()=>select(-1)}><X/></button>
   </div>
   {m2?<><div className="sizes">{[0,...sizes].map(mm=><button key={mm} aria-pressed={length===mm} onClick={()=>setLength(mm)}>{$t(sizeText(mm))}</button>)}</div>
    <p>{$t(single?def.parts[indexFor(def,single.part)].description:length?widthOf(length)+' × '+lengthOf(length)+' mm　·　'+shown.map(c=>c.name).join(' / '):'选择长度查看兼容插槽，点击编号可查看单个插座。')}</p></>:<p>{$t(ram?def.memory.description:def.notes.sata||'每个端口有一组 7 针触片。编号仅表示视图中的位置。')}</p>}
  </section>}
 </>
}
