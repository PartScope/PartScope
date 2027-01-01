import type {
  Bounds,
  Triple,
  Pair,
  BoardInfo,
  ChassisInfo,
  FitContext,
  BoardRules,
  BoardSeat,
  IssueLevel,
} from './types.ts'
// Board data uses drawing coordinates (top left, Y down). Tray windows and
// the cable-side wall are in the same chassis millimetres as boardOrigin.
type RearSocket = NonNullable<BoardRules['frame']['rearConnectors']>[number]
type Window = NonNullable<BoardSeat['trayWindows']>[number]
type XY = { min: Pair | Triple; max: Pair | Triple }
interface PortCheck {
  id: string
  body: Bounds
  blocked: boolean | null
  panel: boolean
  straight?: {
    inferred: boolean
    obstructed: boolean | null
    required: number
    free?: number
    available?: number
    backZ?: number
  }
}
export interface RearReport {
  count: number
  ports: PortCheck[]
  opening: 'ok' | 'bad' | 'check'
  straight: 'ok' | 'bad' | 'check'
}
const eps = 1e-6
const mm = (n: number) => +n.toFixed(3)
const lengthText = (n: number) => +n.toFixed(2) + ' mm'
const tuple = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every(Number.isFinite)
const box = (q: XY, n: number) => tuple(q?.min, n) && tuple(q.max, n) && q.min.every((v, i) => q.max[i]! > v)
const project = (q: Bounds, [x, y, z]: Triple): Bounds => ({
  min: [x + q.min[0], y - q.max[1], z + q.min[2]],
  max: [x + q.max[0], y - q.min[1], z + q.max[2]],
})
const overlapsXY = (a: XY, b: XY) =>
  ([0, 1] as const).every((i) => a.min[i] < b.max[i] - eps && a.max[i] > b.min[i] + eps)

// Sweep the union, not the combined bounding box. Two touching rectangles
// can cover a socket, but a narrow web across the middle must still block it.
function covered(rect: Bounds, windows: Window[]) {
  const [left, bottom] = rect.min,
    [right, top] = rect.max
  const edges = [
    left,
    ...windows.flatMap((w) => [w.min[0], w.max[0]]).filter((x) => left < x && x < right),
    right,
  ]
  edges.sort((a, b) => a - b)
  for (let i = 1; i < edges.length; i++) {
    if (edges[i]! - edges[i - 1]! <= eps) continue
    let y = bottom
    for (const w of windows) {
      if (w.min[0] > edges[i - 1]! + eps || w.max[0] < edges[i]! - eps) continue
      if (w.min[1] > y + eps) break
      y = Math.max(y, w.max[1])
      if (y >= top - eps) break
    }
    if (y < top - eps) return false
  }
  return true
}

function backing(rect: Bounds, windows: Window[] | null, side?: number) {
  const local = (windows || []).filter(
    (w): w is Window & { backZ: number } => Number.isFinite(w.backZ) && overlapsXY(w, rect),
  )
  // A local bracket can reduce, but cannot enlarge, the physical side clearance.
  if (side != null && Number.isFinite(side)) return Math.max(side, ...local.map((w) => w.backZ))
  if (covered(rect, local)) return Math.max(...local.map((w) => w.backZ))
}

function validSocket(s: RearSocket) {
  return (
    typeof s?.id === 'string' &&
    !!s.id &&
    box(s.box, 3) &&
    tuple(s.at, 3) &&
    tuple(s.out, 3) &&
    Math.hypot(s.out[0], s.out[1], s.out[2] + 1) < 1e-4 &&
    s.at[2] < 0 &&
    Math.abs(s.at[2] - s.box.min[2]) <= 0.1 &&
    ([0, 1] as const).every((i) => s.at[i] >= s.box.min[i] && s.at[i] <= s.box.max[i])
  )
}

