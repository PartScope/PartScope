// SPDX-License-Identifier: AGPL-3.0-only
import { Vector3 as V, Quaternion } from 'three'
const vec = (p) => new V(...p)
export function fanWires(path, h) {
  const tracks = Array.from({ length: 4 }, () => ({ r: h.filamentRadius, p: [] }))
  const N = Math.ceil(path.length / 1.26)
  const norm = vec(h.guide),
    z = vec(h.fromAxis),
    q = new Quaternion(),
    frames = []
  for (let j = 0; j <= N; j++) {
    const d = path.getTangent(j / N),
      p = path.getPoint(j / N)
    norm.applyQuaternion(q.setFromUnitVectors(z, d)).normalize()
    z.copy(d)
    const v = norm.clone().addScaledVector(d, -norm.dot(d)).normalize()
    frames.push({ p, v, u: new V().crossVectors(d, v) })
  }
  const last = frames.at(-1)
  const target = vec(h.plugs[0].up).cross(vec(h.toAxis)).normalize()
  let turn = Math.atan2(last.u.dot(target), last.v.dot(target))
  if (turn > Math.PI / 2) turn -= Math.PI
  if (turn < -Math.PI / 2) turn += Math.PI
  for (let i = 0; i <= N; i++) {
    const f = frames[i],
      s = (i * path.length) / N
    const t = Math.min(1, Math.max(0, (s - 24) / (path.length - 34)))
    const angle = turn * t * t * (3 - 2 * t)
    for (let k = 0; k < 4; k++) {
      const u = Math.min(1, Math.max(0, (s - path.length + 32) / 24))
      const len = (k - 1.5) * (h.pitch0 + (2.54 - h.pitch0) * u * u * (3 - 2 * u))
      tracks[k].p.push(
        f.p
          .clone()
          .addScaledVector(f.v, len * Math.cos(angle))
          .addScaledVector(f.u, len * Math.sin(angle))
          .toArray(),
      )
    }
  }
  return tracks
}
