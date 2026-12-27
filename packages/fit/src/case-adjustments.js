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
    if (ids.length) clean.removedTrays = ids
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
export function adjustChassis(source, config, occupied, add) {
  const hub = source.fanHub,
    range = hub?.adjustment
  if (!range && !source.removable?.length) return source
  const clean = chassisSettings(config)
  const removed = [],
    disabled = new Set(),
    moves = []
  const selected = new Set(clean.removedTrays)
  for (const item of source.removable || []) {
    if (!selected.has(item.id)) continue
    if (item.bays.some((id) => occupied.has('case/' + id))) {
      add(
        'check',
        ['chassis', 'second'],
        '保留已用盘托',
        item.label + ' 仍有设备。先移走设备，再取下托盘。',
        item.source,
      )
      continue
    }
    removed.push(item)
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
      control: translated(hub.control),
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
