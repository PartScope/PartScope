import type { Triple, ModelData } from '@partscope/fit/types'
import type { FixturePart } from './fixture.ts'
import { at } from '../../engine/coordinates.ts'
interface Cell {
  lo: Triple
  hi: Triple
}
type Axis = 0 | 1 | 2
// Preserve notches that disappear when a large heatsink, shroud or a row
// of separate components is compressed to one bounding box. Compute from
// the authored GLB before the assembly LOD merges static meshes.
import { Vector3 } from 'three'
import { fixture } from './fixture.ts'

const axes = [0, 1, 2] as const
const empty = (): Cell => ({ lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] })
function include(b: Cell, p: Triple) {
  for (const i of axes) {
    if (p[i] < b.lo[i]) b.lo[i] = p[i]
    if (p[i] > b.hi[i]) b.hi[i] = p[i]
  }
}
const volume = (b: Cell) => (b.hi[0] - b.lo[0]) * (b.hi[1] - b.lo[1]) * (b.hi[2] - b.lo[2])
function sweep(part: FixturePart, axis: Axis, low: number, high: number) {
  const n = Math.min(48, Math.max(4, Math.ceil((high - low) / 2.5)))
  const pitch = (high - low) / n
  const cells = Array.from({ length: n }, empty)
  const cell = (x: number) => Math.min(n - 1, Math.max(0, Math.floor((x - low) / pitch)))
  const v = new Vector3(),
    hit: [number, number, number] = [0, 0, 0]
  function edge(a: Triple, b: Triple, ia: number, ib: number): void {
    if (ia === ib) return
    if (ib < ia) return edge(b, a, ib, ia)
    for (let k = ia + 1; k <= ib; k++) {
      const x = low + pitch * k,
        t = (x - a[axis]) / (b[axis] - a[axis])
      for (const i of axes) hit[i] = a[i] + t * (b[i] - a[i])
      include(at(cells, k - 1), hit)
      include(at(cells, k), hit)
    }
  }
  for (const { g, m } of part.meshes) {
    const attr = g.getAttribute('position'),
      index = g.getIndex()?.array
    if (!attr) continue
    const points: Triple[] = [],
      indices = new Uint8Array(attr.count)
    for (let i = 0; i < attr.count; i++) {
      const p = v.fromBufferAttribute(attr, i).applyMatrix4(m).toArray()
      points[i] = p
      indices[i] = cell(p[axis])
      include(at(cells, at(indices, i)), p)
    }
    const count = index?.length ?? attr.count
    for (let i = 0; i + 2 < count; i += 3) {
      const a = index ? at(index, i) : i,
        b = index ? at(index, i + 1) : i + 1,
        c = index ? at(index, i + 2) : i + 2
      edge(at(points, a), at(points, b), at(indices, a), at(indices, b))
      edge(at(points, b), at(points, c), at(indices, b), at(indices, c))
      edge(at(points, c), at(points, a), at(indices, c), at(indices, a))
    }
  }
  // Clip triangle edges, not just vertices. A single long triangle
  // crossing many slices must still block every crossed slice.
  const out: Cell[] = []
  for (const b of cells) {
    if (!Number.isFinite(b.lo[0])) continue
    const prev = out.at(-1)
    if (
      prev &&
      b.lo[axis] - prev.hi[axis] < 0.1 &&
      axes.every(
        (k) => k === axis || (Math.abs(prev.lo[k] - b.lo[k]) < 0.22 && Math.abs(prev.hi[k] - b.hi[k]) < 0.22),
      )
    ) {
      include(prev, b.lo)
      include(prev, b.hi)
    } else out.push(b)
  }
  // Coalescing only grows the envelope. Bound the runtime broad phase.
  while (out.length > 16) {
    let best = Infinity,
      idx = -1
    for (let i = 1; i < out.length; i++) {
      const p = at(out, i - 1),
        q = at(out, i),
        u = empty()
      include(u, p.lo)
      include(u, p.hi)
      include(u, q.lo)
      include(u, q.hi)
      const delta = volume(u) - volume(p) - volume(q)
      if (delta < best) {
        best = delta
        idx = i
      }
    }
    if (idx < 0) return []
    const later = at(out.splice(idx, 1), 0)
    include(at(out, idx - 1), later.lo)
    include(at(out, idx - 1), later.hi)
  }
  return out
}
export function partContour(part: FixturePart, center: Triple, size: Triple) {
  const min = part.bounds.min.toArray(),
    max = part.bounds.max.toArray()
  if (
    !axes.every(
      (k) =>
        Number.isFinite(min[k]) &&
        Number.isFinite(max[k]) &&
        max[k] > min[k] &&
        Math.abs(0.5 * (max[k] + min[k]) - center[k]) < 0.35 &&
        Math.abs(max[k] - min[k] - size[k]) < 0.7,
    )
  )
    return
  const full = volume({ lo: min, hi: max })
  // A rectangular UV decal may be cut out around a socket only by its
  // alpha mask. Keep the solid below it, including any metal lips. Do not
  // drop standalone sheets or unbacked screens.
  const solid = part.meshes.filter((mesh) => !mesh.maskedSheet)
  if (solid.length && solid.length !== part.meshes.length) {
    const body = empty()
    for (const mesh of solid) {
      include(body, mesh.bounds.min.toArray())
      include(body, mesh.bounds.max.toArray())
    }
    if (
      axes.every(
        (i) => body.hi[i] - body.lo[i] > 0.1 && body.lo[i] - min[i] < 0.05 && max[i] - body.hi[i] < 0.05,
      )
    )
      part = { ...part, meshes: solid }
  }
  let best = full * 0.94,
    boxes: Cell[] | undefined
  for (const k of axes) {
    if (size[k] < 8) continue
    const q = sweep(part, k, min[k], max[k])
    if (!q.length) continue
    const score = q.reduce((total, b) => total + volume(b), 0) + full * 0.002 * q.length
    if (score < best) {
      best = score
      boxes = q
    }
  }
  if (!boxes) return
  return boxes.map((b) =>
    [
      ...b.lo.map((v, i) => Math.floor((v - at(center, i)) * 1000) * 0.001 - 0.001),
      ...b.hi.map((v, i) => Math.ceil((v - at(center, i)) * 1000) * 0.001 + 0.001),
    ].map((n) => +n.toFixed(3)),
  )
}
export async function boardContours(
  bytes: Buffer,
  data: Pick<ModelData, 'dimensions'> & {
    components: Pick<ModelData['components'][number], 'id' | 'size' | 'center' | 'side' | 'kind'>[]
  },
) {
  const { width: w, height: h } = data?.dimensions || {}
  if (!w || !h || !(w > 0 && h > 0)) return
  const candidates = (data.components || []).filter(
    (p) =>
      p.size?.[2] >= 3 &&
      p.center?.length === 3 &&
      p.side !== 'back' &&
      Math.max(p.size[0], p.size[1]) >= 24 &&
      !['accessory', 'cover', 'cable', 'tool'].includes(p.kind ?? ''),
  )
  if (!candidates.length) return
  const wanted = new Set(candidates.map((p) => p.id))
  const skip = data.components.filter((p) => !wanted.has(p.id)).map((p) => p.id)
  const parts = new Map((await fixture(bytes, [0, 0, 0], skip)).map((p) => [p.id, p]))
  const shapes: Record<string, number[][]> = {}
  for (const p of candidates) {
    const body = parts.get(p.id)
    if (!body) continue
    const [x, y, z] = p.center
    const cuts = partContour(body, [x - w / 2, h / 2 - y, z], p.size)
    if (cuts) shapes[p.id] = cuts
  }
  if (Object.keys(shapes).length) return { version: 1, shapes }
}
