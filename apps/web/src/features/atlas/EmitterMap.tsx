import type { AtlasAssembly } from '@partscope/fit/types'
import type { LedPick } from '@partscope/renderer/studio/types'
import { $t, msgText } from '@partscope/i18n'

export type EmitterLayout = NonNullable<AtlasAssembly['lighting']> & { reference?: string }
export type Emitter = EmitterLayout['surfaces'][number]
export function EmitterMap({
  layout,
  width,
  pick,
  spot,
  inspect,
  asControl = false,
}: {
  layout: EmitterLayout
  width?: number
  pick: (value: Emitter | null) => void
  spot?: string | null
  inspect: (point: LedPick | null) => void
  asControl?: boolean
}) {
  const emitters = layout.surfaces.filter(
    (s): s is Emitter & { index: number } => s.kind === 'led' && s.index !== undefined,
  )
  if (!emitters?.length || !width) return null
  const chosen = emitters.find((s) => s.part === spot)
  return (
    <section
      className={'emitter-map' + (asControl ? ' integrated' : '')}
      aria-label={$t(layout.reference || msgText('atlas.physicalLedPositions'))}
    >
      <header>
        {asControl ? (
          <span>
            {$t(layout.reference || msgText('atlas.ledPositions'))} · {emitters.length}{' '}
            {msgText('atlas.leds')}
          </span>
        ) : (
          <button type="button" onClick={() => pick(null)} aria-pressed={!chosen}>
            {$t(layout.reference || msgText('atlas.allLeds'))}
          </button>
        )}
        <span>
          {chosen
            ? msgText(
                'phrases.mmRegion',
                chosen.side === 'back' ? msgText('builder.back') : msgText('atlas.front'),
                chosen.x.toFixed(1),
                chosen.index + 1,
              )
            : msgText('atlas.frontCoordinatesFromLeftEdge')}
        </span>
      </header>
      {['front', 'back'].map((side) => {
        const items = emitters.filter((s) => s.side === side).sort((a, b) => a.x - b.x)
        if (!items.length) return null
        return (
          <div key={side}>
            <small>{side === 'front' ? msgText('atlas.front') : msgText('builder.back')}</small>
            <div className="emitter-lane">
              {items.map((s) => {
                const desc = msgText(
                  'phrases.mmRegion2',
                  side === 'front' ? msgText('atlas.front') : msgText('builder.back'),
                  s.x.toFixed(1),
                  s.index + 1,
                )
                return (
                  <button
                    key={s.part}
                    type="button"
                    title={$t(desc)}
                    aria-label={$t(desc)}
                    data-emitter={s.part}
                    aria-pressed={spot === s.part}
                    style={{ left: (s.x / width) * 100 + '%' }}
                    onClick={() => {
                      inspect(null)
                      pick(spot === s.part ? null : s)
                    }}
                    onPointerEnter={(e) => {
                      if (e.pointerType === 'mouse') inspect({ group: s.group, index: s.index })
                    }}
                    onPointerLeave={() => inspect(null)}
                    onFocus={(e) => {
                      if (e.target.matches(':focus-visible')) inspect({ group: s.group, index: s.index })
                    }}
                    onBlur={() => inspect(null)}
                  >
                    {$t(s.index + 1)}
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
    </section>
  )
}
