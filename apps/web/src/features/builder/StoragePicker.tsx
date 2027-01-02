import type { Choose, PickerProps, SelectorProps } from './types.ts'
import { AskForModel } from '../../shared/Feedback.tsx'
import { title as roleTitle } from '@partscope/fit/inventory'
import { hardwareRole } from './types.ts'
import type {
  MountedRack,
  MountedDrive,
  HardwareRole,
  InventoryRow,
  StorageFit,
  RackSpec,
  DriveInfo,
  BuildConfig,
  StoragePosition,
} from '@partscope/fit/types'
import { DriveSize } from '@partscope/fit/specs-storage'
import { $t, msgText } from '@partscope/i18n'
import { storageText } from './storage-text.ts'
import { selectedFans, withFans } from '@partscope/fit/fan-bank'
import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRightLeft,
  Check,
  ChevronRight,
  Copy,
  HardDrive,
  Layers,
  Plus,
  Search,
  Trash2,
  TriangleAlert,
  ArrowUpRight,
  Server,
} from 'lucide-react'
import {
  concurrentBays,
  addDrives,
  availableDriveSlot,
  reassignDrives,
  rackLimit,
  pinStorage,
  bayLabel,
  diskLimit,
  driveList,
  mismatch,
  rackReason,
  reviseDisk,
  reviseRack,
} from '@partscope/fit/storage'
import { evaluate } from '@partscope/fit/selection'
import './storage.css'

