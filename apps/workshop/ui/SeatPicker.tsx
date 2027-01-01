import type { Catalog, QueueRow } from './crewTypes.ts'
import { $t, msgText } from '@partscope/i18n'
import { useRef, useState } from 'react'
import { Workflow, Pin, X, ChevronDown } from 'lucide-react'
import { post } from './api'

export function SeatPicker({
  catalog,
  rows,
  refresh,
  used,
  compact = false,
}: {
  catalog: Catalog
  rows: QueueRow[]
  refresh: () => void
  used: number
  compact?: boolean
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const [error, warn] = useState(''),
    [changes, change] = useState<Record<number, { key: string; expected: string } | null>>({}),
    [saving, lock] = useState(false)
  const max = catalog?.seatCapacity || 8,
    fixed = rows.filter((r) => r.reserved)
  const jobs = Array.from({ length: max }, (_, i) => {
    const slot = i + 1
    const live = rows.find((r) => r.seat?.slot === slot),
      pin = fixed.find((r) => r.reserved === slot)
    return { slot, live, pin, holder: pin || live }
  })
  async function apply(slot: number) {
    const request = changes[slot]
    if (saving || !request) return
    warn('')
    lock(true)
    try {
      const { key, expected } = request
      await post('crew/' + (key || expected) + '/reserve', { slot: key ? slot : 0, expected })
      change((v) => ({ ...v, [slot]: null }))
      refresh()
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      warn(e.message)
      refresh()
    } finally {
      lock(false)
    }
  }
  return (
    <>
      <button
        type="button"
        className={'seatEntry' + (compact ? ' miniPins' : '')}
        onClick={() => {
          change({})
          warn('')
          modal.current?.showModal()
        }}
        aria-label={msgText('workshop.specifyConcurrentWorkspaces')}
        aria-haspopup="dialog"
      >
        <Workflow />
        {compact
          ? msgText('workshop.workspace2')
          : $t(
              <>
                {msgText('workshop.fixedWorkspace')} {$t(catalog?.seats ?? '…')} / {$t(max)} · {$t(used)}{' '}
                {msgText('workshop.oneThread')}
              </>,
            )}
        <ChevronDown />
      </button>
      <dialog
        className="seatDialog"
        ref={modal}
        aria-label={msgText('workshop.specifyConcurrentWorkspaces')}
        onClick={(e) => {
          if (e.target === modal.current) modal.current?.close()
        }}
      >
        <section>
          <header>
            <div>
              <h2>{msgText('workshop.specifyConcurrentWorkspaces')}</h2>
              <p>
                {msgText('workshop.alreadySpecified')} {fixed.length} / {$t(max)}　
                {msgText('workshop.currentlyExecuting')} {$t(used)} {msgText('workshop.oneThread')}
              </p>
            </div>
            <button
              onClick={() => modal.current?.close()}
              aria-label={msgText('workshop.closeWorkspaceSettings')}
            >
              <X />
            </button>
          </header>
          <div className="seatInfo">{msgText('workshop.specifyRetentionForPostProcessRetryAnd')}</div>
          {error && <p role="alert">{$t(error)}</p>}
          {jobs.map(({ slot, live, pin, holder }) => {
            const edit = changes[slot],
              expected = holder?.key || ''
            const value = edit?.key ?? pin?.key ?? ''
            const dirty = edit && edit.key !== (pin?.key || '')
            const status = live?.draining
              ? msgText('workshop.inTransition')
              : live?.state === 'blocked'
                ? msgText('workshop.pendingEvidence')
                : live?.running?.length
                  ? msgText('workshop.running')
                  : live
                    ? msgText('workshop.waitingToExecute')
                    : msgText('builder.free')
            const brief = live?.draining
              ? msgText('workshop.saveThenHandoff', live.name)
              : live?.running?.map((k) => catalog.phases[k]?.label).join('、') ||
                live?.name ||
                msgText('workshop.fillPositionsByQueue')
            return (
              <div key={slot} className="seatRow" data-slot={slot}>
                <b>{$t(String(slot).padStart(2, '0'))}</b>
                <div>
                  <select
                    aria-label={msgText('workshop.productAtStation', slot)}
                    value={value}
                    disabled={saving}
                    onChange={(e) => {
                      const key = e.target.value
                      change((m) => ({ ...m, [slot]: { key, expected } }))
                    }}
                  >
                    <option value="">
                      {msgText('workshop.autoPositioning')}
                      {$t(!pin && live ? ' · ' + live.name : '')}
                    </option>
                    {rows
                      .filter(
                        (q) =>
                          ['running', 'queued', 'blocked'].includes(q.state) &&
                          (!q.seat || q.seat.slot === slot) &&
                          (!q.reserved || q.reserved === slot),
                      )
                      .map((q) => (
                        <option key={q.key} value={q.key}>
                          {$t(q.name)}
                        </option>
                      ))}
                  </select>
                  <p title={$t(brief)}>
                    <i data-running={!!live?.running?.length} />
                    {$t(status)}　{$t(brief)}
                  </p>
                </div>
                {dirty ? (
                  <button className="applySeat" disabled={saving} onClick={() => apply(slot)}>
                    {value ? msgText('workshop.specify') : msgText('workshop.release')}
                  </button>
                ) : pin ? (
                  <button
                    className="seatPinned"
                    title={msgText('workshop.selectAutoPositioningToRemoveTheConstraint')}
                    onClick={() => change((m) => ({ ...m, [slot]: { key: '', expected } }))}
                  >
                    <Pin />
                    {msgText('workshop.alreadySpecified')}
                  </button>
                ) : (
                  <span>{msgText('shell.auto')}</span>
                )}
              </div>
            )
          })}
        </section>
      </dialog>
    </>
  )
}
