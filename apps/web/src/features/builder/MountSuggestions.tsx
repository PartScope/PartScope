// SPDX-License-Identifier: AGPL-3.0-only
import type { CoolerInfo, WiredFan } from '@partscope/fit/types'
import type { SelectorProps, PanelReport } from './types.ts'
import type { Locale } from '@partscope/i18n'
import { msgText } from '@partscope/i18n'
import React from 'react'
import { RotateCw, Check } from 'lucide-react'
import { evaluate } from '@partscope/fit/selection'
import { splitterTrials } from './splitter-trial.ts'
import { wiringLabel } from './wiring-text.ts'
import { canMoveRadiator, railTrials } from './rail-trial.ts'
import { blockedLoops, mountTrials } from './mount-trial.ts'

import { memoryPositions } from './types.ts'
type Suggestions = Pick<SelectorProps, 'config' | 'wiring'> & {
  report: PanelReport
  disabled: boolean
  locale: Locale
}
function pumpDirection(cooler: CoolerInfo, turn: number) {
  const [x, y] = cooler.contact || [0, 0]
  const ports = cooler.radiator?.hoses || []
  const dx = ports.reduce((sum, q) => sum + (q.from ? q.from[0] - x : 0), 0)
  const dy = ports.reduce((sum, q) => sum + (q.from ? q.from[1] - y : 0), 0)
  if (!dx && !dy) return msgText('builder.pump2') + ' ' + turn * 90 + '°'
  const n = (Math.round((Math.atan2(dy, dx) * 2) / Math.PI) + turn + 4) % 4
  return [
    msgText('builder.pumpTowardRAM'),
    msgText('builder.pumpUp'),
    msgText('builder.pumpTowardRearIO'),
    msgText('builder.pumpTowardGPU'),
  ][n]
}

