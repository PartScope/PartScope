// SPDX-License-Identifier: AGPL-3.0-only
import type { WiringControls } from './types.ts'
import type { FanGroup, WiredFan } from '@partscope/fit/types'
import type { Locale } from '@partscope/i18n'
import { msgText } from '@partscope/i18n'
import { Fan, Network } from 'lucide-react'
import { wiringLabel, wiringReason } from './wiring-text.ts'

const amps = (a: number | null | undefined, _locale: Locale) =>
  a == null ? msgText('builder.unknown') : Number(Number(a).toFixed(3)) + ' A'
const fanTitle = (fan: WiredFan, locale: Locale) => wiringLabel(locale, fan.label || fan.location, fan.slot)
const targetTitle = (id: string, _locale: Locale) =>
  id === 'direct'
    ? msgText('builder.direct')
    : id === 'hub'
      ? msgText('builder.caseHub')
      : msgText('builder.splitter') + id

// Keep invalid saved selections visible and removable after a hardware change.
function Choice({
  name,
  label,
  value,
  options,
  auto,
  locale,
  change,
}: {
  name: string
  label: string
  value?: string
  options: { id: string; label?: string; disabled?: boolean }[]
  auto?: string
  locale: Locale
  change: (id: string) => void
}) {
  const here = options.some((o) => o.id === value)
  return (
    <label className="cableChoice">
      <span>{label}</span>
      <select aria-label={name} value={value || ''} onChange={(e) => change(e.target.value)}>
        <option value="">
          {msgText('shell.auto')}
          {!value && auto ? ' · ' + auto : ''}
        </option>
        {value && !here && (
          <option disabled value={value}>
            {wiringLabel(locale, value, '—')} · {msgText('builder.unavailable')}
          </option>
        )}
        {options.map((o) => (
          <option key={o.id} value={o.id} disabled={o.disabled}>
            {o.label || o.id}
          </option>
        ))}
      </select>
    </label>
  )
}

function Group({ group: g, plan, routing, update, locale }: WiringControls & { group: FanGroup }) {
  if (!g.members[0]) return null
  const hub = g.controlOnly && plan.hub,
    who = hub
      ? msgText('builder.caseHub')
      : g.direct
        ? fanTitle(g.members[0], locale)
        : targetTitle(g.id, locale)
  const candidates = hub
    ? plan.hub?.control || []
    : g.members[0].board.filter((id) => g.members.every((f) => f.board.includes(id)))
  const headers = plan.available
    .filter((p) => candidates.includes(p.id))
    .map((p) => ({
      id: p.id,
      label: [
        p.id,
        p.amps != null && amps(p.amps, locale),
        p.usage === 'full-speed' && msgText('builder.fullSpeed'),
        p.usage === 'pump' && msgText('builder.pump'),
      ]
        .filter(Boolean)
        .join(' · '),
    }))
  const tach = g.members
    .filter((f) => !hub || hub.ports.some((p) => p.tach && f.bank.includes(p.id)))
    .map((f) => ({ id: f.slot, label: fanTitle(f, locale) }))
  const source = tach.find((o) => o.id === g.tach)
  const header = routing.headers?.[g.id],
    rpm = routing.rpm?.[g.id]
  return (
    <div className="cableGroup" data-group={g.id} data-error={!!g.error}>
      {!g.direct && (
        <>
          <div className="cableHeading">
            <Network />
            <strong>{hub ? wiringLabel(locale, g.label, who) : who}</strong>
            <small>
              {g.members.length} / {hub ? hub.ports.length : 2}
            </small>
          </div>
          <p>{g.members.map((f) => fanTitle(f, locale)).join(' · ')}</p>
        </>
      )}
      <Choice
        name={who + ' · ' + msgText('builder.header')}
        label={msgText('builder.header')}
        value={header}
        options={headers}
        auto={g.header}
        locale={locale}
        change={(id: string) => update('headers', g.id, id)}
      />
      {!g.direct &&
        (tach.length || rpm ? (
          <Choice
            name={who + ' · ' + msgText('builder.rpmSource')}
            label={msgText('builder.rpmSource')}
            value={rpm}
            options={tach}
            auto={source?.label}
            locale={locale}
            change={(id: string) => update('rpm', g.id, id)}
          />
        ) : (
          <p>{msgText('builder.noCompatibleRPMOutput')}</p>
        ))}
      {!g.direct && (
        <small>
          {hub ? msgText('builder.hubLoad') : msgText('builder.headerLoad')} ·{' '}
          {g.members.some((f) => f.amps == null) ? msgText('builder.unknown') : amps(g.amps, locale)} /{' '}
          {amps(g.capacity, locale)}
          {hub && hub.maxOutputWatts != null && hub.maxOutputWatts > 0
            ? ' · ' + hub.maxOutputWatts + ' W'
            : ''}
        </small>
      )}
      {g.error && <p className="cableWarning">{wiringReason(locale, g.error)}</p>}
    </div>
  )
}

