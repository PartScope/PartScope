import { map3 } from '../axes.ts'
import type { Conductor, Wire, WireGate, Installation, Triple } from '../types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
// Turn a two-row CPU lead over the edge of the tray. The outer row
// takes the longer arc. Pins stay in order, even while the loose cores
// approach the opening from oblique directions behind the motherboard.
import { norm, polylen } from './contact.ts'
import { resample } from './relax.ts'
import { movingScan, settle } from './corridor.ts'
import { hits } from './native.ts'

function endProfile(track: Conductor, h: Wire, gate: WireGate, start: number, bottom: number) {
  const [x, py, pz] = track.p.at(-1)!
  const row = py > h.to[1] ? 1 : 0
  const step = 2 * track.r + 0.25
  const y = gate.at[1] - row * step
  const back = Math.max(bottom + track.r + 1, gate.at[2] - gate.size[2] / 2 + 5) + row * step
  const z = pz + Math.max(12.6, 12 * track.r) - row * step
  const r1 = 17 - row * step,
    r2 = Math.min(16 - row * step, (y - py - (z - pz)) * 0.74)
  if (r2 < 10 * track.r || z - r2 <= back + r1 || y - py <= r2 + z - pz) return
  const points: Triple[] = [[x, start - 5, back]]
  function quarter(cy: number, cz: number, r: number, a: number, b: number) {
    for (let j = 0; j <= 16; j++) {
      const t = ((a + ((b - a) * j) / 16) * Math.PI) / 2
      points.push([x, cy + r * Math.cos(t), cz + r * Math.sin(t)])
    }
  }
  quarter(y - r1, back + r1, r1, -1, 0)
  quarter(y - r2, z - r2, r2, 0, 1)
  quarter(py + z - pz, pz, z - pz, 1, 2)
  const p = resample(points, 1.55)
  p[p.length - 1] = [...track.p.at(-1)!]
  return p
}

export function returnFold(d: Installation, i: number, gate: WireGate) {
  const { line: h, tracks } = d.sol[i]!
  const { tray, bounds } = d.world
  if (
    !bounds ||
    !tray ||
    !tracks.length ||
    h.toAxis[2] < 0.999 ||
    gate.axis !== 2 ||
    !gate.open ||
    !gate.gate ||
    (h.toStraight ?? 0) > 6
  )
    return
  // The full slot bounds define the approach. The thinner witness plane
  // is still tested by hits() after the core paths have settled.
  const slot = gate.at && gate.size ? gate : gate.gate
  const { at, size } = slot
  if (at[1] - h.to[1] < 34 || Math.abs(h.to[0] - at[0]) > size[0] / 2 || size[2] < 32) return
  const top = at[1],
    start = top - 127,
    finish = top - 13
  const out: Conductor[] = []
  for (const t of tracks) {
    const { p } = t
    const q = endProfile(t, h, slot, start, bounds.min[2])
    if (!q) return
    const first = (path: Triple[], y: number) => path.findIndex((x) => x[1] >= y && x[2] < tray.plane - 6)
    const j = first(p, start),
      k = first(p, finish)
    const a = first(q, start),
      b = first(q, finish)
    if (j < 3 || k <= j + 5 || a < 0 || b <= a + 5) return
    const source = resample(p.slice(j, k + 1), 1.5, b - a - 1)
    const mix = source.map((v, m) => {
      const u = m / (source.length - 1),
        t = u * u * (3 - 2 * u)
      return map3(v, (n, l) => n * (1 - t) + q[a + m]![l] * t)
    })
    const profile = [...p.slice(0, j), ...mix, ...q.slice(b)]
    if (profile.some((v) => v.some((n) => !Number.isFinite(n)))) return
    out.push({ ...t, p: profile })
  }
  const n = Math.ceil(Math.max(...out.map((t) => polylen(t.p))) / 1.5)
  for (const t of out) t.p = resample(t.p, 1.5, n)
  if (!settle({ ...movingScan(d, i), i, h }, out, false, 79).good) return
  if (!hits(out, tray).some((g) => g.id === gate.id)) return
  const center = out[0]!.p.map((v, j) =>
    map3(v, (_, k) => out.reduce((sum, t) => sum + t.p[j]![k], 0) / out.length),
  )
  if (norm(center.at(-1)!, h.to) > 0.5) return
  return { ...d.sol[i]!, tracks: out, center }
}
