// A gantry is identified by the case. Adjacent inventory entries (or two
// identical labels) alone do not imply two clear consecutive front openings.
import { PowerPlug } from './specs-power.js'
import {
  BayBridge,
  DriveForm,
  DriveSize,
  LegacyBayFeed,
  driveUsesSas,
  driveUsesSata,
  isEdsff,
  pcieLanes,
  specEntry,
} from './specs-storage.js'
const point = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
const opening = (s) => specEntry(DriveSize, s?.placements, DriveSize.D525)
const vector = (a, b) => a.map((v, i) => v - b[i])
const dot = (a, b) => a.reduce((n, v, i) => n + v * b[i], 0)
const cross = ([x, y, z], [u, v, w]) => [y * w - z * v, z * u - x * w, x * v - y * u]
const frame = (f) =>
  point(f?.at) &&
  point(f.along) &&
  point(f.normal) &&
  Math.abs(Math.hypot(...f.along) - 1) < 1e-4 &&
  Math.abs(Math.hypot(...f.normal) - 1) < 1e-4 &&
  Math.abs(dot(f.along, f.normal)) < 1e-4
// A registered stack must form one straight column. Out-of-plane faces,
// skipped pitches or a reversed middle opening cannot locate a rigid cage.
function column(stack) {
  const first = opening(stack[0])
  if (!frame(first)) return false
  let step
  for (const [i, s] of stack.entries()) {
    const f = opening(s)
    if (!frame(f) || dot(first.along, f.along) < 0.9999 || dot(first.normal, f.normal) < 0.9999) return false
    if (!i) continue
    const delta = vector(f.at, first.at)
    const rise = dot(delta, first.normal)
    step ??= rise
    if (
      !step ||
      Math.abs(rise - i * step) > 0.01 ||
      Math.hypot(
        ...vector(
          delta,
          first.normal.map((v) => v * rise),
        ),
      ) > 0.01
    )
      return false
    for (const pitch of [stack[0].pitch, s.pitch])
      if (pitch && Math.abs(Math.abs(step) - pitch) > 0.01) return false
  }
  return true
}
export function carrierOf(row) {
  const info = row?.info
  if (
    row?.role !== 'bay' ||
    !Number.isInteger(info?.span) ||
    info.span < 1 ||
    info.span > 6 ||
    !Array.isArray(info.trays) ||
    !info.trays.length ||
    info.trays.length > 32 ||
    !info.trays.every((t) => t && Array.isArray(t.bus) && t.bus.length && t.maxHeight > 0)
  )
    return
  return {
    ...info,
    id: row.id,
    name: row.name,
    model: row.brand + ' ' + row.name,
    url: row.url,
    input: DriveSize.D525,
    external: true,
    labels: info.trays.map((t, i) => t.label || '托盘 ' + (i + 1)),
    heights: info.trays.map((t) => t.maxHeight),
    row,
  }
}
export function stackAt(positions, first, span) {
  if (!first || !Number.isInteger(span) || span < 1 || span > 6) return []
  const stack = [first]
  if (span === 1) return stack
  if (!first.stack || !Number.isInteger(first.order)) return []
  for (let n = 1; n < span; n++) {
    const matches = positions.filter(
      (p) => p.group === 'chassis' && p.stack === first.stack && p.order === first.order + n,
    )
    const mate = matches[0]
    if (matches.length !== 1 || !DriveSize.has(mate.formats, DriveSize.D525)) return []
    stack.push(mate)
  }
  return stack
}
// Nominal pitch is the distance between two centre lines. It need not
// equal a bezel aperture. Two individually legal devices may overlap.
export function frontGap(positions, stack, spec, ignoreKey) {
  if (!stack[0]?.stack || !(spec.height > 0) || !column(stack)) return
  const face = opening(stack[0]),
    last = opening(stack.at(-1))
  const center = face.at.map((v, i) => (v + last.at[i]) / 2)
  let nearest
  for (const bay of positions) {
    const neighbor = bay.front
    if (bay.stack !== stack[0].stack || !neighbor || bay.taken === ignoreKey) continue
    const rise = Math.abs(dot(vector(center, neighbor.at), face.normal))
    const gap = rise - (spec.height + neighbor.height) / 2
    if (!nearest || gap < nearest.gap) nearest = { gap, label: bay.label }
  }
  return nearest
}

