import type { BufferGeometry, TypedArrayConstructor } from 'three'
import { at } from '../../engine/coordinates.ts'
import { BufferAttribute, Float32BufferAttribute } from 'three'

// Last resort for *untextured* CAD solids with no authored UVs. A projected
// chart is a property of a face, not a vertex. Mixing projections within a
// triangle creates a singular texture derivative and mirrored tangents.
// Split only the sampling seam. Identical positions and smooth shading
// normals remain identical, including on curved surfaces. Author blades,
// swept tubes and turned metal with parametric UVs at source.
export function surfaceUV<G extends BufferGeometry>(g: G, pitch = 4) {
  if (g.getAttribute('uv')) return g
  if (!Number.isFinite(pitch) || pitch <= 0) throw Error('纹理物理节距必须为正数')
  const p = g.getAttribute('position'),
    index = g.index?.array
  if (!p || p.itemSize !== 3) throw Error('需要三维实体坐标')
  const count = index?.length ?? p.count
  if (count % 3) throw Error('UV 展开需要三角网格')
  const lookup = index && new Uint32Array(p.count * 6),
    next = index && new Uint32Array(count)
  const orig = index && new Uint32Array(count),
    uv = new Float32Array(2 * count)
  let size = 0
  for (let k = 0; k < count; k += 3) {
    const a = index ? at(index, k) : k,
      b = index ? at(index, k + 1) : k + 1,
      c = index ? at(index, k + 2) : k + 2
    const x = p.getX(a),
      y = p.getY(a),
      z = p.getZ(a)
    const u = p.getX(b) - x,
      v = p.getY(b) - y,
      w = p.getZ(b) - z
    const r = p.getX(c) - x,
      s = p.getY(c) - y,
      t = p.getZ(c) - z
    const nx = v * t - w * s,
      ny = w * r - u * t,
      nz = u * s - v * r
    const ax = Math.abs(nx),
      ay = Math.abs(ny),
      az = Math.abs(nz)
    const axis = ax > az && ax > ay ? 0 : ay > az ? 1 : 2,
      sign = (axis === 0 ? nx : axis === 1 ? ny : nz) < 0 ? -1 : 1
    const key = (2 * axis + (sign < 0 ? 1 : 0)) * p.count
    for (let j = k; j < k + 3; j++) {
      const i = index ? at(index, j) : j
      if (next && lookup && lookup[key + i]) {
        next[j] = at(lookup, key + i) - 1
        continue
      }
      const n = size++
      if (orig && next && lookup) {
        orig[n] = i
        next[j] = n
        lookup[key + i] = n + 1
      }
      // Each chart is right handed. Opposite sides never share a tangent.
      uv[2 * n] = (sign * (axis === 0 ? p.getY(i) : axis === 1 ? p.getZ(i) : p.getX(i))) / pitch
      uv[2 * n + 1] = (axis === 0 ? p.getZ(i) : axis === 1 ? p.getX(i) : p.getY(i)) / pitch
    }
  }
  g.deleteAttribute('tangent')
  if (index && orig && next) {
    for (const [key, a] of Object.entries(g.attributes)) {
      const width = a.itemSize,
        src = a.array,
        values = new (src.constructor as TypedArrayConstructor)(size * width)
      for (let i = 0; i < size; i++) {
        const row = at(orig, i)
        const off = 'data' in a ? row * a.data.stride + a.offset : row * width
        for (let j = 0; j < width; j++) values[i * width + j] = at(src, off + j)
      }
      g.setAttribute(key, new BufferAttribute(values, width, a.normalized))
    }
    g.setIndex(new BufferAttribute(size >= 65535 ? next : new Uint16Array(next), 1))
  }
  g.setAttribute('uv', new Float32BufferAttribute(uv.subarray(0, 2 * size), 2))
  return g
}

// Apply to a fresh, non-indexed Three ExtrudeGeometry AFTER rounding its
// perimeter. Preserve the authored bevel normals. Caps get a distinct
// vertex per normal island so light cannot cross an opening or fillet.
export function flatCaps<G extends BufferGeometry>(g: G, axis = 2) {
  const p = g.getAttribute('position'),
    n = g.getAttribute('normal')
  if (!p || !n || g.index || ![0, 1, 2].includes(axis)) throw Error('平端面需要未索引的挤出几何与合法轴向')
  const u = (axis + 1) % 3,
    v = (axis + 2) % 3
  for (let k = 0; k < p.count; k += 3) {
    if (
      p.getComponent(k, axis) !== p.getComponent(k + 1, axis) ||
      p.getComponent(k, axis) !== p.getComponent(k + 2, axis)
    )
      continue
    const x = p.getComponent(k, u),
      y = p.getComponent(k, v)
    const det =
      (p.getComponent(k + 1, u) - x) * (p.getComponent(k + 2, v) - y) -
      (p.getComponent(k + 2, u) - x) * (p.getComponent(k + 1, v) - y)
    if (!det) continue
    for (let j = k; j < k + 3; j++) {
      n.setXYZ(j, 0, 0, 0)
      n.setComponent(j, axis, Math.sign(det))
    }
  }
  n.needsUpdate = true
  g.deleteAttribute('tangent')
  return g
}
