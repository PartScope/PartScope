import type { BoardFitInput } from './specs-board.ts'
import { map3, cross3 as cross, dot3 as dot, add3 as add, sub3 as diff, isPoint as point } from './axes.ts'
import type { CaseFit } from './fit-state.ts'
import type { Bounds, GpuInfo } from './hardware.ts'
import type {
  ChassisInfo,
  BuildConfig,
  FitContext,
  BoardInfo,
  Triple,
  GpuMount,
  CardPose,
  RiserSpec,
  RiserFit,
  GpuSeatFit,
  IssueLevel,
  SupplyPlacement,
  SlotSeat,
  CardInfo,
  CardBracket,
} from './types.ts'
// The host plug stays in the board. The remote socket, bracket and alternate
// ribbon follow a chassis setting, including when the card has been removed.
import { Box3, Matrix3, Vector3 } from 'three'
import { OBB } from 'three/addons/math/OBB.js'
import { CardLayout, PegDatum, PegMount } from './specs-storage.ts'
import { x16Size } from './pcie.ts'
const axis = (p?: number[]): p is Triple => point(p) && Math.abs(Math.hypot(...p) - 1) < 1e-4
const owner = (k: string) => typeof k === 'string' && /^[a-z0-9_.:-]{1,96}$/i.test(k)
const group = (a?: string[]) => a == null || (Array.isArray(a) && a.length <= 512 && a.every(owner))
const unit = (a: Triple) => map3(a, (x) => x / Math.hypot(...a))
const round = (x: number) => +x.toFixed(3)
const zero: Triple = [0, 0, 0]
const mapAxis = (axes: Triple[], p: Triple) =>
  map3(zero, (_, i) => axes.reduce((v, a, j) => v + a[i] * p[j]!, 0))

// Both card-end sockets and rear board connectors declare the card's
// positive length and extraction directions. Never reflect a GPU mesh.
function cardAxes(mount?: { along: number[]; up: number[] }): [Triple, Triple, Triple] | undefined {
  if (!axis(mount?.along) || !axis(mount.up) || Math.abs(dot(mount.along, mount.up)) > 1e-4) return
  const x = unit(mount.along),
    z = unit(cross(x, mount.up))
  return [x, cross(z, x), z]
}

const coversMatch = (a: unknown, n: number) =>
  a == null ||
  (Array.isArray(a) && a.length === n && a.every((ids: unknown) => Array.isArray(ids) && group(ids)))

export function rearDirectIssue(gpu: GpuMount) {
  const rear = gpu?.rearDirect
  if (!rear || gpu.riser || !point(gpu.at) || !point(rear.at) || !cardAxes(rear))
    return '背面直插需要独立的金手指定位点和正交的显卡安装轴'
  if (
    !Number.isInteger(gpu.slots) ||
    gpu.slots < 1 ||
    gpu.slots > 16 ||
    !Number.isInteger(rear.frontSlots) ||
    rear.frontSlots < 0 ||
    rear.frontSlots > 16 ||
    !coversMatch(gpu.covers, gpu.slots) ||
    !coversMatch(rear.frontCovers, rear.frontSlots)
  )
    return '背面与正面挡片组需要分别对应各自的开口数量'
  const covers = [...(gpu.covers || []), ...(rear.frontCovers || [])].flat()
  if (new Set(covers).size !== covers.length) return '背面与正面挡片不能共用同一实体'
  if (
    (rear.frontLowProfile != null && typeof rear.frontLowProfile !== 'boolean') ||
    (rear.frontMaxLength != null && (!Number.isFinite(rear.frontMaxLength) || rear.frontMaxLength <= 0))
  )
    return '正面扩展卡尺寸限制无效'
}

