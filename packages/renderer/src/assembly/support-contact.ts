import type { Triple, SupportInfo } from '@partscope/fit/types'
import type { Group, Object3D } from 'three'
import { isMesh, isInstancedMesh } from '../objects.ts'
import { Box3, Matrix4, Vector3 } from 'three'

const fail = (reason: string) => ({ ok: false, delta: 0, reason })
const point = (a?: Vector3 | Triple) =>
  Array.isArray(a) ? new Vector3(...a) : a?.isVector3 ? a.clone() : null
const finite = (v: Vector3 | null): v is Vector3 => !!v && [v.x, v.y, v.z].every(Number.isFinite)

// Clip the triangle to the four sides of the pad. A low rib between probes
// must stop the lift even if it has no area in the XZ projection.
function clip(poly: Vector3[], axis: 'x' | 'z', sign: number, bound: number) {
  const out: Vector3[] = []
  let prev = poly.at(-1)
  if (!prev) return out
  for (const p of poly) {
    const p0 = sign * prev[axis] - bound,
      p1 = sign * p[axis] - bound
    if (p0 <= 0 !== p1 <= 0) out.push(prev.clone().lerp(p, p0 / (p0 - p1)))
    if (p1 <= 0) out.push(p)
    prev = p
  }
  return out
}

