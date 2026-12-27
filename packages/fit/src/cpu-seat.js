// All Z dimensions use the package's local millimetre frame. The lowest
// object can be a capacitor inside the socket void, not a signal contact.
export function packagePlanes(cpu) {
  const { contactZ, ihsZ } = cpu || {}
  if (!Number.isFinite(contactZ) || !Number.isFinite(ihsZ)) return
  const height = ihsZ - contactZ
  if (height <= 0 || height > 20) return
  return { contactZ, ihsZ, height }
}

// Contact crest relative to the socket owner's *bounds*. Do not transfer
// offsets between unrelated sockets just because the marketing name matches.
export function seatOffset(board, part) {
  const explicit = board?.rules?.frame?.contactOffset
  if (Number.isFinite(explicit)) return explicit
  const socket = part || board?.mount?.cpu
  const size = socket?.size || socket?.max?.map((x, i) => x - socket.min[i])
  // Shared am5-seat.mjs mould. Corner stops end at 4.81 mm. The tips
  // contact the lands at 3.46 mm. The aligned E2-contacts owner already
  // ends exactly at the crowns of its 4710 springs.
  if (
    board?.socket === 'AM5' &&
    socket?.id === 'AM5' &&
    [51, 52.5, 4.77].every((v, i) => Math.abs(size?.[i] - v) < 0.005)
  )
    return 3.46 - 4.81
  // Shared 1851 socket fixture in either orientation. 1,851 spring
  // crests at -0.85061 mm relative to the frame, measured in its GLB.
  if (
    board?.socket === 'LGA1851' &&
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
export function packageTurn(board) {
  return board?.rules?.rotatePackage ? Math.PI / 2 : 0
}

// A warning decal can be a separate optical surface from its carrier.
// Use the same remove/retain sets for mesh batching and for actual seating.
export function socketCovers(data, profile) {
  const poses = data?.skill?.boardPoses?.sockets
  const socket = poses?.[profile?.targets?.cpu]
  const covered = new Set(socket?.covered?.hidden || [])
  const removable = (socket?.detail?.hidden || []).filter((id) => !covered.has(id))
  return [...new Set(['SOCKET_CAP', 'cpu-cap', 'cpu-warning', 'sp3-cover', 'sp3-label', 'CAP', ...removable])]
}
