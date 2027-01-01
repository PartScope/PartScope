// SPDX-License-Identifier: AGPL-3.0-only
import type { RouteProgress as FitProgress } from '@partscope/fit/types'
import { useSyncExternalStore, type ReactNode } from 'react'
import { formatMessage, getLocale, type MessageId } from '@partscope/i18n'

const phases = {
  prepare: 'builder.locatingConnectors',
  route: 'builder.routingCables',
  dress: 'builder.bundlingWires',
  repair: 'builder.resolvingCollisions',
  verify: 'builder.checkingClearance',
} as const satisfies Record<string, MessageId>
type Progress = Readonly<Parameters<FitProgress>[0]>
const knownPhase = (phase: string): phase is keyof typeof phases => Object.hasOwn(phases, phase)

// Keep progress local to the live configuration. Never show progress from a replaced build.
export function createRouteProgress<Config extends object = object>() {
  const listeners = new Set<() => void>()
  let owner: Config | undefined
  let last: Progress | null = null
  return {
    publish(config: Config, progress: Progress | null) {
      owner = config
      last = progress
      for (const fn of listeners) fn()
    },
    read(config: Config) {
      return owner === config ? last : null
    },
    subscribe(fn: () => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
  }
}
export function progressText(event: Progress | null, en: boolean, details = false) {
  if (!event || !knownPhase(event.phase)) return ''
  const lang = en ? 'en' : 'zh-CN'
  const { phase, done, total, unavailable, missingPorts: ports, missingDrives: drives } = event
  const count =
    phase === 'route' &&
    Number.isSafeInteger(total) &&
    total > 0 &&
    Number.isSafeInteger(done) &&
    done >= 0 &&
    done <= total
      ? ' ' + done + ' / ' + total
      : ''
  const parts = [formatMessage(lang, phases[phase]) + count]
  if (ports > 0)
    parts.push(
      ports === 1
        ? formatMessage(lang, 'builder.gpuLeadWithoutPort')
        : formatMessage(lang, 'builder.gpuLeadsWithoutPort', ports),
    )
  if (drives > 0) {
    const label =
      drives === 1
        ? formatMessage(lang, 'builder.driveExcluded')
        : formatMessage(lang, 'builder.drivesExcluded', drives)
    parts.push(details ? label + formatMessage(lang, 'builder.driveGeometryMissing') : label)
  }
  if (unavailable > 0 && !ports && !drives)
    parts.push(formatMessage(lang, 'builder.unresolvedCount', unavailable))
  return parts.join(' · ')
}
const empty = createRouteProgress()
type Props = { channel?: typeof empty; config: object; fallback: ReactNode; details?: boolean }
export function RouteProgress({ channel = empty, config, fallback, details }: Props) {
  const read = () => channel.read(config)
  const event = useSyncExternalStore(channel.subscribe, read, read)
  return progressText(event, getLocale() === 'en', details) || fallback
}