// gpu.matrixWorld is in the assembly's mm frame, before the 1/1000 world
// scale and before explosion. center is support.place.center, at its foot.
// delta is the ADDITION to the original seat.delta / place.lift in mm.
export function supportContact(
  gpu: Group,
  center: Vector3 | Triple | undefined,
  s: SupportInfo | undefined,
  seat?: { rise: number },
) {
  const foot = point(center),
    pad = point(s?.pad),
    base = point(s?.base)
  const [w, d] = s?.padSize || []
  if (
    !gpu?.traverseVisible ||
    !s ||
    !seat ||
    w == null ||
    d == null ||
    !finite(foot) ||
    !finite(pad) ||
    !finite(base) ||
    ![w, d, seat?.rise, s?.minHeight, s?.maxHeight].every(Number.isFinite) ||
    w <= 0 ||
    d <= 0
  )
    return fail('缺少显卡几何或托垫基准')
  const cx = foot.x + pad.x - base.x,
    cz = foot.z + pad.z - base.z
  const rx = w / 2,
    rz = d / 2
  const cols = 9,
    rows = 17
  const probes: { x: number; z: number; h: number }[] = []
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++)
      probes.push({ x: ((i + 0.5) / cols - 0.5) * w, z: ((j + 0.5) / rows - 0.5) * d, h: Infinity })
  let lowest = Infinity,
    fan = false
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    normal = new Vector3(),
    tmp = new Vector3()
  const bounds = new Box3(),
    mat = new Matrix4()
  const local = new Matrix4().makeTranslation(-cx, -foot.y, -cz)
  const behind = (p: Vector3) => p.y > lowest + 0.08
  const outside = (x: number, y: number, z: number, r: number) =>
    Math.min(x, y, z) > r || Math.max(x, y, z) < -r

  function triangle() {
    if ((behind(a) && behind(b) && behind(c)) || outside(a.x, b.x, c.x, rx) || outside(a.z, b.z, c.z, rz))
      return
    let p = clip([a, b, c], 'x', 1, rx)
    p = clip(p, 'x', -1, rx)
    p = clip(p, 'z', 1, rz)
    p = clip(p, 'z', -1, rz)
    if (!p.length) return
    for (const v of p) lowest = Math.min(lowest, v.y)
    // Project onto XZ and test the flat bearing area at the lowest contact.
    normal.subVectors(b, a).cross(tmp.subVectors(c, a))
    if (Math.abs(normal.y) < 1e-9 || Math.abs(normal.y) < normal.length() * 0.995) return
    const det = -normal.y
    for (const tap of probes) {
      const x = tap.x - a.x,
        z = tap.z - a.z
      const u = (x * (c.z - a.z) - z * (c.x - a.x)) / det
      const v = ((b.x - a.x) * z - (b.z - a.z) * x) / det
      if (u >= -1e-7 && v >= -1e-7 && u + v <= 1.0000001)
        tap.h = Math.min(tap.h, a.y + u * (b.y - a.y) + v * (c.y - a.y))
    }
  }

  gpu.traverseVisible((node) => {
    if (
      fan ||
      !isMesh(node) ||
      (!Array.isArray(node.material) && (node.material?.visible === false || node.material?.opacity === 0))
    )
      return
    let pivot: Object3D | null = node
    while (pivot && !pivot.userData.mountedRotor) pivot = pivot.parent
    const g = node.geometry,
      pos = g?.attributes.position
    if (!pos) return
    const origin = pivot && new Vector3().setFromMatrixPosition(pivot.matrixWorld).applyMatrix4(local)
    const axis = pivot && point(pivot.userData.mountedRotor.axis)
    if (pivot) {
      if (!finite(axis) || axis.lengthSq() < 1e-9) {
        fan = true
        return
      }
      axis.transformDirection(pivot.matrixWorld)
    }
    for (let i = 0; i < (isInstancedMesh(node) ? node.count : 1); i++) {
      if (isInstancedMesh(node)) {
        node.getMatrixAt(i, mat)
        mat.premultiply(node.matrixWorld)
      } else mat.copy(node.matrixWorld)
      mat.premultiply(local)
      if (origin && axis) {
        // Rotating vertices sweep circles around the measured shaft. Bound
        // each complete projected sweep, including inclined and offset fans.
        let r2 = 0,
          low = Infinity,
          high = -Infinity
        for (let j = 0; j < pos.count; j++) {
          tmp.fromBufferAttribute(pos, j).applyMatrix4(mat).sub(origin)
          const t = tmp.dot(axis)
          r2 = Math.max(r2, tmp.lengthSq() - t * t)
          low = Math.min(low, t)
          high = Math.max(high, t)
        }
        if (!pos.count) continue
        const clearance = (q: 'x' | 'z', r: number) =>
          Math.max(
            0,
            Math.abs(origin[q] + (axis[q] * (low + high)) / 2) - (Math.abs(axis[q]) * (high - low)) / 2 - r,
          )
        if (Math.hypot(clearance('x', rx), clearance('z', rz)) <= Math.sqrt(r2) + 0.001) {
          fan = true
          return
        }
        continue
      }
      if (!g.boundingBox) g.computeBoundingBox()
      bounds.copy(g.boundingBox!).applyMatrix4(mat)
      if (
        bounds.min.x > rx ||
        bounds.max.x < -rx ||
        bounds.min.z > rz ||
        bounds.max.z < -rz ||
        bounds.min.y > lowest + 0.08
      )
        continue
      const index = g.index,
        n = index?.count ?? pos.count
      const vertex = (p: Vector3, j: number) =>
        p.fromBufferAttribute(pos, index ? index.getX(j) : j).applyMatrix4(mat)
      const start = g.drawRange.start,
        end = Math.min(n, start + g.drawRange.count)
      for (let j = start; j + 2 < end; j += 3) {
        vertex(a, j)
        vertex(b, j + 1)
        vertex(c, j + 2)
        triangle()
      }
    }
  })
  if (fan) return fail('托垫进入显卡风扇扫掠区')
  if (!Number.isFinite(lowest)) return fail('托垫上方没有显卡表面')
  if (lowest < s.minHeight - 0.001 || lowest > s.maxHeight + 0.001) return fail('显卡表面超出支架行程')
  // A broad central patch may overhang an outside edge. A vent, sloping
  // edge or thin lip under the pad centre cannot supply this footprint.
  let count = 0
  for (const { x, z, h } of probes) {
    if (h <= lowest + 0.08) count++
    else if (Math.abs(x) < w / 6 && Math.abs(z) < d / 7) return fail('托垫中心缺少平整承压面')
  }
  if (count < 0.6 * probes.length) return fail('托垫与显卡接触面积不足')
  return { ok: true, delta: lowest - seat.rise, reason: '' }
}