interface StorageScreen {
  mode?: 'pick' | 'many' | 'assign' | 'move' | 'carrier' | 'newCarrier'
  seat?: string
  rack?: string
  unit?: string
  product?: string
  slots?: string[]
}
interface BayRowProps {
  bay: StoragePosition
  state: StorageFit
  open: (next: StorageScreen) => void
  move: Choose
  format: ReturnType<typeof storageText>
}
const sections = [
  ['board', '主板安装位'],
  ['chassis', '机箱安装位'],
  ['rack', '扩展安装位'],
] as const
const display = (bay: StoragePosition) =>
  bay.m2
    ? [
        'M.2 ' + bay.formats.join(' / '),
        'Gen' + bay.m2.gen + ' ×' + bay.m2.width + (bay.m2.sata ? ' + SATA' : ''),
        bay.m2.back ? '背面' : bay.m2.singleOnly ? '单面盘' : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : [
        bayLabel(bay),
        bay.heights?.length
          ? bay.heights.join(' / ') + ' mm'
          : bay.maxHeight
            ? '限高 ' + bay.maxHeight + ' mm'
            : '',
        bay.bus?.join(' / '),
        bay.maxDepth ? '限深 ' + bay.maxDepth + ' mm' : '',
      ]
        .filter(Boolean)
        .join(' · ')
const labelOf = (u: MountedDrive) => u?.row?.name || u?.choice.id
const short = (s: string, max = 48) => (s?.length > max ? s.slice(0, max) + '…' : s)

function BayRow({ bay, state, open, move, format }: BayRowProps) {
  const u = state.units.find((q) => q.key === bay.taken)
  const adapter = state.adapters.find((q) => q.key === bay.taken)
  const locked = u?.role === 'drive'
  const detail = bay.disabled || bay.by || display(bay)
  return (
    <button
      className="bayRow"
      data-bay={bay.id}
      data-used={!!bay.taken}
      data-off={!!bay.disabled}
      disabled={!!bay.disabled && !bay.taken}
      onClick={() =>
        locked
          ? move('drive')
          : open(
              u
                ? { unit: u.key }
                : adapter
                  ? { rack: adapter.key }
                  : { seat: bay.id, mode: bay.external ? 'carrier' : 'pick' },
            )
      }
    >
      <span className="bayRowMain">
        <span>
          <b>{$t(bay.label)}</b>
          {bay.location && bay.m2 && <em>{format(bay.location)}</em>}
          {locked ? (
            <em>{msgText('builder.bootDrive')}</em>
          ) : adapter ? (
            <em>{msgText('builder.adapted')}</em>
          ) : u ? (
            <em>{msgText('builder.extraDrives')}</em>
          ) : null}
        </span>
        <small>{$t(detail)}</small>
      </span>
      {bay.disabled ? <TriangleAlert /> : bay.taken ? <ChevronRight /> : <Plus />}
    </button>
  )
}

export default function StoragePicker({
  config,
  index,
  result,
  change,
  choose,
  Photo,
  diskFocus,
}: PickerProps & Pick<SelectorProps, 'diskFocus'>) {
  const state = result.fit.storage
  const format = storageText(result.fit)
  const { positions, units, adapters, budget, catalog: carriers } = state
  const selected = units.filter((t) => t.role === 'second'),
    all = driveList(config)
  const [section, tab] = useState(
    () =>
      positions.find((p) => p.id === selected[0]?.position)?.group ||
      (!config.board && config.chassis ? 'chassis' : 'board'),
  )
  const [screen, view] = useState<StorageScreen>({}),
    [query, type] = useState(''),
    [note, hint] = useState('')
  const scroll = useRef<HTMLDivElement>(null),
    title = useRef<HTMLElement>(null)
  const open = (next: StorageScreen = {}) => {
    view(next)
    type('')
    hint('')
    if (scroll.current) scroll.current.scrollTop = 0
  }
  useEffect(() => {
    if (diskFocus?.rack) {
      tab('rack')
      open(
        diskFocus.seat
          ? { rack: diskFocus.rack, seat: diskFocus.seat, mode: 'pick' }
          : { rack: diskFocus.rack },
      )
    } else if (diskFocus?.card) {
      tab('rack')
      open()
    } else if (diskFocus?.id) open({ unit: diskFocus.id })
  }, [diskFocus])
  useEffect(() => {
    if (Object.keys(screen).length) title.current?.focus({ preventScroll: true })
  }, [screen])
  const seat = positions.find((p) => p.id === screen.seat)
  const u = selected.find((d) => d.key === screen.unit)
  const rack = adapters.find((a) => a.key === screen.rack)
  const rackBays = (a: MountedRack) => positions.filter((b) => b.rack === a.key)
  const count = (a: MountedRack) =>
    units.filter((d) => (d.position || d.choice.slot)?.startsWith('rack/' + a.key + '/')).length
  const compatible = (bay: StoragePosition, info: DriveInfo) => !bay.taken && !mismatch(bay, info)
  const occupied = positions.filter((b) => b.group === section)
  const available = concurrentBays(occupied.filter((p) => !p.taken && !p.disabled))
  const pending = selected.filter((t) => !t.position)
  const orphan = units.find((t) => t.role === 'drive' && !t.position && t.choice.slot && t.row)
  const unallocated = adapters.filter((a) => a.reason)
  const repair = pending.length ? reassignDrives(config, state) : null
  const deficit = budget.filter((p) => p.level === 'bad')
  const current = positions.find((p) => p.id === u?.position)
  const groups = positions.filter(
    (p) => p.group === 'chassis' && p.formats.some((f) => carriers.some((r) => DriveSize.same(r.input, f))),
  )
  const commit = (next: BuildConfig, msg: string, target?: string) => {
    change(next)
    open()
    hint(msg)
    if (target) tab(target)
  }
  const addDisk = (id: string, bay?: StoragePosition, replaceKey?: string) => {
    const drive = index.groups.drive.find((row) => row.id === id)
    if (!drive) return
    const slot = bay?.id || availableDriveSlot(state, drive.info, replaceKey)
    const next = reviseDisk(pinStorage(config, state), replaceKey ?? null, { id, slot })
    const key = replaceKey || driveList(next).at(-1)?.key
    const updated = evaluate(index, next).fit.storage
    const unit = updated.units.find((t) => t.key === key)
    const position = updated.positions.find((b) => b.id === unit?.position)
    commit(
      next,
      unit?.position
        ? '已装入 ' + [position?.location, position?.label].filter(Boolean).join(' · ')
        : '已保留在清单 · ' + (unit?.reason || '待分配'),
      (position || bay)?.group,
    )
  }
  const addRack = (type: RackSpec, bay: StoragePosition) => {
    const next = reviseRack(pinStorage(config, state), rack?.key ?? null, { id: type.id, slot: bay.id })
    commit(next, '已占用 ' + bay.label + '，可选择子盘位。', 'rack')
  }
  const mode = screen.mode
  const picking = mode === 'pick' || mode === 'many'
  const bulk = mode === 'assign' && index.groups.drive.find((r) => r.id === screen.product)
  const checked = screen.slots || []
  const max = diskLimit - all.length
  const batch = bulk && addDrives(config, state, bulk, checked)
  const preview = batch && batch !== config ? evaluate(index, batch) : null
  const toggle = (list: string[]) => view({ ...screen, slots: list })
  const pinNames = (b: StoragePosition) => [b.location, b.label].filter(Boolean).join(' · ')
  const moving = mode === 'move' && u?.row
  const convert = mode === 'carrier'
  const adding = mode === 'newCarrier'
  const home = !bulk && !picking && !moving && !convert && !adding && !u && !rack
  const previous = () =>
    open(
      bulk
        ? { mode: 'many' }
        : !home && mode && u
          ? { unit: u.key }
          : !home && mode && rack
            ? { rack: rack.key }
            : {},
    )
  const heading = home
    ? '扩展盘'
    : bulk
      ? '选择安装位'
      : mode === 'many'
        ? '批量添加同款'
        : moving
          ? '移动硬盘'
          : picking
            ? u
              ? '更换硬盘'
              : '添加硬盘'
            : convert || adding
              ? '选择转接件'
              : rack
                ? '管理转接件'
                : '管理硬盘'
  const options = index.groups.drive.filter((row) =>
    (row.brand + ' ' + row.name + ' ' + row.sub).toLowerCase().includes(query.trim().toLowerCase()),
  )
  const nextChoice = (row: InventoryRow<'drive'>) =>
    !seat ? null : seat.taken && seat.taken !== u?.key ? '盘位已占用' : mismatch(seat, row.info)
  const slotsFor = (row: InventoryRow<'drive'>) => positions.filter((b) => compatible(b, row.info))
  const optionsWithNotes = home
    ? occupied
    : bulk
      ? slotsFor(bulk)
      : moving
        ? slotsFor(moving)
        : seat
          ? [seat]
          : []
  const tailNote = optionsWithNotes.find((b) => b.tailNote && !b.disabled)?.tailNote
  const tile = (bay: StoragePosition) => (
    <BayRow key={bay.id} bay={bay} state={state} open={open} move={choose} format={format} />
  )
  const opt = seat?.group === 'chassis' && carriers.some((r) => DriveSize.has(seat.formats, r.input))
  const top = seat
    ? [seat.location, seat.label, display(seat)].filter(Boolean).join(' · ')
    : u
      ? labelOf(u)
      : null
  const split = selected.find((t) => t.m2?.split)
  return (
    <section
      className="diskDesk"
      aria-label={msgText('builder.extraDrives2')}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !home) {
          e.preventDefault()
          previous()
        }
      }}
    >
      <header className="diskHead">
        {!home && (
          <button onClick={previous} aria-label={msgText('builder.backToBays')}>
            <ArrowLeft />
          </button>
        )}
        <b tabIndex={-1} ref={title}>
          {$t(heading)}
        </b>
        {home && (
          <>
            <small>{msgText('builder.drives2', selected.length)}</small>
            <button
              className="diskBatch"
              disabled={!max || !positions.some((p) => !p.disabled && !p.taken && !p.external)}
              onClick={() => open({ mode: 'many' })}
            >
              {msgText('builder.addMultiple')}
            </button>
            <button
              className="diskAction"
              onClick={() => open({ mode: 'pick' })}
              disabled={all.length >= diskLimit}
            >
              <Plus />
              {msgText('builder.addDrive')}
            </button>
          </>
        )}
      </header>
      {home && (
        <div className="bayTabs" role="group" aria-label={msgText('builder.mountType')}>
          {sections.map(([k, name]) => (
            <button
              key={k}
              aria-pressed={section === k}
              onClick={() => {
                open()
                tab(k)
              }}
            >
              {$t(name)}
              <small aria-hidden="true">
                {positions.filter((p) => p.group === k && !p.disabled && !p.taken).length}{' '}
                {msgText('builder.free')}
              </small>
            </button>
          ))}
        </div>
      )}
      <div ref={scroll} className="diskBody">
        <div className="diskToast" role="status">
          {format(note)}
        </div>
        {tailNote && <p className="diskHint">{$t(tailNote)}</p>}
        {home && (
          <>
            {deficit.length > 0 && (
              <div role="status" className="diskWarn">
                <TriangleAlert />
                {$t(
                  deficit
                    .map((p) =>
                      msgText('phrases.insufficientRequiredAvailable', p.label, p.used, p.max ?? '—'),
                    )
                    .join('，'),
                )}
              </div>
            )}
            {orphan && (
              <button className="diskWide diskRemove" onClick={() => choose('drive')}>
                <TriangleAlert />
                {msgText('builder.assignBootDrive')}
                <ChevronRight />
              </button>
            )}
            {unallocated.map((a) => (
              <button key={a.key} className="diskWide diskRemove" onClick={() => open({ rack: a.key })}>
                <TriangleAlert />
                <span className="bayRowMain">
                  {$t(a.label)} · {$t(a.reason)}
                </span>
                <ChevronRight />
              </button>
            ))}
            {pending[0] && repair && (
              <div className="diskRescue">
                <button className="diskWarn" onClick={() => open({ unit: pending[0]?.key })}>
                  <TriangleAlert />
                  {pending.length} {msgText('builder.extraDrivesUnassigned')}
                  <ChevronRight />
                </button>
                {repair.count > 0 && (
                  <button
                    className="diskLink"
                    onClick={() =>
                      commit(
                        repair.config,
                        msgText('phrases.reassignedDrivesWhilePreservingOccupiedBaysUse', repair.count),
                      )
                    }
                  >
                    {msgText('builder.autoAssign')} {$t(repair.count)} {msgText('builder.drives')}
                  </button>
                )}
              </div>
            )}
            <div className="bayTitle">
              <b>
                {section === 'board'
                  ? $t(result.rows.board?.name || msgText('builder.motherboard'))
                  : section === 'chassis'
                    ? $t(result.rows.chassis?.name || msgText('builder.case'))
                    : msgText('builder.adaptersAndExpansionCards')}
              </b>
              <span>
                {occupied.some((b) => b.alternatives?.length)
                  ? msgText('phrases.addUpToAtOnce', available.length)
                  : msgText('phrases.free2', available.length, occupied.length)}
              </span>
            </div>
            <div className="bayGroup">{occupied.filter((b) => !b.rack).map(tile)}</div>
            {section === 'rack' && index.groups.aic?.length > 0 && (
              <button className="diskLink" onClick={() => choose('aic')}>
                {msgText('builder.manageExpansionCards')}
                <ChevronRight />
              </button>
            )}
            {section === 'chassis' && index.groups.bay?.length > 0 && (
              <button className="diskLink" onClick={() => choose('bay')}>
                {msgText('builder.manageDriveCages')}
                <ChevronRight />
              </button>
            )}
            {section === 'chassis' &&
              [
                ...new Set(
                  occupied
                    .map((s) => s.blockedBy)
                    .filter((key): key is HardwareRole => !!key && hardwareRole(key)),
                ),
              ].map((k) => (
                <button key={k} className="diskLink" onClick={() => choose(k)}>
                  {msgText('builder.adjust')}
                  {k === 'gpu' ? msgText('catalog.graphicsCards') : msgText('builder.cpuCooler')}
                  {msgText('builder.releaseMount')}
                  <ChevronRight />
                </button>
              ))}
            {section === 'rack' &&
              adapters.map((a) => (
                <div key={a.key} className="rackGroup">
                  <button data-adapter={a.key} className="bayRow" onClick={() => open({ rack: a.key })}>
                    <Layers />
                    <span className="bayRowMain">
                      <b>{$t(a.label)}</b>
                      <small>
                        {$t(a.reason || a.parent)} · {$t(count(a))} / {rackBays(a).length}{' '}
                        {msgText('builder.drives')}
                      </small>
                    </span>
                    <ChevronRight />
                  </button>
                  <div className="bayGroup">{rackBays(a).map(tile)}</div>
                </div>
              ))}
            {!occupied.length && (
              <div className="bayEmpty">
                <Server />
                <p>
                  {section === 'board'
                    ? msgText('builder.noM2MountsRegisteredForThis')
                    : section === 'chassis'
                      ? msgText('builder.noDedicatedDriveBaysRegisteredForThis')
                      : msgText('builder.installACageAdapterOrExpansionCard')}
                </p>
                {(section === 'board' || section === 'chassis') && (
                  <button className="diskLink" onClick={() => choose(section)}>
                    {section === 'board' ? msgText('builder.chooseBoard') : msgText('builder.chooseCase')}
                    <ChevronRight />
                  </button>
                )}
              </div>
            )}
            {section === 'chassis' &&
              occupied
                .filter((b) => b.blocked)
                .map((b) => {
                  const affected = selectedFans(config, result).filter((f) => b.conflicts?.includes(f.slot))
                  return (
                    <div key={b.id} className="carrier">
                      <b>
                        {$t(b.label)} {msgText('builder.sharedBracketRequired')}
                      </b>
                      <p>
                        {$t(
                          affected
                            .map(
                              (v) =>
                                result.v.chassis?.mounts?.fans.find((f) => f.id === v.slot)?.label || v.slot,
                            )
                            .join('、'),
                        )}
                      </p>
                      <button className="diskLink" onClick={() => choose('fan')}>
                        {msgText('builder.adjustFans')}
                        <ChevronRight />
                      </button>
                      {!!affected.length && (
                        <button
                          className="diskLink diskRemove"
                          onClick={() => {
                            const next = withFans(
                              config,
                              selectedFans(config, result).filter((f) => !b.conflicts?.includes(f.slot)),
                            )
                            commit(next, msgText('builder.removedTheBlockingFansOnlyUseUndo'), 'chassis')
                          }}
                        >
                          {msgText('builder.removeBlocking')} {affected.length} {msgText('builder.fans2')}
                        </button>
                      )}
                    </div>
                  )
                })}
            {section === 'chassis' && occupied.length > 0 && (
              <p className="diskHint">
                {$t(result.v.chassis?.storage?.note || msgText('builder.aDualSizeTrayTakesOneDrive'))}
              </p>
            )}
            {section === 'rack' && (
              <button
                className="diskWide"
                disabled={adapters.length >= rackLimit}
                onClick={() => open({ mode: 'newCarrier' })}
              >
                <Plus />
                {msgText('builder.addAdapterOrCage')}
              </button>
            )}
            {split && (
              <label className="diskWide">
                <input
                  type="checkbox"
                  checked={!!config.fullM2}
                  onChange={(e) => change({ ...config, fullM2: e.target.checked })}
                />
                {$t(split.position)} {msgText('builder.fullSpeedAffectsUsb4')}
              </label>
            )}
            <div className="bayTitle">
              <b>{msgText('builder.selectedDrives')}</b>
              <span>
                {selected.filter((d) => d.position).length} {msgText('builder.assigned')}
              </span>
            </div>
            {selected.length === 0 && (
              <p className="diskHint">{msgText('builder.selectAnEmptyBayOrUseAdd')}</p>
            )}
            {selected.map((d) => (
              <button
                key={d.key}
                className="unitLine"
                data-disk={d.key}
                data-off={!d.position}
                onClick={() => open({ unit: d.key })}
              >
                <Photo row={d.row} Icon={HardDrive} />
                <span className="bayRowMain">
                  <b title={$t(labelOf(d))}>{short($t(labelOf(d)), 36)}</b>
                  <small>
                    {format(
                      d.reason ||
                        [d.label, d.link].filter(Boolean).join(' · ') ||
                        msgText('builder.chooseAMount'),
                    )}
                  </small>
                </span>
                <ChevronRight />
              </button>
            ))}
            {!!budget.length && (
              <div className="diskBudget">
                <div className="bayTitle">
                  <b>{msgText('builder.dataAndPower')}</b>
                  <span>{msgText('builder.requiredRegistered')}</span>
                </div>
                {budget.map((q) => (
                  <div key={q.label} data-level={q.level}>
                    <span>{$t(q.label)}</span>
                    <b>
                      {$t(q.used)} / {$t(q.max ?? msgText('builder.unverified'))}
                      {q.level === 'bad' ? ' ' + msgText('builder.shortBy') : $t('')}
                    </b>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
        {!home && top && <div className="diskLead">{format(top)}</div>}
        {picking && (
          <>
            {seat &&
              !u &&
              pending
                .filter((d) => d.row && compatible(seat, d.row.info))
                .map((d) => (
                  <button className="diskWide" key={d.key} onClick={() => addDisk(d.choice.id, seat, d.key)}>
                    <ArrowRightLeft />
                    <span className="bayRowMain">
                      <b>
                        {msgText('builder.installSelected')} {$t(short(labelOf(d), 30))}
                      </b>
                      <small>
                        {msgText('builder.unassigned2')} {$t(d.key)}
                        {msgText('builder.keepQuantity')}
                      </small>
                    </span>
                  </button>
                ))}
            {opt && !u && (
              <button
                className="diskWide"
                disabled={adapters.length >= rackLimit}
                onClick={() => open({ mode: 'carrier', seat: seat.id })}
              >
                <Layers />
                {msgText('builder.useAnAdapter')}
                <ChevronRight />
              </button>
            )}
            <label className="diskFind">
              <Search />
              <input
                aria-label={msgText('builder.findADrive')}
                placeholder={msgText('builder.modelSizeOrInterface')}
                value={query}
                onChange={(e) => type(e.target.value)}
              />
            </label>
            {mode === 'many' ? (
              <p className="diskHint">{msgText('builder.chooseADriveAndSelectEmptyPositions')}</p>
            ) : (
              !seat && <p className="diskHint">{msgText('builder.usesSuitableFreeSlotsFirstOtherDrives')}</p>
            )}
            {options
              .sort(
                (a, b) =>
                  Number(!!nextChoice(a)) - Number(!!nextChoice(b)) ||
                  Number(!slotsFor(a).length) - Number(!slotsFor(b).length),
              )
              .map((row) => {
                const free = concurrentBays(slotsFor(row)).length
                const reason =
                  mode === 'many' && !free ? msgText('builder.noAvailableMount') : nextChoice(row)
                return (
                  <button
                    key={row.id}
                    data-option={row.id}
                    className="unitLine"
                    disabled={!!reason || (!u && all.length >= diskLimit)}
                    onClick={() =>
                      mode === 'many'
                        ? open({ mode: 'assign', product: row.id })
                        : addDisk(row.id, seat, u?.key)
                    }
                  >
                    <Photo row={row} Icon={HardDrive} />
                    <span className="bayRowMain">
                      <b>{$t(row.name)}</b>
                      <small>{$t(row.sub)}</small>
                      <em>
                        {$t(
                          reason ||
                            (!row.product ? msgText('builder.specPrefix') : '') +
                              (seat
                                ? msgText('builder.select2')
                                : free
                                  ? msgText('phrases.available', free)
                                  : msgText('builder.unassigned')),
                        )}
                      </em>
                    </span>
                    {!reason && <Plus />}
                  </button>
                )
              })}
            {!options.length &&
              (query.trim() ? (
                <AskForModel query={query} category={$t(roleTitle.drive)} />
              ) : (
                <p className="diskHint">{msgText('builder.noMatchingDrives')}</p>
              ))}
          </>
        )}
        {bulk && (
          <>
            <div className="diskLead">{$t(bulk.name)}</div>
            {sections.map(([group, label]) => {
              const bays = slotsFor(bulk).filter((b) => b.group === group)
              if (!bays.length) return null
              const ids = concurrentBays(
                  bays.filter((b) => !b.alternatives?.some((k) => checked.includes(k))),
                ).map((b) => b.id),
                full = ids.every((id) => checked.includes(id)),
                rest = checked.filter((id) => !bays.some((b) => b.id === id))
              return (
                <div className="bayGroup" key={group}>
                  <div className="bayTitle">
                    <b>{$t(label)}</b>
                    <button
                      className="diskLink"
                      disabled={!full && rest.length + ids.length > max}
                      onClick={() => toggle(full ? rest : rest.concat(ids))}
                    >
                      {full ? msgText('builder.deselectAll') : msgText('phrases.selectAll', ids.length)}
                    </button>
                  </div>
                  {bays.map((b) => {
                    const on = checked.includes(b.id),
                      alternative = bays.find((o) => o.alternatives?.includes(b.id) && checked.includes(o.id))
                    return (
                      <label key={b.id} className="bayCheck" data-used={on}>
                        <input
                          type="checkbox"
                          checked={on}
                          disabled={!on && (!!alternative || checked.length >= max)}
                          onChange={() => toggle(on ? checked.filter((n) => n !== b.id) : [...checked, b.id])}
                        />
                        <span className="bayRowMain">
                          <b>{format(pinNames(b))}</b>
                          <small>
                            {alternative
                              ? msgText('phrases.sharesATrayWith', alternative.label)
                              : $t(display(b))}
                          </small>
                        </span>
                      </label>
                    )
                  })}
                </div>
              )
            })}
            {!slotsFor(bulk).length && (
              <p className="diskHint">{msgText('builder.noMatchingFreePositionGoBackTo')}</p>
            )}
          </>
        )}
        {u && !mode && (
          <>
            <p className="diskHint">
              {format(
                u.reason || [u.label, u.link].filter(Boolean).join(' · ') || msgText('builder.chooseAMount'),
              )}{' '}
              · {$t(u.row?.sub)}
            </p>
            {u.install && <p className="diskHint">{$t(u.install)}</p>}
            <button className="diskWide" disabled={!u.row} onClick={() => open({ ...screen, mode: 'move' })}>
              <ArrowRightLeft />
              {msgText('builder.moveToAnotherSlot2')}
            </button>
            <button className="diskWide" onClick={() => open({ ...screen, seat: current?.id, mode: 'pick' })}>
              <HardDrive />
              {msgText('builder.replaceDrive2')}
            </button>
            {u.row && (
              <button
                className="diskWide"
                disabled={all.length >= diskLimit || !slotsFor(u.row).length}
                onClick={() => addDisk(u.choice.id)}
              >
                <Copy />
                {msgText('builder.addAnotherFree')} {concurrentBays(slotsFor(u.row)).length}{' '}
                {msgText('builder.positions')}
              </button>
            )}
            {u.row?.product && (
              <a className="diskLink" href={'#' + u.row.id}>
                {msgText('builder.viewInAtlas')}
                <ArrowUpRight />
              </a>
            )}
            <button
              className="diskWide diskRemove"
              onClick={() => commit(reviseDisk(config, u.key, null), msgText('builder.removedOneExtraDrive'))}
            >
              <Trash2 />
              {msgText('builder.removeDrive')}
            </button>
          </>
        )}
        {moving && (
          <>
            {sections.map(([group, label]) => (
              <React.Fragment key={group}>
                <div className="bayTitle">
                  <b>{$t(label)}</b>
                </div>
                {positions
                  .filter((p) => p.group === group)
                  .map((b) => (
                    <button
                      key={b.id}
                      className="bayRow"
                      data-move={b.id}
                      disabled={!!b.taken || !!mismatch(b, moving.info, u.key)}
                      onClick={() => addDisk(u.choice.id, b, u.key)}
                    >
                      <span className="bayRowMain">
                        <b>{format([b.location, b.label].filter(Boolean).join(' · '))}</b>
                        <small>
                          {b.taken === u.key
                            ? msgText('builder.currentMount2')
                            : $t(b.by || mismatch(b, moving.info, u.key) || display(b))}
                        </small>
                      </span>
                      {b.taken === u.key ? <Check /> : <ChevronRight />}
                    </button>
                  ))}
                {!positions.some((p) => p.group === group) && (
                  <p className="diskHint">{msgText('builder.noPositionsAvailable')}</p>
                )}
              </React.Fragment>
            ))}
          </>
        )}
        {rack && !mode && (
          <>
            <div className="diskLead">{$t(rack.label)}</div>
            <p className="diskHint">
              {$t(rack.reason || rack.parent)} · {$t(rack.spec?.note)}
            </p>
            {rack.install && (
              <p className="diskHint">
                {$t(rack.install)}
                {$t(!rack.spec?.row && msgText('builder.mountEstimateNote'))}
              </p>
            )}
            {state.banks
              .filter((b) => b.key === rack.key)
              .map((b) => (
                <p key={b.bank} className="diskHint" data-level={b.shortage ? 'bad' : 'check'}>
                  {$t(b.label)} · {b.drives.length} {msgText('builder.drive')}
                  {$t(b.lanes ? ' · PCIe ×' + b.lanes + (b.max != null ? ' / ×' + b.max : '') : '')} ·{' '}
                  {b.shortage ? msgText('builder.insufficientBackplaneLanes') : msgText('builder.verifyHost')}
                </p>
              ))}
            <div className="bayGroup">{rackBays(rack).map(tile)}</div>
            <button className="diskWide" onClick={() => open({ ...screen, mode: 'newCarrier' })}>
              <ArrowRightLeft />
              {msgText('builder.changeParentBay')}
            </button>
            <button
              className="diskWide diskRemove"
              onClick={() =>
                commit(
                  reviseRack(pinStorage(config, state), rack.key, null),
                  count(rack)
                    ? msgText('builder.adapterRemovedDrivesStayInTheList')
                    : msgText('builder.adapterRemovedAndBayReleased'),
                  'rack',
                )
              }
            >
              <Trash2 />
              {msgText('builder.removeAdapter')}
              {count(rack) > 0 ? msgText('phrases.keepDrives', count(rack)) : $t('')}
            </button>
          </>
        )}
        {(adding || convert) && (
          <>
            <p className="diskHint">
              {seat
                ? msgText('builder.thisPositionWillBeOccupiedTraysWill')
                : msgText('builder.chooseAnAdapterThenSelectTheCase')}
              {msgText('builder.checkMountingHolesAndPlugClearance')}
            </p>
            {carriers
              .filter((r) => !rack || r.id === rack.id)
              .filter((r) => !seat || DriveSize.has(seat.formats, r.input))
              .sort(
                (a, b) =>
                  Number(!groups.some((g) => !g.taken && !rackReason(g, a, positions, rack?.key))) -
                  Number(!groups.some((g) => !g.taken && !rackReason(g, b, positions, rack?.key))),
              )
              .map((r) => {
                const bays = (seat ? [seat] : groups).filter((b) => DriveSize.has(b.formats, r.input))
                return (
                  <div className="carrier" key={r.id}>
                    <b>{$t(r.name)}</b>
                    <a href={r.url} rel="noreferrer" target="_blank">
                      {$t(r.model)}
                      <ArrowUpRight />
                    </a>
                    <p>{$t(r.note)}</p>
                    {!bays.length && (
                      <small>
                        {msgText('builder.noRegistered')} {$t(r.input)}
                        {msgText('builder.parentBay')}
                      </small>
                    )}
                    {bays.map((b) => {
                      const reason =
                        b.id === rack?.slot && !rack.reason
                          ? msgText('builder.currentPosition')
                          : rackReason(b, r, positions, rack?.key)
                      return (
                        <button
                          key={b.id}
                          className="bayRow"
                          data-carrier={r.id}
                          data-parent={b.id}
                          disabled={!!reason}
                          onClick={() => addRack(r, b)}
                        >
                          <span className="bayRowMain">
                            <b>{$t(b.label)}</b>
                            <small>{$t(reason || msgText('phrases.installHere', bayLabel(b)))}</small>
                          </span>
                          {!reason && <Plus />}
                        </button>
                      )
                    })}
                  </div>
                )
              })}
            <button className="diskLink" onClick={() => choose('chassis')}>
              {msgText('builder.viewCaseSpecs')}
              <ChevronRight />
            </button>
          </>
        )}
      </div>
      {bulk && batch && (
        <footer className="diskConfirm">
          {preview?.fit.storage.budget
            .filter((d) => d.level === 'bad')
            .map((d) => (
              <div role="status" key={d.label} className="diskWarn">
                <TriangleAlert />
                {$t(d.label)}
                {msgText('builder.shortNeed')} {$t(d.used)} {msgText('builder.positionsOnly')} {$t(d.max)}{' '}
                {msgText('builder.positions2')}
              </div>
            ))}
          <button
            className="diskWide"
            disabled={!preview}
            onClick={() =>
              commit(
                batch,
                msgText('phrases.added2', checked.length, bulk.name),
                positions.find((p) => p.id === checked[0])?.group,
              )
            }
          >
            <Check />
            {msgText('builder.confirm')} {checked.length} {msgText('builder.drives')}
          </button>
        </footer>
      )}
    </section>
  )
}
