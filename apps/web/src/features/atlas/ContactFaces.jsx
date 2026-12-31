import { $t, msgText } from '@partscope/i18n'
import React from 'react'
import './contact-faces.css'

export const contactGauge=assembly=>assembly?.receipt?.gauges?.find(g=>
 ['m2-m','m2-bm'].includes(g.type)&&g.faces?.front?.count+g.faces?.back?.count===g.contacts
)
const mm=n=>n.toFixed(2)
const dim=([lo,hi])=>mm(lo)===mm(hi)?mm(lo):mm(lo)+'–'+mm(hi)
export function ContactFaces({gauge,face,onFace}){
 const current=gauge.faces[face]
 return <div className="contactFaces">
  <div role="group" aria-label={msgText('atlas.toggleEdgeConnectorDetail')}>
   {['front','back'].map(key=>{
    const title=key==='front'?'正面':'背面'
    return <button type="button" key={key} aria-pressed={key===face} aria-label={msgText('phrases.contact', title)} onClick={()=>onFace(key)}>
     <span>{$t(title)}</span><b>{$t(gauge.faces[key].count)} {msgText('atlas.contacts')}</b>
    </button>
   })}
  </div>
  <div aria-live="polite" className="contactDims">
   <span>{msgText('atlas.boardEdgeToInnerEnd')} <b>{$t(dim(current.depth))} mm</b></span>
   <span>{msgText('atlas.visiblePlating')} <b>{$t(dim(current.visible))} mm</b></span>
   <div style={{display:'flex',flexBasis:'100%',justifyContent:'space-between',gap:8,flexWrap:'wrap'}}>
    <span>{(face==='front'?msgText('atlas.oddPins'):msgText('atlas.evenPins'))}</span>
    {gauge.type==='m2-bm'&&<span>{msgText('atlas.bKey')} <b>12–19</b></span>}
    <span>{msgText('atlas.mKey')} <b>59–66</b></span>
   </div>
  </div>
 </div>
}
