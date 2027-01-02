import type { PickerProps, SelectorProps } from './types.ts'
import type { FanMount, HardwareRole, BuildConfig, Evaluation, FanChoice } from '@partscope/fit/types'
import { $t, msgText } from '@partscope/i18n'
import FinishPicker from '../FinishPicker.tsx'
import { AskForModel } from '../../shared/Feedback.tsx'
import { title as roleTitle } from '@partscope/fit/inventory'
import { useEffect, useMemo, useState } from 'react'
import {
  Check,
  RotateCw,
  ChevronRight,
  ChevronDown,
  ArrowDownToLine,
  ArrowUpFromLine,
  Plus,
  Layers,
  AlertCircle,
  LockKeyhole,
  Fan,
  Trash2,
  Search,
  X,
} from 'lucide-react'
import { fanGroup, fanExhaust, fanAccessory, fanPitchLabel } from '@partscope/fit/cooling'
import { evaluate } from '@partscope/fit/selection'
import { fanVariant, applyFanKit, pairedSpeed, selectedFans, withFans } from '@partscope/fit/fan-bank'
import { fanFaceName, stockFanAt, toggleStockFan } from './fan-face.ts'
import './fan-picker.css'

const nmm = (n: number) => Math.round(n * 100) / 100
type Mount = Pick<
  FanMount,
  'id' | 'label' | 'size' | 'owner' | 'pitch' | 'installed' | 'flow' | 'group' | 'outside'
> &
  Pick<Partial<FanMount>, 'into'>
type Seat = Mount & { lock?: string; role?: HardwareRole }
type SeatGroup = { key: string; seats: Seat[]; name?: string; locked: boolean; used: FanChoice[] }
function choices(result: Evaluation, config: BuildConfig) {
  const h = result.v.chassis
  if (!h?.mounts) return []
  const seats: Mount[] = h.mounts.fans.map(
    (s) => result.fit.case?.rear?.fans?.find((r) => r.id === s.id) || s,
  )
  const swap = result.v.cooler?.swapMount
  if (swap && config.fanSlot === 'cooler')
    seats.push({
      id: 'cooler',
      size: swap.diameter,
      owner: 'cooler',
      label: 'CPU 散热器 · 下置风扇',
      pitch: swap.pitch,
    })
  return seats.map((s) => {
    let lock: string | undefined, role: HardwareRole | undefined
    const rig = result.fit.case
    if (!result.unplaced.has('cooler') && rig?.loop?.fanIds.includes(s.id)) {
      lock = rig?.loop.label + ' 冷排'
      role = 'cooler'
    } else if (rig?.gpuLoop?.fanIds?.includes(s.id)) {
      lock = '显卡冷排'
      role = 'gpu'
    } else if (rig?.powerMount?.blocks?.includes(s.id)) {
      lock = rig?.powerMount.label + ' 电源架'
      role = 'psu'
    } else if (rig?.removeSideBracket && h.groups?.sideBracket?.includes(s.owner)) {
      lock = '散热器需拆侧架'
      role = 'cooler'
    }
    return { ...s, lock, role }
  })
}
function groupSeats(seats: Seat[], selected: FanChoice[]) {
  const groups: SeatGroup[] = []
  for (const s of seats) {
    const key = fanGroup(s)
    let g = groups.find((g) => g.key === key)
    if (!g) {
      g = { key, seats: [], name: fanFaceName(s), locked: false, used: [] }
      groups.push(g)
    }
    g.seats.push(s)
  }
  for (const g of groups) {
    g.locked = g.seats.every((s) => s.lock)
    g.used = selected.filter((o) => g.seats.some((s) => s.id === o.slot))
  }
  return groups
}

type Props = PickerProps & Pick<SelectorProps, 'fanFocus' | 'edit'>
export default function FanPicker(props: Props) {
  const all = choices(props.result, props.config)
  const selected = selectedFans(props.config, props.result)
  const groups = groupSeats(all, selected)
  const [where, setWhere] = useState(props.fanFocus?.id || selected[0]?.slot)
  const active = all.find((s) => s.id === where) || all.find((s) => !s.lock && !s.installed?.length) || all[0]
  const group = active && groups.find((g) => g.seats.includes(active))
  if (!active || !group) return null
  return <FanControls {...props} {...{ all, selected, groups, active, group, setWhere }} />
}

