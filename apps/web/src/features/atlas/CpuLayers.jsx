import { $t } from '@partscope/i18n'
import React from 'react'
import { ChevronDown, Cpu, Layers3, Minus, Plus } from 'lucide-react'
import './cpu-layers.css'

export function SpreadControl({ amount, setAmount, cpu = false }) {
  const label = cpu ? '封装分解' : '分件展开'
  const set = (n) => setAmount(Math.min(100, Math.max(0, n)))
  return (
    <div
      role="group"
      aria-label={$t(label)}
      className={'cpuLayers frosted spreadLayers' + (cpu ? '' : ' timedSpread')}
    >
      <Layers3 aria-hidden="true" />
      <span>{$t("分解")}</span>
      <button type="button" aria-label={$t("收拢一档")} disabled={amount === 0} onClick={() => set(amount - 10)}>
        <Minus />
      </button>
      <input
        aria-label={$t(label + '程度')}
        aria-valuetext={$t(amount + '%')}
        type="range"
        min="0"
        max="100"
        step="1"
        value={amount}
        onChange={(e) => set(e.target.valueAsNumber)}
        style={{ '--spread': amount + '%' }}
      />
      <button type="button" aria-label={$t("展开一档")} disabled={amount === 100} onClick={() => set(amount + 10)}>
        <Plus />
      </button>
      <output>{$t(amount)}%</output>
    </div>
  )
}

// Use the same part indices as the inspector. Selecting a buried die applies
// its authored cutaway, including any overlying die and bonding material.
export function CpuLayers({ dies, pick, amount, setAmount, exploded }) {
  if (exploded) return <SpreadControl amount={amount} setAmount={setAmount} cpu />
  const labels = dies.map((d) => d.label.split(' · ')[0])
  const inline =
    labels.length <= 3 && new Set(labels).size === labels.length && labels.every((s) => s.length <= 16)
  return (
    <div
      role="group"
      aria-label={$t("封装芯粒")}
      className={'cpuLayers frosted chipLayers' + (inline ? ' compactDies' : '')}
    >
      <Cpu aria-hidden="true" />
      {inline && (
        <div className="chipChoices">
          {dies.map((d, i) => (
            <button
              type="button"
              key={d.id}
              title={$t(d.label)}
              aria-label={$t('芯粒特写 · ' + d.label)}
              onClick={() => pick(d.index)}
            >
              {$t(labels[i])}
            </button>
          ))}
        </div>
      )}
      <label className="chipPicker">
        <select
          aria-label={$t("选择芯粒特写")}
          value=""
          onChange={(e) => {
            if (e.target.value !== '') pick(Number(e.target.value))
          }}
        >
          <option value="" disabled>
            {$t("芯粒特写 ·")} {dies.length} {$t("枚")}
          </option>
          {dies.map((d) => (
            <option key={d.id} value={d.index}>
              {$t(d.label)}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" />
      </label>
    </div>
  )
}
