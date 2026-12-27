// The host plug stays in the board. The remote socket, bracket and alternate
// ribbon follow a chassis setting, including when the card has been removed.
import { Box3, Matrix3, Vector3 } from 'three'
import { OBB } from 'three/addons/math/OBB.js'
const point = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
const axis = (p) => point(p) && Math.abs(Math.hypot(...p) - 1) < 1e-4
const owner = (k) => typeof k === 'string' && /^[a-z0-9_.:-]{1,96}$/i.test(k)
const group = (a) => a == null || (Array.isArray(a) && a.length <= 512 && a.every(owner))
const add = (a, b) => a.map((x, i) => x + b[i])
const diff = (a, b) => a.map((x, i) => x - b[i])
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0)
const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a]
const unit = (a) => a.map((x) => x / Math.hypot(...a))
const round = (x) => +x.toFixed(3)
const zero = [0, 0, 0]
const mapAxis = (axes, p) => zero.map((_, i) => axes.reduce((v, a, j) => v + a[i] * p[j], 0))

// Also guard already-installed packages that did not pass through the current
// workshop parser. A bare 'riser' flag must not enable direct insertion.
export function riserIssue(gpu) {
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
  if (!axis(r.along) || !axis(r.up) || Math.abs(dot(r.along, r.up)) > 1e-4)
    return '转接座的长度轴与插拔轴需要相互正交的单位向量'
  if (
    (r.face ?? 'pegTip') !== 'pegTip' ||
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
  if (
    gpu.covers != null &&
    (!Array.isArray(gpu.covers) ||
      gpu.covers.length !== gpu.slots ||
      gpu.covers.some((cover) => !Array.isArray(cover) || !group(cover)))
  )
    return '转接座的挡片组与机箱槽位不一致'
  const ids = new Set()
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
    if (!Number.isInteger(p.firstSlot) || p.firstSlot < 0 || p.firstSlot >= gpu.slots)
      return p.label + ' 的起始挡片超出机箱槽位'
    if (
      !group(p.show) ||
      !group(p.hide) ||
      p.show?.some((id) => p.hide?.includes(id)) ||
      p.hide?.includes(r.owner) ||
      p.hide?.includes(r.host.owner)
    )
      return p.label + ' 的转接件拆装冲突'
    if (p.moves != null && (!Array.isArray(p.moves) || p.moves.length > 64))
      return p.label + ' 的转接座位移无效'
    const moved = new Map()
    for (const move of p.moves || []) {
      if (!point(move?.translation) || !move.ids?.length || !group(move.ids))
        return p.label + ' 的转接座位移缺少实体或坐标'
      for (const id of move.ids) {
        if (moved.has(id) || p.hide?.includes(id) || id === r.host.owner)
          return p.label + ' 的移动件冲突或包含主板端 · ' + id
        moved.set(id, move.translation)
      }
    }
    if (Math.hypot(...diff(moved.get(r.owner) || zero, p.offset)) > 0.001)
      return p.label + ' 的转接座实体与金手指定位点位移不一致'
  }
}

export function registeredCase(h) {
  return !!h?.mounts && (h.layout === 'direct' || (h.layout === 'riser' && !riserIssue(h.mounts.gpu)))
}

// A merged, lightweight chassis cannot move its socket independently.
// Require the full owner set or ask the assembly loader for the original.
export function riserOwners(h) {
  if (h?.layout !== 'riser' || !registeredCase(h)) return []
  const { riser: r, covers } = h.mounts.gpu
  return [
    ...new Set([
      r.owner,
      r.host.owner,
      ...(covers?.flat() || []),
      ...r.positions.flatMap((p) => [
        ...(p.show || []),
        ...(p.hide || []),
        ...(p.moves || []).flatMap((m) => m.ids),
      ]),
    ]),
  ]
}

export function riserPosition(h, config) {
  if (h?.layout !== 'riser') return
  const positions = h.mounts?.gpu?.riser?.positions
  if (!Array.isArray(positions)) return
  return positions.find((p) => p.id === config?.riserMount) || positions[0]
}

// The case supplies a nominal envelope corner independently from the exact
// edge seat. Project all three signed axes, including for oblique mounts.
function envelope({ corner, axes }, size) {
  const extent = zero.map((_, i) => axes.reduce((v, a, j) => v + Math.abs(a[i]) * size[j], 0))
  const center = add(
    corner,
    mapAxis(
      axes,
      size.map((x) => x / 2),
    ),
  )
  return { min: center.map((x, i) => x - extent[i] / 2), max: center.map((x, i) => x + extent[i] / 2) }
}

// The broad-phase world box also contains air at an oblique installation.
// Keep a single oriented body for checks against the PSU and fan frames.
export function riserOverlaps(c, other, tolerance = 0) {
  const { axes, size } = c.riser
  const center = new Vector3(...c.gpu.min).lerp(new Vector3(...c.gpu.max), 0.5)
  const card = new OBB(center, new Vector3(...size).multiplyScalar(0.5), new Matrix3().fromArray(axes.flat()))
  const half = other.size && other.axes && new Vector3(...other.size).multiplyScalar(0.5).subScalar(tolerance)
  if (half)
    return card.intersectsOBB(
      new OBB(new Vector3(...other.center), half, new Matrix3().fromArray(other.axes.flat())),
    )
  const bounds = new Box3(new Vector3(...other.min), new Vector3(...other.max)).expandByScalar(-tolerance)
  return !bounds.isEmpty() && card.intersectsBox3(bounds)
}

