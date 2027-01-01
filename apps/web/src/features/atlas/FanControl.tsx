import { $t, msgText } from '@partscope/i18n'
import { LampDesk, RotateCw, Pause } from 'lucide-react'

type FanStep = [string, number, number?, number?]
type FanSettings = { rgb?: boolean; modes?: FanStep[]; curve?: FanStep[]; selector?: string | boolean }
export function FanControl({
  f,
  limit,
  change,
  enabled,
  toggle,
  lit,
  setLit,
  selected,
}: {
  f?: FanSettings
  limit: number
  change: (i: number) => void
  enabled: boolean
  toggle: () => void
  lit: boolean
  setLit: (value: boolean) => void
  selected: number
}) {
  if (!f) return null
  if (f.rgb && (selected === 7 || selected === 8)) {
    return (
      <div className="fanControl lightToggle">
        <button aria-pressed={lit} onClick={() => setLit(!lit)}>
          <LampDesk />
          {lit ? msgText('atlas.turnLightsOff') : msgText('atlas.turnLightsOn')}
        </button>
        <span>
          {selected === 7 ? msgText('atlas.centerMirror') : msgText('atlas.sideMirror')} ·{' '}
          {lit ? msgText('atlas.powerOn') : msgText('atlas.lightsOff')}
        </span>
      </div>
    )
  }
  const rows = f.modes || f.curve
  if (!rows || !(f.selector || selected === 1 || selected === 7)) return null
  const row = rows[limit]
  if (!row) return null
  const [label, speed, flow, pressure] = row
  return (
    <section className="fanControl" data-speed={speed}>
      {f.modes ? (
        <div className="fanSettings" role="group" aria-label={msgText('atlas.speedLimit')}>
          {rows.map(([preset], i) => (
            <button key={preset} aria-pressed={i === limit} onClick={() => change(i)}>
              {$t(preset)}
            </button>
          ))}
        </div>
      ) : (
        <label className="fanCurve">
          <span>PWM {$t(speed ? label : '0%')}</span>
          <input
            type="range"
            min="0"
            max={rows.length - 1}
            value={limit}
            aria-label={msgText('atlas.pwmDutyCycle')}
            aria-valuetext={$t(speed ? label : '0%')}
            onChange={(e) => change(+e.target.value)}
          />
        </label>
      )}
      <div className="fanReadout">
        <output aria-live="polite">{$t(speed)} rpm</output>
        <span>
          {flow && pressure !== undefined
            ? $t(flow + ' CFM · ' + pressure.toFixed(2) + ' mmH₂O')
            : f.curve
              ? msgText('atlas.datasheetReferencePoint')
              : msgText('atlas.maxSpeed')}
        </span>
        <button disabled={!speed} aria-pressed={enabled} onClick={toggle}>
          {enabled ? <Pause /> : <RotateCw />}
          {enabled ? msgText('shell.pause') : msgText('builder.slow')}
        </button>
      </div>
    </section>
  )
}
