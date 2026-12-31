import { $t, msgText } from '@partscope/i18n'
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
  <svg className="footprints" aria-label={msgText('atlas.socketsAndMountingAreas')} style={{visibility:diagram?'hidden':''}}>
   {slots.map((c,i)=><g key={c.name} data-foot={m2?c.n:i} className="foot" style={{display:m2&&!shown.includes(c)?'none':'',opacity:tracking&&((ram&&channel&&channel!==c.name[0])||(m2&&edges[c.key]?.off))?.54:1}}>
    {m2&&<>
     <polygon className="drive"/>
     {c.lengths.map(mm=><g key={mm} className="lengthLine" data-mm={mm} style={{display:length&&mm!==lengthOf(length)?'none':''}}>
       <line/><circle r="3.6"/><text textAnchor="middle">{$t(String(widthOf(length))+mm)}</text>
     </g>)}
    </>}
    <polygon className="socket"/>
    <g className="socketTag" role={m2&&!single||ram&&tracking?'button':undefined} tabIndex={m2&&!single||ram&&tracking?0:undefined}
      aria-label={(m2&&!single?msgText('phrases.viewCloseUp', c.name):(ram&&tracking?msgText('phrases.trace', c.name):$t(undefined)))}
      onKeyDown={e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();e.currentTarget.dispatchEvent(new MouseEvent('click',{bubbles:true}))}}}
      onClick={()=>{if(m2&&!single)select(indexFor(def,c.part));if(ram&&tracking)setChannel(channel===c.name[0]?'':c.name[0])}}>
     <rect x={c.name.length>6?-36:-25} y="-11.5" width={c.name.length>6?72:50} height="23" rx="5"/><text y="4" textAnchor="middle">{$t(c.name)}</text>
    </g>
   </g>)}
  </svg>
  {!tracking&&!diagram&&<section className="frosted groupGuide" aria-label={msgText('atlas.connectorLayout')}>
   <div className="groupTop">
    {single&&<button className="returnGroup" onClick={()=>select(indexFor(def,'m2all'))}><ArrowLeft/>{msgText('atlas.allSockets')}</button>}
    <b>{(single?$t(single.name):(m2?msgText('atlas.m2Mounts'):(ram?msgText('phrases.memorySlots2', (def.memory.generation||'DDR5')):$t('SATA 6 Gb/s'))))}</b>
    {single&&<button className="returnGroup refocus" onClick={focus}>{msgText('atlas.closeUp')}</button>}
    <PartEye visibility={visibility} index={selected} caption/>
    <MapButton onClick={onMap}/>
    <button className="returnGroup" onClick={onTrace}>{msgText('atlas.traceLanes2')}</button>
    <span>{(m2?(length?msgText('phrases.matches', shown.length):msgText('phrases.total', slots.length)):(ram?msgText('phrases.sticks', slots.length, channelLabel(def.memory)):msgText('phrases.value', slots.length, sataLabel(def))))}</span>
    {m2&&def.storageRef&&<a href={def.storageRef[1]} target="_blank" rel="noreferrer">{msgText('atlas.manualP')}{$t(def.storageRef[0])}</a>}
    <button className="closeGroup" aria-label={msgText('atlas.hideLabels')} onClick={()=>select(-1)}><X/></button>
   </div>
   {m2?<><div className="sizes">{[0,...sizes].map(mm=><button key={mm} aria-pressed={length===mm} onClick={()=>setLength(mm)}>{$t(sizeText(mm))}</button>)}</div>
    <p>{(single?$t(def.parts[indexFor(def,single.part)].description):(length?$t(widthOf(length)+' × '+lengthOf(length)+' mm　·　'+shown.map(c=>c.name).join(' / ')):msgText('atlas.selectALengthToFindCompatibleSlots')))}</p></>:<p>{$t(ram?def.memory.description:def.notes.sata||'每个端口有一组 7 针触片。编号仅表示视图中的位置。')}</p>}
  </section>}
 </>
}
