// SPDX-License-Identifier: AGPL-3.0-only
import React from 'react'
import {RotateCw,Check} from 'lucide-react'
import {evaluate} from '@partscope/fit/selection'
import {blockedLoops,mountTrials} from './mount-trial.js'

function pumpDirection(cooler,turn,t){
 const [x,y]=cooler.contact||[0,0]
 const ports=cooler.radiator.hoses||[]
 const dx=ports.reduce((sum,q)=>sum+(q.from?q.from[0]-x:0),0)
 const dy=ports.reduce((sum,q)=>sum+(q.from?q.from[1]-y:0),0)
 if(!dx&&!dy)return t('冷头','Pump')+' '+turn*90+'°'
 const n=(Math.round(Math.atan2(dy,dx)*2/Math.PI)+turn+4)%4
 return [t('冷头朝内存','Pump toward RAM'),t('冷头朝上','Pump up'),t('冷头朝后板','Pump toward rear I/O'),t('冷头朝显卡','Pump toward GPU')][n]
}

export default function MountSuggestions({config,index,report,result,wiring,disabled,t}){
 const target=blockedLoops(result,report)
 if(!target)return null
 const {pending,search,tryMounts,acceptMount,cancel}=wiring
 const run=()=>{
  const seats=report.memorySeats&&JSON.parse(report.memorySeats)
  tryMounts(mountTrials(config,result,report,candidate=>evaluate(index,candidate,seats)))
 }
 const found=search?.found
 const changes=found&&[
  found.turn!=null&&pumpDirection(result.v.cooler,found.turn,t),
  found.radiator&&t('CPU 冷排调转 180°','Rotate CPU radiator 180°'),
  found.gpu&&t('显卡冷排调转 180°','Rotate GPU radiator 180°'),
 ].filter(Boolean).join(' · ')
 const count=(report.hoses?.length||0)+(report.wires?.length||0)
 return <div className="mountSuggestions" data-found={!!found}>
  <div aria-live="polite">
   {!search?<><strong>{t('水管未接通','Hoses disconnected')}</strong>
    <p>{t('保留硬件和安装位，试算其他出管方向。采用后才会保存。','Try another outlet direction with the same parts and mounts. Save only if you accept.')}</p></>:
    pending?<><strong>{t('正在试装','Checking orientation')} {search.position+1} / {search.options.length}</strong>
     <p>{t('画面为临时试装，原方案已保留。','Previewing a trial. Your original build is unchanged.')}</p></>:
    found?<><strong><Check size={14} aria-hidden="true"/>{t('新方向可接通全部 ','All ')}{count}{t(' 条管线',' connections fit')}</strong>
     <p>{changes}</p></>:
    <p>{search.options.length?t('其他方向也有冲突，已保留原方案。','Other orientations still conflict. Original plan kept.'):
     t('当前安装位没有其他可试装的方向。','No other orientation fits this mount.')}</p>}
  </div>
  <div className="mountActions">
   {!search?<button type="button" onClick={run} disabled={disabled}><RotateCw size={14} aria-hidden="true"/>{t('试算其他方向','Try other orientations')}</button>:
    <>{found&&<button type="button" disabled={disabled} onClick={acceptMount}>{t('采用此方向','Use orientation')}</button>}
     <button type="button" onClick={cancel}>{pending?t('停止试算','Stop'):found?t('保留原方案','Keep original'):t('关闭','Dismiss')}</button></>}
  </div>
 </div>
}
