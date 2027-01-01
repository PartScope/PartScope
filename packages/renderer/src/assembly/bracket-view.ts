import type { PsuMount, PsuPosition, MountedChassis, Triple, ChassisInfo } from '@partscope/fit/types'
// Floor and roof supports disappear edge-on in a back elevation. Look from
// the PSU side of the seat, clear of the nearest end wall. Keep the direction
// in the chassis coordinate system until the active profile rotates the scene.
export function traySightline(seat?: PsuMount, position?: PsuPosition): Triple | null {
  const into = position?.into ?? seat?.into
  if (position?.viewAxis || !seat?.at || !into || !(Math.abs(into?.[1]) > 0.98)) return null
  const [x, , z] = seat.at
  return [-Math.sign(x) * 0.34, into[1], z < 0 ? -0.82 : 0.82]
}

export function bracketOwners(
  chassis: { mounts: Pick<MountedChassis['mounts'], 'psu'>; groups?: ChassisInfo['groups'] },
  position?: PsuPosition,
) {
  const seat = chassis.mounts.psu
  const parts = new Set(
    (seat.inspect ?? []).filter((id) => typeof id === 'string').map((id) => id.toLowerCase()),
  )
  if (traySightline(seat, position)) {
    // Some kits list the panel to remove and the tray screws, but omit the
    // tray itself. Never let either side panel obscure that inspection.
    for (const id of [...(chassis.groups?.open || []), ...(chassis.groups?.back || [])])
      parts.delete(id.toLowerCase())
    if (seat.owner) parts.add(seat.owner.toLowerCase())
  }
  return parts
}
