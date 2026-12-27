// Registration of motherboard supports in the same frame as seat.at and
// engagement.floor. Re-measure the support on each invocation. No published
// measurement, case selection or on-disk fixture is required by this pass.
import assert from 'node:assert/strict'
import { ShapeUtils, Vector2, Vector3 } from 'three'
import { boardFit } from '../../apps/workshop/engine/stock/board-fit.mjs'

const round = (x) => +x.toFixed(5)
const same = (x, y) => Math.abs(x - y) < 0.00006
const survey = ['https://post.smzdm.com/p/a95x7ln0/', 'https://post.smzdm.com/p/axk5q409/']
// The two photographs show the same straight relief crossing the middle
// stud. The PCB homography alone puts the first wall at Y=8.67. Allowing
// the 2.2–3.4 mm height of the relief gives 9.34–9.70 and 9.96–10.07.
// Keep both flank lines and the 0.237 mm bevel. Moving the intersections
// parallel to each flank preserves all facet normals and UV seams.
function registerRelief(b, refreshBounds) {
  const name = 'REAR_PLATE',
    from = 8.73,
    to = 9.8,
    c = 0.237
  const slope = [(153.75 - 136.67) / (8.73 + 1.04), (173.93 - 180.57) / (8.73 + 1.19)]
  const changes = []
  for (const part of b.roots[name]) {
    const moved = []
    for (let i = 0; i < part.pos.count; i++) {
      const [x, y, z] = part.point(i)
      if (x < 151 || x > 176 || y < 8.6 || y > 10.08 || z > -3.921 || z < -5.113) continue
      const right = x > 165 ? 1 : 0
      const dx = slope[right] * (to - from)
      const wall = same(z, -4.159) || same(z, -4.875)
      const x0 = wall ? [153.75, 173.93][right] : [153.687, 174.0566][right]
      const y0 = wall ? from : from + c
      if (!wall) assert.ok(same(z, -3.922) || same(z, -5.112), 'unexpected alloy surface')
      if (same(y, y0)) assert.ok(Math.abs(x - x0) < 0.00012, 'unexpected relief corner')
      else {
        assert.ok(same(y, y0 + to - from) && Math.abs(x - (x0 + dx)) < 0.00012, 'unexpected revised relief')
        changes.push({ part: part.i, i, edited: false })
        continue
      }
      moved.push([i, [x + dx, y + to - from, z]])
      changes.push({ part: part.i, i, edited: true })
    }
    if (!moved.length) continue
    b.own(part, ['POSITION'])
    const vertices = new Map(moved),
      at = (k) => (part.idx ? part.idx.arr[k] : k)
    const count = part.idx?.count || part.pos.count
    for (let j = 0; j < count; j += 3) {
      const ix = [at(j), at(j + 1), at(j + 2)]
      if (!ix.some((i) => vertices.has(i))) continue
      function normal(after) {
        const [p, q, t] = ix.map((i) => new Vector3(...((after && vertices.get(i)) || part.point(i))))
        return q.sub(p).cross(t.sub(p))
      }
      const a = normal(false),
        n = normal(true)
      assert.ok(
        n.lengthSq() > 1e-12 && a.normalize().dot(n.normalize()) > 0.99999,
        'rear-plate winding or normal changed',
      )
    }
    for (const [i, p] of moved) part.setPoint(i, p)
    part.pos.bounds()
  }
  assert.ok(changes.length > 0, 'rear-plate witness missing')
  const edited = changes.filter((c) => c.edited).length
  assert.ok(edited === 0 || edited === changes.length, 'incomplete relief')
  if (edited) refreshBounds(b, name)
  return {
    owner: name,
    at: [165.1, 6.35],
    from,
    to,
    bevel: c,
    raised: 10.33,
    edited,
    vertices: changes.length,
    exposed: [round(153.75 + (to - from) * slope[0]), round(173.93 + (to - from) * slope[1])],
    method: 'two-photo height correction',
    estimated: true,
  }
}

