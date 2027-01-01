import { map3 } from '../axes.ts'
import type { Bounds, Triple, WireGate } from '../types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
// Coupled voxel search. A cell only proposes a corridor. Every accepted path
// is checked on its final swept wires, including the opening thickness.
import { norm } from './contact.ts'
const clamp = (x: number, m: number, M: number) => Math.max(m, Math.min(M, x))
export interface TraceOptions {
  axis1?: Triple
  axis2?: Triple
  plate?: number
  channel?: WireGate
  cells?: Uint8Array
  reach?: number
  zMin?: number
  zMax?: number
  turn?: number
  bias?: number
  steps?: number
  strap?: number
  front?: number
  edgeX?: number
}
export class Field {
  readonly lo: Triple
  readonly n: Triple
  readonly step: number
  readonly jump: Triple
  readonly val: Float32Array
  readonly cost: Uint8Array
  readonly dir: Int8Array
  readonly visited: Uint32Array
  readonly closed: Uint32Array
  mark: number
  readonly neighbors: { dx: number; dy: number; dz: number; d: number; delta: number }[]
  readonly discourage: (region: Bounds, penalty: number) => void
  constructor(boxes: Bounds[], ws: { r: number; p: Triple[] }[], bounds: Bounds, clearance = 2, step = 3.25) {
    const lo = (this.lo = map3(bounds.min, (a) => a - step * 2))
    const n = (this.n = map3(bounds.max, (v, i) => Math.ceil((v - lo[i]) / step) + 3))
    this.step = step
    this.jump = [1, n[0], n[0] * n[1]]
    const [X, Y, Z] = n,
      W = X * Y,
      N = X * Y * Z
    const solid = (this.cost = new Uint8Array(N))
    const r = clearance
    const r0 = r + 0.3,
      r1 = r + 3.5
    // Keep an empty high-cost buffer, never count it as verified clearance.
    const V = (b: Triple, v: number) => map3(b, (a, i) => (a - lo[i] + v) / step)
    const lower = (b: Triple, v: number) => map3(V(b, -v), (a, i) => clamp(Math.ceil(a), 0, n[i] - 1))
    const upper = (b: Triple, v: number) => map3(V(b, v), (a, i) => clamp(Math.floor(a), 0, n[i] - 1))
    const box = (b: Bounds, dist: number, cost: number) => {
      const l = lower(b.min, dist),
        h = upper(b.max, dist)
      for (let z = l[2]; z <= h[2]; z++)
        for (let y = l[1]; y <= h[1]; y++) {
          let k = z * W + y * X + l[0],
            last = z * W + y * X + h[0]
          if (cost === 255) solid.fill(cost, k, last + 1)
          else for (; k <= last; k++) if (solid[k]! < cost) solid[k]! = cost
        }
    }
    // Visibility is a soft cost. Preserve solids and never seal a passage.
    this.discourage = (region, penalty: number) => box(region, 0, Math.min(254, penalty))
    for (const b of boxes) {
      if (b.min.some((x, k) => x > bounds.max[k]! + 4) || b.max.some((x, k) => x < bounds.min[k]! - 4))
        continue
      box(b, r1, 14)
      box(b, r0, 255)
    }
    // Swept samples of existing conductors, individually rasterised.
    for (const w of ws) {
      const d = r + w.r,
        e = d + 3.8,
        u = (d + 0.46) ** 2,
        v = e * e
      for (let j = 0; j < w.p.length; j++) {
        const p = w.p[j]!
        const l = lower(p, e),
          h = upper(p, e)
        for (let z = l[2]; z <= h[2]; z++) {
          const dz = (lo[2] + z * step - p[2]) ** 2
          if (dz >= v) continue
          for (let y = l[1]; y <= h[1]; y++) {
            const dy = (lo[1] + y * step - p[1]) ** 2 + dz
            if (dy >= v) continue
            let index = z * W + y * X
            for (let x = l[0]; x <= h[0]; x++) {
              let m = dy + (lo[0] + x * step - p[0]) ** 2,
                k = index + x
              if (m < u) solid[k]! = 255
              else if (m < v && solid[k]! < 20) solid[k]! = 20
            }
          }
        }
      }
    }
    this.val = new Float32Array(N)
    this.dir = new Int8Array(N)
    this.visited = new Uint32Array(N)
    this.mark = 0
    this.closed = new Uint32Array(N)
    this.neighbors = []
    for (let dz = -1; dz <= 1; dz++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          let d = Math.hypot(dx, dy, dz)
          if (!d) continue
          this.neighbors.push({ dx, dy, dz, d, delta: dx + dy * X + dz * W })
        }
  }
  // A local view shares the search buffers. Only the supply-to-rear leg
  // is confined; the final leg must be free to reach a front-facing socket.
  behindDeck({ y, z, sign }: { y: number; z: number; sign: number }, clearance: number) {
    const cost = this.cost.slice()
    const [nx, ny, nz] = this.n
    const j = clamp(Math.round((y - this.lo[1] - sign * clearance) / this.step), 0, ny)
    const k = clamp(Math.ceil((z - this.lo[2] - clearance) / this.step), 0, nz)
    for (let i = k; i < nz; i++) {
      const start = i * ny * nx
      cost.fill(255, start + (sign > 0 ? j : 0) * nx, start + (sign > 0 ? ny : j) * nx)
    }
    return cost
  }
  point(id: number) {
    const n = this.n,
      z = Math.floor(id / (n[0] * n[1])),
      y = Math.floor(id / n[0]) % n[1]
    return map3([id % n[0], y, z], (a, i) => this.lo[i] + a * this.step)
  }
  index(point: Triple) {
    let n = this.n,
      cell = map3(point, (a, i) => clamp(Math.round((a - this.lo[i]) / this.step), 2, n[i] - 3))
    return cell[0] + n[0] * (cell[1] + n[1] * cell[2])
  }
  costAt(p: Triple, cost = this.cost) {
    return cost[this.index(p)]!
  }
  localFree(p: Triple, r = 5, axis: Triple | null = null, slide = true, cost = this.cost) {
    const k = this.index(p)
    if (cost[k]! < 255) return k
    let score = 1e9,
      best: number | undefined
    for (let z = -r; z <= r; z++)
      for (let y = -r; y <= r; y++)
        for (let x = -r; x <= r; x++) {
          const i = k + x + y * this.jump[1] + z * this.jump[2]
          if (cost[i] === undefined || cost[i] >= 255) continue
          const q = this.point(i)
          let d = norm(p, q)
          if (d > r * this.step) continue
          if (axis) {
            const t = axis.reduce((v, u, j) => v + u * (q[j]! - p[j]!), 0)
            if (!slide && Math.abs(t) > this.step) continue
            d += Math.max(0, -t) * 2.5
          }
          d += cost[i] * 0.053
          if (d < score) {
            score = d
            best = i
          }
        }
    return best
  }
  trace(a: Triple, b: Triple, opts: TraceOptions = {}) {
    if (norm(a, b) < 0.001) return [a]
    const { n, step, lo, neighbors, val, dir, visited, closed } = this
    const cost = opts.cells ?? this.cost
    const start = this.localFree(a, opts.reach ?? 5, opts.axis1, true, cost),
      end = this.localFree(b, opts.reach ?? 5, opts.axis2, true, cost)
    if (start === undefined || end === undefined) return
    if (start === end) return [a, b]
    const [X, Y, Z] = n,
      W = X * Y,
      tx = end % X,
      ty = Math.floor(end / X) % Y,
      tz = Math.floor(end / W)
    const mark = ++this.mark
    const heap: number[] = [],
      keys: number[] = []
    const offer = (k: number, d: number) => {
      let i = heap.length
      while (i > 0) {
        const j = (i - 1) >> 1
        if (d >= keys[j]!) break
        heap[i] = heap[j]!
        keys[i] = keys[j]!
        i = j
      }
      heap[i] = k
      keys[i] = d
    }
    const take = () => {
      const root = heap[0]!,
        last = heap.pop()!,
        v = keys.pop()!,
        s = heap.length
      if (s > 0) {
        let i = 0
        while (true) {
          let j = i * 2 + 1
          if (j >= s) break
          if (j + 1 < s && keys[j + 1]! < keys[j]!) j++
          if (keys[j]! >= v) break
          heap[i] = heap[j]!
          keys[i] = keys[j]!
          i = j
        }
        heap[i] = last
        keys[i] = v
      }
      return root
    }
    const zMin = Math.floor(((opts.zMin ?? -1e4) - lo[2]) / step),
      zMax = Math.ceil(((opts.zMax ?? 1e4) - lo[2]) / step)
    const zPlane = ((opts.plate ?? -1e4) - lo[2]) / step
    const velcro = opts.channel?.at
    const rearX = velcro ? (velcro[0] - lo[0]) / step : 0
    const edgeX = (opts.edgeX ?? -2000) - lo[0]
    offer(start, 0)
    visited[start] = mark
    val[start] = 0
    dir[start] = -1
    const curve = opts.turn ?? 1.15,
      heur = opts.bias || 1.21
    let count = 0
    while (heap.length && count++ < (opts.steps || 145000)) {
      const k = take()
      if (closed[k] === mark) continue
      closed[k] = mark
      if (k === end) {
        const pts = [b]
        let i = end
        while (i !== start) {
          if (pts.length > count + 2) return
          const d = neighbors[dir[i]!]
          if (!d) return
          pts.push(this.point(i))
          i -= d.delta
        }
        pts.push(this.point(start))
        pts.push(a)
        return pts.reverse().filter((q, i, l) => !i || norm(q, l[i - 1]!) > 0.05)
      }
      const x = k % X,
        y = Math.floor(k / X) % Y,
        z = Math.floor(k / W),
        prev = neighbors[dir[k]!]
      const old = val[k]!
      for (let j = 0; j < neighbors.length; j++) {
        const d = neighbors[j]!,
          index = k + d.delta
        if (closed[index] === mark || cost[index]! === 255) continue
        const xx = x + d.dx,
          yy = y + d.dy,
          zz = z + d.dz
        if (xx < 1 || xx >= X - 1 || yy < 1 || yy >= Y - 1 || zz < 1 || zz >= Z - 1) continue
        if (zz < zMin || zz > zMax) continue
        const turn = prev ? 1 - (prev.dx * d.dx + prev.dy * d.dy + prev.dz * d.dz) / (prev.d * d.d) : 0
        const e =
          zz > zPlane
            ? (opts.front ?? 0)
            : velcro?.length
              ? Math.min(1, Math.abs(xx - rearX) / 23) * (opts.strap ?? 0.2)
              : 0
        const rail = opts.edgeX ? Math.min(0.75, Math.abs(xx * step - edgeX) * 0.012) : 0
        const s = old + d.d * (1 + e + rail + cost[index]! * 0.016) + curve * turn
        if (visited[index] === mark && val[index]! <= s) continue
        val[index]! = s
        dir[index] = j
        visited[index] = mark
        const dx = tx - xx,
          dy = ty - yy,
          dz = tz - zz
        const priority = s + heur * Math.sqrt(dx * dx + dy * dy + dz * dz)
        offer(index, priority)
      }
    }
  }
}