// Also guard already-installed packages that did not pass through the current
// workshop parser. A bare 'riser' flag must not enable direct insertion.
export function riserIssue(gpu: GpuMount) {
  if (gpu?.rearDirect) return '背面直插与显卡转接座不能共用同一安装布局'
  const r = gpu?.riser
  if (
    !r ||
    !point(gpu.at) ||
    !point(r.at) ||
    !point(r.host?.at) ||
    !owner(r.owner) ||
    !owner(r.host.owner) ||
    r.owner === r.host.owner
  )
    return '显卡转接线需要主板端和卡端各自的定位点与实体'
  if (!cardAxes(r)) return '转接座的长度轴与插拔轴需要相互正交的单位向量'
  if (
    !PegDatum.is(r.face ?? PegDatum.PEG_TIP, PegDatum.PEG_TIP) ||
    !Number.isInteger(r.gen) ||
    r.gen <= 0 ||
    ![1, 2, 4, 8, 16].includes(r.lanes)
  )
    return '转接座需要金手指末端基准、PCIe 代际和通道数'
  if (
    !Number.isInteger(gpu.slots) ||
    gpu.slots < 1 ||
    !Array.isArray(r.positions) ||
    !r.positions.length ||
    r.positions.length > 16
  )
    return '转接座缺少安装档位'
  if (!coversMatch(gpu.covers, gpu.slots)) return '转接座的挡片组与机箱槽位不一致'
  const follow = r.host.follow
  if (
    follow != null &&
    (!axis(follow.axis) ||
      !group(follow.ids) ||
      !follow.ids?.includes(r.host.owner) ||
      follow.ids.includes(r.owner) ||
      new Set(follow.ids).size !== follow.ids.length ||
      ![follow.min, follow.max].every((n) => Number.isFinite(n) && Math.abs(n) <= 5000) ||
      follow.min > 0 ||
      follow.max < 0 ||
      follow.max <= follow.min)
  )
    return '转接线主板端随动件或行程无效'
  // The host bracket may remove one of the direct blanks at each stop.
  // It must never share a moving part or a front GPU blank with that bank.
  const direct = r.direct
  if (direct !== undefined) {
    if (
      !direct ||
      !Number.isInteger(direct.slots) ||
      direct.slots < 1 ||
      !Number.isInteger(direct.firstPosition ?? 1) ||
      (direct.firstPosition ?? 1) < 1 ||
      (direct.firstPosition ?? 1) + direct.slots > 17 ||
      typeof direct.lowProfile !== 'boolean' ||
      !Array.isArray(direct.covers) ||
      !coversMatch(direct.covers, direct.slots) ||
      direct.covers.some((ids) => !ids.length) ||
      (direct.maxLength !== undefined && !(Number.isFinite(direct.maxLength) && direct.maxLength > 0))
    )
      return '独立直插挡片组与后窗位置或尺寸不一致'
    const parts = direct.covers.flat()
    const reserved = new Set([r.owner, r.host.owner, ...(follow?.ids || []), ...(gpu.covers?.flat() || [])])
    if (new Set(parts).size !== parts.length || parts.some((id) => reserved.has(id)))
      return '独立直插挡片与转接件重复'
  }
  const stops = r.host.covers
  const blanks = new Set<string>()
  if (stops !== undefined) {
    if (!Array.isArray(stops) || !stops.length || stops.length > 16 || !stops.some((c) => c?.offset === 0))
      return '转接线主板端挡片缺少初始档'
    const reserved = new Set([r.owner, r.host.owner, ...(follow?.ids || []), ...(gpu.covers?.flat() || [])])
    const offsets: number[] = []
    for (const c of stops) {
      if (
        !Number.isFinite(c?.offset) ||
        c.offset < (follow?.min ?? 0) ||
        c.offset > (follow?.max ?? 0) ||
        offsets.some((n) => Math.abs(n - c.offset) <= 1) ||
        !group(c.ids) ||
        !c.ids?.length
      )
        return '转接线主板端挡片的档位或实体无效'
      offsets.push(c.offset)
      for (const id of c.ids) {
        if (reserved.has(id) || blanks.has(id)) return '转接线主板端挡片实体重复 · ' + id
        blanks.add(id)
      }
    }
  }
  for (const id of direct?.covers.flat() || []) blanks.add(id)
  const ids = new Set<string>()
  for (const p of r.positions) {
    if (
      !p ||
      typeof p.id !== 'string' ||
      !/^[a-z0-9_.-]{1,36}$/i.test(p.id) ||
      ids.has(p.id) ||
      typeof p.label !== 'string' ||
      !p.label.trim() ||
      !point(p.offset)
    )
      return '转接座档位标识重复或定位数据缺失'
    ids.add(p.id)
    if ([p.maxGpu, p.gpuD].some((n) => n !== undefined && !(Number.isFinite(n) && n > 0 && n <= 5000)))
      return p.label + ' 的显卡限值无效'
    if (!Number.isInteger(p.firstSlot) || p.firstSlot < 0 || p.firstSlot >= gpu.slots)
      return p.label + ' 的起始挡片超出机箱槽位'
    if (
      !group(p.show) ||
      !group(p.hide) ||
      p.show?.some((id) => p.hide?.includes(id)) ||
      p.hide?.includes(r.owner) ||
      p.hide?.includes(r.host.owner) ||
      [...blanks].some((k) => p.hide?.includes(k) || p.show?.includes(k)) ||
      follow?.ids.some((k) => p.hide?.includes(k) || p.show?.includes(k))
    )
      return p.label + ' 的转接件拆装冲突'
    if (p.moves != null && (!Array.isArray(p.moves) || p.moves.length > 64))
      return p.label + ' 的转接座位移无效'
    const moved = new Map<string, [number, number, number]>()
    for (const move of p.moves || []) {
      if (!point(move?.translation) || !move.ids?.length || !group(move.ids))
        return p.label + ' 的转接座位移缺少实体或坐标'
      for (const id of move.ids) {
        if (
          moved.has(id) ||
          blanks.has(id) ||
          p.hide?.includes(id) ||
          id === r.host.owner ||
          follow?.ids.includes(id)
        )
          return p.label + ' 的移动件冲突或包含主板端 · ' + id
        moved.set(id, move.translation)
      }
    }
    if (Math.hypot(...diff(moved.get(r.owner) || zero, p.offset)) > 0.001)
      return p.label + ' 的转接座实体与金手指定位点位移不一致'
  }
  // A flexible riser can have a separately fitted cable mesh for each
  // combination of motherboard slot and card-end slider position.
  if (follow?.paths !== undefined) {
    const paths = follow.paths
    if (stops || direct || !Array.isArray(paths) || !paths.length || paths.length > 32)
      return '转接排线随动路径无效'
    const offsets = new Set([0, follow.min, follow.max])
    const owners = new Set<string>()
    for (const path of paths) {
      if (
        !path ||
        !ids.has(path.mount) ||
        !owner(path.owner) ||
        owners.has(path.owner) ||
        !Number.isFinite(path.offset) ||
        path.offset < follow.min ||
        path.offset > follow.max ||
        ![path.length, path.bend].every((v) => Number.isFinite(v) && v > 0 && v <= 5000) ||
        Math.abs(path.length - paths[0]!.length) > 0.1
      )
        return '转接排线的路径、线长或弯曲半径无效'
      owners.add(path.owner)
      offsets.add(path.offset)
    }
    for (const p of r.positions) {
      for (const offset of offsets) {
        const match = paths.filter((q) => q.mount === p.id && q.offset === offset)
        if (match.length !== 1) return p.label + ' 的转接排线缺少对应槽位或重复'
      }
      for (const path of paths) {
        const active = path.mount === p.id && path.offset === 0
        if (
          !(active ? p.show : p.hide)?.includes(path.owner) ||
          p.moves?.some((m) => m.ids.includes(path.owner)) ||
          path.owner === r.owner
        )
          return p.label + ' 的转接排线与显示件或移动件不一致'
      }
    }
  }
  // Bends of one fixed-end ribbon are mutually exclusive solids. They
  // cannot double as a blank, a plug or a path for a moving end socket.
  if (r.folds !== undefined) {
    const reserved = new Set([
      r.owner,
      r.host.owner,
      ...blanks,
      ...r.positions.flatMap((p) => [...(p.show || []), ...(p.hide || [])]),
    ])
    if (
      follow ||
      r.ribbon ||
      r.positions.some((p) => Math.hypot(...p.offset) > 0.001) ||
      !Array.isArray(r.folds) ||
      !group(r.folds) ||
      r.folds.length < 2 ||
      r.folds.length > 8 ||
      new Set(r.folds).size !== r.folds.length ||
      r.folds.some(
        (key) => reserved.has(key) || r.positions.some((p) => p.moves?.some((m) => m.ids.includes(key))),
      )
    )
      return '同一根转接排线的不同弯法需要独立分件和固定端点'
  }
  if (r.ribbon !== undefined) {
    const q = r.ribbon
    if (
      !direct ||
      !q ||
      !group(q.stock) ||
      !q.stock?.length ||
      !Array.isArray(q.paths) ||
      !q.paths.length ||
      q.paths.length > 16 ||
      !Number.isFinite(q.length) ||
      q.length <= 0
    )
      return '转接排线缺少原装分件、长度或替代走法'
    const used = new Set(q.stock)
    const reserved = new Set([
      r.owner,
      r.host.owner,
      ...blanks,
      ...r.positions.flatMap((p) => [
        ...(p.show || []),
        ...(p.hide || []),
        ...(p.moves || []).flatMap((m) => m.ids),
      ]),
    ])
    if (used.size !== q.stock.length || q.stock.some((k) => reserved.has(k)))
      return '转接排线分件重复或与固定件冲突'
    for (const p of q.paths) {
      if (
        !owner(p?.owner) ||
        reserved.has(p.owner) ||
        used.has(p.owner) ||
        follow?.ids.includes(p.owner) ||
        !ids.has(p.mount) ||
        !Number.isInteger(p.window) ||
        p.window < 1 ||
        p.window > direct.slots ||
        !Number.isFinite(p.offset) ||
        !(stops || [{ offset: 0 }]).some((s) => Math.abs(s.offset - p.offset) < 0.01) ||
        ![p.bend, p.front, p.rear].every((n) => Number.isFinite(n) && n > 0) ||
        p.front + p.rear > q.length + 0.01
      )
        return '转接排线档位、后窗、分件或长度无效'
      used.add(p.owner)
    }
  }
}

