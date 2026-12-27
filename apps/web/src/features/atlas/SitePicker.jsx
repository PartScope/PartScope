import { $t } from '@partscope/i18n'
import React from 'react'
import {ChevronLeft,ChevronRight,FlipHorizontal2} from 'lucide-react'

// Stable ordinal navigation is deliberately separate from reference
// designators. Where the component side is known, all labels say which
// side is being read. Never infer channel, rank or die number from XY.
export function SitePicker({group,site,part,pick}){
 const vacancy=group.role==='vacancy'
 const list=group.items
 const idx=site?site.n-1:-1
 const firstFace=list.findIndex(s=>s.part===part)
 const back=(site||list[firstFace])?.back
 const face=list.filter(s=>s.back===back)
 const other=list.filter(s=>s.back!==back)
 const to=slot=>pick(slot.part,'',slot.n)
 const change=dir=>{
  const next=idx<0?(dir===1?firstFace:face.at(-1).n-1):(idx+dir+list.length)%list.length
  to(list[next])
 }
 return <div className="siteNav" role="group" aria-label={$t("逐颗查看")}>
   <button className="siteGroup" aria-pressed={!site} title={$t("返回分组特写")} onClick={()=>pick(part)}>{$t("整组")}</button>
   {other.length?<button className="siteFlip" aria-label={$t('翻到'+(back?'正面':'背面')+group.name)} title={$t('查看'+(back?'正面':'背面')+'的 '+other.length+(vacancy?' 组':' 颗'))}
    onClick={()=>to(other[(site?.faceIndex||1)-1]||other[0])}><FlipHorizontal2/>{$t(back?'背面':'正面')}</button>:<span>{$t(back?'背面':'正面')}</span>}
   <button type="button" className="jumpSite" title={$t(vacancy?'上一个焊位':'上一颗')} aria-label={$t(vacancy?'上一个焊位':'上一颗')} onClick={()=>change(-1)}><ChevronLeft/></button>
   <div className="siteNumbers">
    {face.map(s=><button type="button" aria-label={$t(s.name)} title={$t(s.name)} key={s.n} data-seq={s.n} aria-pressed={s.n===site?.n} onClick={()=>to(s)}>{$t(s.faceIndex)}</button>)}
   </div>
   <button type="button" className="jumpSite" title={$t(vacancy?'下一个焊位':'下一颗')} aria-label={$t(vacancy?'下一个焊位':'下一颗')} onClick={()=>change(1)}><ChevronRight/></button>
 </div>
}
