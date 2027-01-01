import type { SelectorProps } from './types.ts'
import type { MemoryBridge } from '@partscope/fit/types'
import { $t, msgText } from '@partscope/i18n'
import React from 'react'

const offsetText = (n: number) => (n ? (n > 0 ? '+' : '') + n + ' mm' : '居中')
function holes(option: MemoryBridge['options'][number]) {
  return (option.slots ? option.slots.join(' / ') + ' 号孔 · ' : '') + offsetText(option.offset)
}

export default function MemoryPicker({
  result,
  config,
  edit,
}: Pick<SelectorProps, 'config' | 'result' | 'edit'>) {
  const {
    v: { memory, board },
    fit,
  } = result
  if (!memory) return null
  const rack = fit.memoryBridge
  const pair = fit.pairSlots?.findIndex((p) => p.every((id) => fit.dimm?.includes(id)))
  const option = config.memoryBridge
  const select = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const value = event.target.value
    edit({ memoryBridge: value === '' ? undefined : value === 'off' ? value : Number(value) })
  }
  return (
    <div className="fitOptions">
      <span>{msgText('builder.quantity')}</span>
      {[1, 2, 4, 6, 8]
        .filter(
          (n) => n === fit.count || (n <= (board?.positions || 2) && (n !== 6 || board?.six?.length === 6)),
        )
        .map((n) => (
          <button
            key={n}
            aria-pressed={fit.count === n}
            onClick={() =>
              edit({ count: n, dimmSlot: undefined, dimmPair: undefined, memoryBridge: undefined })
            }
          >
            {n} {msgText('builder.modules')} {n * memory.gb} GB
          </button>
        ))}
      {fit.singleSlots && fit.singleSlots.length > 1 && (
        <label>
          {msgText('builder.singleModule')}
          <select
            aria-label={msgText('builder.singleModule')}
            value={fit.dimm?.[0]}
            onChange={(e) =>
              edit({ dimmSlot: e.target.value === board?.one?.[0] ? undefined : e.target.value })
            }
          >
            {fit.singleSlots.map((slot) => (
              <option key={slot} value={slot}>
                {$t(
                  slot +
                    (board?.onePreferred === false
                      ? ''
                      : slot === board?.one?.[0]
                        ? msgText('builder.manualPreferredSuffix')
                        : msgText('builder.trialFitSuffix')),
                )}
              </option>
            ))}
          </select>
        </label>
      )}
      {fit.pairSlots && (
        <label>
          {msgText('builder.twoModules')}
          <select
            aria-label={msgText('builder.twoModules')}
            value={pair}
            onChange={(e) =>
              edit({
                dimmPair: +e.target.value ? fit.pairSlots?.[+e.target.value] : undefined,
                memoryBridge: option === 'off' ? 'off' : undefined,
              })
            }
          >
            {fit.pairSlots.map((p, i) => (
              <option key={i} value={i}>
                {$t(p.join(' + '))}
                {!i
                  ? ' ' + msgText('builder.recommended')
                  : board?.pairOptions?.some((a) => p.every((id) => a.includes(id)))
                    ? $t('')
                    : ' ' + msgText('builder.fitOnly')}
              </option>
            ))}
          </select>
        </label>
      )}
      {fit.dimm && !fit.pairSlots && (
        <small>
          {fit.otherSlot && board?.one?.[0]
            ? msgText('phrases.clearanceOnlyUseFirstForOneModule', board?.one?.[0])
            : $t(
                (fit.dimm.length === 1 && board?.onePreferred === false
                  ? msgText('builder.selectionPrefix')
                  : msgText('builder.recommendationPrefix')) + fit.dimm.join(' + '),
              )}
        </small>
      )}
      {memory.bridge && rack && (
        <>
          {fit.count === 2 && (
            <label>
              {msgText('builder.ramCoolingBracket')}
              <select
                aria-label={msgText('builder.ramCoolingBracket')}
                value={option ?? ''}
                onChange={select}
              >
                <option value="">
                  {msgText('builder.autoSelectMount')}
                  {$t(
                    rack.active && rack.selected && option == null
                      ? ' · ' + offsetText(rack.selected.offset)
                      : '',
                  )}
                </option>
                {rack.options.map((o) => (
                  <option key={o.index} value={o.index}>
                    {$t(holes(o))}
                    {o.hits.length ? ' ' + msgText('builder.checkClearance') : $t('')}
                  </option>
                ))}
                {Number.isInteger(option) && !rack.options.some((o) => o.index === option) && (
                  <option value={option} disabled>
                    {msgText('builder.originalMountUnavailable')}
                  </option>
                )}
                <option value="off">{msgText('builder.removeBracket')}</option>
              </select>
            </label>
          )}
          <small>
            {rack.active && rack.selected
              ? msgText(
                  'phrases.mmMmWithBracket',
                  (rack.estimated
                    ? msgText('builder.estimatedPitchPrefix')
                    : msgText('builder.pitchPrefix')) + rack.pitch,
                  holes(rack.selected),
                  rack.height,
                )
              : $t(rack.reason + (rack.pending ? '' : msgText('phrases.moduleHeightMm', memory.height)))}
          </small>
          {!!rack.removed?.length && <small>{msgText('builder.stockRamFanRemovedItReturnsWhen')}</small>}
        </>
      )}
    </div>
  )
}