export function registeredCase(h?: ChassisInfo) {
  if (!h?.mounts) return false
  const gpu = h.mounts.gpu
  if (CardLayout.is(h.layout, CardLayout.BKB)) return !rearDirectIssue(gpu)
  if (gpu?.rearDirect) return false
  if (CardLayout.is(h.layout, CardLayout.RISER)) return !riserIssue(gpu)
  return CardLayout.is(h.layout, CardLayout.DIRECT) && !gpu?.riser
}

// A merged, lightweight chassis cannot move its socket independently.
// Require the full owner set or ask the assembly loader for the original.
export function riserOwners(h?: ChassisInfo) {
  if (!CardLayout.is(h?.layout, CardLayout.RISER) || !registeredCase(h)) return []
  if (!h?.mounts?.gpu.riser) return []
  const { riser: r, covers } = h.mounts.gpu
  return [
    ...new Set([
      r.owner,
      r.host.owner,
      ...(r.host.follow?.ids || []),
      ...(r.folds || []),
      ...(r.ribbon?.stock || []),
      ...(r.ribbon?.paths.map((p) => p.owner) || []),
      ...(r.host.covers || []).flatMap((c) => c.ids),
      ...(covers?.flat() || []),
      ...(r.direct?.covers.flat() || []),
      ...r.positions.flatMap((p) => [
        ...(p.show || []),
        ...(p.hide || []),
        ...(p.moves || []).flatMap((m) => m.ids),
      ]),
    ]),
  ]
}

export function riserPosition(h: ChassisInfo | undefined, config: BuildConfig) {
  if (!CardLayout.is(h?.layout, CardLayout.RISER)) return
  const positions = h?.mounts?.gpu?.riser?.positions
  if (!Array.isArray(positions)) return
  return positions.find((p) => p.id === config?.riserMount) || positions[0]
}

