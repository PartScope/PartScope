import React from 'react'
import {LampDesk,RotateCw,Pause} from 'lucide-react'

export function FanControl({f,limit,change,enabled,toggle,lit,setLit,selected}){
 if(!f)return null
 if(f.rgb&&(selected===7||selected===8)){
  return <div className="fanControl lightToggle">
   <button aria-pressed={lit} onClick={()=>setLit(!lit)}><LampDesk/>{lit?'关闭灯效':'开启灯效'}</button>
   <span>{selected===7?'中心镜':'侧镜'} · {lit?'通电':'熄灯'}</span>
  </div>
 }
 const rows=f.modes||f.curve
 if(!rows||!(f.selector||selected===1||selected===7))return null
 const [label,speed,flow,pressure]=rows[limit]
 return <section className="fanControl" data-speed={speed}>
   {f.modes?<div className="fanSettings" role="group" aria-label="限速档位">
     {rows.map(([preset],i)=><button key={preset} aria-pressed={i===limit} onClick={()=>change(i)}>{preset}</button>)}
   </div>:<label className="fanCurve"><span>PWM {speed?label:'0%'}</span>
     <input type="range" min="0" max={rows.length-1} value={limit} aria-label="PWM 占空比" aria-valuetext={speed?label:'0%'} onChange={e=>change(+e.target.value)}/></label>}
   <div className="fanReadout"><output aria-live="polite">{speed} rpm</output>
    <span>{flow?flow+' CFM · '+pressure.toFixed(2)+' mmH₂O':f.curve?'规格书标定点':'最高转速'}</span>
    <button disabled={!speed} aria-pressed={enabled} onClick={toggle}>{enabled?<Pause/>:<RotateCw/>}{enabled?'暂停':'慢转'}</button>
   </div>
 </section>
}
