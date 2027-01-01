import type { ModelInsert } from '../../platform/products.ts'
import { $t, msgText } from '@partscope/i18n'
import { Fan, Layers2 } from 'lucide-react'
import './cooling.css'

export function CoolingDock({
  inserts,
  installed,
  choose,
  spinning,
  pace,
  setPace,
  hubs,
}: {
  inserts?: ModelInsert
  installed?: ModelInsert['options'][number]
  choose: (id: string) => void
  spinning: boolean
  pace: number
  setPace: (pace: number) => void
  hubs?: { module?: string; rpm?: number }[]
}) {
  const addon = hubs?.find((h) => h.module && h.module === installed?.id && h.rpm)
  const fastest = addon?.rpm || hubs?.find((h) => h.rpm)?.rpm
  return (
    <div className="coolingDock frosted">
      {installed && inserts && (
        <div role="group" aria-label={$t(inserts.label)}>
          <span>
            <Layers2 size={15} />
            {$t(inserts.label)}
          </span>
          {inserts.options.map((option) => (
            <button
              key={option.id}
              data-insert-id={option.id}
              aria-pressed={option.id === installed.id}
              onClick={() => choose(option.id)}
            >
              {$t(option.label)}
            </button>
          ))}
        </div>
      )}
      {spinning && (
        <div role="group" aria-label={msgText('atlas.rotorPlaybackSpeed')}>
          <span>
            <Fan size={15} />
            {msgText('atlas.playbackSpeed')}
          </span>
          {[0.25, 0.5, 1].map((n) => (
            <button key={n} onClick={() => setPace(n)} aria-pressed={n === pace}>
              {n}×
            </button>
          ))}
          <small>
            {addon?.rpm
              ? msgText('phrases.accessoryFanRatedUpToRpm', addon.rpm)
              : fastest
                ? msgText('phrases.ratedFanSpeedLimitRpm', fastest)
                : msgText('atlas.speedPreview')}
          </small>
        </div>
      )}
    </div>
  )
}