export default function FanConnections({ plan, routing, update, locale }: WiringControls) {
  if (!plan.fans.length) return <p>{msgText('builder.noAssignableCaseFansCheckTheCaseAnd')}</p>
  const shared = plan.groups.filter((g) => !g.direct)
  const ports = plan.hub?.ports || []
  const enabled = ['direct', ...(ports.length ? ['hub'] : []), 'A', 'B', 'C']
  const assigned = new Map(plan.groups.flatMap((g) => g.members.map((f) => [f.slot, g] as const)))
  const labels = plan.occupied.map((p) => wiringLabel(locale, p.id, '—')).join(' · ')
  return (
    <>
      <div className="cableHeading">
        <strong>{msgText('builder.caseFans')}</strong>
        <small>
          {plan.fans.length}
          {msgText('builder.leads')}
        </small>
      </div>
      <p>
        {ports.length
          ? msgText('builder.autoRoutesStockFansToTheCaseHub')
          : msgText('builder.noAvailableCaseHubConnectDirectlyOrAdd')}
      </p>
      {labels && (
        <details className="cableNote">
          <summary>{msgText('builder.occupiedOrReservedHeaders')}</summary>
          <p>{labels}</p>
        </details>
      )}
      <div className="cableStack">
        {plan.fans.map((f) => {
          const group = assigned.get(f.slot),
            title = fanTitle(f, locale)
          const options = enabled.map((id) => ({
            id,
            label: targetTitle(id, locale),
            disabled: id === 'hub' && !f.bank.length,
          }))
          return (
            <section className="cableFan" key={f.slot} data-fan={f.slot}>
              <div className="cableHeading">
                <Fan />
                <strong>{title}</strong>
                <small>{f.factory ? msgText('builder.stock') : msgText('builder.added3')}</small>
              </div>
              <p>
                {[
                  wiringLabel(locale, f.device, ''),
                  f.slots && f.slots.length > 1 && '× ' + f.slots.length,
                  f.pins && f.pins + ' pin',
                  amps(f.amps, locale),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <Choice
                name={title + ' · ' + msgText('builder.connectTo')}
                label={msgText('builder.connectTo')}
                value={routing.targets?.[f.slot]}
                options={options}
                auto={targetTitle(f.target ?? '', locale)}
                locale={locale}
                change={(id: string) => update('targets', f.slot, id)}
              />
              {group?.direct ? (
                <Group group={group} {...{ plan, routing, update, locale }} />
              ) : (
                <div className="cablePath">
                  {[
                    wiringLabel(locale, f.hubPort, targetTitle(f.target ?? '', locale)),
                    f.header,
                    group?.tach === f.slot && msgText('builder.rpm'),
                  ]
                    .filter(Boolean)
                    .join(' → ')}
                </div>
              )}
              {f.error && f.error !== group?.error && (
                <p className="cableWarning">{wiringReason(locale, f.error)}</p>
              )}
            </section>
          )
        })}
      </div>
      {!!shared.length && (
        <div className="cableReturns">
          <div className="cableHeading">
            <strong>{msgText('builder.upstreamHeaders')}</strong>
          </div>
          <p>{msgText('builder.eachGroupUsesOneHeaderAndReturnsOne')}</p>
          {shared.map((g) => (
            <Group key={g.id} group={g} {...{ plan, routing, update, locale }} />
          ))}
        </div>
      )}
      {!!plan.alerts.length && (
        <ul className="cableNotes">
          {plan.alerts.map((a, i) => (
            <li key={i}>{wiringReason(locale, a)}</li>
          ))}
        </ul>
      )}
    </>
  )
}
