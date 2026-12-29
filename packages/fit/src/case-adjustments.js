import { atxBranch, PowerPlug, wireClearance } from './specs-power.js'

// Optional chassis fittings use the same installed coordinate frame as
// fan seats, tray windows and PSU sockets. Only package-issued IDs can move.
export function chassisSettings(value) {
  const clean = {}
  if (!value?.chassis) return clean
  if (Array.isArray(value.removedTrays)) {
    const ids = [
      ...new Set(
        value.removedTrays
          .slice(0, 64)
          .filter((id) => typeof id === 'string' && /^[a-zA-Z0-9_.:-]{1,96}$/.test(id)),
      ),
    ]
    if (ids.length || !value.removedTrays.length) clean.removedTrays = ids
  }
  if (Array.isArray(value.slideOffsets)) {
    const offsets = new Map()
    for (const row of value.slideOffsets.slice(0, 16)) {
      if (!Array.isArray(row) || row.length !== 2) continue
      const [id, n] = row
      if (
        typeof id === 'string' &&
        /^[a-zA-Z0-9_.:-]{1,96}$/.test(id) &&
        Number.isFinite(n) &&
        n >= 0 &&
        n <= 5000
      )
        offsets.set(id, +n.toFixed(2))
    }
    if (offsets.size) clean.slideOffsets = [...offsets]
  }
  const v = value.hubOffset
  if (
    Array.isArray(v) &&
    v.length === 3 &&
    v.every((n) => Number.isFinite(n) && Math.abs(n) <= 5000) &&
    v.some(Boolean)
  )
    clean.hubOffset = v.map((n) => +n.toFixed(2))
  return clean
}
export function adjustChassis(source, config, occupied, add, power) {
  const hub = source.fanHub,
    range = hub?.adjustment
  if (!range && !source.removable?.length) return source
  const clean = chassisSettings(config)
  const removed = [],
    disabled = new Set(),
    moves = []
  const selected = new Set(clean.removedTrays)
  for (const item of source.removable || []) {
    const reserve = item.cableClearance
    const automatic =
      !clean.removedTrays && reserve && reserve.mount === power?.mount && power.depth > reserve.bodyLimit
    if (!automatic && !selected.has(item.id)) continue
    if (item.bays.some((id) => occupied.has('case/' + id))) {
      if (automatic) continue
      add(
        'check',
        ['chassis', 'second'],
        '保留已用盘托',
        item.label + ' 仍有设备。先移走设备，再取下托盘。',
        item.source,
      )
      continue
    }
    removed.push(automatic ? { ...item, forCable: true } : item)
    for (const id of item.bays) disabled.add(id)
  }
  const result = { ...source, caseParts: { removed, moves } }
  if (removed.length) {
    add(
      'note',
      ['chassis'],
      '取下 ' + removed.length + ' 个空盘托',
      removed.map((q) => q.label).join('、') + '。拆下后不占走线空间，可在机箱选项中装回。',
      removed[0].source,
    )
    if (source.storage)
      result.storage = {
        ...source.storage,
        bays: source.storage.bays.map((b) => (disabled.has(b.id) ? { ...b, detached: true } : b)),
      }
  }
  if (range) {
    const vector = (clean.hubOffset || [0, 0, 0]).map((n, i) =>
      Math.max(range.min[i], Math.min(range.max[i], n)),
    )
    const translated = (p) => p && { ...p, at: p.at.map((v, i) => v + vector[i]) }
    result.fanHub = {
      ...hub,
      ports: hub.ports.map(translated),
      control: {
        ...translated(hub.control),
        ...(hub.control.fixed && {
          fixed: hub.control.fixed.map((p) => p.map((x, i) => x + vector[i])),
        }),
      },
      power: translated(hub.power),
      offset: vector,
    }
    if (vector.some(Boolean)) {
      moves.push({ ids: range.owners, translation: vector })
      add(
        'note',
        ['chassis', 'fan'],
        '集线器移位',
        hub.label + ' 相对初始位置平移 ' + vector.join(' / ') + ' mm。插座、障碍与指引随动。',
        range.source,
      )
    }
  }
  return result
}

