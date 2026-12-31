import { $t, msgText } from '@partscope/i18n'
import React from 'react'

export function EmitterMap({layout,width,pick,spot,inspect,asControl=false}){
 const emitters=layout?.surfaces.filter(s=>s.kind==='led')
 if(!emitters?.length||!width)return null
 const chosen=emitters.find(s=>s.part===spot)
 return <section className={'emitter-map'+(asControl?' integrated':'')} aria-label={$t(layout.reference||'实际灯珠位置')}>
  <header>{asControl?<span>{$t(layout.reference||'灯珠位置')} · {emitters.length} {msgText('atlas.leds')}</span>:<button type="button" onClick={()=>pick(null)} aria-pressed={!chosen}>{$t(layout.reference||'全部灯珠')}</button>}
   <span>{(chosen?msgText('phrases.mmRegion', ((chosen.side==='back'?msgText('builder.back'):msgText('atlas.front'))), chosen.x.toFixed(1), (chosen.index+1)):msgText('atlas.frontCoordinatesFromLeftEdge'))}</span>
  </header>
  {['front','back'].map(side=>{
   const items=emitters.filter(s=>s.side===side).sort((a,b)=>a.x-b.x)
   if(!items.length)return null
   return <div key={side}><small>{(side==='front'?msgText('atlas.front'):msgText('builder.back'))}</small><div className="emitter-lane">{items.map(s=>{
    const desc=(side==='front'?'正面':'背面')+' '+s.x.toFixed(1)+' mm · 第 '+(s.index+1)+' 区'
    return <button key={s.part} type="button" title={$t(desc)} aria-label={$t(desc)} data-emitter={s.part} aria-pressed={spot===s.part} style={{left:(s.x/width*100)+'%'}}
     onClick={()=>{inspect(null);pick(spot===s.part?null:s)}} onPointerEnter={e=>{if(e.pointerType==='mouse')inspect({group:s.group,index:s.index})}}
     onPointerLeave={()=>inspect(null)} onFocus={e=>{if(e.target.matches(':focus-visible'))inspect({group:s.group,index:s.index})}} onBlur={()=>inspect(null)}>
      {$t(s.index+1)}
    </button>
   })}</div></div>
  })}
 </section>
}
