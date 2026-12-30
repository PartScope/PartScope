// Numerical starting shapes from the verified MF400 and FLUX Pro samples.
// They are not installed geometry or evidence. Re-fit both connectors and
// reject on any changed port, mismatched opening, obstruction or bent core.
import { CatmullRomCurve3, Vector3 } from 'three'
import shapes from './sample-spans.json' with { type: 'json' }
import { norm, polylen } from '../loom/contact.js'
import { curve } from '../loom/corridor.js'
import { hits, wires } from '../loom/native.js'
const aligned = (p, q) => p.reduce((s, v, k) => s + q[k] * v, 0) > 0.999
const smooth = (x) => x * x * (3 - 2 * x)
export function transfer(d, eligible = (s) => s.report.ok) {
  const list = shapes[d.world.chassis]
  if (!list) return []
  const out = []
  for (const [i, s] of d.sol.entries()) {
    const h = s.line
    if (
      !eligible(s, i) ||
      h.joint ||
      h.terminal ||
      h.unavailable ||
      !h.from ||
      !h.to ||
      s.report.elbow ||
      s.report.sourceElbow
    )
      continue
    const nearest = list
      .flatMap((q) => {
        if (
          q.family !== h.family ||
          q.cores !== h.cores ||
          !aligned(q.from, h.fromAxis) ||
          !aligned(q.to, h.toAxis)
        )
          return []
        const p = q.points,
          x = norm(h.from, p[0]),
          y = norm(h.to, p.at(-1))
        if (x > 12 || y > 15) return []
        return [{ q, x, y }]
      })
      .sort((a, b) => a.x + a.y - b.x - b.y)[0]
    if (!nearest) continue
    const { points: p, via } = nearest.q
    const knots = p.map((v, j) => {
      const t = smooth(j / (p.length - 1))
      return new Vector3(
        ...v.map((n, k) => n + (1 - t) * (h.from[k] - p[0][k]) + t * (h.to[k] - p.at(-1)[k])),
      )
    })
    const center = new CatmullRomCurve3(knots).getPoints(Math.ceil(polylen(p) / 1.5)).map((v) => v.toArray())
    center[0] = h.from.slice()
    center[center.length - 1] = h.to.slice()
    const path = curve(center),
      tracks = wires(path, h)
    const through = hits(tracks, d.world.tray)
    if (h.requiredWindow && !through.some((g) => g.kind !== 'strap' && g.id === h.requiredWindow)) continue
    if (!via.every((id) => through.some((g) => g.id === id))) continue
    out.push([
      i,
      {
        ...s,
        center,
        tracks,
        constrained: true,
        path,
        report: {
          ...s.report,
          routeLabel: undefined,
          openingMatch: false,
          routeEvidence: [],
          through,
          sourceShape: true,
          length: path.length,
        },
      },
    ])
  }
  return out
}