// Reserve one pass through a declared ATX window at the connector row.
// The cable solver still checks both branches and their actual bend limits.
// Work in signed slide coordinates; diagonal rails have no 2D gate model.
function harnessTravel(h, board, slide, power) {
  const seat = h.mounts?.board?.at
  const port = board.headers?.find((p) => PowerPlug.is(p.type, PowerPlug.ATX) && p.pins === 24)
  const d = slide.axis.findIndex((x, i) => i < 2 && Math.abs(x) > 0.999999)
  if (!seat || !power || !port?.at || d < 0 || !h.routing?.patterns?.length) return 0
  const sign = Math.sign(slide.axis[d]),
    cross = 1 - d
  const plug = [seat[0] + port.at[0], seat[1] - port.at[1]]
  const span = 2 * (atxBranch(power, 0).radius + wireClearance)
  if (!Number.isFinite(span) || span <= 0) return 0
  const ids = new Set(h.routing.patterns.filter((p) => p.family === 'atx').flatMap((p) => p.via))
  let best = Infinity
  for (const zone of h.routing.zones || []) {
    if (!ids.has(zone.id) || zone.role !== 'window' || zone.axis !== 2) continue
    const { at, size } = zone.gate || zone
    if (!at || !size || size[d] < span || 2 * Math.abs(at[cross] - plug[cross]) + span > size[cross]) continue
    const start = at[d] * sign - size[d] / 2,
      end = start + size[d]
    if (end < plug[d] * sign) continue
    let edge = Infinity
    for (const box of h.keepouts || []) {
      if (
        !slide.owners.includes(box.owner) ||
        box.max[2] <= seat[2] ||
        box.min[cross] > plug[cross] + span / 2 ||
        box.max[cross] < plug[cross] - span / 2
      )
        continue
      const face = sign > 0 ? box.min[d] : -box.max[d]
      if (face + box.max[d] - box.min[d] <= start || face >= end) continue
      edge = Math.min(edge, face)
    }
    best = Math.min(best, Math.max(0, Math.ceil(start + span - edge)))
  }
  return Number.isFinite(best) ? best : 0
}

// The PCB imposes a hard travel minimum. An explicit rail position may
// override the wire allowance but cannot drive a cover into a wider board.
export function boardSlideMoves(h, board, power, config) {
  const width = Math.max(board?.w || 0, board?.mount?.width || 0)
  if (!Number.isFinite(width) || width <= 0 || !Array.isArray(h?.boardSlides)) return []
  const moves = []
  const chosen = new Map(chassisSettings(config).slideOffsets)
  for (const slide of h.boardSlides.slice(0, 16)) {
    const { axis, owners, travel, baseWidth } = slide ?? {}
    if (
      !Array.isArray(axis) ||
      axis.length !== 3 ||
      !axis.every(Number.isFinite) ||
      Math.abs(Math.hypot(...axis) - 1) > 1e-4 ||
      !Array.isArray(owners) ||
      !owners.length ||
      ![travel, baseWidth].every((n) => Number.isFinite(n) && n > 0 && n <= 5000)
    )
      continue
    const minimum = Math.max(0, width - baseWidth)
    const allowance = harnessTravel(h, board, slide, power)
    const manual = chosen.has(slide.id)
    const requested = Math.max(minimum, chosen.get(slide.id) ?? allowance)
    const offset = Math.min(requested, travel)
    moves.push({
      id: slide.id,
      label: slide.label,
      source: slide.source,
      width,
      travel,
      offset,
      manual,
      minimum: Math.min(travel, minimum),
      allowance,
      automatic: Math.min(travel, Math.max(minimum, allowance)),
      limited: requested > travel + 1e-4 || (manual && chosen.get(slide.id) < minimum - 1e-4),
      ids: owners,
      translation: axis.map((n) => n * offset),
    })
  }
  return moves
}

// Early envelope checks run before the scene graph exists. Keep their input
// immutable, since rendering and cable routing apply caseMatrices separately.
export function slideKeepouts(keepouts, moves) {
  if (!moves?.length) return keepouts
  const shifts = new Map()
  for (const move of moves) for (const id of move.ids) shifts.set(id, move.translation)
  return keepouts.map((s) => {
    const shift = shifts.get(s.owner)
    if (!shift) return s
    const translate = (a) => a.map((x, i) => x + shift[i])
    return { ...s, min: translate(s.min), max: translate(s.max) }
  })
}
