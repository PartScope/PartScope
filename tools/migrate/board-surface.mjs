import { Vector3, Vector2, ShapeUtils } from 'three'
import { shells, pt } from './board-geometry.mjs'
import assert from 'node:assert/strict'
const V = (p) => new Vector3(...p)
const key = (p) => p.map((a) => Math.round(a * 1e8)).join(',')
const face = (p, j) => Array.from(p.idx.arr.subarray(j, j + 3))
function issue(p, j) {
  const ii = face(p, j),
    [a, b, c] = ii.map((i) => V(p.pos.get(i))),
    normal = ii
      .map((i) => V(p.normal.get(i)))
      .reduce((a, b) => a.add(b))
      .normalize()
  const n = b.sub(a).cross(c.sub(a)),
    size = n.length() * 5e5
  return { j, ii, d: n.normalize().dot(normal), size }
}
export function faults(p) {
  const list = []
  function packed(x) {
    if (x.stride === 3) return x.arr
    const v = new Float32Array(x.count * 3)
    for (let k = 0; k < x.count; k++) for (let l = 0; l < 3; l++) v[k * 3 + l] = x.arr[k * x.stride + l]
    return v
  }
  const P = packed(p.pos),
    N = packed(p.normal),
    F = p.idx.arr
  for (let j = 0; j < F.length; j += 3) {
    const a = F[j] * 3,
      b = F[j + 1] * 3,
      c = F[j + 2] * 3
    const ux = P[b] - P[a],
      uy = P[b + 1] - P[a + 1],
      uz = P[b + 2] - P[a + 2],
      vx = P[c] - P[a],
      vy = P[c + 1] - P[a + 1],
      vz = P[c + 2] - P[a + 2]
    const x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx
    const t =
      x * (N[a] + N[b] + N[c]) + y * (N[a + 1] + N[b + 1] + N[c + 1]) + z * (N[a + 2] + N[b + 2] + N[c + 2])
    if (t < 0 || x * x + y * y + z * z < 4e-28) list.push(issue(p, j))
  }
  return list
}
export function alignBevel(p, j) {
  const v = face(p, j)
  for (let k of [j - 3, j + 3]) {
    if (k < 0 || k >= p.idx.count) continue
    const u = face(p, k),
      vertices = [...new Set([...v, ...u])]
    if (vertices.length !== 4) continue
    const shared = (i) => v.includes(i) && u.includes(i)
    for (let axis of p.mat === 'fin' ? [1, 2, 0] : p.mat === 'mirror' ? [0, 1, 2] : [2, 1, 0]) {
      const cap = vertices.filter((i) => Math.abs(p.normal.get(i)[axis]) > 0.999999),
        wall = vertices.filter((i) => !cap.includes(i))
      if (
        cap.length !== 2 ||
        shared(cap[0]) === shared(cap[1]) ||
        wall.some((i) => Math.abs(p.normal.get(i)[axis]) > 0.0001)
      )
        continue
      if (shared(cap[0]) === shared(wall[0])) wall.reverse()
      const pts = cap.map((i) => V(p.pos.get(i))),
        rim = wall.map((i) => V(p.pos.get(i)))
      if (Math.abs(rim[1].getComponent(axis) - rim[0].getComponent(axis)) > 1e-8) continue
      const edge = rim[1].clone().sub(rim[0]),
        delta = pts[1].clone().sub(pts[0])
      const size = edge.length(),
        d = delta.dot(edge)
      if (size < 1e-9 || d >= 0) continue
      const gain = (0.81 * size * size) / (size * size - d)
      const moves = pts.map((q, i) => {
        const next = rim[i].clone().lerp(q, gain).setComponent(axis, q.getComponent(axis))
        return { from: q.toArray(), to: next.toArray() }
      })
      return { pair: [j, k], cap, wall, gain, moves }
    }
  }
}
// The two folded corners are identified geometrically, not by triangle order.
// Every UV or normal split at the same position must follow the correction.
export function repairBevels(b, name) {
  const primitives = b.roots[name],
    moves = new Map(),
    pairs = []
  for (let p of primitives) {
    for (let { j, d, size } of faults(p)) {
      if (size < 1e-8 || d > -0.1) continue
      const f = alignBevel(p, j)
      if (!f) continue
      for (let m of f.moves) {
        const k = key(m.from)
        if (moves.has(k) && V(moves.get(k)).distanceTo(V(m.to)) > 1e-8) throw Error('ambiguous bevel ' + name)
        moves.set(k, m.to)
      }
      pairs.push({ p, f })
    }
  }
  if (moves.size) {
    for (let p of primitives) {
      let changed = 0
      for (let i = 0; i < p.pos.count; i++) {
        const dest = moves.get(key(p.pos.get(i)))
        if (dest) {
          p.pos.set(i, dest)
          changed++
        }
      }
      if (changed) p.pos.bounds()
    }
    for (let { p, f } of pairs) {
      for (let j of f.pair) if (issue(p, j).d < 0) reverse(p, j)
    }
  }
  return pairs.length
}
function reverse(p, j) {
  const idx = p.idx
  assert.equal(idx.stride, 1)
  const c = idx.get(j + 1)
  idx.set(j + 1, idx.get(j + 2))
  idx.set(j + 2, c)
}
export function reverseSleeve(p) {
  const inverted = shells(p).filter(
    (s) => s.faces.length === 60 && s.faces.every((j) => issue(p, j).d < -0.85),
  )
  assert.equal(inverted.length, 1)
  const s = inverted[0]
  assert.ok(s.r.size[0] > 87 && s.r.size[1] < 0.48 && s.r.size[2] > 7.9)
  for (const j of s.faces) reverse(p, j)
  return s.faces.length
}
// Keep the boundary, holes, UVs and normal splits. Exchange an interior
// diagonal only when the two faces form a planar patch and the signed area
// stays constant. Never reverse a cap in isolation.
export function rediagonalize(p) {
  let swaps = 0
  const idx = p.idx
  for (let pass = 0; pass < 12; pass++) {
    const bad = faults(p).filter((q) => q.d < -0.999 || q.size < 1e-8)
    if (!bad.length) break
    const neighbors = new Map()
    for (let t of bad) for (let i of t.ii) neighbors.set(i, [])
    for (let j = 0; j < idx.count; j++) neighbors.get(idx.arr[j])?.push(j - (j % 3))
    let done = 0
    for (let { j } of bad) {
      const { d, size, ii } = issue(p, j)
      if (d > -0.999 && size >= 1e-8) continue
      const N = V(p.normal.get(ii[0])).normalize()
      if (ii.some((i) => V(p.normal.get(i)).dot(N) < 0.99999)) continue
      const area = (a, b, c) => {
        const A = V(p.pos.get(a)),
          B = V(p.pos.get(b)),
          C = V(p.pos.get(c))
        return B.sub(A).cross(C.sub(A)).dot(N) * 5e5
      }
      let best
      for (let t = 0; t < 3; t++) {
        const a = ii[t],
          b = ii[(t + 1) % 3],
          c = ii[(t + 2) % 3]
        for (let k of neighbors.get(a) || []) {
          if (k === j) continue
          const other = face(p, k),
            s = other.indexOf(b)
          if (s < 0 || other[(s + 1) % 3] !== a) continue
          const u = other[(s + 2) % 3]
          if (u === c || V(p.normal.get(u)).dot(N) < 0.99999) continue
          if (
            Math.abs(
              V(p.pos.get(u))
                .sub(V(p.pos.get(a)))
                .dot(N),
            ) > 1e-8
          )
            continue
          const x = [c, a, u],
            y = [u, b, c]
          const ax = area(...x),
            ay = area(...y),
            prev = area(...ii) + area(...other)
          if (Math.abs(ax + ay - prev) > 1e-7) continue
          const merit = Math.min(ax, ay)
          if (merit > 1e-8 && (!best || merit > best.merit)) best = { x, y, k, merit }
        }
      }
      if (best) {
        for (let h = 0; h < 3; h++) {
          idx.set(j + h, [best.x[h]])
          idx.set(best.k + h, [best.y[h]])
        }
        done++
      }
    }
    swaps += done
    if (!done) break
  }
  return swaps
}
export function triangulateCap(b, p, start) {
  const normal = V(p.normal.get(start.ii[0]))
  const axis = normal.toArray().findIndex((q) => Math.abs(q) > 0.99999)
  assert.ok(axis >= 0)
  const Z = p.pos.get(start.ii[0])[axis],
    near = (i) => Math.abs(p.pos.get(i)[axis] - Z) < 1e-8 && V(p.normal.get(i)).dot(normal) > 0.999999
  const adj = new Map(),
    faces = new Map(),
    xy = new Map()
  for (let j = 0; j < p.idx.count; j += 3) {
    const ii = face(p, j)
    if (!ii.every(near)) continue
    faces.set(j, ii)
    for (let v of ii) {
      if (!adj.has(v)) {
        const q = p.pos.get(v)
        adj.set(v, [])
        xy.set(v, new Vector2(q[(axis + 1) % 3] * 1e3, q[(axis + 2) % 3] * 1e3))
      }
      adj.get(v).push(j)
    }
  }
  const region = new Set([start.j]),
    edge = new Map(),
    bridges = new Map()
  for (let j of region) {
    const tri = faces.get(j)
    assert.ok(tri, 'unexpected cap')
    for (let a = 0; a < 3; a++) {
      const i = tri[a],
        k = tri[(a + 1) % 3],
        e = Math.min(i, k) + '-' + Math.max(i, k)
      if (edge.has(e)) edge.delete(e)
      else edge.set(e, [i, k])
      for (let f of adj.get(i)) region.add(f)
    }
  }
  for (let [a, c] of edge.values()) {
    for (let [i, k] of [
      [a, c],
      [c, a],
    ]) {
      if (!bridges.has(i)) bridges.set(i, [])
      bridges.get(i).push(k)
    }
  }
  const rings = []
  while (bridges.size) {
    const first = bridges.keys().next().value,
      loop = [first]
    let prev = null,
      i = first
    do {
      const q = bridges.get(i)
      assert.equal(q?.length, 2, 'branched cap')
      const k = q.find((n) => n !== prev)
      prev = i
      i = k
      bridges.delete(prev)
      if (i !== first) loop.push(i)
    } while (i !== first)
    rings.push(loop)
  }
  const points = (r) => r.map((i) => xy.get(i))
  rings.sort((r, l) => Math.abs(ShapeUtils.area(points(l))) - Math.abs(ShapeUtils.area(points(r))))
  const [outer, ...holes] = rings.map(points),
    order = rings.flat()
  const newFaces = ShapeUtils.triangulateShape(outer, holes)
  const next = []
  let area = 0
  for (let t of newFaces) {
    const tri = t.map((i) => order[i]),
      a = ShapeUtils.area(points(tri))
    if (a * normal.getComponent(axis) < 0) tri.reverse()
    area += Math.abs(a)
    next.push(...tri)
  }
  const target =
    Math.abs(ShapeUtils.area(outer)) - holes.reduce((s, r) => s + Math.abs(ShapeUtils.area(r)), 0)
  assert.ok(Math.abs(area - target) < 1e-6, 'planar coverage mismatch')
  const arr = []
  for (let j = 0; j < p.idx.count; j += 3) if (!region.has(j)) arr.push(...face(p, j))
  arr.push(...next)
  b.replace(p.idx.i, arr)
  return [region.size, newFaces.length]
}
export function removeFlat(b, p, eps = 1e-8) {
  const bad = new Set(
    faults(p)
      .filter((t) => t.size < eps)
      .map((t) => t.j),
  )
  if (bad.size) {
    const src = p.idx.arr,
      next = []
    for (let j = 0; j < src.length; j += 3) if (!bad.has(j)) next.push(src[j], src[j + 1], src[j + 2])
    b.replace(p.idx.i, next)
  }
  return bad.size
}
// Parallel-transport the section along circular bends. At narrow returns the
// previous point-to-point tangent turned through the wire itself.
function centerline(points, radius) {
  const path = points.map(V)
  const diff = (a, b) => b.clone().sub(a),
    axis = (a, b) => diff(a, b).normalize()
  const dirs = path.slice(1).map((b, i) => axis(path[i], b))
  const angles = dirs.slice(1).map((v, i) => dirs[i].angleTo(v))
  const ends = [0, ...angles.map((a) => Math.tan(a * 0.5) * radius), 0]
  for (let i = 1; i < path.length; i++) {
    const total = ends[i] + ends[i - 1],
      limit = 0.93 * path[i].distanceTo(path[i - 1])
    if (total > limit) {
      ends[i] *= limit / total
      ends[i - 1] *= limit / total
    }
  }
  let sample = [{ center: path[0], direction: dirs[0] }],
    bend = Infinity
  for (let i = 1; i + 1 < path.length; i++) {
    const u = dirs[i - 1],
      v = dirs[i],
      ang = angles[i - 1]
    if (ang < 1e-5) continue
    const normal = u.clone().cross(v).normalize()
    const r = ends[i] / Math.tan(ang / 2)
    bend = Math.min(bend, r)
    const arm = normal.clone().cross(u).multiplyScalar(-r)
    const origin = path[i].clone().addScaledVector(u, -ends[i]).sub(arm)
    const count = Math.ceil(ang / (Math.PI / 24))
    for (let j = 0; j <= count; j++) {
      const angle = (ang * j) / count
      const center = arm.clone().applyAxisAngle(normal, angle).add(origin)
      sample.push({ center, direction: u.clone().applyAxisAngle(normal, angle) })
    }
  }
  sample.push({ center: path.at(-1), direction: dirs.at(-1) })
  return { sample, bend }
}
export function sweep(b, p, lines, { radius, bend, steps = 16 }) {
  assert.deepEqual(Object.keys(p.p.attributes).sort(), ['NORMAL', 'POSITION'])
  const points = [],
    normals = [],
    faces = [],
    metrics = []
  const push = (point, normal) => {
    points.push(point.x * 0.001, point.y * 0.001, point.z * 0.001)
    normals.push(...normal.toArray())
    return points.length / 3 - 1
  }
  for (let route of lines) {
    const q = route.map((x) => pt(x, p.inv).map((a) => a * 1000)),
      path = centerline(q, bend)
    assert.ok(path.bend > radius * 1.02, 'inside jacket folded ' + path.bend + '/' + radius)
    let prev,
      u = start(path.sample[0].direction)
    function start(d) {
      return Math.abs(d.z) < 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0)
    }
    for (let [j, s] of path.sample.entries()) {
      const { center, direction } = s
      const v = direction.clone().cross(u).normalize()
      u = v.clone().cross(direction).normalize()
      const outer = []
      for (let k = 0; k < steps; k++) {
        const theta = (2 * Math.PI * k) / steps
        const n = u.clone().multiplyScalar(Math.cos(theta)).addScaledVector(v, Math.sin(theta))
        outer.push({ point: center.clone().addScaledVector(n, radius), n })
      }
      const ring = outer.map(({ point, n }) => push(point, n))
      if (prev)
        for (let k = 0; k < steps; k++) {
          const next = (k + 1) % steps
          faces.push(prev[k], prev[next], ring[next], prev[k], ring[next], ring[k])
        }
      if (j === 0 || j === path.sample.length - 1) {
        const d = direction.clone().multiplyScalar(j ? 1 : -1),
          o = push(center, d)
        const edge = outer.map((t) => push(t.point, d))
        for (let k = 0; k < steps; k++) {
          const next = (k + 1) % steps
          faces.push(o, edge[j ? k : next], edge[j ? next : k])
        }
      }
      prev = ring
    }
    metrics.push({ start: route[0], end: route.at(-1), minRadius: path.bend, sections: path.sample.length })
  }
  b.replace(p.pos.i, points)
  b.replace(p.normal.i, normals)
  b.replace(p.idx.i, faces)
  assert.equal(faults(p).length, 0)
  return metrics
}
export function reroute(b, name) {
  const items = b.roots[name]
  if (name === 'COAX')
    return items.map((p, i) => {
      // Two retained RF receptacles, distinct trunks and tangential exits.
      const a = p.point(11),
        z = p.point(89)
      const line = i
        ? [
            a,
            [a[0], 133.92, 28.604],
            [19, 134.02, 29.39],
            [5.6, 134.05, 29.68],
            [3.4, 134, 28.9],
            [3.4, 133.65, 12.26],
            [1.75, 131.43, z[2]],
            z,
          ]
        : [a, [a[0], 133.9, 28.604], [5.64, 133.92, 27.98], [3.58, 133.62, 26.83], [1.75, 131.43, z[2]], z]
      return sweep(b, p, [line], { radius: 0.43, bend: 1.05 })
    })
  const jack = name.startsWith('JACK_'),
    segments = jack ? 8 : 10,
    count = jack ? 4 : 6
  const p = items.find((t) => t.mat === (jack ? 'resinGold' : 'vinyl'))
  const lines = []
  for (let j = 0; j < (jack ? 2 : 1); j++) {
    const line = []
    for (let h = 0; h < count; h++) {
      const base = j * (segments * count + 2) + h * segments + (h === 0 ? 0 : 1)
      const mid = new Vector3()
      for (let v = 0; v < segments; v++) mid.add(V(p.point(base + v)))
      line.push(mid.multiplyScalar(1 / segments).toArray())
    }
    lines.push(line)
  }
  return sweep(b, p, lines, jack ? { radius: 0.144, bend: 0.195, steps: 12 } : { radius: 0.438, bend: 0.64 })
}
// Keep a folded spring's rounded edges, but terminate it with a planar cut.
// Blade rims get their own smoothing islands across the thin trailing edge.
// Adjacent fans and mirrored socket banks may share an index accessor.
export function separateCaps(b, primitives, minimum = 0.12) {
  const index = primitives[0].idx.i
  const snapshots = new Map(),
    clones = new Map(),
    old = primitives[0].idx.arr
  const clone = (i) => {
    if (!snapshots.has(i)) {
      const q = b.acc(i),
        a = []
      for (let j = 0; j < q.count; j++) a.push(...q.get(j))
      snapshots.set(i, { a, d: q.dims })
    }
    return snapshots.get(i)
  }
  for (let p of primitives) for (let x of Object.values(p.p.attributes)) clone(x)
  let patched = 0
  for (let p of primitives) {
    if (clones.has(p.normal.i)) continue
    const src = p.p.attributes,
      points = clone(src.POSITION).a,
      normals = clone(src.NORMAL).a
    const dirs = new Map(),
      selected = []
    const a = new Vector3(),
      x = new Vector3(),
      y = new Vector3(),
      n = new Vector3(),
      v = new Vector3()
    for (let j = 0; j < old.length; j += 3) {
      const i = old[j],
        k = old[j + 1],
        l = old[j + 2]
      a.fromArray(points, i * 3)
      x.fromArray(points, k * 3).sub(a)
      y.fromArray(points, l * 3).sub(a)
      const face = x.cross(y).normalize()
      n.fromArray(normals, i * 3)
        .add(v.fromArray(normals, k * 3))
        .add(v.fromArray(normals, l * 3))
        .normalize()
      if (face.dot(n) >= minimum) continue
      selected.push(j)
      for (let q of [i, k, l]) {
        const u = dirs.get(q) || new Vector3()
        dirs.set(q, u.add(face))
      }
    }
    const offset = new Map(),
      moved = new Map()
    for (let [k, i] of Object.entries(src)) {
      const { a, d } = clone(i),
        out = a.slice()
      for (let [j, q] of dirs) {
        if (k === 'POSITION') offset.set(j, out.length / d)
        if (k === 'NORMAL') out.push(...q.normalize().toArray())
        else if (k === 'TANGENT') {
          const t = V(a.slice(j * d, j * d + 3))
          t.addScaledVector(q, -t.dot(q))
          if (t.lengthSq() < 0.00001)
            t.crossVectors(q, Math.abs(q.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0))
          out.push(...t.normalize().toArray(), a[j * d + 3])
        } else out.push(...a.slice(j * d, j * d + d))
      }
      moved.set(i, out)
    }
    const indices = new Uint32Array(old)
    for (let j of selected) for (let k = j; k < j + 3; k++) indices[k] = offset.get(old[k])
    clones.set(p.normal.i, { moved, indices })
    patched += selected.length
  }
  const ref = clones.values().next().value.indices
  for (let { indices, moved } of clones.values()) {
    assert.deepEqual(indices, ref, 'one shared topology must have the same cap boundaries')
    for (let [i, array] of moved) b.replace(i, array, { shared: true })
  }
  b.replace(index, ref, { shared: true })
  return patched
}
const cutContacts = new Set(['LGA1851', 'e2-contacts', 'sp3'])
const surfaceNames = new Set([
  'IO_ARMOR',
  'COVER34',
  'AUDIO_GUARD',
  'CPU_PWR1',
  'CPU_PWR2',
  'PCIE_PWR1',
  'ATX_PWR1',
  'M2A_COOLER',
  'REAR_A123',
  'REAR_A8910',
  'U20G_C6',
  'U20G_C18',
  'REAR_NET_A',
  'REAR_NET_B',
  'EPS1',
  'EPS2',
  'REAR_KEYS',
  'BAT_SOCKET',
  'ILM',
  'VRM_W',
  'PYRAMID',
  'PCH_SINK',
  'IO_SHIELD',
  'COVER1',
  'TRAY1',
  'TRAY2',
  'TRAY4',
  'TRAY5',
  'COVER5',
  'VRM_N',
  'IO_GLASS',
  'DRAGON',
  'M2_SHIELD',
])
export function clean(b) {
  const groups = new Map(),
    edits = [],
    left = []
  for (const [name, primitives] of Object.entries(b.roots)) {
    const info = () => primitives.map((q) => faults(q))
    const before = info(),
      count = before.flat().length
    if (!count) continue
    let e = { name, before: count }
    if (cutContacts.has(name) || /^slim\d|^dimm-/.test(name) || /^DDR_FAN_|^FAN25$/.test(name)) {
      for (let [i, p] of primitives.entries()) {
        if (!before[i].length) continue
        if (!groups.has(p.idx.i)) groups.set(p.idx.i, { name, primitives: [] })
        groups.get(p.idx.i).primitives.push(p)
      }
      continue
    }
    if (name === 'EZ_TRIM') {
      const p = primitives[0]
      for (let i = 0; i < p.pos.count; i++) {
        const u = p.point(i)
        if (Math.abs(u[2] - 11.898) < 1e-4) {
          u[2] += 1.42
          p.setPoint(i, u)
        }
      }
      p.pos.bounds()
      e.height = [11.898, 13.318]
    } else if (name === 'COAX' || name === 'WIFI_RF' || name.startsWith('JACK_')) e.sweep = reroute(b, name)
    else if (surfaceNames.has(name) || /^PCIE[12]$/.test(name)) {
      if (b.id === 'edition-20' && /^PCIE[12]$/.test(name)) e.sleeve = reverseSleeve(primitives[4])
      e.bevels = repairBevels(b, name)
      e.exchange = 0
      e.caps = []
      e.removed = 0
      for (let p of primitives) {
        e.exchange += rediagonalize(p)
        for (let l = 0; l < 5; l++) {
          const issue = faults(p).find((t) => t.d < -0.999 && t.size > 1e-8)
          if (!issue) break
          e.caps.push(triangulateCap(b, p, issue))
        }
        e.removed += removeFlat(b, p)
      }
    }
    edits.push(e)
  }
  for (const [, { name, primitives }] of groups) {
    const wings = /^DDR_FAN_|^FAN25$/.test(name)
    const patched = separateCaps(b, primitives, wings ? 0.66 : 0.12)
    edits.push({ name, patched, owners: primitives.length })
  }
  for (let [name, primitives] of Object.entries(b.roots))
    for (let p of primitives) {
      const bad = faults(p)
      if (bad.length) left.push({ name, id: p.i, n: bad.length, min: Math.min(...bad.map((t) => t.d)) })
    }
  return { edits, left }
}
