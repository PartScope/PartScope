import { readModel } from '@partscope/renderer/assembly/models'
import { Box3, Vector3 } from 'three'
import { inventory } from '@partscope/fit/inventory'
import { sockets } from '@partscope/fit/expansion'
import { boardFrame } from '@partscope/fit/placement'
const v = (p) => p.toArray().map((x) => +x.toFixed(4))
function survey(g) {
  const p = g.attributes.position,
    n = g.attributes.normal,
    i = g.index
  const stats = {
    triangles: 0,
    invalid: 0,
    degenerate: 0,
    back: 0,
    oblique: 0,
    nonUnit: 0,
    planar: 0,
    largest: 0,
    oppositeArea: 0,
    obliqueArea: 0,
  }
  const a = new Vector3(),
    b = a.clone(),
    c = a.clone(),
    f = a.clone()
  if (!p) {
    stats.invalid++
    return stats
  }
  for (let j = 0; j < p.count; j++) {
    const point = a.fromBufferAttribute(p, j)
    if (!Number.isFinite(point.x + point.y + point.z)) stats.invalid++
    if (n) {
      const length = a.fromBufferAttribute(n, j).lengthSq()
      if (!Number.isFinite(length)) stats.invalid++
      if (Math.abs(length - 1) > 0.002) stats.nonUnit++
    }
  }
  const last = (i || p).count
  for (let j = 0; j + 2 < last; j += 3) {
    const x = i ? i.getX(j) : j,
      y = i ? i.getX(j + 1) : j + 1,
      z = i ? i.getX(j + 2) : j + 2
    stats.triangles++
    if (x >= p.count || y >= p.count || z >= p.count) {
      stats.invalid++
      continue
    }
    a.fromBufferAttribute(p, x)
    b.fromBufferAttribute(p, y).sub(a)
    c.fromBufferAttribute(p, z).sub(a)
    f.crossVectors(b, c)
    const l = f.length()
    if (!l) {
      stats.degenerate++
      continue
    }
    if (!n) continue
    f.multiplyScalar(1 / l)
    const dx = f.dot(a.fromBufferAttribute(n, x)),
      dy = f.dot(b.fromBufferAttribute(n, y)),
      dz = f.dot(c.fromBufferAttribute(n, z))
    if (Math.max(dx, dy, dz) < -0.1) {
      stats.back++
      stats.oppositeArea += l / 2
    }
    if (Math.max(Math.abs(f.x), Math.abs(f.y), Math.abs(f.z)) > 0.999999) {
      stats.planar++
      if (Math.min(dx, dy, dz) < 0.9) {
        stats.oblique++
        stats.obliqueArea += l / 2
        stats.largest = Math.max(stats.largest, l / 2)
      }
    }
  }
  return stats
}
export async function audit(id, compact = false) {
  const cat = await fetch('./models/catalog.json').then((r) => r.json())
  const index = inventory(cat.products)
  const p = cat.products.find((q) => q.id === id)
  const result = {
    id,
    version: p._bundle.version,
    scope: p._bundle.scope,
    adapter: p._bundle.adapter,
    type: p.type,
    compact,
  }
  const row = index.lookup.get(id)
  const asset = await readModel(p, new AbortController().signal, () => {}, { base: location.href, compact })
  try {
    const { group, anchors, size, parts, reduced } = asset
    Object.assign(result, {
      reduced,
      size: v(size),
      parts: parts.size,
      anchors: Object.fromEntries(
        Object.entries(anchors)
          .filter(([, a]) => a?.isVector3)
          .map(([id, a]) => [id, v(a)]),
      ),
      motors: [],
      errors: [],
      shading: [],
      joints: [],
    })
    const seen = new Map()
    group.updateMatrixWorld(true)
    let triangles = 0,
      meshes = 0
    group.traverse((o) => {
      if (!o.matrixWorld.elements.every(Number.isFinite)) result.errors.push([o.name, 'transform'])
      if (o.userData?.mountedRotor) result.motors.push(o.name || o.userData.mountedRotor.key)
      if (!o.isMesh) return
      meshes++
      const g = o.geometry
      let stats = seen.get(g)
      if (!stats) {
        stats = survey(g)
        seen.set(g, stats)
        const scale = o.matrixWorld.getMaxScaleOnAxis() ** 2
        const name = o.name || o.userData?.partscopeId || o.parent?.name
        if (stats.invalid) result.errors.push([name, stats.invalid + ' invalid'])
        if (stats.oblique || stats.back || stats.nonUnit || stats.degenerate) {
          result.shading.push({
            name,
            parent: o.parent?.name,
            mat: o.material?.name,
            ...stats,
            largest: +(stats.largest * scale).toFixed(4),
            oppositeArea: +(stats.oppositeArea * scale).toFixed(4),
            obliqueArea: +(stats.obliqueArea * scale).toFixed(4),
          })
        }
      }
      triangles += stats.triangles * (o.count || 1)
    })
    result.meshes = meshes
    result.geometries = seen.size
    result.triangles = triangles
    if (!triangles || !meshes || !size.toArray().every((q) => q > 0 && Number.isFinite(q)))
      result.errors.push(['geometry', 'empty'])
    result.shading.sort((a, b) => b.oppositeArea - a.oppositeArea || b.largest - a.largest)
    result.signals = ['back', 'oblique', 'degenerate', 'nonUnit'].reduce(
      (o, k) => ({ ...o, [k]: result.shading.reduce((s, v) => s + v[k], 0) }),
      {},
    )
    if (!compact && row?.role === 'board') {
      const frame = boardFrame(asset, row.info)
      result.primary = frame.pegSeat && v(frame.pegSeat)
      for (const s of sockets(row.info)) {
        const actual = parts.get(s.id.toLowerCase())
        const at = s.seat?.at
        const slot = { id: s.id, position: s.position, mechanical: s.mechanical, at }
        if (at) {
          slot.delta = +(at[1] - 162.26 - (s.position - 1) * 20.32).toFixed(4)
          const pt = (frame.pciAt || frame.fixtureAt)(at)
          slot.target = v(pt)
          if (s.primary && frame.pegSeat) slot.primaryError = pt.distanceTo(frame.pegSeat)
        }
        if (actual) {
          const box = new Box3().setFromObject(actual, true)
          if (!box.isEmpty()) slot.box = [v(box.min), v(box.max)]
        }
        result.joints.push(slot)
      }
      if (!result.joints.length) result.errors.push(['board', 'slots unavailable'])
    }
    return result
  } finally {
    asset.dispose()
  }
}