// A triangle height is affine over its footprint. The maximum opposing
// height over any clipped overlap lies at one of the intersection corners.
function triangle(a, b, c) {
  const [x, y, z] = a,
    u = b[0] - x,
    v = b[1] - y,
    w = c[0] - x,
    k = c[1] - y,
    d = u * k - v * w
  if (Math.abs(d) < 1e-8) return
  const dx = ((b[2] - z) * k - (c[2] - z) * v) / d
  const dy = ((c[2] - z) * u - (b[2] - z) * w) / d
  return {
    poly: d > 0 ? [a, b, c] : [a, c, b],
    x0: Math.min(x, b[0], c[0]),
    x1: Math.max(x, b[0], c[0]),
    y0: Math.min(y, b[1], c[1]),
    y1: Math.max(y, b[1], c[1]),
    z0: Math.min(z, b[2], c[2]),
    z1: Math.max(z, b[2], c[2]),
    at: (X, Y) => z + (X - x) * dx + (Y - y) * dy,
  }
}
function clip(a, b) {
  let poly = a.poly
  for (let j = 0; j < 3; j++) {
    const [x, y] = b.poly[j],
      q = b.poly[(j + 1) % 3]
    const u = q[0] - x,
      v = q[1] - y,
      out = []
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i],
        n = poly[(i + 1) % poly.length]
      const s = u * (p[1] - y) - v * (p[0] - x),
        t = u * (n[1] - y) - v * (n[0] - x)
      if (s >= 0) out.push(p)
      if (s * t < 0) out.push([p[0] + ((n[0] - p[0]) * s) / (s - t), p[1] + ((n[1] - p[1]) * s) / (s - t)])
    }
    if (out.length < 3) return null
    poly = out
  }
  let area = 0
  for (let i = 0; i < poly.length; i++) {
    const [x, y] = poly[i],
      [u, v] = poly[(i + 1) % poly.length]
    area += x * v - u * y
  }
  return area > 1e-9 ? poly : null
}
// Reconstruct the measured bearing faces, including both chamfers. The
// regular corner pattern is repeated six times in the board's XY frame.
// AF 5.50 with a rounded shank and a 0.15 chamfer. The compact annular
// fixture has OD 4.75 and a 0.114 chamfer. The inner rim matters even
// on a broad pad if the copper has a slight offset from the post.
function circle(n, r, z) {
  return Array.from({ length: n }, (_, j) => [
    Math.cos((2 * Math.PI * j) / n) * r,
    Math.sin((2 * Math.PI * j) / n) * r,
    z,
  ])
}
function hex(x, y, u, v, z) {
  return Array.from({ length: 6 }, (_, j) => {
    const c = Math.cos((j * Math.PI) / 3),
      s = Math.sin((j * Math.PI) / 3)
    return [
      [x, -y],
      [u, -v],
      [u, v],
      [x, y],
    ].map(([a, b]) => [a * c - b * s, a * s + b * c, z])
  }).flat()
}
function fixture(compact) {
  const outer = compact ? circle(32, 2.26045, 0) : hex(2.97966, 0.03909, 2.9921, 0.00677, 0)
  const shank = compact ? circle(32, 2.375, -0.114) : hex(3.11543, 0.10391, 3.14209, 0.03464, -0.15)
  const inner = compact ? circle(32, 1.61455, 0) : circle(24, 1.9313, 0)
  const bore = compact ? circle(32, 1.5, -0.114) : circle(24, 1.78, -0.15)
  const xy = (a) => a.map(([x, y]) => new Vector2(x, y)),
    P = [...outer, ...inner]
  const tris = ShapeUtils.triangulateShape(xy(outer), [xy(inner)]).map((ix) =>
    triangle(...ix.map((i) => P[i])),
  )
  for (const [low, top] of [
    [shank, outer],
    [bore, inner],
  ]) {
    for (let i = 0; i < top.length; i++) {
      const k = (i + 1) % top.length
      tris.push(triangle(low[i], low[k], top[k]), triangle(low[i], top[k], top[i]))
    }
  }
  return tris.filter(Boolean).sort((a, b) => b.z1 - a.z1)
}
const hexagon = fixture(false),
  compact = fixture(true)
function measure(parts, post) {
  let depth = 0.3,
    point = null
  for (const t of parts) {
    for (const a of post) {
      if (a.z1 - t.z0 < depth - 1e-8) break
      if (a.x1 < t.x0 || a.x0 > t.x1 || a.y1 < t.y0 || a.y0 > t.y1) continue
      const poly = clip(a, t)
      if (!poly) continue
      for (const [x, y] of poly) {
        const z = t.at(x, y),
          d = a.at(x, y) - z
        if (d > depth) {
          depth = d
          point = { owner: t.owner, material: t.material ?? null, offset: [round(x), round(y), round(z)] }
        }
      }
    }
  }
  assert.ok(point, 'no support for the registered bore')
  return { depth: round(depth), point }
}

