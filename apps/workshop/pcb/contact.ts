import type { Vector, XY, Project } from '../engine/project-types.ts'
import type { Body, Drawing, BoardDimensions } from './solids.ts'
import { at, xyz } from './coordinates.ts'
type Box = { lo: Vector; hi: Vector }
type Triangle = Box & { p: [Vector, Vector, Vector]; u: Vector; v: Vector; n: Vector }
type Tree<T> = Box & ({ items: T[] } | { a: Tree<T>; b: Tree<T> })
type Span = { f: { idx: number[]; pos: number[] }; first: number; last: number }
export interface Solid extends Box {
  cmd: string
  m: string
  n: number
  span: Span[]
  padFor?: number
  tris?: Triangle[]
  tree?: Tree<Triangle>
}
interface Owner {
  id: string
  drawn?: Solid[]
}
const listeners = new WeakSet<Drawing['Part']>()

// One factory instance per board. No project shares geometry, material atlases or stock placements.
import { writeFileSync } from 'node:fs'
import { placementChecks } from '../engine/assembly.ts'
import { policy } from '../rules/contract.ts'
export function solidReview(solids: Drawing, dimensions: BoardDimensions & { holes: XY[] }) {
  // Broad phase uses BOM boxes. Narrow phase examines actual emitted triangle surfaces in millimetres.
  // Each drawing primitive is its own solid. A hollow socket does not count as a solid block.
  // Decals have zero volume. Interference between different BOM components is checked before explosion.
  const { Part, unitMap, sub, dot, cross, add, mul } = solids
  const { holes } = dimensions
  const tol = 0.008,
    cut = 1e-7,
    inf = Infinity
  function newbox(): Box {
    return { lo: [inf, inf, inf], hi: [-inf, -inf, -inf] }
  }
  function grow(q: Box, p: number[], i = 0) {
    for (const k of [0, 1, 2] as const) {
      const n = at(p, i + k)
      if (n < q.lo[k]) q.lo[k] = n
      if (n > q.hi[k]) q.hi[k] = n
    }
  }
  function touch(a: Box, b: Box, t = tol) {
    for (const k of [0, 1, 2] as const) if (a.hi[k] - b.lo[k] < t || b.hi[k] - a.lo[k] < t) return false
    return true
  }
  function tree<T extends Box>(items: T[]): Tree<T> {
    const q = newbox()
    for (const a of items) {
      grow(q, a.lo)
      grow(q, a.hi)
    }
    if (items.length <= 6) return { ...q, items }
    const d = sub(q.hi, q.lo),
      i = d.indexOf(Math.max(...d)),
      n = items.length >> 1
    items.sort((a, b) => at(a.lo, i) + at(a.hi, i) - at(b.lo, i) - at(b.hi, i))
    return { ...q, a: tree(items.slice(0, n)), b: tree(items.slice(n)) }
  }
  function scan<T extends Box>(
    a: Tree<T>,
    b: Tree<T>,
    t: number,
    fn: (x: T, y: T) => boolean | Vector | undefined,
  ): boolean | undefined {
    if (!touch(a, b, t)) return
    if ('a' in a) {
      return scan(a.a, b, t, fn) || scan(a.b, b, t, fn)
    }
    if ('a' in b) {
      return scan(a, b.a, t, fn) || scan(a, b.b, t, fn)
    }
    for (const x of a.items) for (const y of b.items) if (touch(x, y, t) && fn(x, y)) return true
  }
  function record(p: Owner) {
    if (!p.drawn) p.drawn = []
    const list = p.drawn
    return list
  }
  function listen() {
    if (listeners.has(Part)) return
    listeners.add(Part)
    function observe<A extends [string, ...unknown[]]>(cmd: string, orig: (this: Body, ...args: A) => Body) {
      return function (this: Body, ...args: A) {
        const start = new Map(Array.from(this.faces.values()).map((f) => [f, f.idx.length]))
        const value = orig.apply(this, args)
        const b = newbox(),
          span: Span[] = []
        for (const f of this.faces.values()) {
          const first = start.get(f) || 0,
            last = f.idx.length
          if (first === last) continue
          span.push({ f, first, last })
          for (let j = first; j < last; j++) grow(b, f.pos, 3 * at(f.idx, j))
        }
        if (!span.length) return value
        const drawn = record(this)
        drawn.push({ ...b, cmd, span, m: args[0], n: drawn.length })
        return value
      }
    }
    const proto = Part.prototype
    proto.box = observe('box', proto.box)
    proto.plate = observe('plate', proto.plate)
    proto.turn = observe('turn', proto.turn)
    proto.tube = observe('tube', proto.tube)
    proto.stock = observe('stock', proto.stock)
  }
  function triangles(s: Solid) {
    if (s.tris) return s.tris
    const out: Triangle[] = []
    for (const { f, first, last } of s.span) {
      for (let j = first; j < last; j += 3) {
        const vertex = (k: number) => xyz(f.pos, at(f.idx, j + k) * 3)
        const p: Triangle['p'] = [vertex(0), vertex(1), vertex(2)]
        const box = newbox()
        p.forEach((v) => grow(box, v))
        const u = sub(p[1], p[0]),
          v = sub(p[2], p[0]),
          n = cross(u, v)
        if (dot(n, n) > 1e-17) out.push({ ...box, p, u, v, n })
      }
    }
    s.tris = out
    return out
  }
  function ray(orig: Vector, dir: Vector, b: Triangle) {
    const N = dot(dir, b.n)
    if (Math.abs(N) < 1e-11) return
    const r = sub(orig, b.p[0]),
      d = -dot(r, b.n) / N
    if (d < cut) return
    const c = cross(r, dir),
      u = -dot(c, b.v) / N,
      v = dot(c, b.u) / N
    if (u < -cut || v < -cut || u + v > 1 + cut) return
    return { d, u, v }
  }
  function edges(a: Triangle, b: Triangle) {
    for (let j = 0; j < 3; j++) {
      const p = at(a.p, j),
        q = at(a.p, (j + 1) % 3),
        dir = sub(q, p)
      const hit = ray(p, dir, b)
      if (hit && hit.d < 1 - cut && hit.u > cut && hit.v > cut && hit.u + hit.v < 1 - cut)
        return add(p, mul(dir, hit.d))
    }
  }
  function within(p: Vector, s: Solid) {
    for (const i of [0, 1, 2] as const) if (p[i] < s.lo[i] + tol || p[i] > s.hi[i] - tol) return false
    const dir: [number, number, number] = [0.31917, 0.533241, 0.719707],
      hits: number[] = []
    for (const tri of triangles(s)) {
      const r = ray(p, dir, tri)
      if (r && !hits.some((n) => Math.abs(n - r.d) < cut)) hits.push(r.d)
    }
    return hits.length % 2 === 1
  }
  function pointIn(a: Solid, b: Solid) {
    // Representative surface vertices catch nested bodies which do not cross at their skins.
    const list = triangles(a)
    for (let j = 0; j < list.length; j += Math.max(1, Math.floor(list.length / 21))) {
      const p = at(list, j).p[0]
      if (within(p, b)) return p
    }
  }
  function collision(a: Solid, b: Solid) {
    for (const i of [0, 1, 2] as const)
      if (Math.min(a.hi[i], b.hi[i]) - Math.max(a.lo[i], b.lo[i]) < tol) return
    if (!a.tree) a.tree = tree(triangles(a))
    if (!b.tree) b.tree = tree(triangles(b))
    let found: Vector | undefined
    scan(a.tree, b.tree, -cut, (x, y) => (found = edges(x, y) || edges(y, x)))
    return found || pointIn(a, b) || pointIn(b, a)
  }
  function rep(a: Solid) {
    return a.cmd + '(' + a.m + ')#' + a.n
  }
  function key(a: string | undefined, b?: string) {
    return [a, b].sort().join('/')
  }
  const trees = new WeakMap<Owner, Tree<Solid>>()
  function solidTree(p: Owner) {
    let t = trees.get(p)
    if (!t) {
      t = tree(record(p))
      trees.set(p, t)
    }
    return t
  }
  function pair(p: Owner, q: Owner, limit = 8) {
    const hits: [string, string, number[], number][] = []
    scan(solidTree(p), solidTree(q), tol, (a, b) => {
      const pt = collision(a, b)
      if (!pt) return
      hits.push([
        rep(a),
        rep(b),
        pt.map((n) => +n.toFixed(3)),
        +Math.min(
          ...a.lo.map((v, i) => Math.min(at(a.hi, i), at(b.hi, i)) - Math.max(v, at(b.lo, i))),
        ).toFixed(3),
      ])
      return hits.length >= limit
    })
    return hits
  }
  function holeTouches(p: Owner, [x, y]: XY, r = 2.24) {
    // Conservative XY test against triangles, including the projection of triangles straddling the bore.
    const inside = (X: number, Y: number) => (X - x) ** 2 + (Y - y) ** 2 < r * r
    const report: string[] = []
    for (const s of record(p)) {
      if (
        s.lo[0] > x + r ||
        s.hi[0] < x - r ||
        s.lo[1] > y + r ||
        s.hi[1] < y - r ||
        s.lo[2] > 5.3 ||
        s.hi[2] < -6.7
      )
        continue
      for (const t of triangles(s)) {
        if (t.lo[2] > 5.3 || t.hi[2] < -6.7) continue
        let pos = 0,
          neg = 0,
          hit = false
        for (const i of [0, 1, 2] as const) {
          const [X, Y] = t.p[i],
            [U, V] = at(t.p, (i + 1) % 3),
            dx = U - X,
            dy = V - Y
          const h = dx * (y - Y) - dy * (x - X)
          if (h > cut) pos++
          else if (h < -cut) neg++
          const u = Math.min(1, Math.max(0, ((x - X) * dx + (y - Y) * dy) / (dx * dx + dy * dy || 1)))
          if (inside(X + u * dx, Y + u * dy)) hit = true
        }
        if (hit || pos === 3 || neg === 3) {
          report.push(rep(s))
          break
        }
      }
    }
    return report
  }
  function part(id: string | undefined) {
    const p = id && unitMap.get(id)
    if (!p) throw Error('Missing solid ' + id)
    return p
  }
  function inspect(doc: Project) {
    const broad = placementChecks(doc, undefined, 20000).errors
    if (broad.length === 20000) throw Error('Unfinished broad phase review')
    const pairs: {
        key: string
        a: string | undefined
        b: string | undefined
        hits: ReturnType<typeof pair>
      }[] = [],
      bore: { a: string | undefined; b: string; index: number; hits: string[] }[] = [],
      others: typeof broad = []
    for (const e of broad) {
      const [a, b] = e.ids
      if (e.code === 'collision') {
        const p = part(a),
          q = part(b)
        pairs.push({ key: key(a, b), a, b, hits: pair(p, q) })
      } else if (e.code === 'keepout' && b?.startsWith('ATX-')) {
        const index = Number(b.split('-')[1]) - 1
        bore.push({ a, b, index, hits: holeTouches(part(a), at(holes, index)) })
      } else others.push(e)
    }
    const report = {
      units: unitMap.size,
      primitives: Array.from(unitMap.values()).reduce((s, p) => s + record(p).length, 0),
      broadMM: policy.maxCollisionMM,
      narrowMM: tol,
      others,
      pairs,
      bore,
    }
    writeFileSync('checks/contact.json', JSON.stringify(report, null, 1))
    console.log(
      'Mesh contact check',
      report.primitives,
      'solids,',
      pairs.length,
      'broad,',
      pairs.filter((v) => v.hits.length).length,
      'crossings,',
      bore.filter((v) => v.hits.length).length,
      'holes',
    )
    return report
  }
  // Additional review within a multi-device BOM item. Include every real
  // passive and its solder fillets. Only the item's own joint is intentional.
  function reviewStock() {
    const conflicts: { owner: string; source: string; target: string; at: number[] }[] = []
    let count = 0
    for (const p of unitMap.values()) {
      const solids = record(p),
        all = solids.filter((a) => a.cmd === 'stock' && /^kicad\.[rc]-/.test(a.m))
      if (!all.length) continue
      count += all.length
      for (const a of all)
        for (const b of solids) {
          if (a === b || b.padFor === a.n || (b.cmd === 'stock' && a.n > b.n) || !touch(a, b)) continue
          const pt = collision(a, b)
          if (pt)
            conflicts.push({ owner: p.id, source: rep(a), target: rep(b), at: pt.map((x) => +x.toFixed(3)) })
        }
    }
    const report = { count, conflicts }
    writeFileSync('checks/stock-clearance.json', JSON.stringify(report, null, 1))
    console.log('Intra-group fit:', count, 'stock passives,', conflicts.length, 'conflicts')
    return report
  }
  // Refit the moving triangle primitives at a sampled assembly pose. Keep
  // the immutable BVHs of the static parts and the original closed pose.
  function sweep<T>(poses: T[], moves: string[], mapPoint: (id: string, t: T, p: Vector) => Vector) {
    const tests: { t: T; p: string; q: string; hits: ReturnType<typeof pair> }[] = []
    const moving = new Set(moves)
    const others = [...unitMap.values()].filter((p) => !moving.has(p.id) && record(p).length)
    function pose(id: string, t: T) {
      const drawn = record(part(id)).map((src) => {
        const b = newbox(),
          span: Span[] = []
        for (const { f, first, last } of src.span) {
          const pos: number[] = [],
            idx: number[] = []
          for (let j = first; j < last; j++) {
            const point = mapPoint(id, t, xyz(f.pos, at(f.idx, j) * 3))
            grow(b, point)
            idx.push(pos.length / 3)
            pos.push(...point)
          }
          span.push({ first: 0, last: idx.length, f: { idx, pos } })
        }
        return { ...b, cmd: src.cmd, span, m: src.m, n: src.n }
      })
      return { id, drawn }
    }
    for (const t of poses) {
      const act = moves.map((id) => pose(id, t))
      for (const [j, p] of act.entries()) {
        for (const q of [...others, ...act.slice(0, j)]) {
          if (!touch(solidTree(p), solidTree(q))) continue
          tests.push({ t, p: p.id, q: q.id, hits: pair(p, q, 2) })
        }
      }
    }
    return { samples: poses.length, checks: tests.length, collisions: tests.filter((r) => r.hits.length) }
  }
  return { listen, inspect, reviewStock, sweep }
}
