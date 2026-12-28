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

// A slide is registered in the active tray frame. The reference PCB edge
// includes the designer's stock gap. Only excess board width consumes travel.
export function boardSlideMoves(h, board) {
  const width = Math.max(board?.w || 0, board?.mount?.width || 0)
  if (!Number.isFinite(width) || width <= 0 || !Array.isArray(h?.boardSlides)) return []
  const moves = []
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
    const requested = Math.max(0, width - baseWidth)
    const offset = Math.min(requested, travel)
    moves.push({
      id: slide.id,
      label: slide.label,
      source: slide.source,
      width,
      travel,
      offset,
      limited: requested > travel + 1e-4,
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
