import { $t } from '@partscope/i18n'
import React from 'react'

const offsetText = n => n ? (n > 0 ? '+' : '') + n + ' mm' : '居中'
function holes(option) {
  return (option.slots ? option.slots.join(' / ') + ' 号孔 · ' : '') + offsetText(option.offset)
}

export default function MemoryPicker({result,config,edit}) {
  const {v:{memory,board},fit} = result
  const rack = fit.memoryBridge
  const pair = fit.pairSlots?.findIndex(p => p.every(id => fit.dimm.includes(id)))
  const option = config.memoryBridge
  const select = (event) => {
    const value = event.target.value
    edit({memoryBridge:value === '' ? undefined : value === 'off' ? value : Number(value)})
  }
  return <div className="fitOptions">
    <span>{$t("安装数量")}</span>
    {[1,2,4,6,8].filter(n=>n===fit.count||(n<=(board?.positions||2)&&(n!==6||board?.six?.length===6))).map(n=>
      <button key={n} aria-pressed={fit.count===n}
        onClick={()=>edit({count:n,dimmSlot:undefined,dimmPair:undefined,memoryBridge:undefined})}>
        {n} {$t("条 ·")} {n*memory.gb} GB
      </button>)}
    {fit.singleSlots?.length>1&&<label>{$t("单条位置")}<select aria-label={$t("单条位置")} value={fit.dimm[0]}
      onChange={e=>edit({dimmSlot:e.target.value===board.one[0]?undefined:e.target.value})}>
      {fit.singleSlots.map(slot=><option key={slot} value={slot}>
        {$t(slot+(board.onePreferred===false?'':slot===board.one[0]?' · 手册优先':' · 机械试装'))}
      </option>)}
    </select></label>}
    {fit.pairSlots && <label>{$t("双条位置")}<select aria-label={$t("双条位置")} value={pair}
      onChange={e=>edit({dimmPair:+e.target.value?fit.pairSlots[+e.target.value]:undefined,
        memoryBridge:option==='off'?'off':undefined})}>
      {fit.pairSlots.map((p,i)=><option key={i} value={i}>
        {$t(p.join(' + '))}{$t(!i?' · 推荐':board.pairOptions?.some(a=>p.every(id=>a.includes(id)))?'':' · 机械试装')}
      </option>)}
    </select></label>}
    {fit.dimm&&!fit.pairSlots&&<small>
      {$t(fit.otherSlot?'仅看间距，单条应优先安装 '+board.one[0]:
        (fit.dimm.length===1&&board.onePreferred===false?'已选 ':'推荐 ')+fit.dimm.join(' + '))}
    </small>}
    {memory.bridge && rack && <>
      {fit.count===2 && <label>{$t("内存散热架")}<select aria-label={$t("内存散热架")} value={option??''} onChange={select}>
        <option value="">{$t("自动选孔")}{$t(rack.active && option==null?' · '+offsetText(rack.selected.offset):'')}</option>
        {rack.options.map(o=><option key={o.index} value={o.index}>{$t(holes(o))}{$t(o.hits.length?' · 核对净空':'')}</option>)}
        {Number.isInteger(option) && !rack.options.some(o=>o.index===option) &&
          <option value={option} disabled>{$t("原孔位不可用")}</option>}
        <option value="off">{$t("拆下散热架")}</option>
      </select></label>}
      <small>{$t(rack.active ? (rack.estimated?'估算槽距 ':'槽距 ')+rack.pitch+' mm · '+holes(rack.selected)+' · 含架高 '+rack.height+' mm'
        : rack.reason+(rack.pending?'':'单条高 '+memory.height+' mm'))}</small>
      {rack.removed?.length>0&&<small>{$t("已取下主板原装内存风扇，拆架后恢复。")}</small>}
    </>}
  </div>
}