function probe(s: RearSocket, origin: Triple, trayZ: number, windows: Window[] | null, side?: number) {
  const body = project(s.box, origin)
  const seat = origin[2] + s.at[2],
    stop = backing(body, windows, side)
  const blocked = windows ? body.min[2] < trayZ - eps && !covered(body, windows) : null
  const panel = stop != null && Number.isFinite(stop) && body.min[2] < stop - eps
  const result: PortCheck = { id: s.id, body, blocked, panel }
  const q = s.straight
  if (
    !box(q, 3) ||
    Math.abs(q.max[2] - s.at[2]) > 0.1 ||
    q.min[2] >= s.at[2] ||
    !([0, 1] as const).every((i) => s.at[i] >= q.min[i] && s.at[i] <= q.max[i])
  )
    return result
  const plug = project(q, origin)
  // Once the socket's mating face projects out of the tray the plug can be
  // wider than the cutout. Only the section crossing the tray needs an opening.
  const obstructed = windows
    ? plug.min[2] < trayZ - eps && plug.max[2] >= trayZ - eps && !covered(plug, windows)
    : null
  const wall = backing(plug, windows, side)
  const length = seat - plug.min[2]
  result.straight = {
    inferred: q.inferred === true || q.grade === 'inferred',
    obstructed,
    required: mm(length),
  }
  if (wall != null && Number.isFinite(wall))
    Object.assign(result.straight, {
      backZ: mm(wall),
      available: mm(seat - wall),
      free: mm(plug.min[2] - wall),
    })
  return result
}

const labels = (ports: PortCheck[]) =>
  ports
    .slice(0, 3)
    .map((q) => q.id)
    .join('、') + (ports.length > 3 ? ' 等 ' + ports.length + ' 处' : '')
