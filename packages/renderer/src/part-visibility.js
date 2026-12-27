// The catalog indexes annotations. The renderer indexes physical mesh owners.
// A component can have its own row as well as a click shortcut to a larger
// assembly. Keep the physical row authoritative, never infer from a camera frame.
export function partGroups(def, components) {
  const indexes = new Map(def.parts.map((p, i) => [p.id, i]))
  const owners = def.parts.map(() => [])
  const target = new Map()
  for (const part of components) {
    const i = indexes.get(part.id) ?? indexes.get(def.pick?.[part.id]) ?? indexes.get(part.role)
    if (i === undefined) continue
    owners[i].push(part.id)
    target.set(part.id, i)
  }
  const members = def.parts.map(({ id, kind, members }, i) => {
    if (owners[i].length) return [i]
    // A mounting pattern can list the PCB for registration. It is not the PCB.
    if (kind === 'mounts' || kind === 'ioBack') return []
    const ids = members?.length > 1 ? members : def.shots?.[id]?.main?.lit || []
    return [...new Set(Array.from(ids, (k) => target.get(k)).filter((j) => j !== undefined))]
  })
  return { members, owners, indexes, target }
}

// Several labels on procedural parts can share the very same Object3D.
export function pinGroups(pins) {
  const owners = new Map()
  return pins.map(({ p }, i) => {
    if (!p) return []
    if (!owners.has(p)) owners.set(p, i)
    return [owners.get(p)]
  })
}

export function hiddenOwners(groups, indices) {
  const ids = new Set()
  for (const index of indices || []) for (const id of groups.owners[index] || []) ids.add(id)
  return ids
}

export function hiddenLabels(groups, indices) {
  const hidden = new Set(indices)
  groups.members.forEach((members, i) => {
    if (members.length && members.every((j) => hidden.has(j))) hidden.add(i)
  })
  return hidden
}

export function pickedPart(groups, aliases, hidden, id) {
  if (!id) return -1
  const physical = groups.target.get(id)
  if (hidden.has(physical)) return -1
  const shortcut = groups.indexes.get(aliases?.[id])
  return shortcut !== undefined && !hidden.has(shortcut) ? shortcut : (physical ?? -1)
}
