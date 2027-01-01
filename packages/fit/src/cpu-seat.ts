import { map3 } from './axes.ts'
import type { Box3 } from 'three'
import type { BoardInfo, CpuInfo, ModelComponent, ModelData, ModelProfile } from './types.ts'
import { CpuSocket } from './specs-platform.ts'

// All Z dimensions use the package's local millimetre frame. The lowest
// object can be a capacitor inside the socket void, not a signal contact.
export function packagePlanes(cpu?: Pick<CpuInfo, 'contactZ' | 'ihsZ'>) {
  const { contactZ, ihsZ } = cpu || {}
  if (contactZ == null || ihsZ == null || !Number.isFinite(contactZ) || !Number.isFinite(ihsZ)) return
  const height = ihsZ - contactZ
  if (height <= 0 || height > 20) return
  return { contactZ, ihsZ, height }
}

// Contact crest relative to the socket owner's *bounds*. Do not transfer
// offsets between unrelated sockets just because the marketing name matches.
export function seatOffset(board?: BoardInfo, part?: ModelComponent) {
  const explicit = board?.rules?.frame?.contactOffset
  if (explicit != null && Number.isFinite(explicit)) return explicit
  const socket = part || board?.mount?.cpu
  const size = socket && ('size' in socket ? socket.size : map3(socket.max, (x, i) => x - socket.min[i]))
  // Shared am5-seat.ts mould. Corner stops end at 4.81 mm. The tips
  // contact the lands at 3.46 mm. The aligned E2-contacts owner already
  // ends exactly at the crowns of its 4710 springs.
  if (
    CpuSocket.is(board?.socket, CpuSocket.AM5) &&
    socket?.id === 'AM5' &&
    [51, 52.5, 4.77].every((v, i) => Math.abs((size?.[i] ?? NaN) - v) < 0.005)
  )
    return 3.46 - 4.81
  // Shared 1851 socket fixture in either orientation. 1,851 spring
  // crests at -0.85061 mm relative to the frame, measured in its GLB.
  if (
    CpuSocket.is(board?.socket, CpuSocket.LGA1851) &&
    socket?.id === 'LGA1851' &&
    size &&
    Math.abs(Math.min(size[0], size[1]) - 42.86) < 0.005 &&
    Math.abs(Math.max(size[0], size[1]) - 49.27) < 0.005 &&
    Math.abs(size[2] - 3.225) < 0.005
  )
    return -0.85061
  return 0
}

// Package key orientation in the board-local frame. The viewer and the
// independent pad fixture must apply this same mounting transform.
export function packageTurn(board: BoardInfo) {
  const angle = board?.rules?.packageTurnDeg
  if (angle != null && [0, 90, 180, 270].includes(angle)) return (angle * Math.PI) / 180
  return board?.rules?.rotatePackage ? Math.PI / 2 : 0
}

// A carrier can extend well beyond the package. The contact datum belongs
// to the land array, independent of the tab, rails and outer bounding box.
export function packageXY(cpu: Pick<CpuInfo, 'contactXY'> | undefined, bounds?: Box3) {
  const p = cpu?.contactXY
  if (p == null) return [0, 0]
  if (
    !Array.isArray(p) ||
    p.length !== 2 ||
    !p.every(Number.isFinite) ||
    (bounds && (p[0] < bounds.min.x || p[0] > bounds.max.x || p[1] < bounds.min.y || p[1] > bounds.max.y))
  )
    throw Error('处理器触点中心超出封装范围')
  return p
}

// A warning decal can be a separate optical surface from its carrier.
// Use the same remove/retain sets for mesh batching and for actual seating.
export function socketCovers(data?: Pick<ModelData, 'skill'>, profile?: Pick<ModelProfile, 'targets'>) {
  const poses = data?.skill?.boardPoses?.sockets
  const socket = poses?.[profile?.targets?.cpu ?? '']
  const covered = new Set(socket?.covered?.hidden || [])
  const removable = (socket?.detail?.hidden || []).filter((id) => !covered.has(id))
  return [...new Set(['SOCKET_CAP', 'cpu-cap', 'cpu-warning', 'sp3-cover', 'sp3-label', 'CAP', ...removable])]
}

// The contact frame replaces the top ILM only. Keep the pin field,
// dielectric socket, underside support plate and nearby capacitors.
export function retentionParts(
  board: Pick<BoardInfo, 'rules'> | undefined,
  components?: Pick<ModelComponent, 'id'>[],
) {
  const declared = board?.rules?.frame?.replaceableILM
  const ids = declared ?? ['ILM_BASE', 'ILM', 'ILM_LEVER']
  if (!Array.isArray(ids) || !ids.length || !Array.isArray(components)) return []
  const present = new Set(components.map((p) => p.id))
  return ids.every((id) => typeof id === 'string' && present.has(id)) ? ids : []
}

// Installed-state profile of the centre ears on the two measured AM5 IHS
// revisions. Coordinates are from the contact plane, never the pin stops.
// z is the top of an ear at |x|=17.75, slope is dz/d|x|. Both values
// come from full-resolution transverse sections, not from the SKU name.
const measuredEars = new Map([
  ['v-009bf15a3f524c', { z: 4.2685, slope: -0.01532 }],
  ['v-29779ca24d0942', { z: 4.38447, slope: -0.01647 }],
])

export function loadPlateSeat(
  board: BoardInfo,
  cpu: CpuInfo,
  revision: string | undefined,
  components?: ModelComponent[],
) {
  if (
    !CpuSocket.is(board?.socket, CpuSocket.AM5) ||
    !CpuSocket.is(cpu?.socket, CpuSocket.AM5) ||
    !packagePlanes(cpu)
  )
    return
  const plate = components?.find((c) => ['ILM', 'LOAD_PLATE'].includes(c.id))
  // Recognise the two released outlines of the shared stamped frame.
  // Future models with their own tongues should mark them integral.
  if (
    !plate ||
    board.rules?.frame?.integralTabs ||
    ![
      [61.9109, 69.78, 8.4342],
      [60.8945, 68.28, 8.4342],
    ].some((size) => size.every((v, i) => Math.abs(v - plate.size[i]!) < 0.002))
  )
    return
  const ear = cpu.ihsShoulder ?? measuredEars.get(revision ?? '')
  if (
    !ear ||
    !Number.isFinite(ear.z) ||
    !Number.isFinite(ear.slope) ||
    Math.abs(ear.slope) > 0.05 ||
    ear.z < 4.1 ||
    ear.z + 0.88 >= packagePlanes(cpu)!.height
  )
    return
  return { owner: plate.id, z: ear.z, slope: ear.slope, land: 3.27 }
}