// A calibrated card locates its shroud relative to the actual insertion
// tip. A chassis corner is only a fallback for envelopes and legacy cards.
function bodyCorner(g: GpuInfo, at: number[] | undefined, axes: Triple[]) {
  const box = g.bodyBounds,
    tip = g.edge?.tip
  if (
    !point(at) ||
    !point(tip) ||
    !point(box?.min) ||
    !point(box?.max) ||
    g.size.some((n, i) => Math.abs(box.max[i]! - box.min[i]! - n) > 0.05)
  )
    return
  return add(at, mapAxis(axes, diff(box.min, tip)))
}

// Project all three signed axes, including for oblique mounts.
function envelope({ corner, axes }: Pick<CardPose, 'corner' | 'axes'>, size: Triple) {
  const extent = map3(zero, (_, i) => axes.reduce((v, a, j) => v + Math.abs(a[i]) * size[j]!, 0))
  const center = add(
    corner,
    mapAxis(
      axes,
      map3(size, (x) => x / 2),
    ),
  )
  return { min: map3(center, (x, i) => x - extent[i] / 2), max: map3(center, (x, i) => x + extent[i] / 2) }
}

// The broad-phase world box also contains air at an oblique installation.
// Keep a single oriented body for checks against the PSU and fan frames.
export function cardOverlaps(
  c: { gpu?: Bounds; riser?: GpuSeatFit; rearDirect?: GpuSeatFit; gpus?: CaseFit['gpus'] } | undefined,
  other: Bounds &
    (Pick<SupplyPlacement, 'size' | 'axes' | 'center'> | { size?: never; axes?: never; center?: never }),
  tolerance = 0,
) {
  if (!c?.gpu) return false
  const pose = c.rearDirect || c.riser
  const owner = c.gpus?.find((card) => card.key === 'gpu')
  if (owner?.bank === 'direct' || !pose?.size) {
    const box = new Box3(new Vector3(...c.gpu.min), new Vector3(...c.gpu.max)).expandByScalar(-tolerance)
    if (box.isEmpty()) return false
    if (other.size && other.axes)
      return new OBB(
        new Vector3(...other.center),
        new Vector3(...other.size).multiplyScalar(0.5),
        new Matrix3().fromArray(other.axes.flat()),
      ).intersectsBox3(box)
    return box.intersectsBox(new Box3(new Vector3(...other.min), new Vector3(...other.max)))
  }
  const { axes, size } = pose
  const center = new Vector3(...c.gpu.min).lerp(new Vector3(...c.gpu.max), 0.5)
  const card = new OBB(center, new Vector3(...size).multiplyScalar(0.5), new Matrix3().fromArray(axes.flat()))
  const half = other.size && other.axes && new Vector3(...other.size).multiplyScalar(0.5).subScalar(tolerance)
  if (half && other.axes)
    return card.intersectsOBB(
      new OBB(new Vector3(...other.center), half, new Matrix3().fromArray(other.axes.flat())),
    )
  const bounds = new Box3(new Vector3(...other.min), new Vector3(...other.max)).expandByScalar(-tolerance)
  return !bounds.isEmpty() && card.intersectsBox3(bounds)
}
export { cardOverlaps as riserOverlaps }

// A flexible cable permits travel along its registered rail only. A small
// residual tolerance is still required in all three directions.
export function riserHostAt(host: RiserSpec['host'], tip?: number[]) {
  if (!point(host?.at) || !point(tip)) return
  const f = host.follow
  if (!f) return host.at
  if (!axis(f.axis)) return
  const distance = Math.min(f.max, Math.max(f.min, dot(diff(tip, host.at), f.axis)))
  // A bracket captures the host plug at discrete openings, even on a continuous rail.
  const stops = host.covers ?? f.paths
  const d = stops?.length
    ? stops.reduce(
        (best, c) => (Math.abs(c.offset - distance) < Math.abs(best - distance) ? c.offset : best),
        0,
      )
    : distance
  return add(
    host.at,
    map3(f.axis, (n) => n * d),
  )
}
export function boardTip(b: BoardFitInput, origin: Triple) {
  const f = b?.rules?.frame
  const primary = b.expansionSlots?.find((s) => s.primary)?.id ?? b.mount?.peg?.id
  const seat = (primary ? f?.seats?.[primary] : undefined) || (b.peg ? f?.seats?.[b.peg] : undefined)
  if (!f || !point(seat?.at)) return
  const [x, y, z] = seat.at
  if (!f.turns || f.pciSpace === 'installed') return add(origin, [x, -y, z])
  const angle = (f.turns * Math.PI) / 2,
    c = Math.cos(angle),
    s = Math.sin(angle)
  const dx = x - b.w / 2,
    dy = b.h / 2 - y
  return add(origin, [b.w / 2 + dx * c - dy * s, -b.h / 2 + dx * s + dy * c, z])
}

// A right-angle slot has its own insertion direction. The point is a
// drawing coordinate (+Y down), the two directions are physical (+Y up).
export function rearPeg(b?: BoardInfo, origin = zero) {
  if (!b?.pegMount || !PegMount.is(b.pegMount.kind, PegMount.REAR_DIRECT)) return
  const axes = cardAxes(b.pegMount),
    at = boardTip(b, origin)
  if (!axes || !point(at) || at[2] >= origin[2]) return
  const f = b.rules?.frame
  if (f?.turns && f.pciSpace !== 'installed') {
    const t = (f.turns * Math.PI) / 2
    for (const a of axes) {
      const [x, y] = a
      a[0] = x * Math.cos(t) - y * Math.sin(t)
      a[1] = x * Math.sin(t) + y * Math.cos(t)
    }
  }
  return { at, axes, face: PegDatum.PEG_TIP }
}

