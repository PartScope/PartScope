import { $t } from '@partscope/i18n'
import React from 'react'
import {Fan, Layers2} from 'lucide-react'
import './cooling.css'

export function CoolingDock({inserts,installed,choose,spinning,pace,setPace,hubs}) {
 const fastest=hubs?.find(h=>h.rpm)?.rpm
 return <div className="coolingDock frosted">
  {installed&&<div role="group" aria-label={$t(inserts.label)}>
    <span><Layers2 size={15}/>{$t(inserts.label)}</span>
    {inserts.options.map(option=><button key={option.id} data-insert-id={option.id} aria-pressed={option.id===installed.id}
      onClick={()=>choose(option.id)}>{$t(option.label)}</button>)}
   </div>}
   {spinning&&<div role="group" aria-label={$t("叶轮慢放速度")}>
    <span><Fan size={15}/>{$t("慢放速度")}</span>
    {[.25,.5,1].map(n=><button key={n} onClick={()=>setPace(n)} aria-pressed={n===pace}>{n}×</button>)}
    <small>{$t(fastest?'风扇标称上限 '+fastest+' rpm':'转速示意')}</small>
   </div>}
 </div>
}