function boardTip(b, origin) {
  const f = b?.rules?.frame
  const seat =
    f?.seats?.[b.expansionSlots?.find((s) => s.primary)?.id ?? b.mount?.peg?.id] || f?.seats?.[b.peg]
  if (!point(seat?.at)) return
  const [x, y, z] = seat.at
  if (!f.turns || f.pciSpace === 'installed') return add(origin, [x, -y, z])
  const angle = (f.turns * Math.PI) / 2,
    c = Math.cos(angle),
    s = Math.sin(angle)
  const dx = x - b.w / 2,
    dy = b.h / 2 - y
  return add(origin, [b.w / 2 + dx * c - dy * s, -b.h / 2 + dx * s + dy * c, z])
}

export function checkRiser({ v, rows, fit, config, add: report, unplaced }) {
  const { chassis: h, board: b, gpu: g } = v
  const c = fit.case,
    m = h.mounts.gpu,
    r = m.riser
  const position = riserPosition(h, config)
  const x = unit(r.along),
    z = unit(cross(x, r.up))
  const axes = [x, cross(z, x), z]
  const corner = add(m.at, position.offset)
  const at = add(r.at, position.offset)
  const capacity = m.slots - position.firstSlot
  const seat = (c.riser = {
    ...position,
    owner: r.owner,
    host: r.host,
    face: 'pegTip',
    axes,
    corner,
    at,
    capacity,
    gen: r.gen,
    lanes: r.lanes,
    depth: h.gpuD,
  })
  c.firstSlot = position.firstSlot
  const show = (level, label, text, keys = ['gpu', 'chassis']) =>
    report(level, keys, label, text, position.url || h.manual, 'chassis')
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
  const stop = (label, reason) => {
    show('check', label, reason, ['chassis', 'board', 'gpu'])
    if (g) unplaced.add('gpu')
  }
  if (b && !unplaced.has('board')) {
    const tip = boardTip(b, c.origin)
    if (!point(tip)) stop('转接线主板端待定位', '主板缺少 PEG 插槽内的金手指末端坐标，暂不装入显卡。')
    else {
      seat.hostAt = tip
      seat.hostError = round(Math.hypot(...diff(tip, r.host.at)))
      if (seat.hostError > 0.5)
        stop(
          '转接线与主板插槽未对齐',
          '主板插槽和转接线端点相差 ' + seat.hostError + ' mm。请核对主板版本和排线位置。',
        )
    }
  } else if (g) stop('转接线缺少可用主板', '请选择可装入机箱并有 PEG 定位的主板。')
  if (!g) return
  const primary = fit.expansion?.slots.find((s) => s.id === b?.peg || s.primary)
  if (fit.pegWidth)
    fit.pegWidth = Math.min(
      ...[fit.pegWidth, r.lanes, g.lanes, primary?.lanes].filter((n) => Number.isInteger(n) && n > 0),
    )
  if (!point(g.size)) {
    stop('缺少显卡外廓', '无法核对转接座与机箱挡片，暂不装入。')
    return
  }
  seat.size = g.size
  c.gpu = envelope(seat, g.size)
  if (h.sideInnerZ && Math.abs(z[2]) > 1e-6) {
    // The nearest point on the thickness-zero face may be a different
    // corner from the registered rear datum on a sloping graphics card.
    const plane = z[2] > 0 ? h.sideInnerZ.positive : h.sideInnerZ.negative
    const extreme = z[2] > 0 ? Math.max : Math.min
    const start = corner[2] + extreme(0, x[2] * g.size[0]) + extreme(0, axes[1][2] * g.size[1])
    if (Number.isFinite(plane)) seat.depth = Math.max(0, Math.min(h.gpuD, (plane - start) / z[2]))
  }
  if (rows.gpu.product && !point(g.edge?.tip) && !unplaced.has('gpu'))
    stop('显卡金手指末端待定位', '当前模型缺少卡边末端基准，无法与转接座配准。请换用已登记该基准的显卡。')
  if (g.size[2] <= h.gpuD && g.size[2] > seat.depth + 0.0001) {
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
    unplaced.add('gpu')
  } else if (
    !unplaced.has('gpu') &&
    h.sideInnerZ &&
    (c.gpu.max[2] > h.sideInnerZ.positive + 0.0001 || c.gpu.min[2] < h.sideInnerZ.negative - 0.0001)
  ) {
    show('bad', '转接显卡超出侧板内平面', '显卡旋转后的外廓越过侧板内面，请核对支架或改用更小的显卡。')
    unplaced.add('gpu')
  }
}

// Removed pieces must be identical in the viewer, the routing obstacles
// and the offline triangle review. Spare covers stay on the chassis.
export function riserHidden(h, c, span = 0) {
  const s = c?.riser
  if (!s) return []
  const hidden = new Set(s.hide)
  for (const p of h.mounts.gpu.riser.positions)
    for (const id of p.show || []) if (!s.show?.includes(id)) hidden.add(id)
  const keep = new Set((c.rearLocks?.gpu?.locks || []).filter((l) => l.seated).flatMap((l) => l.screws))
  for (const id of h.mounts.gpu.covers?.slice(s.firstSlot, s.firstSlot + span).flat() || [])
    if (!keep.has(id)) hidden.add(id)
  return [...hidden]
}