export function checkRearConnectors({
  board,
  chassis,
  origin,
  fit,
  add,
  unplaced,
}: Pick<FitContext, 'fit' | 'add' | 'unplaced'> & {
  board?: BoardInfo
  chassis: ChassisInfo
  origin?: Triple | null
}) {
  const frame = board?.rules?.frame,
    sockets = frame?.rearConnectors
  if (!board || !sockets?.length || unplaced.has('board') || unplaced.has('chassis')) return
  const seat = chassis.mounts?.board,
    win = seat?.trayWindows
  const emit = (level: IssueLevel, title: string, text: string) =>
    add(level, ['board', 'chassis'], title, text, chassis.manual || board.manual, 'chassis')
  const report: RearReport = { count: sockets.length, ports: [], opening: 'check', straight: 'check' }
  fit.rearConnectors = report
  // A board's suggested cutting template is not evidence of a chassis opening.
  // Also protect imported revisions that skip the current workshop parser.
  if (
    !Array.isArray(sockets) ||
    sockets.length > 256 ||
    frame?.turns ||
    !origin ||
    !tuple(origin, 3) ||
    !board.mount?.thickness ||
    board.mount.thickness <= 0 ||
    !sockets.every(validSocket) ||
    new Set(sockets.map((s) => s.id)).size !== sockets.length
  ) {
    emit(
      'check',
      '背插主板需核实托盘开窗',
      '主板有 ' +
        sockets.length +
        ' 处背插接口。缺少完整的机箱开孔或接口定位数据，请对照托盘逐孔核实插座、插头直出和背板净空。',
    )
    return
  }
  const trayZ = seat?.trayZ ?? NaN
  const complete =
    Number.isFinite(seat?.trayZ) &&
    trayZ < origin[2] - board.mount.thickness &&
    Array.isArray(win) &&
    win.length <= 128 &&
    win.every(
      (w) =>
        typeof w?.id === 'string' &&
        w.id &&
        box(w, 2) &&
        (w.backZ == null || (Number.isFinite(w.backZ) && w.backZ < trayZ)),
    ) &&
    new Set(win.map((w) => w.id)).size === win.length
  const windows = complete ? [...win].sort((a, b) => a.min[1] - b.min[1]) : null
  const ports = sockets.map((s) => probe(s, origin, trayZ, windows, chassis.sideInnerZ?.negative))
  report.ports = ports
  const blocked = ports.filter((q) => q.blocked),
    panel = ports.filter((q) => q.panel)
  const handled = new Set(ports.map((q) => q.id))
  if (!complete) {
    const deepest = ports.reduce((a, b) => (a.body.min[2] <= b.body.min[2] ? a : b))
    const over = trayZ - deepest.body.min[2]
    emit(
      'check',
      '背插主板需核实托盘开窗',
      '机箱未登记完整的托盘开窗。' +
        (Number.isFinite(over) && over > eps
          ? deepest.id + ' 插座超出托盘平面 ' + lengthText(over) + '。'
          : '') +
        '请核实 ' +
        labels(ports) +
        '的开孔位置与锁扣空间。',
    )
  }
  if (blocked.length || panel.length) {
    report.opening = 'bad'
    unplaced.add('board')
    const rect = blocked[0]?.body
    emit(
      'bad',
      '背插座与机箱干涉',
      (blocked.length ? labels(blocked) + ' 超出托盘开窗。' : '') +
        (rect
          ? blocked[0]!.id +
            ' 需容纳 ' +
            lengthText(rect.max[0] - rect.min[0]) +
            ' × ' +
            lengthText(rect.max[1] - rect.min[1]) +
            ' 的投影。'
          : '') +
        (panel.length ? labels(panel) + '的插座本体碰到背部挡板。' : '') +
        '请更换开窗和背部空间匹配的机箱。',
    )
    return handled
  }
  if (complete) {
    report.opening = 'ok'
    emit('ok', '背插座与托盘开窗匹配', ports.length + ' 处插座本体均可避开托盘。')
  }
  const obstructed = ports.filter((p) => p.straight?.obstructed)
  const depths = ports
    .filter(
      (p): p is PortCheck & { straight: Required<NonNullable<PortCheck['straight']>> } =>
        Number.isFinite(p.straight?.free) && Number.isFinite(p.straight?.available),
    )
    .sort((a, b) => a.straight.free - b.straight.free)
  const inferred = ports.some((p) => p.straight?.inferred)
  const short = depths.filter((p) => p.straight.free < 0)
  const hard = [...obstructed, ...short].some((p) => !p.straight?.inferred)
  // Cite a measured conflict before a more pessimistic simulated cable.
  const worst = short.find((p) => !p.straight.inferred) || depths[0]
  const unknown = ports.length - depths.length
  report.straight = hard ? 'bad' : !complete || unknown || inferred ? 'check' : 'ok'
  const detail = worst?.straight
  const depth = detail
    ? worst.id +
      ' 直出' +
      (detail.inferred ? '试算' : '') +
      '需 ' +
      lengthText(detail.required) +
      '，可用 ' +
      lengthText(detail.available) +
      '，' +
      (detail.free < 0 ? '不足 ' : '余量 ') +
      lengthText(Math.abs(detail.free)) +
      '。'
    : ''
  // A lead may be optional. Its clearance issue must not remove a seated PCB.
  const titles = {
    bad: '背插线头直出受阻',
    ok: '背插线头直出空间足够',
    check: short.length || obstructed.length ? '背插线头空间可能不足' : '核实背插线头直出空间',
  }
  emit(
    report.straight,
    titles[report.straight],
    (obstructed.length ? labels(obstructed) + '的线头投影超出托盘开窗。' : '') +
      depth +
      (!complete && depth ? '仅按侧板内表面估算，未核实托盘开孔。' : '') +
      (unknown ? unknown + ' 处缺少线头尺寸或背板限位。' : '') +
      (inferred ? '直出尺寸含推定。' : '') +
      '请另核对卡扣操作和线缆弯折空间。',
  )
  return handled
}