const pattern = [
  [33.02, 6.35],
  [165.1, 6.35],
  [237.49, 6.35],
  [10.16, 163.83],
  [165.1, 163.83],
  [237.49, 163.83],
  [10.16, 209.55],
  [165.1, 229.87],
  [10.16, 288.29],
  [165.1, 288.29],
  [237.49, 288.29],
]
function centres(b) {
  const def = boardFit(b.data, b.profile, b.info)
  assert.ok(def?.holes?.length, 'missing bore registration')
  // boardFit has Y up. The editing frame has Y down after the board turn.
  return def.holes.map(([x, v]) => {
    const y = -v,
      d = ([a, q]) => Math.hypot(a - x, q - y)
    const [X, Y] = pattern.find((p) => d(p) < 0.55) || [x, y]
    return { center: [x, y], post: [X, Y], off: round(d([X, Y])), parts: [] }
  })
}
function samples(b, holes) {
  const owners = Object.keys(b.roots).filter((n) => /^(pcb|chassis-rings|mounts|eyelets)$/i.test(n))
  for (const owner of owners)
    for (const part of b.roots[owner]) {
      const raw = new Float64Array(part.pos.count * 3),
        s = part.pos.stride,
        src = part.pos.arr,
        e = part.world.elements
      for (let j = 0; j < part.pos.count; j++) {
        const a = src[s * j],
          u = src[s * j + 1],
          z = src[s * j + 2]
        for (let k = 0; k < 3; k++) raw[3 * j + k] = e[k] * a + e[k + 4] * u + e[k + 8] * z + e[k + 12]
      }
      const idx = part.idx,
        at = (k) => (idx ? idx.arr[k] * 3 : k * 3)
      const count = idx?.count || part.pos.count
      for (let j = 0; j < count; j += 3) {
        const a = at(j),
          u = at(j + 1),
          v = at(j + 2)
        if (Math.min(raw[a + 2], raw[u + 2], raw[v + 2]) > -0.4) continue
        const x0 = Math.min(raw[a], raw[u], raw[v]) - 3.16,
          x1 = Math.max(raw[a], raw[u], raw[v]) + 3.16
        const y0 = Math.min(raw[a + 1], raw[u + 1], raw[v + 1]) - 3.16,
          y1 = Math.max(raw[a + 1], raw[u + 1], raw[v + 1]) + 3.16
        for (let k = 0; k < holes.length; k++) {
          const h = holes[k],
            x = h.post[0],
            y = h.post[1]
          if (x < x0 || x > x1 || y < y0 || y > y1) continue
          const p = (i) => [raw[i] - x, raw[i + 1] - y, raw[i + 2]]
          const t = triangle(p(a), p(u), p(v))
          if (!t) continue
          t.owner = owner
          t.material = part.mat
          h.parts.push(t)
        }
      }
    }
}
/**
 * Call after hardware registration, immediately before the final boardFit.
 * Units mm. center and post are measured from installed top-left, Y down.
 * depth = post face to the GLB board datum (positive). A witness point is
 * [dx,dy,z], XY relative to post axis, Z relative to the board datum.
 * thickness is the uncompressed maximum over the available holes for a
 * 5.5 AF stud. compactThickness uses the 4.75 OD annular profile instead.
 * These dimensions do not change boardFit's local PCB-coordinate transform.
 * Additional posts without corresponding holes have to be removed.
 */
export function registerPosts(b, refreshBounds) {
  const repairs = [],
    remarks = [],
    links = []
  if (b.roots.REAR_PLATE && b.id === 'unify-x') {
    repairs.push(registerRelief(b, refreshBounds))
    remarks.push('参照同款背面实拍并考虑视差，重建第二安装孔旁背甲直边。缺口深度为照片推定。')
    links.push(...survey)
  }
  const probes = centres(b)
  samples(b, probes)
  const holes = probes.map(({ parts, ...rest }) => ({
    ...rest,
    hex: measure(parts, hexagon),
    compact: measure(parts, compact),
  }))
  function envelope(type) {
    const depths = holes.map((h) => h[type].depth)
    assert.ok(
      depths.every((d) => d > 1.2 && d < 3),
      'unexpected support depth',
    )
    return Math.max(...depths)
  }
  const thickness = envelope('hex'),
    compactThickness = envelope('compact')
  remarks.push('按安装孔背面焊环及接地焊点复测六角柱与小圆柱的刚性承面。未计焊料受压或板材挠曲。')
  return { thickness, compactThickness, holes, repairs, remarks, links }
}
