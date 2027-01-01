// SPDX-License-Identifier: AGPL-3.0-only
import { chooseLanguage, msgText } from '@partscope/i18n'
import { modelText } from './translation.ts'
import type {
  SolveRequest,
  SolveResponse,
  SolveResult,
  LabScene,
  LabOptions,
  Preferences,
  Trace,
} from './types.ts'
import { solve, execute } from './arrange.ts'
import { keyOf, topology } from './wiring.ts'
import { audit } from '@partscope/fit/loom/relax'
import { hits } from '@partscope/fit/loom/native'
const emit = (data: SolveResponse) => self.postMessage(data)
function portsOnly(base: LabScene, prefs: Preferences, opts: LabOptions) {
  const d = structuredClone(base),
    errors: string[] = [],
    alerts: string[] = [],
    trace: Trace = []
  const forced = Object.entries(prefs.windows).filter(([, v]) => v && v !== 'auto')
  if (opts.reverse) forced.reverse()
  for (const [i, [k, gid]] of forced.entries()) {
    const s = d.sol.find((s) => keyOf(s) === k)
    if (!s || s.line.kind !== 'wire') {
      errors.push(msgText('cable.missingEndpoint', modelText(k)))
      break
    }
    if (s.report.through?.some((t) => t.id === gid)) continue
    opts.progress?.(s.line.id, i + 1, forced.length)
    const z = execute(d, s, gid, opts)
    if (!z.ok) {
      errors.push(modelText(s.line.id) + ' · ' + modelText(z.why ?? ''))
      return { d: null, errors, alerts, trace, openingTooNarrow: z.openingTooNarrow }
    }
    trace.push({ line: s.line.id, id: gid })
  }
  if (!errors.length) {
    const c = (d.check = audit(d, base))
    if (!c.exits || c.intr || c.inter || c.hard || !c.bends) errors.push(msgText('cable.failedChecks'))
    for (const [k, id] of forced) {
      const s = d.sol.find((s) => keyOf(s) === k)
      if (!s) throw Error('Missing locked wire')
      if (!hits(s.tracks, d.world.tray).some((h) => h.id === id))
        errors.push(msgText('cable.selectedOpening', modelText(s.line.id)))
    }
  }
  return { d: errors.length ? null : d, errors, alerts, trace }
}
self.onmessage = ({ data: { base, bank, prefs, locale } }: MessageEvent<SolveRequest>) => {
  chooseLanguage(locale ?? 'en')
  const start = performance.now()
  try {
    if (bank) {
      const plan = topology(base, bank, prefs)
      if (plan.errors.length) {
        emit({ errors: plan.errors })
        return
      }
    }
    let best: SolveResult | null = null
    const hasAdapter = Object.values(prefs.targets).some((s) => ['A', 'B', 'C'].includes(s))
    const options: [number, number, number][] = hasAdapter
      ? [
          [1, 6, 0],
          [2, 6, 0],
          [0, 7, 0],
          [1, 8, 1],
          [2, 8, 1],
        ]
      : [
          [1, 6, 0],
          [1, 10, 1],
        ]
    for (const [m, [adapter, count, reverse]] of options.entries()) {
      const progress = (line: string, j: number, total: number) =>
        emit({ step: { line, j, total, m, max: options.length } })
      const opts = { adapter, count, reverse, progress }
      const result = bank ? solve(base, bank, prefs, opts) : portsOnly(base, prefs, opts)
      if (result.d) {
        const { sol, adapters, junctions } = result.d
        emit({
          ready: { sol, adapters, junctions },
          trace: result.trace,
          alerts: result.alerts,
          elapsed: performance.now() - start,
        })
        return
      }
      if (!best || (result.trace?.length || 0) > (best.trace?.length || 0)) best = result
      if (!hasAdapter && result.openingTooNarrow) break
    }
    if (!best) throw Error('Missing route attempt')
    emit({ errors: best.errors, elapsed: performance.now() - start, alerts: best.alerts })
  } catch (caughtReason) {
    const error = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

    emit({ errors: [msgText('cable.unsupportedWiring')], detail: error.stack })
  }
}
