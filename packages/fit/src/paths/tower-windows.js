// Seed positions in fitted, case-local millimetres. These are early rejection
// checks only. The solver still has to sweep the complete rounded cable.
export const vector = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
const clamp = (n, a) => Math.min(a, Math.max(-a, n))
const delta = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const gap = (a, b) => Math.hypot(...delta(a, b))
export const offset = (a, axis, n) => a.map((x, i) => x + (axis?.[i] || 0) * n)

export function stationFinder(world, wire) {
  const radius = wire.radius + 0.25
  const obstacles = world.obstacles || []
  const bounds = world.bounds
  const fits = (p, axis, depth = 0) => {
    if (!vector(p)) return false
    const x = radius + (axis === 0 ? depth : 0)
    const y = radius + (axis === 1 ? depth : 0)
    const z = radius + (axis === 2 ? depth : 0)
    if (
      bounds?.min &&
      bounds.max &&
      (p[0] < bounds.min[0] + x ||
        p[1] < bounds.min[1] + y ||
        p[2] < bounds.min[2] + z ||
        p[0] > bounds.max[0] - x ||
        p[1] > bounds.max[1] - y ||
        p[2] > bounds.max[2] - z)
    )
      return false
    for (const b of obstacles) {
      if (
        b?.min &&
        b.max &&
        b.min[0] < p[0] + x &&
        b.max[0] > p[0] - x &&
        b.min[1] < p[1] + y &&
        b.max[1] > p[1] - y &&
        b.min[2] < p[2] + z &&
        b.max[2] > p[2] - z
      )
        return false
    }
    return true
  }

  // A wide slot can be partly covered by an installed board or hub. Probe
  // closest to the connector first, then its margins. Never expand the hole.
  function locate(at, size, near, axis) {
    if (!vector(at) || !vector(size) || !size.every((n) => n > 0)) return
    const room = size.map((n, i) => (i === axis ? 0 : n / 2 - radius))
    if (room.some((n) => n < 0)) return
    const target = at.map((x, i) => x + clamp(near[i] - x, room[i]))
    const check = (p) => fits(p, axis, axis == null ? 0 : size[axis] / 2)
    if (check(target)) return target
    const candidates = [at]
    for (let i = 0; i < 3; i++) {
      if (!room[i]) continue
      for (const t of [0, 0.5, -0.5, 1, -1]) {
        const p = target.slice()
        p[i] = at[i] + t * room[i]
        candidates.push(p)
      }
    }
    return candidates.sort((a, b) => gap(a, near) - gap(b, near)).find(check)
  }

  const openings = [...(world.tray?.windows || []), ...(world.tray?.passages || [])]
  function passage(id, near) {
    const section = openings.find((q) => q?.id === id)
    if (!section || ![0, 1, 2].includes(section.axis)) return
    const cut = section.gate || section
    const at = locate(cut.at, cut.size, near, section.axis)
    return at && { id, at, axis: section.axis }
  }
  // Reserve known guides in their own frame. A diagonal bay must not be
  // widened by taking the axis-aligned bounds of its visible segment.
  function zone(z, near) {
    const frame = z?.frame
    if (!frame || !vector(z.half) || z.hidden) return
    const center = frame.slice(12, 15)
    const local = delta(near || center, center)
    const half = z.half.map((h) => h - radius)
    if (half.some((h) => h < 0)) return
    const projected = half.map((h, k) =>
      clamp(local[0] * frame[4 * k] + local[1] * frame[4 * k + 1] + local[2] * frame[4 * k + 2], h),
    )
    const test = (q) => {
      const p = center.map((x, i) => x + frame[i] * q[0] + frame[i + 4] * q[1] + frame[i + 8] * q[2])
      return fits(p) ? p : undefined
    }
    const p = test(projected) || (fits(center) ? center : undefined)
    if (p) return p
    for (let k = 0; k < 3; k++) {
      for (const t of [0.65, -0.65, 1, -1]) {
        const q = projected.slice()
        q[k] = t * half[k]
        const corner = test(q)
        if (corner) return corner
      }
    }
  }

  function clip(id) {
    const a = world.tray?.anchors?.find((a) => a?.id === id)
    return a && locate(a.at, a.size, a.at)
  }
  return { passage, clip, zone, fits }
}
