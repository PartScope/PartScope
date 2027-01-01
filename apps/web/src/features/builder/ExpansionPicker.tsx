import type { PickerProps } from './types.ts'
import { hardwareRole } from './types.ts'
import type { FittedSlot, HardwareRole, StoragePosition, NewMount } from '@partscope/fit/types'
import { DriveSize } from '@partscope/fit/specs-storage'
import { $t, msgText } from '@partscope/i18n'
import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  CircuitBoard,
  HardDrive,
  Plus,
  Server,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { reviseCard, cardConflict, cardInfo, cardSummary, slotWarning } from '@partscope/fit/expansion'
import { pinStorage, rackReason, reviseRack, rackLimit, tailSupportNote } from '@partscope/fit/storage'
import { stackAt } from '@partscope/fit/optical'
import { gpuAtSlot } from './gpu-choice.ts'
import './expansion.css'

type Announcement = string | { part: string; slot: string }

export default function ExpansionPicker({
  active,
  index,
  result,
  config,
  change,
  choose,
  Photo,
}: PickerProps & { active: 'aic' | 'bay' }) {
  const board = active === 'aic'
  const Icon = board ? CircuitBoard : Server
  const label = board ? '扩展卡' : '光驱扩展'
  const { expansion, storage } = result.fit
  const parts = board ? expansion.cards : storage.adapters.filter((a) => a.spec?.row || !a.spec)
  const catalog = board ? index.groups.aic : storage.catalog.flatMap((r) => (r.row ? [r.row] : []))
  const bays = storage.positions.filter(
    (p) => p.group === 'chassis' && DriveSize.has(p.formats, DriveSize.D525),
  )
  const seats = board ? expansion.slots : bays
  const [model, pick] = useState(''),
    [editing, edit] = useState(''),
    [message, announce] = useState<Announcement>('')
  const instance = parts.find((p) => p.key === editing)
  const selected = catalog.find((p) => p.id === (instance?.id || model))
  const spec = board ? undefined : storage.catalog.find((r) => r.id === selected?.id)
  const [pendingBare, setPendingBare] = useState(false)
  const reset = () => {
    edit('')
    pick('')
    setPendingBare(false)
  }
  const stock = selected?.role === 'aic' ? selected.info : undefined
  const exposed = cardInfo(stock, true)
  const removable = !!stock && !!exposed && exposed !== stock
  const bare = removable && (instance ? 'bare' in instance && !!instance.bare : pendingBare)
  const currentInfo = bare ? exposed : stock
  // Only a card that was already added commits immediately. A new choice
  // remains a preview until the user selects a socket or adds a pending card.
  const chooseShell = (next: boolean) => {
    if (!removable || bare === next) return
    if (instance) {
      change(
        reviseCard(pinStorage(config, storage), instance.key, {
          id: instance.id,
          slot: instance.slot,
          bare: next,
        }),
      )
    } else setPendingBare(next)
    announce('shell')
  }
  const picked = (id: string, slot?: string) => ({ id, slot, ...(bare ? { bare: true } : {}) })
  const atLimit = board ? parts.length >= 16 : storage.adapters.length >= rackLimit
  const changePart = (item: NewMount | null, note: Announcement) => {
    const base = pinStorage(config, storage)
    const update = board ? reviseCard(base, editing, item) : reviseRack(base, editing, item)
    change(update)
    announce(note)
    reset()
  }
  const location = instance && 'socket' in instance ? instance.socket?.id || instance.slot : instance?.slot
  const mount = (s: FittedSlot | StoragePosition) => {
    if (!selected) return
    const name = 'position' in s ? s.id : s.label
    changePart(picked(selected.id, s.id), { part: selected.name, slot: name })
  }
  const parent = board ? 'board' : 'chassis'
  const host = board ? '主板' : '机箱'
  const row = result.rows[parent]
  const frontOnly = board && seats.some((s) => s.side === 'rear')
  const front = frontOnly ? seats.filter((s) => s.side !== 'rear') : seats
  const available = front.filter((s) => {
    if (!('position' in s)) return !s.taken && !s.disabled
    if (frontOnly && currentInfo) return !cardConflict(s, currentInfo, expansion, editing)
    return !s.disabled && !expansion.occupied.some((o) => o.side === s.side && o.position === s.position)
  })
  const status = message === 'shell' ? (removable ? (bare ? '已拆下外壳' : '已装回外壳') : '') : message
  useEffect(() => {
    if (editing && !instance) reset()
  }, [editing, instance])
  return (
    <section
      className="diskDesk xDevices"
      aria-label={msgText('phrases.manage', label)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') reset()
      }}
    >
      <header className="diskHead">
        {(instance || selected) && (
          <button onClick={reset} aria-label={msgText('phrases.backTo', label)}>
            <ArrowLeft />
          </button>
        )}
        <b>
          {instance
            ? msgText('builder.moveToAnotherSlot')
            : selected
              ? msgText('builder.chooseMount')
              : $t(label)}
        </b>
        <small>
          {parts.length === 1 ? (
            msgText('builder.1Item')
          ) : (
            <>
              {parts.length} {msgText('builder.items')}
            </>
          )}
        </small>
      </header>
      <div className="diskBody" key={editing + '-' + model}>
        <div className="diskToast" role="status">
          {typeof status !== 'string' ? (
            <>
              {msgText('builder.selected')} · {$t(status.part)} · {$t(status.slot)}
            </>
          ) : (
            $t(status)
          )}
        </div>
        <button className="xHost" onClick={() => choose(parent)}>
          <span className="bayRowMain">
            <b>{$t(row?.name || msgText('phrases.select2', host))}</b>
            <small>
              {frontOnly ? (
                <>
                  {msgText('builder.frontSlots')} · {available.length} / {front.length}{' '}
                  {msgText('builder.available2')}
                </>
              ) : seats.length ? (
                msgText(
                  'phrases.free',
                  board ? msgText('builder.pcieSlots') : msgText('builder.525Bays'),
                  available.length,
                  seats.length,
                )
              ) : row ? (
                board ? (
                  msgText('builder.noSupportedSlotPositionsRegistered')
                ) : (
                  msgText('builder.noExternalBaysRegistered')
                )
              ) : (
                msgText('phrases.waitingForMounts', host)
              )}
            </small>
          </span>
          <ChevronRight />
        </button>
        {!board && !!seats.length && (
          <div className="xStack">
            {bays.map((s, i) => (
              <div key={s.id} data-filled={!!s.taken} data-off={!!s.disabled}>
                <span>{i + 1}</span>
                <b title={$t(s.label)}>{$t(s.label)}</b>
                <small title={$t(s.disabled || s.by)}>
                  {$t(s.disabled || s.by || msgText('builder.free'))}
                </small>
              </div>
            ))}
          </div>
        )}
        {!board && !!seats.length && result.rows.chassis?.info.storage?.note && (
          <p className="diskHint">{$t(result.rows.chassis.info.storage.note)}</p>
        )}
        {!board && bays.some((s) => s.blocked) && (
          <button className="diskLink" onClick={() => choose('fan')}>
            {msgText('builder.moveFan')}
            <ChevronRight />
          </button>
        )}
        {!board &&
          [
            ...new Set(
              bays.map((s) => s.blockedBy).filter((key): key is HardwareRole => !!key && hardwareRole(key)),
            ),
          ].map((k) => (
            <button key={k} className="diskLink" onClick={() => choose(k)}>
              {msgText('builder.adjust')}
              {k === 'gpu' ? msgText('catalog.graphicsCards') : msgText('builder.cpuCooler')}
              {msgText('builder.position')}
              <ChevronRight />
            </button>
          ))}
        {board && !!seats.length && (
          <div className="xStack">
            {expansion.slots.map((s) => {
              const claim = expansion.occupied.find((e) => e.side === s.side && e.position === s.position)
              const gpu = gpuAtSlot(expansion, s, claim)
              return (
                <div key={s.id} data-side={s.side || 'front'} data-filled={!!gpu || !!claim || !!s.disabled}>
                  <span>{$t(s.position)}</span>
                  <b>
                    {s.side === 'rear' && msgText('builder.back') + ' · '}
                    {s.id}
                  </b>
                  {gpu ? (
                    <button
                      className="gpuJump"
                      data-gpu-instance={gpu.key}
                      onClick={() => choose({ role: 'gpu', key: gpu.key })}
                      title={msgText('fit.adjustGpuPosition') + ' · ' + $t(gpu.row?.name || gpu.id)}
                    >
                      <small>{$t(gpu.row?.name || gpu.id)}</small>
                      <ChevronRight />
                    </button>
                  ) : (
                    <small>
                      {$t(
                        s.disabled ||
                          claim?.name ||
                          '×' +
                            s.mechanical +
                            ' · ' +
                            (s.lanes
                              ? msgText('phrases.connections', s.lanes)
                              : msgText('builder.lanesToVerify')),
                      )}
                    </small>
                  )}
                </div>
              )
            })}
          </div>
        )}
        {!instance && !selected ? (
          <>
            {!!parts.length && (
              <>
                <div className="bayTitle">
                  <b>{msgText('builder.selectedParts')}</b>
                  <span>{msgText('builder.clickToAdjust')}</span>
                </div>
                {parts.map((p) => {
                  const rack = 'label' in p
                  const item = rack ? p.spec?.row : p.row
                  const children = storage.positions.filter((s) =>
                    board ? s.card === p.key : s.rack === p.key,
                  )
                  const activeBays = !rack && p.bare ? children.filter((s) => !s.disabled) : children
                  return (
                    <div className="xSelected" key={p.key}>
                      <button
                        className="bayRow"
                        data-device={p.key}
                        onClick={() => {
                          edit(p.key)
                          announce('')
                        }}
                      >
                        <Photo row={item} Icon={Icon} />
                        <span className="bayRowMain">
                          <b>{$t(item?.name || p.id)}</b>
                          <small className={p.reason ? 'xCaution' : ''}>
                            {$t(
                              p.reason || (rack ? p.parent : p.socket?.id) || msgText('builder.chooseAMount'),
                            )}
                          </small>
                          {!rack && p.bare && p.row?.info.length != null && (
                            <small className="xBareBadge">
                              {msgText('builder.shellRemoved')} · {Number(p.row.info.length.toFixed(2))} mm
                            </small>
                          )}
                          {rack && p.frontGap != null && (
                            <small className="xCaution">
                              {msgText('builder.adjacentClearance')} {$t(p.frontGap)}{' '}
                              {msgText('builder.mmCheckTolerances')}
                            </small>
                          )}
                        </span>
                        {p.reason ? <TriangleAlert /> : <ChevronRight />}
                      </button>
                      {!!children.length && !activeBays.length && !p.reason && (
                        <span className="xCardBays">
                          <HardDrive />
                          {msgText('builder.refitTheShellToRestoreTheDrive')}
                        </span>
                      )}
                      {activeBays.some((s) => s.tailNote) && !p.reason && (
                        <span className="xCardBays">
                          <TriangleAlert />
                          {msgText('fit.driveEndsNeedSeparateSupport')}
                        </span>
                      )}
                      {!!activeBays.length && !p.reason && (
                        <button
                          className="diskLink"
                          onClick={() => choose({ role: 'second', [board ? 'card' : 'rack']: p.key })}
                        >
                          <HardDrive />
                          {msgText('builder.manageDrives')} {activeBays.filter((x) => x.taken).length} /{' '}
                          {activeBays.length} {msgText('builder.used')}
                          <ChevronRight />
                        </button>
                      )}
                    </div>
                  )
                })}
              </>
            )}
            <div className="bayTitle">
              <b>{board ? msgText('builder.addAnExpansionCard') : msgText('builder.addABayAdapter')}</b>
              <span>
                {catalog.length === 1 ? (
                  msgText('builder.1Model')
                ) : (
                  <>
                    {catalog.length} {msgText('builder.models')}
                  </>
                )}
              </span>
            </div>
            {catalog.map((p) => (
              <button
                key={p.id}
                className="bayRow xChoice"
                disabled={atLimit}
                onClick={() => {
                  setPendingBare(false)
                  pick(p.id)
                  announce('')
                }}
                data-choice={p.id}
              >
                <Photo row={p} Icon={Icon} />
                <span className="bayRowMain">
                  <em>{$t(p.brand)}</em>
                  <b>{$t(p.name)}</b>
                  <small>{$t(p.sub)}</small>
                </span>
                <Plus />
              </button>
            ))}
            {!catalog.length && (
              <p className="diskHint">
                {msgText('builder.installAModelPackageWith')}
                {$t(label)}
                {msgText('builder.dataFirst')}
              </p>
            )}
            <p className="diskHint">
              {board
                ? msgText('builder.slotLengthBoardWiringAndCaseBrackets')
                : msgText('builder.aDoubleHeightCageNeedsAdjacentOpenings')}
            </p>
          </>
        ) : (
          <>
            <div className="diskLead">{$t(selected?.name || instance?.id)}</div>
            {selected && (
              <>
                <p className="diskHint">
                  {$t(bare && currentInfo ? cardSummary(currentInfo) : selected.sub)}
                </p>
                {removable && (
                  <div className="xShell" role="group" aria-label={msgText('builder.addInCardShell')}>
                    <div className="xShellHead">
                      <b>{msgText('builder.shell')}</b>
                      {expansion.maxLength != null &&
                        expansion.maxLength > 0 &&
                        Number.isFinite(expansion.maxLength) && (
                          <small>
                            {msgText('builder.slotLimit')} {Number(expansion.maxLength.toFixed(2))} mm
                          </small>
                        )}
                    </div>
                    <div className="xShellModes">
                      {[false, true].map((off) => {
                        const length = (off ? exposed : stock).length
                        const over =
                          length != null && expansion.maxLength != null && length > expansion.maxLength
                        return (
                          <button
                            type="button"
                            key={String(off)}
                            data-card-shell={off ? 'off' : 'on'}
                            aria-pressed={off === bare}
                            onClick={() => chooseShell(off)}
                          >
                            <span>
                              {off ? msgText('atlas.removeShell') : msgText('builder.withShell')}
                              {off === bare && <Check size={14} />}
                            </span>
                            {length != null && (
                              <small className={over ? 'xCaution' : ''}>{Number(length.toFixed(2))} mm</small>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
                <a className="diskLink" href={'#' + selected.id + (bare ? '/shell/off' : '')}>
                  {msgText('builder.viewInAtlas')}
                  <ArrowUpRight />
                </a>
                <p className="diskHint">{$t(board ? currentInfo?.hostNote : spec?.note)}</p>
                {bare &&
                  currentInfo?.drives?.some(
                    (d) => d.needsTailSupport && d.shellOffTailSupport === undefined,
                  ) && <p className="diskHint">{$t(tailSupportNote)}</p>}
                {!board && spec?.width && spec.height && (
                  <p className="diskHint">
                    {msgText('builder.w')} {$t(spec.width)} {msgText('builder.h')} {$t(spec.height)}{' '}
                    {msgText('builder.d')} {$t(spec.depth)} mm
                  </p>
                )}
                <div className="bayGroup">
                  {seats.map((s) => {
                    const current = location === s.id && !instance?.reason
                    const pcie = 'position' in s
                    const reason = pcie
                      ? cardConflict(s, currentInfo, expansion, editing)
                      : rackReason(s, spec, storage.positions, editing)
                    const warning = pcie && !reason && slotWarning(s, currentInfo, expansion)
                    const specLine = pcie
                      ? msgText(
                          'builder.physicalPcieLanes',
                          s.mechanical,
                          s.open ? msgText('builder.openSlotSuffix') : '',
                          s.lanes
                            ? (s.gen ? 'PCIe ' + s.gen + '.0 ' : '') + '×' + s.lanes
                            : msgText('builder.lanesToVerify'),
                        )
                      : msgText('builder.insertFromFront')
                    const stack = pcie ? null : stackAt(storage.positions, s, spec?.span || 1)
                    const text = pcie
                      ? msgText(
                          'builder.bracketPosition',
                          s.side === 'rear' ? msgText('builder.reverseSlotPrefix') : '',
                          s.id,
                          s.position,
                        )
                      : stack?.map((x) => x.label).join(' + ') || s.label
                    return (
                      <button
                        key={s.id}
                        className="bayRow"
                        data-target={s.id}
                        disabled={current || !!reason}
                        onClick={() => mount(s)}
                      >
                        <span className="bayRowMain">
                          <b>{$t(text)}</b>
                          <small>
                            {current ? msgText('builder.currentMount') + ' ' : $t('')}
                            {$t(specLine)}
                          </small>
                          {(reason || warning || (pcie && s.laneNote)) && (
                            <small className="slotNote">
                              {$t(reason || warning || (pcie && s.laneNote))}
                            </small>
                          )}
                          {!pcie && !reason && s.note && <small>{$t(s.note)}</small>}
                        </span>
                        {current ? <Check /> : reason ? <TriangleAlert /> : <Plus />}
                      </button>
                    )
                  })}
                </div>
                {!seats.length && (
                  <button className="diskWide" onClick={() => choose(parent)}>
                    {msgText('builder.chooseAnother')}
                    {$t(host)}
                    <ChevronRight />
                  </button>
                )}
                {!instance && (
                  <button
                    className="diskLink"
                    onClick={() =>
                      changePart(
                        picked(selected.id, board ? 'pending' : undefined),
                        msgText('builder.partSavedAssignAMountLater'),
                      )
                    }
                  >
                    {msgText('builder.addNowAssignLater')}
                  </button>
                )}
              </>
            )}
            {instance && (
              <button
                className="diskWide diskRemove"
                onClick={() => changePart(null, msgText('builder.removedDrivesStayInTheList'))}
              >
                <Trash2 />
                {msgText('builder.removeAndKeepDrives')}
              </button>
            )}
          </>
        )}
      </div>
    </section>
  )
}