function SplitterSuggestion({ config, report, wiring, disabled, locale }: Suggestions) {
  const { pending, search, tryMounts, acceptMount, cancel } = wiring
  const options = React.useMemo(() => splitterTrials(config, report), [config, report])
  if (!options.length) return null
  const found = search?.found?.kind === 'splitter' ? search.found : undefined
  const option = found || options[search?.position ?? 0] || options[0]
  if (!option) return null
  const { group, unknown } = option
  const describe = (f: WiredFan) =>
    wiringLabel(locale, f.label || f.location, f.slot) +
    (f.slots && f.slots.length > 1 ? ' × ' + f.slots.length : '')
  const rpm = group.members.find((f) => f.slot === group.tach)
  const exhausted = search && !found && !pending
  return (
    <div className="mountSuggestions splitterSuggestion" data-found={!!found && !unknown}>
      <div aria-live="polite">
        <strong>
          {!search
            ? msgText('builder.noSpareFanHeader')
            : pending
              ? msgText('builder.checkingSplitter') + ' ' + (search.position + 1) + ' / ' + options.length
              : exhausted
                ? msgText('builder.someConnectionsStillBlocked')
                : msgText('builder.splitterPathsFit')}
        </strong>
        {exhausted ? (
          <p>{msgText('builder.originalPlanKeptAdjustHeadersInFans')}</p>
        ) : (
          <>
            <p>
              {group.members.map(describe).join(' + ')} → {msgText('builder.2WaySplitter')}
              {group.id} → {group.header}
            </p>
            <p>
              {msgText('builder.separateSplitterRequired')}
              {rpm && msgText('builder.rpmFrom')}
              {rpm && describe(rpm)}
              {!unknown && ' · ' + group.amps + ' / ' + group.capacity + ' A'}
            </p>
            {unknown && (
              <p className="cableWarning">
                {msgText('builder.currentRatingUnknownVerifyTotalFanCurrentAnd')}
              </p>
            )}
          </>
        )}
      </div>
      <div className="mountActions">
        {!search ? (
          <button type="button" onClick={() => tryMounts(options)} disabled={disabled}>
            {msgText('builder.try2WaySplitter')}
          </button>
        ) : (
          <>
            {found && (
              <button type="button" disabled={disabled} onClick={acceptMount}>
                {msgText('builder.useSplitter')}
              </button>
            )}
            <button type="button" onClick={cancel}>
              {pending
                ? msgText('builder.stop2')
                : found
                  ? msgText('builder.keepOriginal')
                  : msgText('builder.dismiss')}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

export default function MountSuggestions({
  config,
  index,
  report,
  result,
  wiring,
  disabled,
  locale,
}: Suggestions & Pick<SelectorProps, 'index' | 'result'>) {
  const target = blockedLoops(result, report)
  if (!target)
    return result.unplaced?.size || result.counts?.bad ? null : (
      <SplitterSuggestion {...{ config, report, wiring, disabled, locale }} />
    )
  const { pending, search, tryMounts, acceptMount, cancel } = wiring
  const moving = search?.mode === 'rail'
  const movable = canMoveRadiator(result, target)
  const run = (move: boolean) => {
    const seats = memoryPositions(report.memorySeats)
    const make = move ? railTrials : mountTrials
    tryMounts(
      make(config, result, report, (candidate) => evaluate(index, candidate, seats)),
      move ? 'rail' : 'direction',
    )
  }
  const found = search?.found?.kind === 'splitter' ? undefined : search?.found
  const move = found?.move
  const changes =
    found &&
    [
      move &&
        [
          move.gpu ? msgText('builder.gpuRadiator') : msgText('builder.cpuRadiator'),
          move.change
            ? msgText('builder.moveTo') + ' ' + wiringLabel(locale, move.label, move.id)
            : msgText('builder.railOffset2') + ' ' + move.previous + ' → ' + move.offset + ' mm',
        ].join(' '),
      found.turn != null && result.v.cooler && pumpDirection(result.v.cooler, found.turn),
      found.radiator && msgText('builder.rotateCPURadiator180'),
      found.gpu && msgText('builder.rotateGPURadiator180'),
    ]
      .filter(Boolean)
      .join(' · ')
  const count = (report.hoses?.length || 0) + (report.wires?.length || 0)
  const more = movable && !moving && !found && !pending
  return (
    <div className="mountSuggestions" data-found={!!found}>
      <div aria-live="polite">
        {!search ? (
          <>
            <strong>{msgText('builder.hosesDisconnected')}</strong>
            <p>
              {movable
                ? msgText('builder.tryAnotherOrientationSlideAlongTheRailOr')
                : msgText('builder.tryAnotherOutletDirectionWithTheSameParts')}
            </p>
          </>
        ) : pending ? (
          <>
            <strong>
              {moving ? msgText('builder.checkingMounts') : msgText('builder.checkingOrientation')}{' '}
              {search.position + 1} / {search.options.length}
            </strong>
            <p>{msgText('builder.previewingATrialYourOriginalBuildIsUnchanged')}</p>
          </>
        ) : found ? (
          <>
            <strong>
              <Check size={14} aria-hidden="true" />
              {moving ? msgText('builder.all2') : msgText('builder.all3')}
              {count}
              {msgText('builder.connectionsFit')}
            </strong>
            <p>{changes}</p>
          </>
        ) : moving ? (
          <p>{msgText('builder.noTestedPositionFitsAllConnectionsOriginalPlan')}</p>
        ) : (
          <p>
            {search.options.length
              ? msgText('builder.otherOrientationsStillConflictOriginalPlanKept')
              : msgText('builder.noOtherOrientationFitsThisMount')}
          </p>
        )}
      </div>
      <div className="mountActions">
        {(!search || (moving && !pending && !found)) && (
          <button type="button" onClick={() => run(false)} disabled={disabled}>
            <RotateCw size={14} aria-hidden="true" />
            {msgText('builder.tryOtherOrientations')}
          </button>
        )}
        {more && (
          <button type="button" onClick={() => run(true)} disabled={disabled}>
            {msgText('builder.tryRadiatorPositions')}
          </button>
        )}
        {found && (
          <button type="button" disabled={disabled} onClick={acceptMount}>
            {moving ? msgText('builder.usePosition') : msgText('builder.useOrientation')}
          </button>
        )}
        {search && (
          <button type="button" onClick={cancel}>
            {pending
              ? msgText('builder.stop2')
              : found
                ? msgText('builder.keepOriginal')
                : msgText('builder.dismiss')}
          </button>
        )}
      </div>
    </div>
  )
}
