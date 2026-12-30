// SPDX-License-Identifier: AGPL-3.0-only
import { solve, execute } from './arrange.js'
import { keyOf, config, topology } from './wiring.js'
import { audit } from '@partscope/fit/loom/relax'
import { hits } from '@partscope/fit/loom/native'
const emit = (data) => self.postMessage(data)
function portsOnly(base, prefs, opts) {
  const d = structuredClone(base),
    errors = [],
    alerts = [],
    trace = []
  const forced = Object.entries(prefs.windows).filter(([k, v]) => v && v !== 'auto')
  if (opts.reverse) forced.reverse()
  for (const [i, [k, gid]] of forced.entries()) {
    const s = d.sol.find((s) => keyOf(s) === k)
    if (!s || s.line.kind !== 'wire') {
      errors.push('缺少端点 ' + k)
      break
    }
    if (s.report.through?.some((t) => t.id === gid)) continue
    opts.progress(s.line.id, i + 1, forced.length)
    const z = execute(d, s, gid, opts)
    if (!z.ok) {
      errors.push(s.line.id + ' · ' + z.why)
      break
    }
    trace.push({ line: s.line.id, id: gid })
  }
  if (!errors.length) {
    const c = (d.check = audit(d, base))
    if (!c.exits || c.intr || c.inter || c.hard || !c.bends) errors.push('碰撞、端点或弯折复核未通过')
    for (const [k, id] of forced) {
      const s = d.sol.find((s) => keyOf(s) === k)
      if (!hits(s.tracks, d.world.tray).some((h) => h.id === id)) errors.push(s.line.id + ' 未整束通过指定孔')
    }
  }
  return { d: errors.length ? null : d, errors, alerts, trace }
}
self.onmessage = ({ data: { base, bank, prefs } }) => {
  const start = performance.now()
  try {
    if (bank) {
      const plan = topology(base, bank, prefs)
      if (plan.errors.length) {
        emit({ errors: plan.errors })
        return
      }
    }
    let best = null
    const hasAdapter = Object.values(prefs.targets).some((s) => ['A', 'B', 'C'].includes(s))
    const options = hasAdapter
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
    for (let m = 0; m < options.length; m++) {
      const [adapter, count, reverse] = options[m]
      const progress = (line, j, total) => emit({ step: { line, j, total, m, max: options.length } })
      const opts = { adapter, count, reverse, progress }
      const result = bank ? solve(base, bank, prefs, opts) : portsOnly(base, prefs, opts)
      if (result.d) {
        const { sol, adapters, check, junctions } = result.d
        emit({
          ready: { sol, adapters, junctions },
          trace: result.trace,
          alerts: result.alerts,
          elapsed: performance.now() - start,
        })
        return
      }
      if (!best || (result.trace?.length || 0) > (best.trace?.length || 0)) best = result
      if (!hasAdapter && result.errors[0]?.includes('孔口窄于')) break
    }
    emit({ errors: best.errors, elapsed: performance.now() - start, alerts: best.alerts })
  } catch (error) {
    emit({ errors: ['当前接法无法计算，请保留上一次结果。'], detail: error.stack })
  }
}
