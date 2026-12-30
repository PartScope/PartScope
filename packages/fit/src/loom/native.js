// SPDX-License-Identifier: AGPL-3.0-only
import { Vector3 as V } from 'three'
import { conductorPaths } from '../conductors.js'
import { bendLimits } from '../flex.js'
import { aperture, witness } from '../threading.js'
export { V }
export const F = { bendLimits },
  G = { aperture, witness }
export function vec(x) {
  return new V(...x)
}
export function wires(path, h) {
  let tracks = h.kind === 'wire' && h.cores && conductorPaths(path, h, false)
  const render = tracks && conductorPaths(path, h, true)
  if (!tracks)
    tracks = [{ points: path.getSpacedPoints(Math.max(60, Math.ceil(path.length / 1.4))), radius: h.radius }]
  const xyz = (v) => v.toArray().map((x) => +x.toFixed(5))
  return tracks.map(({ points, radius }, j) => ({
    p: points.map(xyz),
    r: radius,
    lead: render && points[0].distanceTo(render[j].points[0]) > 0.001 ? xyz(render[j].points[0]) : undefined,
    tail:
      render && points.at(-1).distanceTo(render[j].points.at(-1)) > 0.001
        ? xyz(render[j].points.at(-1))
        : undefined,
  }))
}
export function hits(tracks, tray) {
  const rec = []
  for (const el of [...(tray?.windows || []), ...(tray?.passages || []), ...(tray?.anchors || [])]) {
    const g = G.aperture(el, !!el.style)
    if (!g || !tracks?.length) continue
    const first = G.witness({ points: tracks[0].p, radius: tracks[0].r }, g)
    if (!first) continue
    let clear = first.clear
    for (let i = 1; i < tracks.length; i++) {
      const s = G.witness({ points: tracks[i].p, radius: tracks[i].r }, g, first.sign)
      if (!s) {
        clear = -Infinity
        break
      }
      clear = Math.min(clear, s.clear)
    }
    if (clear >= -1e-6)
      rec.push({
        id: g.id,
        kind: g.kind,
        label: g.label,
        count: tracks.length,
        clearance: Math.floor(Math.max(0, clear) * 100) / 100,
        order: first.order,
      })
  }
  return rec.sort((a, b) => a.order - b.order)
}
export const isPower = (h) => h.family === 'atx' || h.family === 'eps' || h.family === 'gpu'
export const isIO = (h) => ['panel', 'usb19', 'usb2', 'type-e', 'audio'].includes(h.family)
export const lerp = (a, b, v) => a + (b - a) * v
export const avg = (p) => p.reduce((s, b) => s + b, 0) / p.length
export function metrics(tracks, tray) {
  const A = tracks[0].p
  const floor = tray?.passages?.find((q) => q.axis === 1)?.at?.[1] ?? -Infinity
  const t = tray?.plane ?? -Infinity
  let front = 0,
    proj = 0,
    back = 0,
    length = 0,
    exposed = 0
  for (let i = 1; i < A.length; i++) {
    const a = [0, 1, 2].map((k) => avg(tracks.map((t) => t.p[i - 1][k]))),
      b = [0, 1, 2].map((k) => avg(tracks.map((t) => t.p[i][k])))
    const d = (k) => b[k] - a[k]
    const l = Math.hypot(d(0), d(1), d(2)),
      v = Math.hypot(d(0), d(1))
    const knots = [0, 1]
    for (const [dim, u] of [
      [1, floor],
      [2, t],
      [2, tray.windows[0].at[2]],
    ]) {
      const q = (u - a[dim]) / d(dim)
      if (q > 0 && q < 1) knots.push(q)
    }
    knots.sort((a, b) => a - b)
    for (let j = 1; j < knots.length; j++) {
      const s = knots[j] - knots[j - 1],
        f = knots[j] - s / 2
      if (a[1] + f * d(1) >= floor) {
        if (a[2] + f * d(2) >= t) {
          front += l * s
          proj += v * s
        }
        if (a[2] + f * d(2) < tray.windows[0].at[2]) back += l * s
        exposed += l * s
      }
    }
    length += l
  }
  return { front, proj, back, length, exposed }
}
