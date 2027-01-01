import type { ChassisInfo, FittedSlot } from '@partscope/fit/types'
import type { PickerProps } from './types.ts'
import type { GpuEditor } from './gpu-choice.ts'
import { $t, msgText } from '@partscope/i18n'
import React, { useEffect, useRef } from 'react'
import { ArrowLeft, Check, ChevronDown, ChevronRight, Plus, Trash2, TriangleAlert, X } from 'lucide-react'
import { gpuConflict, slotWarning } from '@partscope/fit/expansion'
import { changeGpuSocket } from './gpu-choice.ts'
import './gpu-picker.css'

const bankName = (slot: FittedSlot, chassis: ChassisInfo | undefined) => {
  if (slot?.bank === 'riser') return '前置转接'
  if (slot?.bank === 'rear' || slot?.side === 'rear') return '背面直插'
  return chassis ? '后窗直插' : '主板直插'
}

export function GpuControls({
  editor,
  select,
  showSlots,
}: {
  editor: GpuEditor
  select: (id: string) => void
  showSlots: () => void
}) {
  const { current, cards, adding } = editor
  const first = cards[0]
  if (!first) return null
  if (adding)
    return (
      <div className="gpuEditor gpuDraft" role="group" aria-label={msgText('fit.addGpu')}>
        <strong>{msgText('fit.chooseAGpuToAdd')}</strong>
        <button onClick={() => select(first.key)}>
          <X />
          {msgText('fit.cancel')}
        </button>
      </div>
    )
  if (!current) return null
  const slot = current.socket?.id || current.requested
  return (
    <div className="gpuEditor" data-gpu-key={current.key}>
      {cards.length > 1 ? (
        <label className="gpuSwitch">
          <select
            aria-label={msgText('fit.editGpu')}
            value={current.key}
            onChange={(e) => select(e.target.value)}
          >
            {cards.map((g, i) => (
              <option key={g.key} value={g.key}>
                {i + 1} · {$t(g.row?.name || g.id)} ·{' '}
                {g.socket?.id || g.requested || msgText('builder.chooseAMount')}
              </option>
            ))}
          </select>
          <ChevronDown />
        </label>
      ) : (
        <strong title={$t(current.row?.name || current.id)}>{$t(current.row?.name || current.id)}</strong>
      )}
      {cards.length < 16 && (
        <button className="gpuAdd" onClick={() => select('+')}>
          <Plus />
          {msgText('fit.addGpu')}
        </button>
      )}
      <button
        className="gpuSlotOpen"
        data-gpu-slot={slot || ''}
        onClick={showSlots}
        data-conflict={!!current.reason}
      >
        {current.reason && <TriangleAlert />}
        <span>
          {slot || msgText('builder.chooseAMount')}
          {slot && !current.requested && <> · {msgText('shell.auto')}</>}
        </span>
        <b>{slot ? msgText('fit.changeSlot') : msgText('fit.chooseSlot')}</b>
        <ChevronRight />
      </button>
    </div>
  )
}

function SocketSpec({ socket: s }: { socket: FittedSlot }) {
  return (
    <small>
      {msgText('fit.mechanical2')} ×{s.mechanical}
      {s.open && <> · {msgText('fit.openEnded')}</>} ·{' '}
      {s.lanes ? (
        <>
          {msgText('fit.wired')} {s.gen ? 'PCIe ' + s.gen + '.0 ' : ''}×{s.lanes}
        </>
      ) : (
        msgText('builder.lanesToVerify')
      )}
    </small>
  )
}