// Run even without a registered chassis. A rear board still has a real
// connector on the bench, but a conventional tray cannot receive it.
export function checkPegMount({
  v,
  rows,
  fit,
  add: report,
  unplaced,
}: Pick<FitContext, 'v' | 'rows' | 'fit' | 'add' | 'unplaced'>) {
  const { chassis: h, board: b } = v
  const card = fit.expansion?.oriented
  const g = fit.expansion?.gpu || card ? card?.info : v.gpu
  const assetKey = card?.assetKey ?? 'gpu'
  const rear = PegMount.is(b?.pegMount?.kind, PegMount.REAR_DIRECT)
  const bkb = CardLayout.is(h?.layout, CardLayout.BKB)
  const primary = fit.expansion?.slots?.find((s) => s.primary || s.id === b?.peg)
  const main = fit.expansion?.gpu
  if (v.gpu && b && fit.pegWidth)
    fit.pegWidth = Math.min(
      ...[
        fit.pegWidth,
        v.gpu.lanes,
        (main?.socket ?? primary)?.lanes,
        (main?.socket ?? primary)?.mechanical,
      ].filter((n): n is number => n != null && Number.isInteger(n) && n > 0),
    )
  if (!rear && !bkb) return
  if (b && h && (rear !== bkb || !registeredCase(h))) {
    unplaced.add('board')
    if (g) unplaced.add(assetKey)
    report(
      'bad',
      ['board', 'chassis', ...(g ? ['gpu'] : [])],
      '显卡插槽与机箱布局不匹配',
      rear
        ? '主板的显卡插槽位于背面，请选择已登记背面直插的机箱布局。'
        : '此布局要求主板背面有直插显卡的插槽，请切换机箱布局或更换主板。',
      h.manual || rows.chassis?.url,
      'chassis',
    )
    return
  }
  if (!g) return
  const stop = (label: string, reason: string) => {
    unplaced.add(assetKey)
    report('check', ['gpu', 'board'], label, reason, rows.board?.url || h?.manual, 'board')
  }
  if (!rearPeg(b)) stop('背面显卡插槽待定位', '请选择已登记背面插槽位置和插拔方向的主板。')
  else if (primary && !primary.open && primary.mechanical < (g.mechanical || 16))
    stop('显卡金手指过长', '背面插槽仅容纳 ×' + primary.mechanical + ' 金手指。')
  else if (!point(g.size) || g.size.some((s) => s <= 0))
    stop('缺少显卡外廓', '无法核对背面安装空间，暂不装入。')
  else if ((card?.row ?? rows.gpu)?.product && !point(g.edge?.tip))
    stop('显卡金手指末端待定位', '此显卡缺少金手指末端基准，暂不装入背面插槽。')
}

export function directCardEnvelope(g: GpuInfo, board: BoardInfo | undefined, c: CaseFit, fallback: Triple) {
  const axes: CardPose['axes'] = [
    [1, 0, 0],
    [0, 0, 1],
    [0, -1, 0],
  ]
  const at = c.rearLocks?.gpu?.at || (board && boardTip(board, c.origin))
  const corner = bodyCorner(g, at, axes) || fallback
  return envelope({ corner, axes }, g.size)
}

function seatEnvelope(h: ChassisInfo, c: CaseFit, seat: CardPose, g: GpuInfo) {
  const { size } = g
  seat.corner = bodyCorner(g, seat.at, seat.axes) || seat.corner
  seat.size = size
  c.gpu = envelope(seat, size)
  const { corner, axes } = seat
  const [x, y, z] = axes
  if (h.sideInnerZ && Math.abs(z[2]) > 1e-6) {
    // For oblique cards the closest point on the thickness-zero face
    // need not be the registered bracket corner.
    const plane = z[2] > 0 ? h.sideInnerZ.positive : h.sideInnerZ.negative
    const extreme = z[2] > 0 ? Math.max : Math.min
    const start = corner[2] + extreme(0, x[2] * size[0]) + extreme(0, y[2] * size[1])
    if (Number.isFinite(plane)) seat.depth = Math.max(0, Math.min(h.gpuD ?? Infinity, (plane - start) / z[2]))
  }
}
function crossesPanel(h: ChassisInfo, box?: Bounds) {
  if (!box || !h.sideInnerZ) return false
  const { positive, negative } = h.sideInnerZ
  return (
    (positive != null && box.max[2] > positive + 0.0001) ||
    (negative != null && box.min[2] < negative - 0.0001)
  )
}

