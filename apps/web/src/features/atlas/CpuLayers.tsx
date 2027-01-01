import { $t, msgText } from '@partscope/i18n'
import { ChevronDown, Cpu, Layers3, Minus, Plus } from 'lucide-react'
import './cpu-layers.css'

type SpreadProps = { amount: number; setAmount: (amount: number) => void; cpu?: boolean }
export function SpreadControl({ amount, setAmount, cpu = false }: SpreadProps) {
  const label = cpu ? '封装分解' : '分件展开'
  const set = (n: number) => setAmount(Math.min(100, Math.max(0, n)))
  return (
    <div
      role="group"
      aria-label={$t(label)}
      className={'cpuLayers frosted spreadLayers' + (cpu ? '' : ' timedSpread')}
    >
      <Layers3 aria-hidden="true" />
      <span>{msgText('builder.explode')}</span>
      <button
        type="button"
        aria-label={msgText('atlas.collapseOneStep')}
        disabled={amount === 0}
        onClick={() => set(amount - 10)}
      >
        <Minus />
      </button>
      <input
        aria-label={msgText('phrases.level', label)}
        aria-valuetext={$t(amount + '%')}
        type="range"
        min="0"
        max="100"
        step="1"
        value={amount}
        onChange={(e) => set(e.target.valueAsNumber)}
        style={{ '--spread': amount + '%' }}
      />
      <button
        type="button"
        aria-label={msgText('atlas.expandOneStep')}
        disabled={amount === 100}
        onClick={() => set(amount + 10)}
      >
        <Plus />
      </button>
      <output>{$t(amount)}%</output>
    </div>
  )
}

// Use the same part indices as the inspector. Selecting a buried die applies
// its authored cutaway, including any overlying die and bonding material.
export function CpuLayers({
  dies,
  pick,
  amount,
  setAmount,
  exploded,
}: SpreadProps & {
  dies: { label: string; id: string; index: number }[]
  pick: (index: number) => void
  exploded: boolean
}) {
  if (exploded) return <SpreadControl amount={amount} setAmount={setAmount} cpu />
  const labels = dies.map((d) => d.label.split(' · ')[0] ?? d.label)
  const inline =
    labels.length <= 3 && new Set(labels).size === labels.length && labels.every((s) => s.length <= 16)
  return (
    <div
      role="group"
      aria-label={msgText('atlas.packageDies')}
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
              aria-label={msgText('phrases.dieCloseUp', d.label)}
              onClick={() => pick(d.index)}
            >
              {$t(labels[i])}
            </button>
          ))}
        </div>
      )}
      <label className="chipPicker">
        <select
          aria-label={msgText('atlas.selectADie')}
          value=""
          onChange={(e) => {
            if (e.target.value !== '') pick(Number(e.target.value))
          }}
        >
          <option value="" disabled>
            {msgText('atlas.dieDetail')} {dies.length} {msgText('atlas.dies')}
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
