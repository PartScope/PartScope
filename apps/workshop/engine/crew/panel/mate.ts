import type { Face } from './shield-fit.ts'
import type { Vector, Project, BomPart } from '../../project-types.ts'
type Probe = ReturnType<typeof meshProbe>
interface MatingView {
  hidden?: string[]
  offset?: Record<string, number[]>
  linkage?: { tracks?: Record<string, object> }
}
export interface MatingProfile {
  views?: Record<string, MatingView>
  shots?: Record<string, { main?: MatingView }>
}
// Independent checks on the emitted, indexed surfaces of a removable
// cartridge. All positions below are in the host's registered millimetres.
import { Box3, Ray, Vector3 } from 'three'
import { meshProbe, tree, visit } from './shield-fit.ts'
import { mounting, riser } from '../../mounted.ts'
import { need, requireValue, round } from '../../util.ts'
const unit = (n: number) => round(n, 4)
const xyz = (x?: number, y?: number, z?: number) => new Vector3(x, y, z)
const unique = (a: number[]) => [...new Set(a.map(unit))].sort((x, y) => x - y)
const set = (f: Probe, part?: BomPart) => {
  const a: Face[] = []
  f(requireValue(part, 'Missing mating part'), null, (t) => a.push(t))
  return a
}
function heights(faces: Face[], x: number, y: number) {
  const ray = new Ray(xyz(x, y, -60), xyz(0, 0, 1)),
    out: number[] = [],
    pt = xyz()
  for (const { box: b, triangle } of faces) {
    if (x < b.min.x || x > b.max.x || y < b.min.y || y > b.max.y) continue
    if (ray.intersectTriangle(...triangle, false, pt)) out.push(pt.z)
  }
  return unique(out)
}
function cutX(faces: Face[], y: number, z: number) {
  const ray = new Ray(xyz(0, y, z), xyz(1, 0, 0)),
    out: number[] = [],
    pt = xyz()
  for (const { box: b, triangle } of faces) {
    if (z < b.min.z || z > b.max.z || y < b.min.y || y > b.max.y) continue
    if (ray.intersectTriangle(...triangle, false, pt)) out.push(pt.x)
  }
  return unique(out)
}
// A seat in plan does not prove mating: read both slot stops from the
// host mesh and find the first material of the card above each stop.
function keys(host: Face[], card: Face[], r: typeof riser) {
  return [r.key, r.orientationStop].map((y) => {
    const h = heights(host, r.x, y),
      q = heights(card, r.x, y),
      gap = unit((q[0] ?? NaN) - (h.at(-1) ?? NaN))
    need(
      h.length >= 2 && q.length >= 2 && gap > 0.02 && gap < 1.85,
      'DIMM.2 防呆定位或插深异常，Y ' + y + ' mm；键到卡缺口 ' + gap + ' mm',
    )
    return { y, stop: h.at(-1), cutout: q[0], gap }
  })
}
// Use the plated contact face, not the asymmetrical heatsink envelope.
// Three groups separated by the two notches. Test both rows at the
// contact crest; unused spring sites are deliberately not counted.
function fingers(host: Face[], card: Face[], r: typeof riser) {
  const fields: [number, number][] = [
    [29.52, 4],
    [48.27, 45],
    [91.67, 77],
  ]
  const rows: [number, number] = [0, 0],
    centres: number[] = [],
    clearances: number[] = []
  for (const [a, n] of fields)
    for (let i = 0; i < n; i++) {
      const y = a + i * 0.85,
        z = -10.92
      const s = cutX(host, y, z),
        q = cutX(card, y, z)
      const left = s.filter((k) => k < r.x).at(-1),
        right = s.find((k) => k > r.x)
      const pads = q.filter((k) => Math.abs(k - r.x) < 1.2)
      const l = pads[0],
        h = pads.at(-1)
      need(
        l !== undefined &&
          h !== undefined &&
          left !== undefined &&
          right !== undefined &&
          pads.length >= 4 &&
          Math.abs((l + h) / 2 - r.x) < 0.05 &&
          h - l > 1.53 &&
          h - l < 1.68,
        'DIMM.2 缺少双面金手指或卡边偏离，Y ' + unit(y) + ' mm',
      )
      const d: [number, number] = [l - left, right - h]
      need(
        d.every((n) => n >= -0.025 && n <= 0.045),
        'DIMM.2 接点与弹片未配合，Y ' + unit(y) + ' mm',
      )
      centres.push((l + h) / 2)
      clearances.push(...d)
      rows[0]++
      rows[1]++
    }
  return {
    rows,
    axisX: unit((Math.max(...centres) + Math.min(...centres)) / 2),
    maxLateralError: unit(Math.max(...centres.map((c) => Math.abs(c - r.x)))),
    gap: [unit(Math.min(...clearances)), unit(Math.max(...clearances))],
  }
}
export function measureCartridge(doc: Project, bytes: Buffer) {
  const pose = mounting(doc.id, doc.bom.parts)
  need(
    pose?.pose === 'mounted',
    (pose && 'reason' in pose && pose.reason) || '主装配缺少 DIMM.2 完整竖插模块',
  )
  const map = new Map(doc.bom.parts.map((p) => [p.id, p]))
  const geometry = meshProbe(bytes, doc.identity)
  const host = set(geometry, map.get(riser.station)),
    card = set(geometry, map.get(riser.root))
  const checks = keys(host, card, riser)
  const contacts = fingers(host, card, riser)
  const body = doc.bom.parts.filter((p) => p.physical && !riser.members.includes(p.id))
  const bounds = (parts: BomPart[]): [number, number] => [
    unit(Math.min(...parts.map((p) => p.z - p.d * 0.5))),
    unit(Math.max(...parts.map((p) => p.z + p.d * 0.5))),
  ]
  const travel = checkCartridgeLift(doc, bytes)
  requireFree(travel, 'DIMM.2 整卡拔出')
  const span = (limits: [number, number]) => unit(limits[1] - limits[0])
  const main = bounds(body),
    installed = bounds(doc.bom.parts.filter((p) => p.physical))
  return {
    method: 'removable-card/1',
    axis: 'Z',
    unit: 'mm',
    hostHeight: span(main),
    installedHeight: span(installed),
    members: riser.members.length,
    keys: checks,
    contacts,
    travel,
  }
}

