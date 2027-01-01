// SPDX-License-Identifier: AGPL-3.0-only
import type { WiringControls, PanelReport } from './types.ts'
import type { RouteReport } from '@partscope/fit/types'
import type { Locale } from '@partscope/i18n'
import { msgText } from '@partscope/i18n'
import { useRef } from 'react'
import { Check, ChevronDown, RotateCw } from 'lucide-react'
import { browseButtons } from '../../shared/navigation.ts'
import { wiringLabel, wiringReason } from './wiring-text.ts'

const degrees = (q: number) => (Number.isInteger(q) ? q * 90 + '°' : '—')
type LeadControl = Omit<WiringControls, 'plan'> & { report: PanelReport }
export function LeadAngles({ report, routing, update, locale }: LeadControl) {
  const parts: Record<string, string> = {
    tower: msgText('builder.airCooler2'),
    case: msgText('builder.case'),
    radiator: msgText('builder.radiator'),
  }
  const all = report.fanTurns || []
  const adjustable = all.filter((f) => f.quarters?.length > 1 || routing.turns?.[f.slot] != null)
  if (!adjustable.length) return <p>{msgText('builder.noVerifiedAlternativeMountingAnglesForTheseFans')}</p>
  return (
    <>
      <div className="cableHeading">
        <strong>{msgText('builder.fanLeadDirection')}</strong>
        <small>
          {adjustable.length}
          {msgText('builder.mounts2')}
        </small>
      </div>
      <p>{msgText('builder.turnTheFrameAboutTheFanAxisWithout')}</p>
      <div className="cableStack">
        {adjustable.map((f) => {
          const name = wiringLabel(locale, f.label, f.slot)
          const selected = routing.turns?.[f.slot]
          return (
            <section className="cableFan" key={f.slot} data-turn={f.slot}>
              <div className="cableHeading">
                <RotateCw />
                <strong>{name}</strong>
                <small>{f.part && parts[f.part]}</small>
              </div>
              <p>
                {msgText('builder.installedAngle')} {degrees(f.quarter)}
              </p>
              <div className="cableAngles" role="group" aria-label={name} onKeyDown={browseButtons}>
                {[null, ...f.quarters].map((q) => (
                  <button
                    key={q ?? 'auto'}
                    type="button"
                    aria-pressed={(selected ?? null) === q}
                    onClick={() => update('turns', f.slot, q)}
                  >
                    {q == null ? msgText('shell.auto') : degrees(q)}
                  </button>
                ))}
              </div>
              {f.reason && (
                <p className="cableWarning">
                  {wiringReason(locale, f.reason, 'Check the hole pattern, clips and fixed connections.')}
                </p>
              )}
            </section>
          )
        })}
      </div>
      {all.length > adjustable.length && (
        <p>
          {msgText('builder.fixedOrUnverifiedMounts')} · {all.length - adjustable.length}
        </p>
      )}
    </>
  )
}

const wireName = (row: RouteReport, locale: Locale) => wiringLabel(locale, row.name, row.connectionKey ?? '')
const openingName = (gate: { id?: string; label?: string }, locale: Locale) =>
  wiringLabel(locale, gate.label, gate.id ?? '')
export function Openings({
  report,
  routing,
  update,
  locale,
  focusWire,
  setFocusWire,
}: LeadControl & { focusWire?: string; setFocusWire: (id: string) => void }) {
  const list = useRef<HTMLDetailsElement>(null)
  const wires = (report.wires || []).filter(
    (row): row is RouteReport & { connectionKey: string } => !!row.connectionKey,
  )
  const gates = (report.windows || []).filter(
    (g): g is typeof g & { id: string } => !!g.id && (g.kind === 'window' || g.kind === 'edge'),
  )
  const active = wires.find((row) => row.connectionKey === focusWire) || wires[0]
  if (!gates.length) return <p>{msgText('builder.noVerifiedOpeningsOrEdgePathsForThis')}</p>
  if (!active) return <p>{msgText('builder.noEligibleCablesInstallPartsWithRegisteredConnections')}</p>
  const key = active.connectionKey,
    selected = routing.windows?.[key]
  const path = (active.through || []).filter((step) => step.kind !== 'strap')
  if (['atx', 'eps', 'gpu', 'sata', 'pcie'].includes(active.family ?? '')) path.reverse()
  const current = path.map((p) => openingName(p, locale)).join(' → ')
  const selectWire = (id: string) => {
    setFocusWire(id)
    if (!list.current) return
    list.current.open = false
    list.current.querySelector('summary')?.focus()
  }
  return (
    <>
      <div className="cableHeading">
        <strong>{msgText('builder.chooseACableOpening')}</strong>
        <small>
          {wires.length}
          {msgText('builder.leads2')}
        </small>
      </div>
      <p>{msgText('builder.chooseOneRequiredOpeningTheRemainingPathIs')}</p>
      <details className="cableList" ref={list}>
        <summary>
          <span>
            <small>{msgText('builder.cable')}</small>
            {wireName(active, locale)}
          </span>
          <ChevronDown />
        </summary>
        <div>
          {wires.map((w) => (
            <button
              key={w.connectionKey}
              type="button"
              aria-pressed={key === w.connectionKey}
              onClick={() => selectWire(w.connectionKey)}
            >
              <span>{wireName(w, locale)}</span>
              {routing.windows?.[w.connectionKey] && <small>{msgText('builder.pinned')}</small>}
              {!w.ok && (
                <small className="cableWarning">
                  {w.unassessed ? msgText('builder.check2') : msgText('builder.failed')}
                </small>
              )}
            </button>
          ))}
        </div>
      </details>
      <p className="cableTrace">
        {msgText('builder.currentPath')} ·{' '}
        {active.ok
          ? current || msgText('builder.noOpening')
          : wiringReason(locale, active.reason) || msgText('builder.notConnected')}
      </p>
      <div className="cableOpenings" role="radiogroup" aria-label={wireName(active, locale)}>
        {[{ id: '', kind: 'auto', label: msgText('builder.autoSelect2') }, ...gates].map((g) => {
          const checked = (selected || '') === g.id,
            used = path.some((p) => p.id === g.id)
          return (
            <label key={g.id} data-selected={checked}>
              <input
                type="radio"
                name="requiredOpening"
                value={g.id}
                checked={checked}
                onChange={() => update('windows', key, g.id)}
              />
              <span>
                {openingName(g, locale)}
                {g.id && (
                  <small>
                    {g.kind === 'edge' ? msgText('builder.edge') : msgText('builder.opening')}
                    {used && msgText('builder.inUse2')}
                  </small>
                )}
              </span>
              {checked && <Check />}
            </label>
          )
        })}
      </div>
    </>
  )
}
