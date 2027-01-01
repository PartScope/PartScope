import type { FittedRotor, InventoryRow, RotorChoice, FanSite } from '@partscope/fit/types'
import type { PickerProps } from './types.ts'
import { $t, msgText } from '@partscope/i18n'
import React, { useState } from 'react'
import {
  ChevronLeft,
  Check,
  Fan,
  RotateCcw,
  RotateCw,
  ArrowLeftRight,
  Layers,
  MinusCircle,
} from 'lucide-react'
import { evaluate } from '@partscope/fit/selection'
import { fanAccessory } from '@partscope/fit/cooling'
import { replacement, changeRotor } from '@partscope/fit/cooling-fans'
import { selectedFans, withFans } from '@partscope/fit/fan-bank'
import FinishPicker from '../FinishPicker.tsx'
import './cooling-fans.css'

const mm = (n: number) => Number(n.toFixed(3)) + ' mm'
const find = (units: FittedRotor[], key: string) => units.find((u) => u.site?.id === key)
const tag = (u: FittedRotor | undefined) => (!u ? '原装' : u.reason ? '未换装' : u.off ? '空位' : u.row?.name)
function propose(
  site: FanSite,
  row: InventoryRow<'fan'>,
): ReturnType<typeof replacement> & { bare?: boolean } {
  const bare = !!fanAccessory(row.info)
  const stock = replacement(site, row, { id: row.id })
  if (!stock.reason) return stock
  if (!bare) return stock
  const simple = replacement(site, row, { id: row.id, bare: true })
  return simple.reason ? stock : { ...simple, bare: true }
}