// Follow the actual outlet ray. A rear-facing card can exhaust through
// either Z wall or towards a roof/floor for which only outer dimensions
// are known. Keep estimates separate from measured panel clearances.
export function rearPowerAxis(h: ChassisInfo, g: GpuInfo, seat: CardPose) {
  const socket = g.powerSocket
  if (!axis(socket?.out)) return
  let offset: Triple | undefined
  if (point(socket.offset) && PegDatum.is(socket.datum, PegDatum.PEG_TIP)) offset = socket.offset
  else if (point(socket.offset) && PegDatum.is(socket.datum, PegDatum.PEG))
    offset = add(socket.offset, [0, x16Size[1] / 2, 0])
  else if (point(socket.at) && point(g.edge?.tip)) offset = diff(socket.at, g.edge.tip)
  if (!offset) return
  const at = add(seat.at, mapAxis(seat.axes, offset))
  const out = mapAxis(seat.axes, socket.out)
  const up = axis(socket.up) ? mapAxis(seat.axes, socket.up) : undefined
  const limit = gpuOutletLimit(h, at, out)
  if (!limit) return
  const { distance, boundary } = limit
  const end = map3(at, (v, i) => v + distance * out[i])
  return { at, end, up, grade: socket.grade, distance: round(distance), boundary }
}
export function gpuOutletLimit(h: ChassisInfo | undefined, at: number[], out: number[]) {
  if (!h || !point(at) || !axis(out)) return
  let distance = Infinity,
    boundary: string | undefined
  for (const [i, d] of out.entries()) {
    if (Math.abs(d) < 1e-6) continue
    const wall = i === 2 ? h.sideInnerZ?.[d > 0 ? 'positive' : 'negative'] : undefined
    const plane = wall ?? (h.center?.[i] ?? 0) + (Math.sign(d) * (h.size?.[i] ?? NaN)) / 2
    const t = (plane - at[i]!) / d
    if (Number.isFinite(t) && t < distance) {
      distance = t
      boundary = Number.isFinite(wall) ? 'panel' : 'extent'
    }
  }
  if (Number.isFinite(distance)) return { distance, boundary }
}

export function checkRearDirect({
  v,
  fit,
  add: report,
  unplaced,
}: Pick<FitContext, 'v' | 'fit' | 'add' | 'unplaced'>) {
  const { chassis: h, board: b } = v
  const card = fit.expansion?.oriented
  const g = fit.expansion?.gpu || card ? card?.info : v.gpu
  const assetKey = card?.assetKey ?? 'gpu'
  if (!fit.case || !h?.mounts) return
  const c = fit.case,
    m = h.mounts.gpu,
    r = m.rearDirect
  const host = rearPeg(b, c.origin)
  if (!host || !r || !m.at || unplaced.has('board') || rearDirectIssue(m)) {
    if (g) unplaced.add(assetKey)
    return
  }
  const expected = cardAxes(r)
  if (!expected) return
  const delta = diff(host.at, r.at)
  const error = Math.hypot(...delta)
  const rotated = expected.some((a, i) => dot(a, host.axes[i]!) < 0.99999)
  if (rotated || error > 0.5) {
    if (g) unplaced.add(assetKey)
    report(
      'bad',
      ['board', 'chassis', 'gpu'],
      '背面插槽与挡片未对齐',
      (rotated ? '主板与机箱登记的显卡安装方向不同。' : '金手指基准相差 ' + round(error) + ' mm。') +
        '请核对主板版本或切换机箱布局。',
      h.manual,
      'chassis',
    )
    return
  }
  // The opening is a check on the actual board seat, never a second
  // socket. Move the envelope by the same measured offset as the card.
  c.firstSlot = 0
  const seat = (c.rearDirect = {
    ...host,
    cardKey: card?.key,
    corner: add(m.at, delta),
    hostError: round(error),
    capacity: m.slots,
    depth: h.gpuD,
  })
  report(
    'note',
    ['board', 'chassis'],
    '背面直插 · 无转接线',
    '显卡插入主板背面的 PCIe 插槽。背面有 ' + m.slots + ' 个挡片位，正面另有 ' + r.frontSlots + ' 个。',
    h.manual,
  )
  if (!point(g?.size)) return
  seatEnvelope(h, c, seat, g)
  if (
    !unplaced.has(assetKey) &&
    ((seat.depth != null && g.size[2] > seat.depth + 0.0001) || crossesPanel(h, c.gpu))
  ) {
    unplaced.add(assetKey)
    report(
      'bad',
      ['gpu', 'chassis'],
      '背面显卡超出侧板内平面',
      '沿显卡厚度方向可用约 ' +
        (seat.depth == null ? '待核对' : round(seat.depth)) +
        ' mm，当前卡厚 ' +
        g.size[2] +
        ' mm。请核对背板和挡片位置。',
      h.manual,
      'gpu',
    )
  }
}

