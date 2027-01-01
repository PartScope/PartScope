import type {
  SelectedRoutes,
  RouteBank,
  RouteScene,
  CheckRoute,
  RouteCandidate,
  RouteTools,
} from './types.ts'
import { rearTravel } from './tray-routes.ts'

// A split supply cannot be packed as two unrelated shortest paths in a
// narrow return. Put the leg for the more distant socket behind the nearer
// leg. Their crossings with any transverse feeds must be solved together.
// All dimensions come from the aperture, the installed path or the loom.
export function packSplitPower(
  selected: SelectedRoutes,
  candidates: RouteBank[],
  scene: RouteScene,
  check: CheckRoute,
  { clearanceTest, longestConductor }: Pick<RouteTools, 'clearanceTest' | 'longestConductor'>,
  gap: number,
) {
  const tray = scene.tray
  if (!tray?.channel) return
  type Entry = [number, RouteCandidate]
  const byBundle = new Map<string, Entry[]>()
  for (const [id, c] of selected) {
    const { h, ta, tb, allowSlack } = c.spec
    if (
      !allowSlack ||
      h.family !== 'atx' ||
      !h.bundle ||
      !h.budget ||
      Math.abs(ta.y) < 0.99999 ||
      tb.z < 0.99999
    )
      continue
    const members = byBundle.get(h.bundle) || []
    members.push([id, c])
    byBundle.set(h.bundle, members)
  }
  for (const list of byBundle.values()) {
    if (list.length !== 2 || list.every(([, v]) => v.backRun)) continue
    const sign = list[0]![1].spec.ta.y
    const [[ia, a], [ib, b]] = list.sort((p, q) => sign * (p[1]!.spec.bv.y - q[1].spec.bv.y)) as [
      Entry,
      Entry,
    ]
    if (sign * b.spec.ta.y < 0.9999 || (b.spec.bv.y - a.spec.bv.y) * sign < 2 * gap) continue
    const templates = (i: number) =>
      (candidates[i]?.choices ?? []).filter((q) => q.backRun && q.control?.length === 7)
    const ta = templates(ia),
      tb = templates(ib)
    if (!ta.length || !tb.length) continue
    const radius = a.spec.h.radius,
      thin = b.spec.h.radius,
      space = tray.channel
    const near = space.at[2] + space.depth * 0.5 - thin - gap
    const across = Math.sign(a.spec.av.x - a.spec.bv.x)
    if (!across || space.depth < 2 * (radius + thin) + gap) continue
    const avoid: RouteCandidate[] = [],
      cross: Entry[] = []
    for (const [id, c] of selected) {
      if (id === ia || id === ib) continue
      const { h, ta, allowSlack } = c.spec
      if (h.family === 'eps' && allowSlack && c.backRun && c.control?.length >= 7 && ta.y * sign > 0.9999)
        cross.push([id, c])
      else avoid.push(c)
    }
    const safe = (v: RouteCandidate, locked: RouteCandidate[]) =>
      locked.every((o) => clearanceTest(v.segments, o.segments))
    const fits = (q: RouteCandidate | undefined, old: RouteCandidate): q is RouteCandidate => {
      if (!q || (old.guide && !q.guide) || !safe(q, avoid)) return false
      q.backRun = rearTravel(q.segments, tray.plane)
      return q.backRun >= Math.max(2 * q.spec.minR, (old.backRun || 0) * 0.85)
    }
    const within = (q: RouteCandidate) => {
      if (q.longest == null) q.longest = longestConductor(q.path, q.spec.h)
      return q.longest != null && Number.isFinite(q.longest) && q.longest <= q.spec.h.length
    }
    // Keep the upstream transverse feed in its own plane. Slide its first
    // horizontal run along the exit axis, keeping both connector tangents.
    const reserve = cross.map(([id, c]) => {
      const ctrl = c.control,
        first = ctrl[1]!.y
      let end = 2
      while (end < ctrl.length - 2 && Math.abs(ctrl[end]!.y - first) < 0.01) end++
      const options = [c]
      if (end > 2 && end < ctrl.length - 2)
        for (const step of [0.5, 1, 1.5, 2, 2.5, 3, 4, 5]) {
          const p = ctrl.slice()
          for (let k = 1; k < end; k++)
            p[k]! = p[k]!.clone().addScaledVector(c.spec.ta, step * (thin + radius))
          const q = check(c.spec, p)
          if (fits(q, c) && within(q)) options.push(q)
        }
      return [id, options] as const
    })
    const seed = (
      q: RouteCandidate,
      old: RouteCandidate,
      x: number,
      y: number,
      lower: number,
      upper: number,
    ) => {
      const p = q.control.map((v) => v.clone())
      p[1]!.y = p[2]!.y = y
      p[2]!.x = p[3]!.x = p[4]!.x = x
      p[2]!.z = lower
      p[3]!.z = upper
      const next = check(q.spec, p)
      if (fits(next, old)) return next
    }
    const seeds = (ts: RouteCandidate[], old: RouteCandidate, far: boolean) => {
      const out: RouteCandidate[] = []
      const { av, minR, h } = old.spec
      const r = h.radius
      // Try distinct physical windows before different exit trims.
      const seen = new Set<string>()
      for (const t of ts) {
        const x = t.control[3]!.x,
          y = t.control[3]!.y
        const token = Math.round(x) + '/' + Math.round(y)
        if (seen.has(token) || seen.size >= 3) continue
        seen.add(token)
        for (const offset of far ? [-0.25, 0, 0.25] : [0.65, 0.4, 0, -0.5]) {
          for (const k of [0.34, 0.2, 0.65, 1.25]) {
            const bottom = av.y + sign * (minR + r * k)
            const depth = far ? t.control[3]!.z : near
            for (const slide of far ? [0, -0.25 * r] : [-0.7 * r, 0, -r]) {
              const v = seed(t, old, x + across * offset * r, bottom, depth + slide, depth)
              if (v) out.push(v)
            }
          }
        }
      }
      return out
    }
    const far = seeds(ta, a, true)
    if (!far.length) continue
    const close = seeds(tb, b, false)
    let best = Infinity,
      chosen: Entry[] | undefined
    for (const p of far)
      for (const q of close) {
        if (!clearanceTest(p.segments, q.segments)) continue
        let cost = p.path.length + q.path.length + 3 / (0.2 + Math.min(p.clearance, q.clearance))
        const packing: Entry[] = [
          [ia, p],
          [ib, q],
        ]
        for (const [id, options] of reserve) {
          const replacement = options.find((o) =>
            safe(
              o,
              packing.map((v) => v[1]),
            ),
          )
          if (!replacement) break
          packing.push([id, replacement])
          cost += replacement.path.length
        }
        if (packing.length !== 2 + reserve.length || cost >= best || !within(p) || !within(q)) continue
        best = cost
        chosen = packing
      }
    if (chosen) for (const [id, v] of chosen) selected.set(id, v)
  }
}
