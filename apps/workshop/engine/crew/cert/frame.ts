import type { Ledger, SurveyPoint } from './contract.ts'
import type { ProbeScene } from './probes.ts'
import type { Alignment, XY, Vector } from '../../project-types.ts'
// Registered photos describe the board datum, in mm with Y down. The GLB
// is centred on the whole assembly. Its writer already translates the
// geometry, bores, sockets and stock positions. Never estimate a transform
// from the mesh or the errors of the individual components.
import { dist, project, signed } from '../../../lib/spatial.ts'
import { policy } from '../../../rules/contract.ts'
import { hash, need, round } from '../../util.ts'
import { stop } from './contract.ts'

const near = policy.maxCenterErrorMM
const exact = 0.0005 // serialization precision in mm, not the photo tolerance
export const translated = ([x, y]: XY, [dx, dy]: XY | Vector): XY => [x + dx, y + dy]
export const otherFace = (id: string) =>
  id.replace(/^keep-front-/, 'keep-back-').replace(/^front-hole-/, 'back-hole-')

// H already accounts for the reverse face, including a rotated camera.
// Check local handedness instead of assuming a horizontal flip.
export function observed(planes: Record<string, Alignment>, q: SurveyPoint) {
  const a = planes[q.source],
    back = q.side === 'back'
  if (!a || a.side !== q.side || a.mirrored !== back || a.expected !== back)
    stop('register', '标注面别或原片镜像与工单不符 ' + q.id)
  const [x, y] = q.px,
    H = a.H,
    mm = project(H, q.px)
  const area = signed(mm, project(H, [x + 1, y]), project(H, [x, y + 1]))
  if (!mm.every(Number.isFinite) || !Number.isFinite(area) || !area || area < 0 !== back)
    stop('register', '实拍配准矩阵方向或投影无效 ' + q.id)
  if (q.mm && !(dist(mm, q.mm) < 0.00012)) stop('annotate', '复算坐标与实物标记不符 ' + q.id)
  return mm
}
function control(a: Alignment | undefined, mm: number[]) {
  if (!a?.points) return
  const matches = a.points.filter((p) => dist(p.mm, mm) <= near)
  if (matches.length !== 1 || !matches[0]) return
  const p = matches[0],
    actual = project(a.H, p.px)
  if (dist(actual, p.mm) <= near && dist(actual, mm) <= near) return p
}
function spans(points: XY[]) {
  if (points.length < 3 || !points[0]) return false
  const p = points[0],
    q = points.reduce((a, b) => (dist(p, a) > dist(p, b) ? a : b))
  return points.some((t) => Math.abs(signed(p, q, t)) > near * dist(p, q))
}

// A translated frame needs at least three non-collinear surveyed datums,
// seen on both sides and exactly retained by the writer, plus a separate
// check point. Compare against the original registration records and
// original pixels. The submitted origin is tested as-is, never fitted.
export function checkedFrame(
  planes: Record<string, Alignment>,
  ledger: Pick<Ledger, 'origin' | 'zones' | 'id' | 'proof' | 'asset'>,
  zoneMap: ReadonlyMap<string, SurveyPoint>,
  meta: { center: number[] },
) {
  const xy: XY = [ledger.origin[0], ledger.origin[1]]
  need(
    xy.length === 2 &&
      xy.every(Number.isFinite) &&
      meta.center?.length === 3 &&
      meta.center.every((v) => Math.abs(v) <= exact),
    '整卡并未按外廓中心导出，请复核原点及 GLB 位姿',
  )
  const controls: { id: string; at: XY }[] = [],
    checks: string[] = [],
    pairs: string[] = [],
    singles: string[] = [],
    used = new Set<string>()
  for (const q of ledger.zones) {
    if (q.kind !== 'bore') continue
    const f = zoneMap.get(q.point),
      other = otherFace(q.point)
    if (!f || f.side !== 'front' || used.has(f.id)) stop('annotate', '钻孔缺少唯一的正面实测点 ' + q.id)
    used.add(f.id)
    const front = observed(planes, f),
      rear = other !== q.point && zoneMap.get(other)
    if (dist(translated(front, xy), q.at) > near)
      stop('model', '正面孔轴与整卡平移不一致 ' + q.id + ' · ' + f.id)
    if (!rear) {
      singles.push(q.id)
      continue
    }
    if (rear.side !== 'back' || used.has(rear.id) || planes[f.source]?.hash === planes[rear.source]?.hash)
      stop('register', '孔位缺少独立背面实拍 ' + q.id)
    used.add(rear.id)
    const back = observed(planes, rear)
    if (dist(front, back) > near || dist(translated(back, xy), q.at) > near)
      stop('register', '正背两面没有复核到同一孔轴 ' + q.id + ' · ' + f.id + ' / ' + rear.id)
    pairs.push(q.id)
    const p = control(planes[f.source], front),
      b = control(planes[rear.source], back)
    if (!p || !b || dist(p.mm, b.mm) > near) continue
    const [px, py] = p.mm,
      [bx, by] = b.mm
    need(
      px !== undefined && py !== undefined && bx !== undefined && by !== undefined,
      'Incomplete registration point',
    )
    const err = Math.max(dist(translated([px, py], xy), q.at), dist(translated([bx, by], xy), q.at))
    if (err > near) stop('model', '孔轴与正反面配准基准不符 ' + q.id)
    if (p.check && b.check) checks.push(q.id)
    else if (!p.check && !b.check && err <= exact) controls.push({ id: q.id, at: [px, py] as XY })
  }
  if (!spans(controls.map((q) => q.at)) || !checks.length)
    stop(
      'register',
      '无法验证整卡原点。需三个非共线正反面同轴基准孔及独立验点，请检查导出平移、孔轴和配准实拍',
    )
  return {
    schema: 'PartScope/crew/card-frame/1',
    id: ledger.id,
    proof: ledger.proof,
    asset: ledger.asset,
    registration: hash(planes),
    xy,
    controls: controls.map((q) => q.id),
    checks,
    pairs,
    singles,
  }
}

// An empty cylinder in free space is not a drilled datum. Read the actual
// inner wall of the main PCB on both sides of its mid-plane. Opposite rays
// must be coaxial, and all walls must lie within the producer's 0.11 mm
// plating/tessellation allowance. Full-depth obstruction tests run as well.
export function measureBoreAxes(scene: ProbeScene, ledger: Pick<Ledger, 'zones'>) {
  const traces: [string, number[][]][] = []
  for (const q of ledger.zones) {
    if (q.kind !== 'bore') continue
    need(q.r !== undefined, 'Missing bore radius')
    const [x, y, z] = q.at,
      span = q.r + 0.11 + exact
    const walls: number[][] = []
    for (const h of [z - q.d / 4, z + q.d / 4]) {
      const radii: number[] = []
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4
        const hit = scene.cast(
          [x, y, h],
          [x + span * Math.cos(a), y + span * Math.sin(a), h],
          (g) => g.owner === 'base' && !g.tag.startsWith('PSI/') && !g.tag.startsWith('PSC/'),
        )
        need(
          hit && hit.distance >= q.r - exact && hit.distance <= span,
          '主板钻孔缺少实际孔壁或半径不符 ' + q.id,
        )
        if (i >= 4)
          need(Math.abs(hit.distance - (radii[i - 4] ?? NaN)) <= 0.016, '主板钻孔与实测轴线不同心 ' + q.id)
        radii.push(hit.distance)
      }
      walls.push(radii.map((n) => round(n, 6)))
    }
    traces.push([q.id, walls])
  }
  return { count: traces.length, rays: traces.length * 16, walls: hash(traces) }
}