type FanSelection = {
  all: Seat[]
  selected: FanChoice[]
  groups: SeatGroup[]
  active: Seat
  group: SeatGroup
  setWhere: (slot: string) => void
}
function FanControls({
  result,
  index,
  config,
  change,
  choose,
  fanFocus,
  Photo,
  edit,
  all,
  selected,
  groups,
  active,
  group,
  setWhere,
}: Props & FanSelection) {
  const [batch, select] = useState<string[]>([])
  const [query, search] = useState('')
  const [hide, hideBad] = useState(false)
  const [more, expand] = useState(false)
  useEffect(() => {
    if (fanFocus?.id) {
      setWhere(fanFocus.id)
      select([])
    }
  }, [fanFocus])
  const slots = group.seats.filter((s) => s.size === active.size)
  const sizes = [...new Set(group.seats.map((s) => s.size))]
  const find = (s: Seat) => selected.find((o) => o.slot === s.id)
  const current = find(active)
  const cooler = active.id === 'cooler'
  const row = current && index.groups.fan.find((r) => r.id === current.id)
  const picked = slots.filter((s) => s.id === active.id || batch.includes(s.id))
  const targetIds = picked.map((s) => s.id)
  const chosen = selected.filter((o) => targetIds.includes(o.slot))
  const locked = picked.find((s) => s.lock)
  const same = chosen.length > 0 && chosen.every((c) => c.id === current?.id)
  const accessory = same && row && fanAccessory(row.info)
  const kits = result.v.chassis?.fanKits
  const kitOptions = useMemo(
    () =>
      kits?.map((kit) => {
        const plan = applyFanKit(config, result, kit)
        const missing = kit.items.find((o) => !index.lookup.get(o.id)?.product)
        const locked = kit.items.map((o) => all.find((s) => s.id === o.slot)).find((s) => s?.lock)
        const probe = !missing && !locked && !plan.active ? evaluate(index, plan.value) : null
        const blocked = probe?.fit.fanSet?.find(
          (u) => u.blocked && kit.items.some((o) => o.slot === u.choice.slot),
        )
        return {
          ...plan,
          kit,
          issue: missing
            ? '缺少风扇模型 ' + missing.id
            : locked
              ? locked.label + ' 已装' + locked.lock
              : blocked?.reason,
        }
      }),
    [config, index, result, kits],
  )
  const chosenQ = chosen[0]?.quarter || 0
  const notice = result.fit.fanSet?.find(
    (u) => u.notice && !u.blocked && targetIds.includes(u.choice.slot),
  )?.notice
  const speed = current && pairedSpeed(result.v.chassis, current)
  const stock = stockFanAt(active, config.removedFans)
  const errors = (result.fit.fanSet || []).filter((e) => e.blocked)
  const orphan = selected.filter((o) => !all.some((s) => s.id === o.slot))
  const otherSize = group.used.filter((o) => !slots.some((s) => s.id === o.slot))
  const move = (s: Seat | undefined) => {
    if (s) {
      setWhere(s.id)
      select([])
      search('')
    }
  }
  const region = (g: SeatGroup) =>
    move(g.seats.find((s) => find(s)) || g.seats.find((s) => s.installed?.length) || g.seats[0])
  const chooseMany = () =>
    select(batch.length ? [] : slots.filter((s) => !s.lock && s.id !== active.id).map((s) => s.id))
  const apply = (list: FanChoice[]) => change(withFans(config, list))
  const without = (ids: string[]) => selected.filter((o) => !ids.includes(o.slot))
  const patch = (add: Partial<FanChoice>) =>
    apply(selected.map((o) => (targetIds.includes(o.slot) ? { ...o, ...add } : o)))
  const selectAir = (exhaust: boolean) => patch({ reverse: (active.flow === 'exhaust') !== exhaust })
  const commit = (fn: (s: Seat) => FanChoice) => apply([...without(targetIds), ...picked.map(fn)])
  const remove = () => apply(without(targetIds))
  const byId = new Map(index.groups.fan.map((r) => [r.id, r]))
  const options = useMemo(() => {
    if (locked || otherSize.length) return []
    return index.groups.fan
      .filter(
        (r) =>
          r.info.diameter === active.size && (!cooler || result.v.cooler?.swapMount?.fans?.includes(r.id)),
      )
      .map((r, i) => {
        const next = (s: Seat, strip = false) => {
          const old = find(s)
          return {
            ...(old?.id === r.id ? old : {}),
            id: r.id,
            slot: s.id,
            quarter: old?.quarter,
            reverse: !!old?.reverse,
            bare: strip || !!(old?.bare && old?.id === r.id),
          }
        }
        const probe = (strip: boolean) => {
          const alt = withFans(config, [...without(targetIds), ...picked.map((s) => next(s, strip))])
          return evaluate(index, alt).fit.fanSet?.find((f) => f.blocked && targetIds.includes(f.choice.slot))
            ?.reason
        }
        const included = same && row?.id === r.id && chosen.length === picked.length
        let bad = probe(false)
        const accessory = fanAccessory(r.info)
        const strip = !!(bad && accessory && !probe(true))
        const note = strip
          ? '安装时取下' + accessory.label
          : !r.product
            ? '仅尺寸参考'
            : !r.info.pitch
              ? '孔距待核实'
              : null
        if (strip) bad = undefined
        return {
          r,
          bad,
          strip,
          included,
          note,
          rank: included ? -1 : bad ? 4 : r.product ? 0 : 1,
          i,
          assign: (s: Seat) => next(s, strip),
        }
      })
      .sort((a, b) => a.rank - b.rank || a.i - b.i)
  }, [config, index, result, active.id, targetIds.join('|')])
  const terms = query.toLowerCase().trim().split(/\s+/)
  const matches = (r: (typeof index.groups.fan)[number]) =>
    terms.every((t) => [r.name, r.id, r.brand, r.sub, r.product?.cn].join(' ').toLowerCase().includes(t))
  const shown = options.filter(({ r, bad }) => (!hide || !bad) && matches(r))
  const error =
    errors.find((e) => targetIds.includes(e.choice.slot))?.reason ||
    (!config.fans &&
      current &&
      result.unplaced.has('fan') &&
      result.issues.find((a) => a.level === 'bad' && a.keys.includes('fan'))?.label)
  const selectable = slots.filter((s) => !s.lock)
  const listTitle = (seats: Seat[]) => seats.map((s) => s.label).join('、')
  return (
    <div className="fanPanel">
      <div className="fanDesk">
        <div className="fitPickerTitle">
          <b>{msgText('builder.caseFans')}</b>
          <button
            type="button"
            className="fanAll"
            aria-expanded={more}
            onClick={() => expand(!more)}
            disabled={!selected.length}
          >
            {msgText('builder.selected')} {selected.length} {msgText('builder.fans')} <ChevronDown />
          </button>
          <small aria-live="polite">
            {errors.length > 0 ? msgText('phrases.fansUninstalled', errors.length) : $t('')}
          </small>
          {row?.product && !row.product.trial && (
            <a className="fitRef" href={'#' + row.id}>
              {msgText('builder.atlas')}
              <ChevronRight />
            </a>
          )}
        </div>
        {!!kitOptions?.length && (
          <details className="fanKits">
            <summary>
              <Fan size={15} />
              {msgText('builder.includedFansSuggestedLayout')}
              <ChevronDown size={14} />
            </summary>
            {kitOptions.map(({ kit, issue, value, changed, active }) => (
              <div key={kit.id}>
                <button
                  onClick={() => {
                    change(value)
                    move(all.find((s) => s.id === kit.items[0]?.slot) || all[0])
                  }}
                  aria-pressed={active}
                  disabled={!!issue || active}
                  data-kit={kit.id}
                >
                  <span>{$t(kit.label)}</span>
                  <b>
                    {active
                      ? msgText('builder.applied')
                      : changed
                        ? msgText('phrases.adjustMounts', changed)
                        : msgText('phrases.installFans', kit.items.length)}
                  </b>
                </button>
                <small className={issue ? 'kitErr' : ''}>
                  {$t(issue || kit.note || msgText('builder.keepFansInOtherPositions'))}{' '}
                  <a href={kit.source} target="_blank" rel="noreferrer">
                    {msgText('builder.source')}
                  </a>
                </small>
              </div>
            ))}
          </details>
        )}
        {(more || orphan.length > 0) && (
          <div className="fanReview" aria-label={msgText('builder.selectedFans')}>
            {selected.map((o) => {
              const s = all.find((k) => k.id === o.slot)
              const fail = errors.find((e) => e.choice.slot === o.slot)
              return (
                <div key={o.slot}>
                  <button
                    onClick={() => {
                      if (s) {
                        move(s)
                        expand(false)
                      }
                    }}
                  >
                    <span>{$t(s?.label || msgText('builder.mountNotFound'))}</span>
                    <strong>
                      {$t(byId.get(o.id)?.name || o.id)} {$t(pairedSpeed(result.v.chassis, o)?.variant)}
                    </strong>
                    {fail && <em>{$t(fail.reason)}</em>}
                  </button>
                  <button
                    title={msgText('phrases.remove3', s?.label || o.slot)}
                    onClick={() => apply(without([o.slot]))}
                  >
                    <Trash2 />
                  </button>
                </div>
              )
            })}
            {selected.length > 1 && (
              <button
                className="fanClear"
                onClick={() => {
                  apply([])
                  expand(false)
                  select([])
                }}
              >
                {msgText('builder.clearOptionalFans')}
              </button>
            )}
          </div>
        )}
        <div className="fanFaces" role="group" aria-label={msgText('builder.mountingSurface')}>
          {groups.map((g) => (
            <button
              key={g.key}
              data-face={g.key}
              aria-pressed={group === g}
              onClick={() => region(g)}
              title={$t(g.locked ? g.seats[0]?.lock : g.name)}
            >
              {$t(g.name)}
              {g.locked ? (
                <LockKeyhole />
              ) : g.used.length ? (
                <span>{g.used.length}</span>
              ) : g.seats.some((s) => s.installed?.length && !config.removedFans?.includes(s.id)) ? (
                <i>{msgText('builder.stock2')}</i>
              ) : null}
            </button>
          ))}
        </div>
        <div className="fanSize" role="group" aria-label={msgText('builder.frameSize')}>
          {sizes.map((size) => (
            <button
              key={size}
              data-size={size}
              aria-pressed={active.size === size}
              onClick={() => move(group.seats.find((s) => s.size === size))}
            >
              {$t(size)}
              {size === active.size ? ' mm' : ''}
            </button>
          ))}
          {selectable.length > 1 && (
            <button
              className="fanBatch"
              aria-pressed={picked.length === selectable.length}
              onClick={chooseMany}
            >
              <Layers />
              {batch.length
                ? msgText('builder.single')
                : msgText('phrases.selectAllMounts', selectable.length)}
            </button>
          )}
        </div>
        <div className="fanSeats" role="group" aria-label={msgText('builder.fanPositions')}>
          {slots.map((s, i) => {
            const o = find(s),
              r = o && byId.get(o.id),
              fail = errors.some((e) => e.choice.slot === s.id)
            const exhaust = fanExhaust(s, { reverseFan: o?.reverse })
            const Direction = exhaust ? ArrowUpFromLine : ArrowDownToLine
            const activeStock =
              !o && !s.lock && !otherSize.length && stockFanAt(s, config.removedFans)?.removed === false
            const label = o
              ? r?.name || o.id
              : s.lock
                ? msgText('builder.occupied')
                : activeStock
                  ? msgText('builder.stockFan2')
                  : msgText('builder.empty')
            return (
              <button
                key={s.id}
                data-seat={s.id}
                aria-pressed={picked.includes(s)}
                className={fail ? 'hasError' : ''}
                title={$t(s.label + ' · ' + (s.lock || label))}
                aria-label={$t(s.label + ' · ' + label)}
                onClick={(e) => {
                  if (e.shiftKey && !s.lock && active !== s)
                    select(batch.includes(s.id) ? batch.filter((k) => k !== s.id) : [...batch, s.id])
                  else move(s)
                }}
              >
                <span>
                  <b>{$t(String.fromCharCode(65 + i))}</b>
                  {fail ? <AlertCircle /> : s.lock ? <LockKeyhole /> : o || activeStock ? <Fan /> : <Plus />}
                  {(o || activeStock) && !cooler && <Direction />}
                </span>
                <strong>{$t(label)}</strong>
              </button>
            )
          })}
        </div>
        {locked ? (
          <div className="fanHint">
            <LockKeyhole />
            <span>
              {$t(locked.lock)}
              {msgText('builder.inUse')}
              {$t(group.name)}
              {msgText('builder.mounts')}
            </span>
            <button onClick={() => locked.role && choose(locked.role)}>
              {msgText('builder.adjust')}
              <ChevronRight />
            </button>
          </div>
        ) : otherSize.length ? (
          <div className="fanHint">
            <AlertCircle />
            <span>
              {msgText('builder.thisBracketHolds')} {otherSize.length} {msgText('builder.fansInOtherSizes')}
            </span>
            <button onClick={() => apply(without(otherSize.map((o) => o.slot)))}>
              {msgText('builder.clearGroup')}
            </button>
          </div>
        ) : (
          <div className="fanStatus">
            <span>
              {picked.length > 1
                ? msgText('phrases.replaceAllSelectedPositionsTogether', picked.length)
                : cooler
                  ? msgText('phrases.separateMountingKitNeeded', result.v.cooler?.swapMount?.clip ?? '')
                  : $t(
                      active.label +
                        (active.outside ? msgText('builder.outboardSuffix') : '') +
                        (active.pitch
                          ? msgText(
                              'builder.pitchSuffix',
                              Array.isArray(active.pitch) ? active.pitch.join(' × ') : active.pitch,
                            )
                          : ''),
                    )}
            </span>
            {stock && !current && (
              <button
                data-stock-fan={stock.id}
                aria-pressed={stock.removed}
                onClick={() => edit({ removedFans: [...toggleStockFan(active, config.removedFans)] })}
              >
                {stock.removed ? msgText('builder.reinstall') : msgText('builder.remove')}
                {msgText('builder.stockFan2')}
              </button>
            )}
          </div>
        )}
        {!!chosen.length && (
          <div className="fanControls" role="group" aria-label={msgText('builder.selectedFanSettings')}>
            {!cooler &&
              [false, true].map((ex) => (
                <button
                  key={String(ex)}
                  aria-pressed={chosen.every((o) => fanExhaust(active, { reverseFan: o.reverse }) === ex)}
                  onClick={() => selectAir(ex)}
                >
                  {ex ? <ArrowUpFromLine /> : <ArrowDownToLine />}
                  {ex ? msgText('builder.exhaust') : msgText('builder.intake')}
                </button>
              ))}
            {!cooler && (
              <button
                title={msgText('builder.rotate90AroundTheFanAxisWithout')}
                onClick={() => patch({ quarter: (chosenQ + 1) % 4 })}
              >
                <RotateCw />
                {msgText('builder.cableExit')}{' '}
                {chosen.every((o) => (o.quarter || 0) === chosenQ)
                  ? $t(chosenQ * 90 + '°')
                  : msgText('builder.mixed')}
              </button>
            )}
            {!cooler && same && !!row?.info?.removableKeys?.length && (
              <button
                aria-pressed={chosen.every((o) => o.detachKeys)}
                onClick={() => patch({ detachKeys: !chosen.every((o) => o.detachKeys) })}
              >
                {chosen.every((o) => o.detachKeys)
                  ? msgText('builder.refitLatch')
                  : msgText('builder.removeLatch')}
              </button>
            )}
            {same &&
              !chosen.some((o) => o.bare) &&
              row?.info?.modules?.options?.map((m) => (
                <button
                  key={m.id}
                  aria-pressed={chosen.every((o) => (o.insert || row.info.modules?.default) === m.id)}
                  onClick={() => patch({ insert: m.id })}
                >
                  {$t(m.label)}
                </button>
              ))}
            {accessory && (
              <button
                className="fanAccessory"
                aria-pressed={chosen.every((o) => !o.bare)}
                title={msgText(
                  'phrases.mmWithItMmWithoutIt',
                  accessory.label,
                  nmm(fanVariant(row.info, false).thickness),
                  nmm(fanVariant(row.info, true).thickness),
                )}
                onClick={() => patch({ bare: chosen.some((o) => !o.bare) })}
              >
                <span>{chosen.every((o) => !o.bare) && <Check />}</span>
                {$t(accessory.label)}
              </button>
            )}
            <button
              type="button"
              className="fanRemove"
              title={msgText('phrases.remove3', listTitle(picked))}
              aria-label={msgText('builder.removeFansAtSelectedPositions')}
              onClick={remove}
            >
              <Trash2 />
              {chosen.length > 1 ? '×' + chosen.length : ''}
            </button>
          </div>
        )}
        {same && (
          <FinishPicker
            place="fitFinish"
            title={chosen.length > 1 ? msgText('builder.selectedFinish') : msgText('shell.finish')}
            spec={row?.product?.rig?.finishes}
            value={current?.finish}
            mixed={chosen.some((o) => o.finish !== current?.finish)}
            change={(id: string) =>
              patch({ finish: id === row?.product?.rig?.finishes?.default ? undefined : id })
            }
          />
        )}
        {!error && !locked && notice && (
          <div className="fanHint" role="status">
            <AlertCircle />
            <span>{$t(notice)}</span>
          </div>
        )}
        {speed && chosen.length === 1 && (
          <small className="fanPairInfo">
            {msgText('builder.pairedFan')} {$t(speed.variant)}
            {speed.rpmOffset
              ? msgText('phrases.speedOffsetRpm2', speed.rpmOffset > 0 ? '+' : '', speed.rpmOffset)
              : $t('')}
          </small>
        )}
        {error && !locked && (
          <div className="fanHint fanErr">
            <AlertCircle />
            {$t(error)}
          </div>
        )}
      </div>
      {!locked && !otherSize.length ? (
        <>
          <div className="fitFind fanSearch">
            <label>
              <Search />
              <input
                type="search"
                placeholder={msgText('phrases.searchMmFans', active.size)}
                aria-label={msgText('builder.searchCaseFans')}
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              {query && (
                <button aria-label={msgText('builder.clearSearch')} onClick={() => search('')}>
                  <X />
                </button>
              )}
            </label>
            <button className="fitFilter" aria-pressed={hide} onClick={() => hideBad(!hide)}>
              <span>{hide && <Check />}</span>
              {msgText('builder.hideConflicts')}
            </button>
          </div>
          <div
            className="fitChoices"
            key={active.id + query + hide}
            aria-label={msgText('builder.caseFanOptions')}
          >
            {shown.map(({ r, bad, note, assign, included, strip }) => (
              <button
                key={r.id}
                data-option={r.id}
                className="fitChoice"
                aria-pressed={included}
                disabled={!!bad}
                title={$t(bad || r.name)}
                onClick={() => {
                  if (!included || strip) commit(assign)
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
                    {$t(r.info.diameter)} ×{' '}
                    {$t(nmm(fanVariant(r.info, strip || (included && current?.bare)).thickness))} mm
                    {r.info.pitch ? ' ' + msgText('phrases.spacing2', fanPitchLabel(r.info)) : $t('')}
                    {$t(r.info.rpm ? ' · ' + r.info.rpm + ' RPM' : '')}
                  </span>
                  {(bad || note) && (
                    <span className={'fitSummary lvl-' + (bad ? 'bad' : 'check')}>{$t(bad || note)}</span>
                  )}
                </span>
                {included ? <Check /> : !bad ? <Plus /> : <AlertCircle />}
              </button>
            ))}
            {!shown.length && (
              <div className="nothingFit">
                {query.trim() && !index.groups.fan.some(matches) ? (
                  <AskForModel query={query} category={$t(roleTitle.fan)} />
                ) : options.length ? (
                  msgText('builder.noResultsWithTheseFilters')
                ) : (
                  msgText('builder.noFansMatchThisMount')
                )}
                {(query || hide) && (
                  <button
                    onClick={() => {
                      search('')
                      hideBad(false)
                    }}
                  >
                    {msgText('builder.showAll')}
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="fanAlternates">
          {groups
            .filter((g) => g !== group && !g.locked)
            .map((g) => (
              <button key={g.key} onClick={() => region(g)}>
                <Fan />
                {$t(g.name)}
                <span>
                  {g.used.length
                    ? msgText('phrases.fansSelected', g.used.length)
                    : msgText('builder.switchSurface')}
                </span>
                <ChevronRight />
              </button>
            ))}
        </div>
      )}
    </div>
  )
}
