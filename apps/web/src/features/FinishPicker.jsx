import { $t } from '@partscope/i18n'
import React from 'react'
import {selectFinish} from '@partscope/fit/finishes'
import './finishes.css'
export default function FinishPicker({spec,value,change,place='',mixed=false,title='配色'}){
 const current=selectFinish(spec,value)
 if(!current)return null
 return <div role="group" aria-label={$t(title)} className={'finishPicker '+place}>
   <span>{$t(title)}</span>
   {spec.options.map(o=><button type="button" key={o.id} data-finish={o.id} aria-pressed={!mixed&&current===o}
    title={$t(o.preview?o.label+' · 外观预览，未确认零售版本':o.label)} onClick={()=>change(o.id)}>
    <i style={{backgroundColor:o.swatch}}/>{$t(o.label)}{o.preview&&<small>{$t("预览")}</small>}
   </button>)}
  </div>
}