// Sample at insertion, near each locating feature, across the socket lip
// and above the shroud. Touching faces are not counted as penetrations.
const boundsOf = (p: BomPart) =>
  new Box3().setFromCenterAndSize(xyz(p.x, p.y, p.z), xyz(p.w, p.h, p.d)).expandByScalar(0.01)
export function checkLift(geometry: Probe, moving: BomPart[], fixed: BomPart[], lifts: number[]) {
  let pairs = 0
  const conflicts: { moving: string; fixed: string; lift: number; intersections: number; at: Vector }[] = []
  for (const part of moving) {
    const box = boundsOf(part),
      path = box.clone()
    path.max.z += lifts.at(-1) ?? 0
    const adjacent = fixed.filter((q) => q.physical && path.intersectsBox(boundsOf(q)))
    if (!adjacent.length) continue
    // Store just those moving faces near some potentially obstructing part.
    const skin: Face[] = []
    const limit = Math.max(...adjacent.map((p) => p.z + p.d / 2))
    geometry(part, null, (f) => {
      if (f.box.min.z <= limit + 0.01) skin.push(f)
    })
    if (!skin.length) continue
    const movingTree = tree(skin)
    for (const q of adjacent) {
      const obstacle: Face[] = []
      geometry(q, path, (f) => obstacle.push(f))
      if (!obstacle.length) continue
      for (const z of lifts) {
        if (q.z + q.d / 2 < box.min.z + z) break
        if (q.z - q.d / 2 > box.max.z + z) continue
        let count = 0,
          at: Vector | undefined
        pairs++
        for (const f of obstacle) {
          if (f.box.max.z < box.min.z + z || f.box.min.z > box.max.z + z) continue
          const moved = (t: Vector3) => xyz(t.x, t.y, t.z - z)
          const [a, b, c] = f.triangle
          const triangle: Face['triangle'] = z ? [moved(a), moved(b), moved(c)] : f.triangle
          const shifted = z ? { triangle, box: new Box3().setFromPoints(triangle) } : f
          visit(movingTree, shifted, (pt) => {
            count++
            if (!at) at = [pt[0], pt[1], unit(pt[2] + z)]
          })
        }
        if (count)
          conflicts.push({
            moving: part.id,
            fixed: q.id,
            lift: z,
            intersections: count,
            at: requireValue(at, 'Missing intersection point'),
          })
      }
    }
  }
  return { samples: lifts.length, pairs, conflicts }
}
export function checkCartridgeLift(doc: Project, bytes: Buffer) {
  const geometry = meshProbe(bytes, doc.identity),
    parts = doc.bom.parts.filter((q) => q.physical)
  return checkLift(
    geometry,
    parts.filter((q) => riser.members.includes(q.id)),
    parts.filter((q) => !riser.members.includes(q.id)),
    [0, 0.25, 1, 2, 3, 4.5, 6, 9, 12, 18, 28, 42, 57],
  )
}

