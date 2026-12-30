// SPDX-License-Identifier: AGPL-3.0-only
import React from 'react'
import {RotateCw,Check} from 'lucide-react'
import {evaluate} from '@partscope/fit/selection'
import {splitterTrials} from './splitter-trial.js'
import {wiringLabel} from './wiring-text.js'
import {canMoveRadiator,railTrials} from './rail-trial.js'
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

function SplitterSuggestion({config,report,wiring,disabled,t}){
 const {pending,search,tryMounts,acceptMount,cancel}=wiring
 const options=React.useMemo(()=>splitterTrials(config,report),[config,report])
 if(!options.length)return null
 const found=search?.found
 const option=found||options[search?.position]||options[0]
 const {group,unknown}=option
 const describe=f=>wiringLabel(t,f.label||f.location,f.slot)+(f.slots?.length>1?' × '+f.slots.length:'')
 const rpm=group.members.find(f=>f.slot===group.tach)
 const exhausted=search&&!found&&!pending
 return <div className="mountSuggestions splitterSuggestion" data-found={!!found&&!unknown}>
  <div aria-live="polite">
   <strong>{!search?t('风扇接口不足','No spare fan header'):
     pending?t('正在试算分线器','Checking splitter')+' '+(search.position+1)+' / '+options.length:
     exhausted?t('仍有管线未接通','Some connections still blocked'):
     t('分线器方案几何可通','Splitter paths fit')}</strong>
   {exhausted?<p>{t('已保留原方案。可在「风扇接法」里调整接口。','Original plan kept. Adjust headers in Fans.')}</p>:<>
    <p>{group.members.map(describe).join(' + ')} → {t('双路分线器 ','2-way splitter ')}{group.id} → {group.header}</p>
    <p>{t('需另配分线器。','Separate splitter required. ')}
      {rpm&&t('测速来自','RPM from ')}{rpm&&describe(rpm)}{!unknown&&' · '+group.amps+' / '+group.capacity+' A'}</p>
    {unknown&&<p className="cableWarning">{t('额定电流未核实，请先核对风扇总电流和接口限值。','Current rating unknown. Verify total fan current and the header limit before use.')}</p>}
   </>}
  </div>
  <div className="mountActions">
   {!search?<button type="button" onClick={()=>tryMounts(options)} disabled={disabled}>{t('试算双路分线器','Try 2-way splitter')}</button>:
    <>{found&&<button type="button" disabled={disabled} onClick={acceptMount}>{t('采用分线器方案','Use splitter')}</button>}
    <button type="button" onClick={cancel}>{pending?t('停止试算','Stop'):found?t('保留原方案','Keep original'):t('关闭','Dismiss')}</button></>}
  </div>
 </div>
}

export default function MountSuggestions({config,index,report,result,wiring,disabled,t}){
 const target=blockedLoops(result,report)
 if(!target)return result.unplaced?.size||result.counts?.bad?null:<SplitterSuggestion {...{config,report,wiring,disabled,t}}/>
 const {pending,search,tryMounts,acceptMount,cancel}=wiring
 const moving=search?.mode==='rail'
 const movable=canMoveRadiator(result,target)
 const run=move=>{
  const seats=report.memorySeats&&JSON.parse(report.memorySeats)
  const make=move?railTrials:mountTrials
  tryMounts(make(config,result,report,candidate=>evaluate(index,candidate,seats)),move?'rail':'direction')
 }
 const found=search?.found
 const move=found?.move
 const changes=found&&[
  move&&[
   move.gpu?t('显卡冷排','GPU radiator'):t('CPU 冷排','CPU radiator'),
   move.change?t('改装到','move to')+' '+wiringLabel(t,move.label,move.id):
     t('沿轨偏移','rail offset')+' '+move.previous+' → '+move.offset+' mm'
  ].join(' '),
  found.turn!=null&&pumpDirection(result.v.cooler,found.turn,t),
  found.radiator&&t('CPU 冷排调转 180°','Rotate CPU radiator 180°'),
  found.gpu&&t('显卡冷排调转 180°','Rotate GPU radiator 180°'),
 ].filter(Boolean).join(' · ')
 const count=(report.hoses?.length||0)+(report.wires?.length||0)
 const more=movable&&!moving&&!found&&!pending
 return <div className="mountSuggestions" data-found={!!found}>
  <div aria-live="polite">
   {!search?<><strong>{t('水管未接通','Hoses disconnected')}</strong>
    <p>{movable?t('可在原位换向，或试算沿轨移动和其他兼容安装位。采用后才会保存。','Try another orientation, slide along the rail or check other mounts. Save only if you accept.'):
    t('保留硬件和安装位，试算其他出管方向。采用后才会保存。','Try another outlet direction with the same parts and mounts. Save only if you accept.')}</p></>:
    pending?<><strong>{moving?t('正在试装冷排位置','Checking mounts'):t('正在试装','Checking orientation')} {search.position+1} / {search.options.length}</strong>
     <p>{t('画面为临时试装，原方案已保留。','Previewing a trial. Your original build is unchanged.')}</p></>:
    found?<><strong><Check size={14} aria-hidden="true"/>{moving?t('新位置可接通全部 ','All '):t('新方向可接通全部 ','All ')}{count}{t(' 条管线',' connections fit')}</strong>
     <p>{changes}</p></>:
    moving?<p>{t('已试位置未能全部接通，原方案已保留。','No tested position fits all connections. Original plan kept.')}</p>:
    <p>{search.options.length?t('其他方向也有冲突，已保留原方案。','Other orientations still conflict. Original plan kept.'):
     t('当前安装位没有其他可试装的方向。','No other orientation fits this mount.')}</p>}
  </div>
  <div className="mountActions">
   {(!search||moving&&!pending&&!found)&&<button type="button" onClick={()=>run(false)} disabled={disabled}><RotateCw size={14} aria-hidden="true"/>{t('试算其他方向','Try other orientations')}</button>}
   {more&&<button type="button" onClick={()=>run(true)} disabled={disabled}>{t('试算冷排位置','Try radiator positions')}</button>}
   {found&&<button type="button" disabled={disabled} onClick={acceptMount}>{moving?t('采用此位置','Use position'):t('采用此方向','Use orientation')}</button>}
   {search&&<button type="button" onClick={cancel}>{pending?t('停止试算','Stop'):found?t('保留原方案','Keep original'):t('关闭','Dismiss')}</button>}
  </div>
 </div>
}