// Compare the actual card stack at its installed depth with the active
// ribbon. A different bend must reach both mounts and clear every card.
export function chooseRiserRibbon(
  h: ChassisInfo,
  board: BoardInfo,
  origin: Triple,
  mount: RiserSpec['positions'][number],
  cards: {
    info: CardInfo
    seat?: SlotSeat
    tip?: number[]
    lift: number
    window: number
    bracket?: CardBracket
  }[],
) {
  const r = h.mounts?.gpu.riser
  if (!r) return
  const ribbon = r.ribbon
  if (!ribbon || !cards.length) return
  const at = riserHostAt(r.host, boardTip(board, origin))
  if (!at) return
  const shift = diff(at, r.host.at)
  const offset = r.host.follow ? dot(shift, r.host.follow.axis) : 0
  const boxes: Box3[] = []
  for (const { info, seat, tip, lift, bracket } of cards) {
    if (!info.edge || !point(tip) || !point(seat?.at)) continue
    const [x, y, z] = seat.at
    const base = add(origin, [x, -y, z + lift])
    const axis = seat.axis || [1, 0, 0]
    const source = cardAxes({ along: info.edge.along || [1, 0, 0], up: info.edge.up || [0, 1, 0] })
    const target = cardAxes({ along: [axis[0], -axis[1], axis[2]], up: [0, 0, 1] })
    if (!source || !target) continue
    const from = new Matrix3().fromArray(source.flat()).transpose()
    const to = new Matrix3().fromArray(target.flat()).multiply(from)
    const skip = new Set([...(info.fitHidden || []), bracket?.replaces, ...(bracket?.hide || [])])
    for (const part of [...(info.keepouts || []), bracket]) {
      if (!part || skip.has(part.id) || part.kind === 'intake' || !point(part.min) || !point(part.max))
        continue
      const { min, max } = part
      const b = new Box3()
      for (let i = 0; i < 8; i++) {
        const corner = map3(tip, (n, k) => (i & (1 << k) ? max[k] : min[k]) - n)
        b.expandByPoint(new Vector3(...corner).applyMatrix3(to).add(new Vector3(...base)))
      }
      boxes.push(b)
    }
  }
  const follow = r.host.follow
  function clear(ids: string[]) {
    const solids = (h.keepouts || []).filter((p) => ids.includes(p.owner))
    return (
      ids.every((id) => solids.some((p) => p.owner === id)) &&
      solids.every((p) => {
        const delta = follow?.ids.includes(p.owner) ? shift : zero
        const zone = new Box3(new Vector3(...add(p.min, delta)), new Vector3(...add(p.max, delta)))
        return boxes.every((b) => !zone.intersectsBox(b))
      })
    )
  }
  if (clear(ribbon.stock)) return
  const paths = ribbon.paths.filter(
    (p) =>
      Math.abs(p.offset - offset) < 0.01 &&
      cards.some((c) => c.window === p.window) &&
      p.front + p.rear <= ribbon.length + 0.01 &&
      clear([p.owner]),
  )
  const route = paths.find((p) => p.mount === mount.id)
  if (route) {
    // Warn when even one millimetre of handling clearance is unavailable
    // in the measured envelopes. Do not infer a cable manufacturer's bend limit.
    const tight = h.keepouts?.some(
      (p) =>
        p.owner === route.owner &&
        boxes.some((b) =>
          new Box3(new Vector3(...p.min), new Vector3(...p.max)).expandByScalar(1).intersectsBox(b),
        ),
    )
    return { route: { ...route, tight } }
  }
  const alternative = r.positions.find((p) => paths.some((q) => q.mount === p.id))
  const reason = alternative
    ? '当前档位的 PCIe 延长线与扩展卡重叠。请将前置显卡移到「' +
      alternative.label +
      '」，再沿卡身外侧重弯排线。'
    : 'PCIe 延长线与扩展卡重叠。当前主板端位置和卡身组合没有可用的排线走法，请调整转接线或减少扩展卡。'
  return { reason }
}