function requireFree(result: ReturnType<typeof checkLift>, label: string) {
  const hit = result.conflicts[0]
  if (hit)
    need(
      false,
      label + ' 与 ' + hit.fixed + ' 干涉，升程 ' + hit.lift + ' mm，坐标 ' + hit.at.join(', ') + ' mm',
    )
}
// E28013 pp.54–55, 68. A magnetic lid may cross the extension of a tool
// path, never the through bore, threaded body or the screw head. Only
// these exact covers, in the assigned corridors, get a removal step.
export const detachable = Object.freeze({
  IO_LID: { paths: ['ATX1', 'ATX4'], above: 32 },
  TOP_RAIL: { paths: ['ATX2', 'ATX3'], above: 10 },
  M2_VC: { paths: ['M2_1'], above: 4.09 },
})
export function coverCanLift(window: { id: string }, id: string, tri: Vector[]) {
  if (!Object.hasOwn(detachable, id)) return false
  const { paths, above } = detachable[id as keyof typeof detachable]
  return (
    paths.includes(window.id.split('-')[0]!) && !window.id.endsWith('-post') && tri.every((v) => v[2] > above)
  )
}
export function checkCovers(
  doc: Project,
  bytes: Buffer,
  report: { id: string; removedForInstall: Record<string, number> }[],
) {
  const geometry = meshProbe(bytes, doc.identity),
    parts = doc.bom.parts.filter((q) => q.physical)
  const out: ({ part: string; windows: string[] } & ReturnType<typeof checkLift>)[] = []
  for (const name of Object.keys(detachable)) {
    const windows = report.filter((v) => v.removedForInstall[name]).map((v) => v.id)
    if (!windows.length) continue
    const part = requireValue(
      parts.find((q) => q.id === name),
      '缺少可拆上盖 ' + name,
    )
    const sweep = checkLift(
      geometry,
      [part],
      parts.filter((q) => q.id !== name),
      [0, 0.25, 1, 3, 6, 12, 24, 42],
    )
    requireFree(sweep, name + ' 安装孔上盖拆卸')
    out.push({ part: name, windows, ...sweep })
  }
  return out
}
export function checkMatingProfile(id: string, board: MatingProfile) {
  if (id !== 'edition-20') return
  const views = [
    board.views?.normal,
    board.views?.front,
    board.shots?.DIMM2?.main,
    board.shots?.DIMM2_CARD?.main,
  ]
  for (const view of views) {
    need(view, '缺少竖插整板、正面或 DIMM.2 模块装配特写')
    for (const k of [riser.station, ...riser.members]) {
      need(
        !view.hidden?.includes(k) && !view.offset?.[k]?.some((v) => v !== 0) && !view.linkage?.tracks?.[k],
        '装机、正面和 DIMM.2 装配特写必须使用原生竖插姿态，不能隐藏、重定位或二次旋转 ' + k,
      )
    }
  }
}