export default function CoolingFans({
  sites,
  index,
  owner,
  result,
  config,
  change,
  back,
  Photo,
}: Pick<PickerProps, 'index' | 'config' | 'result' | 'change' | 'Photo'> & {
  owner: RotorChoice['owner']
  sites: FanSite[]
  back: () => void
}) {
  const [focus, select] = useState(sites[0]?.id)
  const content = React.useRef<HTMLDivElement>(null)
  const reveal = () => content.current?.scrollTo({ top: 0, behavior: 'instant' })
  const sitesOf = result.fit.rotors?.filter((u) => u.owner === owner) || []
  const active = sites.find((s) => s.id === focus) || sites[0]
  const unit = active && find(sitesOf, active.id)
  const choice = unit?.choice,
    row = unit?.row
  const legacy = owner === 'cooler' && config.fanSlot === 'cooler'
  const source = legacy
    ? withFans(
        config,
        selectedFans(config, result).filter((f) => f.slot !== 'cooler'),
      )
    : config
  const all = sites.map((s) => s.id)
  const accessory = row && fanAccessory(row.info)
  const batch = React.useMemo(
    () =>
      sites.length > 1 && choice
        ? evaluate(index, changeRotor(source, owner, all, choice)).fit.rotors?.filter(
            (u) => u.owner === owner,
          )
        : null,
    [config, index, choice, owner, sites],
  )
  if (!active) return null
  const edit = (update: Partial<RotorChoice> | null, seats = [active.id]) => {
    change(changeRotor(source, owner, seats, update))
    reveal()
  }
  const compatible = index.groups.fan
    .filter(
      (row) => row.product && [active, ...(active.mounts || [])].some((s) => s.size === row.info.diameter),
    )
    .map((row) => ({ row, fit: propose(active, row) }))
    .sort((a, b) => Number(!!a.fit.reason) - Number(!!b.fit.reason))
  const availableCount = compatible.filter((o) => !o.fit.reason).length
  const other = choice && row && accessory && replacement(active, row, { ...choice, bare: !choice.bare })
  const batchIssue = batch?.find((u) => u.reason)?.reason
  const canBatch = batch?.length === sites.length && !batchIssue
  const note = unit?.reason || unit?.note
  const same =
    choice &&
    sites.every((s) => {
      const c = find(sitesOf, s.id)?.choice
      return (
        c &&
        (['id', 'bare', 'finish', 'reverse', 'quarter', 'detachKeys'] as const).every(
          (key) => choice[key] === c[key],
        )
      )
    })
  const rotor = !!choice && !!unit && !unit.off && !!row
  const head = result.v[owner],
    loop = head?.radiator
  const target = owner === 'gpu' ? '显卡冷排' : loop ? 'CPU 冷排' : 'CPU 散热器'
  const clips = active.mounts?.filter((m) => m.clip)
  const sameSize = clips?.some((m) => m.size === active.size)
  const instructions =
    active.note ||
    (active.radiator
      ? '更换风扇保留冷排与水管，按新厚度重新检查机箱净空。'
      : clips?.length
        ? '原装 ' +
          active.size +
          ' mm 风扇使用随附扣夹。' +
          clips
            .map((m) =>
              m.size === active.size && m.note
                ? m.note
                : '改装 ' + m.size + ' mm 风扇需另配 ' + m.clip + ' 固定夹。',
            )
            .join('')
        : '请核对风扇的固定方式、安装厚度和出线方向。')
  return (
    <section className="rotorPane" aria-label={msgText('phrases.replaceFans', target)}>
      <div className="rotorHeader">
        <button onClick={back} aria-label={msgText('builder.backToCooling')}>
          <ChevronLeft />
        </button>
        <div>
          <b>
            {$t(target)}
            {msgText('builder.swapFans')}
          </b>
          <small>{$t(result.rows[owner]?.name)}</small>
        </div>
        {(legacy || sitesOf.length > 0) && (
          <button onClick={() => edit(null, all)}>
            <RotateCcw />
            {msgText('builder.restoreAll')}
          </button>
        )}
      </div>
      <div className="rotorSeats" role="group" aria-label={msgText('builder.fanMounts')}>
        {sites.map((s) => {
          const u = find(sitesOf, s.id)
          const name = legacy ? msgText('builder.legacyBuildCustomFan') : tag(u)
          return (
            <button
              key={s.id}
              onClick={() => {
                select(s.id)
                reveal()
              }}
              aria-pressed={active === s}
              data-rotor={s.id}
              title={$t(s.label + ' · ' + name)}
            >
              <span>{$t(s.label)}</span>
              <small>{$t(name)}</small>
            </button>
          )
        })}
      </div>
      <div className="rotorContent" ref={content}>
        <div className="rotorSummary">
          <div>
            <b>{$t(active.label)}</b>
            {loop?.stackDepth != null && (
              <span>
                {msgText('builder.stackDepth')} {$t(mm(loop.stackDepth))}
              </span>
            )}
          </div>
          <small>
            {$t(
              [active, ...(active.mounts || [])]
                .map((s) =>
                  msgText(
                    'phrases.spacing',
                    sameSize ? s.size + ' × ' + mm(s.stockThickness) : mm(s.size),
                    mm(s.pitch),
                  ),
                )
                .join(' ／ '),
            )}
          </small>
          <div className="fitOptions">
            <button aria-pressed={!choice && !legacy} onClick={() => edit(null)}>
              {msgText('builder.stockFan2')}
            </button>
            <button aria-pressed={!!unit?.off} onClick={() => edit({ id: 'off' })}>
              <MinusCircle />
              {msgText('builder.remove')}
            </button>
            {sites.length > 1 && (
              <button
                disabled={!canBatch || same}
                title={$t(batchIssue)}
                onClick={() => choice && edit(choice, all)}
              >
                <Layers />
                {msgText('builder.applyToAll')}
              </button>
            )}
          </div>
          {rotor && (
            <>
              <strong>{$t(row.name)}</strong>
              <FinishPicker
                spec={row.product?.rig?.finishes}
                value={choice.finish}
                change={(finish) => edit({ ...choice, finish })}
                title={msgText('builder.frameFinish')}
              />
              <div className="fitOptions">
                <button
                  aria-pressed={!!choice.reverse}
                  onClick={() => edit({ ...choice, reverse: !choice.reverse })}
                >
                  <ArrowLeftRight />
                  {choice.reverse ? msgText('builder.reverseAirflow') : msgText('builder.stockAirflow')}
                </button>
                <button onClick={() => edit({ ...choice, quarter: ((choice.quarter || 0) + 1) % 4 })}>
                  <RotateCw />
                  {msgText('builder.cableExit')} {(choice.quarter || 0) * 90}°
                </button>
                {!!row.info.removableKeys?.length && (
                  <button
                    aria-pressed={!!choice.detachKeys}
                    onClick={() => edit({ ...choice, detachKeys: !choice.detachKeys })}
                  >
                    {choice.detachKeys ? msgText('builder.refitLatch') : msgText('builder.removeLatch')}
                  </button>
                )}
                {accessory && other && (
                  <button
                    disabled={!!other.reason && !unit?.reason}
                    title={$t(other.reason)}
                    aria-pressed={!choice.bare}
                    onClick={() => edit({ ...choice, bare: !choice.bare })}
                  >
                    {choice.bare ? msgText('builder.removed') : msgText('builder.keep')}
                    {$t(accessory.label)}
                  </button>
                )}
              </div>
              {batchIssue && !same && !unit?.reason && (
                <small>
                  {msgText('builder.someMountsUnavailable')} {$t(batchIssue)}
                </small>
              )}
              {other?.reason && !unit?.reason && <small>{$t(other.reason)}</small>}
            </>
          )}
          {unit?.off ? (
            <p>{msgText('builder.theFanAndItsFastenersWereRemoved')}</p>
          ) : note ? (
            <p role="status" className={unit?.reason ? 'rotorError' : ''}>
              {unit?.reason ? msgText('phrases.stillShowingTheStockFan', note) : $t(note)}
            </p>
          ) : (
            <p>{legacy ? msgText('builder.selectingAFanReplacesTheLowerFan') : $t(instructions)}</p>
          )}
        </div>
        <div className="rotorCount">
          {msgText('builder.sameSizeFans')}{' '}
          <span>
            {$t(availableCount)} {msgText('builder.availableToTry')}
          </span>
        </div>
        {compatible.map(({ row: r, fit }) => {
          const selected = choice?.id === r.id
          const f = selected && unit && !unit.reason ? unit : fit
          return (
            <button
              key={r.id}
              className="fitChoice"
              data-rotor-fan={r.id}
              aria-pressed={selected}
              disabled={!!fit.reason}
              onClick={() => {
                if (!selected || unit?.reason) edit({ id: r.id, bare: fit.bare })
              }}
            >
              <Photo row={r} Icon={Fan} />
              <span className="fitMeta">
                <small>
                  {$t(r.brand)}
                  {r.product?.assembly?.hash
                    ? ' ' + msgText('builder.detailedMesh')
                    : r.product?.recipe
                      ? ' ' + msgText('builder.parametric')
                      : $t('')}
                </small>
                <strong>{$t(r.name)}</strong>
                <span>
                  {$t(r.info.diameter)} × {$t(mm(f.depth || r.info.thickness))}
                  {$t(f.mount?.clip ? ' · ' + f.mount.clip : '')}
                  {(selected ? choice.bare : fit.bare)
                    ? ' ' + msgText('phrases.remove2', fanAccessory(r.info)?.label ?? '')
                    : $t('')}
                </span>
                {fit.reason && <span>{$t(fit.reason)}</span>}
              </span>
              {selected && <Check />}
            </button>
          )
        })}
        {!compatible.length && (
          <div className="nothingFit">{msgText('builder.noFanPackageInstalledInThisSize')}</div>
        )}
      </div>
    </section>
  )
}
