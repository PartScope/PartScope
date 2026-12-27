import React from 'react'
import { ChevronDown, Cpu, Layers3, Minus, Plus } from 'lucide-react'
import './cpu-layers.css'

export function SpreadControl({ amount, setAmount, cpu = false }) {
  const label = cpu ? '封装分解' : '分件展开'
  const set = (n) => setAmount(Math.min(100, Math.max(0, n)))
  return (
    <div
      role="group"
      aria-label={label}
      className={'cpuLayers frosted spreadLayers' + (cpu ? '' : ' timedSpread')}
    >
      <Layers3 aria-hidden="true" />
      <span>分解</span>
      <button type="button" aria-label="收拢一档" disabled={amount === 0} onClick={() => set(amount - 10)}>
        <Minus />
      </button>
      <input
        aria-label={label + '程度'}
        aria-valuetext={amount + '%'}
        type="range"
        min="0"
        max="100"
        step="1"
        value={amount}
        onChange={(e) => set(e.target.valueAsNumber)}
        style={{ '--spread': amount + '%' }}
      />
      <button type="button" aria-label="展开一档" disabled={amount === 100} onClick={() => set(amount + 10)}>
        <Plus />
      </button>
      <output>{amount}%</output>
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
      aria-label="封装芯粒"
      className={'cpuLayers frosted chipLayers' + (inline ? ' compactDies' : '')}
    >
      <Cpu aria-hidden="true" />
      {inline && (
        <div className="chipChoices">
          {dies.map((d, i) => (
            <button
              type="button"
              key={d.id}
              title={d.label}
              aria-label={'芯粒特写 · ' + d.label}
              onClick={() => pick(d.index)}
            >
              {labels[i]}
            </button>
          ))}
        </div>
      )}
      <label className="chipPicker">
        <select
          aria-label="选择芯粒特写"
          value=""
          onChange={(e) => {
            if (e.target.value !== '') pick(Number(e.target.value))
          }}
        >
          <option value="" disabled>
            芯粒特写 · {dies.length} 枚
          </option>
          {dies.map((d) => (
            <option key={d.id} value={d.index}>
              {d.label}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" />
      </label>
    </div>
  )
}