export function checkRiser({
  v,
  rows,
  fit,
  config,
  add: report,
  unplaced,
}: Pick<FitContext, 'v' | 'rows' | 'fit' | 'config' | 'add' | 'unplaced'>) {
  const { chassis: h, board: b } = v
  const card = fit.expansion?.oriented
  const g = fit.expansion?.gpu || card ? card?.info : v.gpu
  const assetKey = card?.assetKey ?? 'gpu'
  if (!h?.mounts || !fit.case) return
  const issue = riserIssue(h.mounts.gpu)
  if (issue) {
    if (g) unplaced.add(assetKey)
    report('bad', ['gpu', 'chassis'], '转接座未登记完整', issue + '。请切换机箱布局。', h.manual, 'chassis')
    return
  }
  const c = fit.case,
    m = h.mounts.gpu,
    r = m.riser
  const position = riserPosition(h, config)
  const axes = cardAxes(r)
  if (!position || !r || !axes || !m.at) return
  const corner = add(m.at, position.offset)
  const at = add(r.at, position.offset)
  const capacity = m.slots - position.firstSlot
  const seat: RiserFit = (c.riser = {
    ...position,
    cardKey: card?.key,
    owner: r.owner,
    host: r.host,
    face: PegDatum.PEG_TIP,
    axes,
    corner,
    at,
    capacity,
    gen: r.gen,
    lanes: r.lanes,
    depth: h.gpuD,
  })
  c.firstSlot = position.firstSlot
  const show = (level: IssueLevel, label: string, text: string, keys = ['gpu', 'chassis']) =>
    report(level, keys, label, text, position.url || h.manual, 'chassis')
  if (
    fit.expansion?.ribbon &&
    fit.expansion.cards.some(
      (a) => a.place && a.first != null && a.first + 1 === fit.expansion.ribbon?.window,
    ) &&
    !unplaced.has('board')
  ) {
    const q = fit.expansion.ribbon
    seat.ribbon = q.owner
    show(
      'check',
      'PCIe 排线绕过半高卡',
      position.label +
        '，第 ' +
        q.window +
        ' 后窗。主板端排线绕过卡身外缘，再穿入原护套。估算总长 ' +
        round(q.front + q.rear) +
        ' mm，主仓弯曲半径约 ' +
        q.bend +
        ' mm。' +
        (q.tight ? '排线与卡身包络间距不足 1 mm，弯折较紧，不能据此确认实物可装。' : '') +
        '请核对实物余量、折弯限度和外接插头净空。',
      ['chassis', 'aic', 'gpu'],
    )
  }
  if (config.riserMount && config.riserMount !== position.id)
    show('check', '转接座档位已更新', '清单中的档位在此版本不可用，暂用' + position.label + '。')
  show(
    'note',
    '显卡转接 · ' + position.label,
    'PCIe ' +
      r.gen +
      '.0 ×' +
      r.lanes +
      ' 延长线。显卡从第 ' +
      (position.firstSlot + 1) +
      ' 个挡片位开始安装，可用 ' +
      capacity +
      ' 个挡片位。',
  )
  const stop = (label: string, reason: string) => {
    show('check', label, reason, ['chassis', 'board', 'gpu'])
    if (g) unplaced.add(assetKey)
  }
  if (b && !unplaced.has('board')) {
    const tip = boardTip(b, c.origin)
    if (!point(tip)) stop('转接线主板端待定位', '主板缺少 PEG 插槽内的金手指末端坐标，暂不装入显卡。')
    else {
      seat.hostAt = tip
      const at = riserHostAt(r.host, tip)
      if (!at) return
      const translation = diff(at, r.host.at)
      seat.hostError = round(Math.hypot(...diff(tip, at)))
      if (r.host.follow && seat.hostError <= 0.5 && translation.some((n) => Math.abs(n) > 1e-6)) {
        seat.host = { ...r.host, at }
        seat.moves = [...(position.moves || []), { ids: r.host.follow.ids, translation }]
      }
      if (seat.hostError > 0.5)
        stop(
          '转接线与主板插槽未对齐',
          '主板插槽和转接线端点相差 ' + seat.hostError + ' mm。请核对主板版本和排线位置。',
        )
    }
  } else if (g) stop('转接线缺少可用主板', '请选择可装入机箱并有 PEG 定位的主板。')
  if (!g) return
  const primary = fit.expansion?.slots.find((s) => s.id === b?.peg || s.primary)
  if (assetKey === 'gpu' && fit.pegWidth)
    fit.pegWidth = Math.min(
      ...[fit.pegWidth, r.lanes, g.lanes, primary?.lanes].filter(
        (n): n is number => n != null && Number.isInteger(n) && n > 0,
      ),
    )
  if (!point(g.size)) {
    stop('缺少显卡外廓', '无法核对转接座与机箱挡片，暂不装入。')
    return
  }
  seatEnvelope(h, c, seat, g)
  if ((card?.row ?? rows.gpu)?.product && !point(g.edge?.tip) && !unplaced.has(assetKey))
    stop('显卡金手指末端待定位', '当前模型缺少卡边末端基准，无法与转接座配准。请换用已登记该基准的显卡。')
  if (h.gpuD != null && seat.depth != null && g.size[2] <= h.gpuD && g.size[2] > seat.depth + 0.0001) {
    show(
      'bad',
      '转接座到侧板空间不足',
      position.label +
        ' 可用厚度约 ' +
        round(seat.depth) +
        ' mm，显卡厚 ' +
        g.size[2] +
        ' mm。请调整档位或更换显卡。',
    )
    unplaced.add(assetKey)
  } else if (!unplaced.has(assetKey) && crossesPanel(h, c.gpu)) {
    show('bad', '转接显卡超出侧板内平面', '显卡旋转后的外廓越过侧板内面，请核对支架或改用更小的显卡。')
    unplaced.add(assetKey)
  }
}

// Removed pieces must be identical in the viewer, the routing obstacles
// and the offline triangle review. Spare covers stay on the chassis.
export function riserHidden(h: ChassisInfo | null, c?: CaseFit, span = 0) {
  const s = c?.riser
  const r = h?.mounts?.gpu?.riser
  if (!s || !r || !h.mounts) {
    const inactive = r?.folds?.slice(1) || r?.ribbon?.paths?.map((p) => p.owner) || []
    for (const path of r?.host?.follow?.paths || [])
      if (Math.abs(path.offset) >= 1e-5) inactive.push(path.owner)
    return [...new Set(inactive)]
  }
  const hidden = new Set(s.hide)
  if (r.folds) {
    const selected = s.fold && r.folds.includes(s.fold) ? s.fold : r.folds[0]
    for (const owner of r.folds) if (owner !== selected) hidden.add(owner)
  }
  const ribbon = r.ribbon
  if (ribbon) {
    for (const p of ribbon.paths) if (p.owner !== s.ribbon) hidden.add(p.owner)
    if (s.ribbon) for (const id of ribbon.stock) hidden.add(id)
  }
  const host = r.host
  if (host.covers) {
    const d = host.follow ? dot(diff(s.host.at, host.at), host.follow.axis) : 0
    for (const id of host.covers.find((c) => Math.abs(c.offset - d) <= 0.5)?.ids || []) hidden.add(id)
  }
  for (const p of r.positions) for (const id of p.show || []) if (!s.show?.includes(id)) hidden.add(id)
  const follow = host.follow
  if (follow?.paths) {
    const offset = dot(diff(s.host.at, host.at), follow.axis)
    for (const path of follow.paths) {
      if (path.mount === s.id && Math.abs(path.offset - offset) < 1e-5) hidden.delete(path.owner)
      else hidden.add(path.owner)
    }
  }
  const keep = new Set(
    (c.rearLocks?.[s.cardKey ?? 'gpu']?.locks || []).filter((l) => l.seated).flatMap((l) => l.screws),
  )
  for (const id of h.mounts.gpu.covers?.slice(s.firstSlot, s.firstSlot + span).flat() || [])
    if (!keep.has(id)) hidden.add(id)
  return [...hidden]
}