// Project the same three axes as mountExpansion. A latch may protrude
// past the stop, so the rear face is not necessarily at stop minus depth.
export function carrierBox(spec, seat) {
  if (!spec?.face || !frame(seat)) return
  const size = [spec.width, spec.height, spec.depth]
  if (!point(size) || size.some((n) => n <= 0)) return
  const face = { along: [1, 0, 0], normal: [0, 0, 1], ...spec.face }
  if (!frame(face)) return
  const axes = (f) => [f.along, f.normal, cross(f.along, f.normal)]
  const from = axes(face).map((axis) => dot(face.at, axis)),
    to = axes(seat)
  const bound = (sign) =>
    seat.at.map((base, i) =>
      to.reduce((v, axis, j) => v - axis[i] * from[j] + (sign * Math.abs(axis[i]) * size[j]) / 2, base),
    )
  return { min: bound(-1), max: bound(1) }
}
export function housingHit(box, parts) {
  return (
    box &&
    parts?.find((p) => box.min.every((v, i) => Math.min(box.max[i], p.max[i]) - Math.max(v, p.min[i]) > 1e-6))
  )
}
export function stackCheck(positions, first, spec, ignoreKey) {
  const span = spec?.span ?? 1
  const stack = stackAt(positions, first, span)
  if (!stack.length || stack.length !== span) return '需同一列连续 ' + span + ' 个光驱位'
  for (const [i, seat] of stack.entries()) {
    if (seat.alternatives?.some((id) => stack.some((other) => other.id === id)))
      return seat.label + ' 与相邻盘位共用托架'
    if (seat.taken && seat.taken !== ignoreKey) return seat.label + ' 已由' + seat.by + '占用'
    if (seat.disabled) return seat.label + ' · ' + seat.disabled
    if (spec.external && !seat.external) return seat.label + ' 不能从前面板抽取'
    if (i > 0 && BayBridge.is(seat.bridge, BayBridge.FIXED)) return seat.label + ' 上方有固定隔板'
    if (i > 0 && BayBridge.is(seat.bridge, BayBridge.REMOVABLE) && !seat.bridgeParts?.length)
      return seat.label + ' 缺少隔板拆卸基准'
    if (spec.depth > seat.maxDepth)
      return seat.label + ' 限深 ' + seat.maxDepth + ' mm，设备深 ' + spec.depth + ' mm'
    if (spec.width > seat.maxWidth)
      return seat.label + ' 限宽 ' + seat.maxWidth + ' mm，设备宽 ' + spec.width + ' mm'
    if (seat.allow && !seat.allow.includes(spec.id)) return seat.label + ' 没有适配此转接件的安装孔'
    const height = seat.aperture + (span - 1) * (seat.pitch || 0)
    if (spec.height > height + 1e-6)
      return '开口高 ' + +height.toFixed(3) + ' mm，设备高 ' + spec.height + ' mm'
  }
  if (span > 1 && stack.some(opening) && !column(stack)) return '光驱位的安装面或节距未对齐'
  const neighbor = frontGap(positions, stack, spec, ignoreKey)
  if (neighbor?.gap < -1e-6)
    return '与' + neighbor.label + '的设备高度重叠 ' + +(-neighbor.gap).toFixed(3) + ' mm'
  if (first.cooling?.length) {
    const box = carrierBox(spec, frontSeat(stack, spec))
    const obstruction = first.cooling.find((o) => housingHit(box, o.parts))
    if (obstruction) return '与' + obstruction.label + '的安装包络相交，请调整散热部件位置'
  }
}
export function frontSeat(stack, spec) {
  if (!column(stack) || !point(spec.face?.at)) return
  const start = opening(stack[0]),
    end = opening(stack.at(-1))
  const hide = stack.flatMap((s, i) => [
    ...(opening(s).hide || []),
    ...(s.donor?.hide || []),
    ...(i ? s.bridgeParts || [] : []),
  ])
  const show = stack.flatMap((s) => opening(s).show || [])
  const at = start.at.map((v, i) => (v + end.at[i]) / 2)
  return { ...start, at, hide, show }
}
export function trayLink(adapter, i, seat) {
  const tray = adapter.spec?.trays?.[i]
  if (!tray) return seat
  const bank = adapter.spec.banks?.find((b) => b.id === tray.bank)
  return {
    ...seat,
    bus: tray.bus,
    formats: [tray.format || adapter.spec.output],
    tray,
    bank,
    maxDepth: tray.maxDepth,
    heights: tray.heights,
    location: adapter.label + ' · ' + seat.location,
    note: [tray.note, bank?.label].filter(Boolean).join(' · '),
  }
}
function driveLanes({ row: { info } }) {
  if (driveUsesSata(info) || driveUsesSas(info)) return 0
  // The existing U.2/U.3 and EDSFF banks budget x4 per drive when no
  // explicit link width is registered. They still need a host-path check.
  if (!DriveForm.has([DriveForm.U2, DriveForm.U3], info.form) && !isEdsff(info.form)) return 0
  return pcieLanes(info.bus) ?? 4
}
function bayFeed(type) {
  return LegacyBayFeed.is(type, LegacyBayFeed.MOLEX) ? PowerPlug.PERIPHERAL4 : PowerPlug.of(type)
}
export function backplaneBudget(adapters, units, v, rows, add) {
  const use = [],
    power = new Map()
  const countFeed = (type, count) => {
    const plug = bayFeed(type)
    // Preserve the printed name for the budget. Unknown plug types never
    // claim a PSU accessory even if an identical string occurs there.
    const key = plug ?? type
    const feed = power.get(key) ?? { type, plug, used: 0 }
    feed.used += count
    power.set(key, feed)
  }
  for (const a of adapters) {
    if (a.reason || !a.spec) continue
    if (!a.spec.row) {
      if (a.spec.molex) countFeed(PowerPlug.PERIPHERAL4, a.spec.molex)
      continue
    }
    for (const p of a.spec.power || [])
      if (p.type && Number.isInteger(p.count) && p.count > 0) countFeed(p.type, p.count)
    const active = units.filter((u) => u.position?.startsWith('rack/' + a.key + '/'))
    for (const bank of a.spec.banks || []) {
      const drives = active.filter(
        (u) => a.spec.trays[Number(u.position.split('/').pop()) - 1]?.bank === bank.id,
      )
      if (!drives.length) continue
      const lanes = drives.reduce((sum, u) => sum + driveLanes(u), 0)
      const shortage = lanes > bank.lanes
      const detail = bank.label + ' · ' + drives.length + ' 盘' + (lanes ? ' · 目标 PCIe ×' + lanes : '')
      const sas = drives.some((u) => driveUsesSas(u.row.info))
      const note = shortage
        ? '所需 PCIe 带宽超过背板通道。'
        : sas
          ? 'SAS 盘需可用的 SAS 或三模控制器。'
          : lanes
            ? '逐盘核对 PCIe 主机端、分拆与线束，不把物理插合计作已联机。'
            : '核对背板到主机端的数据线、方向与接口。'
      add(
        shortage ? 'bad' : 'check',
        ['bay', 'second', 'board', ...(drives.some((u) => u.role === 'drive') ? ['drive'] : [])],
        a.label + ' · ' + detail,
        note,
        a.spec.url,
        'bay',
      )
      for (const u of drives)
        u.link = (DriveForm.of(u.row.info.form) ?? u.row.info.form) + ' → ' + bank.label + ' · 主机端待核'
      use.push({
        key: a.key,
        bank: bank.id,
        label: bank.label,
        drives: drives.map((u) => u.key),
        lanes,
        max: bank.lanes,
        shortage,
      })
    }
  }
  // Only count connectors explicitly inventoried at the cable ends.
  // An EPS-shaped upstream socket need not have CPU pin assignment.
  const budget = []
  for (const { type, plug, used } of power.values()) {
    const peripheral = PowerPlug.is(plug, PowerPlug.PERIPHERAL4)
    const supply =
      specEntry(PowerPlug, v.psu?.accessoryPlugs, plug) ??
      (peripheral
        ? (specEntry(LegacyBayFeed, v.psu?.accessoryPlugs, LegacyBayFeed.MOLEX) ?? v.psu?.molex)
        : undefined)
    const max = Number.isInteger(supply) && supply >= 0 ? supply : null
    const level = max == null ? 'check' : used > max ? 'bad' : 'note'
    const label = peripheral ? '大 4 针供电' : type + ' 背板供电'
    add(
      level,
      ['bay', 'psu', 'second'],
      label + ' ×' + used,
      (max == null ? '电源可用线束数量待核对。' : '可用 ' + max + ' 个。') +
        '请按背板说明核对针脚定义，不能按外形混插。',
      rows.psu?.url,
      'bay',
    )
    budget.push({ label, used, max, level })
  }
  return { use, budget }
}
