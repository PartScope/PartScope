import type { Plug } from './routes.ts'
import type { RouteScene, Bounds, Wire } from './types.ts'
import { PowerPlug } from './specs-power.ts'
import { Box3, Matrix3, Vector3 } from 'three'
import { OBB } from 'three/addons/math/OBB.js'
import { gpuShell, gpuWireRadius, localBasis } from './conductors.ts'
import { gpuPlugPins, gpuPlugSize } from './gpu-plug.ts'

const triple = (p: number[]) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)

// Both groups are symmetric along X. Keep their separate vertical spans
// so the four smaller sense wires do not block the entire flange width.
function wireSpan(first: number, last: number): [number, number, number] {
  const pins = gpuPlugPins.slice(first, last)
  const diameter = 2 * gpuWireRadius(first)
  const x = Math.max(...pins.map(([u]) => Math.abs(u)))
  const ys = pins.map(([, v]) => v)
  const low = Math.min(...ys),
    high = Math.max(...ys)
  return [2 * x + diameter, high - low + diameter, (high + low) / 2]
}
const powerRows = wireSpan(0, 12),
  senseRow = wireSpan(12, 16)

// The flexible curve starts after the rigid plug. A thin flange may be
// entirely between the mating face and that first point. Check its actual
// orientation, not the larger axis-aligned hull of an angled connector.
function contact(p: Plug | undefined, role: string, cores: number, scene: RouteScene) {
  if (!p?.keyed || ![p.at, p.axis, p.up].every(triple) || !Number.isFinite(p.depth) || p.depth <= 0) return
  const { x, y, z } = localBasis(p)
  if (!x.lengthSq() || !y.lengthSq() || !z.lengthSq()) return
  const rotation = new Matrix3().fromArray([...x.toArray(), ...y.toArray(), ...z.toArray()])
  const body = (
    width: number | undefined,
    height: number | undefined,
    offset: number,
    start: number,
    end: number,
  ) => {
    if (![width, height, end - start].every((s) => s != null && Number.isFinite(s) && s > 0.02)) return
    const center = new Vector3(...p.at).addScaledVector(y, offset).addScaledVector(z, (start + end) / 2)
    // Allow touching a wall or the mating plane within export precision.
    const half = new Vector3(width, height, end - start).multiplyScalar(0.5).addScalar(-0.01)
    const hull = new OBB(center, half, rotation)
    if (scene.bounds)
      for (let i = 0; i < 3; i++) {
        const span =
          Math.abs(x.getComponent(i)) * half.x +
          Math.abs(y.getComponent(i)) * half.y +
          Math.abs(z.getComponent(i)) * half.z
        if (
          center.getComponent(i) - span < scene.bounds.min[i]! ||
          center.getComponent(i) + span > scene.bounds.max[i]!
        )
          return '机箱内壁'
      }
    const box = new Box3()
    for (const b of scene.obstacles) {
      // A recessed socket lies inside its host's coarse envelope. It never
      // grants clearance through the other host or an unrelated bracket.
      if (b.host === role) continue
      box.min.fromArray(b.min)
      box.max.fromArray(b.max)
      if (hull.intersectsBox3(box)) return b.label || '邻件'
    }
  }
  if (cores === 8) return body(p.size?.[0], p.size?.[1], 0, 0, p.depth)
  // The latch and the sense row are asymmetric about the power rows.
  // From the moulding to the curve start, only the straight insulated
  // conductors remain (12 power wires and four smaller sense wires).
  const [w, h] = gpuPlugSize
  const length = gpuShell(p.depth)
  return (
    body(w, h, (h ?? 0) / 2 - 5, 0, length) ||
    body(...powerRows, length, p.depth) ||
    body(...senseRow, length, p.depth)
  )
}

// A centreline distance to the internal boundary is an upper bound, not
// a fit test. The asymmetric shell and the harness still have to clear.
export function axialSpace(plug: Plug, bounds: Bounds) {
  if (
    ![plug?.at, plug?.axis, bounds?.min, bounds?.max].every(triple) ||
    !plug.at.every((p, i) => p >= bounds.min[i]! && p <= bounds.max[i]!)
  )
    return
  const axis = new Vector3(...plug.axis).normalize().toArray()
  const limit = Math.min(
    ...axis.map((d, i) =>
      Math.abs(d) < 1e-9 ? Infinity : ((d > 0 ? bounds.max : bounds.min)[i]! - plug.at[i]!) / d,
    ),
  )
  if (Number.isFinite(limit)) return limit
}

// A device-side elbow never clears an obstruction at the PSU. Both
// PCIe 6+2 and EPS use the same two-row supply-end envelope check.
export function supplyBlocked(line: Wire, scene: RouteScene) {
  const p = line.plugs?.[0]
  return p && contact({ ...p, keyed: true }, 'psu', 8, scene)
}

export function gpuPlugIssue(line: Wire, scene: RouteScene, skipSupply = false) {
  if (PowerPlug.is(line?.termination, PowerPlug.GPU_TWIN)) {
    const gpu = contact(line.commonPlug, 'gpu', 16, scene)
    if (gpu) return '显卡供电插头包络遇到' + gpu
    const psu = !skipSupply && supplyBlocked(line, scene)
    if (psu) return '电源插头包络遇到' + psu
    return
  }
  if (
    line?.family !== 'gpu' ||
    line.cores == null ||
    ![8, 16].includes(line.cores) ||
    line.plugs?.length !== 2
  )
    return
  const gpu = contact(line.plugs[1], 'gpu', line.cores, scene)
  if (gpu) return '显卡供电插头包络遇到' + gpu
  const psu = !skipSupply && contact(line.plugs[0], 'psu', line.cores, scene)
  if (psu) return '电源插头包络遇到' + psu
}
