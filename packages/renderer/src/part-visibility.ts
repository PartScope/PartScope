import type { ProfilePart } from '@partscope/fit/types'

interface GroupsProfile {
  parts: ProfilePart[]
  pick?: Record<string, string>
  shots?: Record<string, { main?: { lit?: string[]; frame?: string | string[] } }>
}
type PartGroups = ReturnType<typeof partGroups>
// The catalog indexes annotations. The renderer indexes physical mesh owners.
// A component can have its own row as well as a click shortcut to a larger
// assembly. Keep the physical row authoritative, never infer from a camera frame.
export function partGroups(def: GroupsProfile, components: { id: string; role?: string }[]) {
  const indexes = new Map(def.parts.map((p, i) => [p.id, i]))
  const owners = def.parts.map((): string[] => [])
  const target = new Map<string, number>()
  for (const part of components) {
    const alias = def.pick?.[part.id]
    const i =
      indexes.get(part.id) ??
      (alias === undefined ? undefined : indexes.get(alias)) ??
      (part.role === undefined ? undefined : indexes.get(part.role))
    if (i === undefined) continue
    owners[i]?.push(part.id)
    target.set(part.id, i)
  }
  const members = def.parts.map(({ id, kind, members }, i) => {
    if (owners[i]?.length) return [i]
    // A mounting pattern can list the PCB for registration. It is not the PCB.
    if (kind === 'mounts' || kind === 'ioBack') return []
    const ids = members && members.length > 1 ? members : def.shots?.[id]?.main?.lit || []
    return [...new Set(Array.from(ids, (k) => target.get(k)).filter((j) => j !== undefined))]
  })
  return { members, owners, indexes, target }
}

// Several labels on procedural parts can share the very same Object3D.
export function pinGroups(pins: { p?: object }[]) {
  const owners = new Map<object, number>()
  return pins.map(({ p }, i) => {
    if (!p) return []
    const owner = owners.get(p) ?? i
    owners.set(p, owner)
    return [owner]
  })
}

export function hiddenOwners(groups: Pick<PartGroups, 'owners'>, indices?: number[]) {
  const ids = new Set<string>()
  for (const index of indices || []) for (const id of groups.owners[index] || []) ids.add(id)
  return ids
}

export function hiddenLabels(groups: Pick<PartGroups, 'members'>, indices?: number[]) {
  const hidden = new Set(indices)
  groups.members.forEach((members, i) => {
    if (members.length && members.every((j) => hidden.has(j))) hidden.add(i)
  })
  return hidden
}

export function pickedPart(
  groups: Pick<PartGroups, 'target' | 'indexes'>,
  aliases: GroupsProfile['pick'],
  hidden: Set<number>,
  id?: string,
) {
  if (!id) return -1
  const physical = groups.target.get(id)
  if (physical !== undefined && hidden.has(physical)) return -1
  const alias = aliases?.[id]
  const shortcut = alias === undefined ? undefined : groups.indexes.get(alias)
  return shortcut !== undefined && !hidden.has(shortcut) ? shortcut : (physical ?? -1)
}