export function GpuSockets({
  editor,
  result,
  config,
  change,
  close,
  choose,
  remove,
  riser,
}: Pick<PickerProps, 'result' | 'config' | 'change' | 'choose'> & {
  editor: GpuEditor
  close: () => void
  remove: () => void
  riser: React.ReactNode
}) {
  const { current: g } = editor
  const { expansion, case: frame } = result.fit
  const { slots } = expansion
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    back.current?.focus()
  }, [])
  if (!g) return null
  const commit = (slot: string | undefined) => {
    change(changeGpuSocket(config, g, slot))
    close()
  }
  const first = g.socket?.bank === 'riser' ? frame?.riser?.firstSlot : g.first
  const span = g.span
  return (
    <section
      className="diskDesk gpuSockets"
      aria-label={msgText('fit.gpuMountingPosition')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          close()
        }
      }}
    >
      <header className="diskHead">
        <button ref={back} onClick={close} aria-label={msgText('fit.backToGpuModels')}>
          <ArrowLeft />
        </button>
        <b>{msgText('fit.graphicsSlot')}</b>
        <button
          onClick={remove}
          title={msgText('fit.removeThisGpu')}
          aria-label={msgText('fit.removeThisGpu')}
        >
          <Trash2 />
        </button>
      </header>
      <div className="diskBody">
        <div className="gpuStatus">
          <strong>{$t(g.row?.name || g.id)}</strong>
          {g.socket && (
            <span>
              {$t(bankName(g.socket, result.v.chassis))} · {g.socket.id}
            </span>
          )}
          {g.link && <small>{$t(g.link)}</small>}
          {frame &&
            g.socket &&
            first != null &&
            Number.isInteger(first) &&
            first >= 0 &&
            span != null &&
            span > 0 &&
            !g.reason && (
              <small>
                {msgText('fit.caseCovers')} {first + 1}
                {span > 1 ? ' – ' + (first + span) : ''}
              </small>
            )}
          {g.reason && (
            <small className="gpuBlock" role="status">
              {$t(g.reason)}
            </small>
          )}
        </div>
        {riser}
        <button className="diskLink" onClick={() => choose('board')}>
          {$t(result.rows.board?.name || msgText('builder.chooseBoard'))}
          <ChevronRight />
        </button>
        <div className="bayGroup" aria-label={msgText('fit.graphicsSlot')} role="group">
          {!!slots.length && (
            <button
              className="bayRow"
              data-gpu-target="auto"
              aria-pressed={!g.requested}
              disabled={!g.requested}
              onClick={() => commit(undefined)}
            >
              <span className="bayRowMain">
                <b>{msgText('fit.automaticSlot')}</b>
              </span>
              {!g.requested && <Check />}
            </button>
          )}
          {slots.map((s) => {
            const actual = g.socket?.id === s.id
            const pinned = g.requested === s.id
            const info = g.info || g.row?.info
            const reason = info && gpuConflict(s, info, expansion, g.key)
            const warning = info && !reason && slotWarning(s, info, expansion, false)
            return (
              <button
                key={s.id}
                className="bayRow"
                data-gpu-target={s.id}
                data-bank={s.bank}
                data-used={actual}
                aria-pressed={pinned}
                data-conflict={!!reason}
                disabled={!!reason || pinned || !g.row}
                onClick={() => commit(s.id)}
              >
                <span className="bayRowMain">
                  <b>
                    {s.id} · {$t(bankName(s, result.v.chassis))}
                  </b>
                  <SocketSpec socket={s} />
                  {s.laneNote && <small>{$t(s.laneNote)}</small>}
                  {warning && <small className="gpuBlock">{$t(warning)}</small>}
                  {actual && !reason && (
                    <small className="gpuCurrent">{msgText('fit.currentPosition')}</small>
                  )}
                  {reason && <small className="gpuBlock">{$t(reason)}</small>}
                </span>
                {reason ? <TriangleAlert /> : pinned ? <Check /> : <Plus />}
              </button>
            )
          })}
        </div>
        {!slots.length && result.rows.board && (
          <p className="diskHint">{msgText('builder.noSupportedSlotPositionsRegistered')}</p>
        )}
        {expansion.cards.length > 0 && (
          <button className="diskLink" onClick={() => choose('aic')}>
            {msgText('builder.manageExpansionCards')}
            <ChevronRight />
          </button>
        )}
        {!result.v.chassis && (
          <button className="diskLink" onClick={() => choose('chassis')}>
            {msgText('builder.chooseCase')}
            <ChevronRight />
          </button>
        )}
      </div>
    </section>
  )
}
