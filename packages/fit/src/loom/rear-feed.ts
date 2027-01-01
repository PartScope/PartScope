import type { Wire, CableTray, Conductor } from '../types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
import { aperture, witness } from '../threading.ts'

// A deck is transverse to a tower's motherboard tray. Crossing its GPU
// aperture is different from going *behind* the tray from the PSU bay.
// Infer the divider from the installed windows, not from a chassis name,
// or a fixed upper-left socket. Compact sandwich layouts have no such run.
export function rearFeed(h: Wire, tray?: CableTray) {
  if (h?.family !== 'eps' || !h.from || !h.to || !tray || !Number.isFinite(tray.plane)) return
  const windows = tray.windows || []
  const exits = h.routes?.filter((r) => r.rear).map((r) => r.via?.at(-1)) || []
  const candidates = windows.filter(
    (w) => w.axis === 2 && w.gate && (h.requiredWindow ? w.id === h.requiredWindow : exits.includes(w.id)),
  )
  if (!candidates.length || h.to[2] < tray.plane) return
  const dy = h.to[1] - h.from[1]
  if (!dy) return
  let near = 0.5
  let y: number | undefined
  for (const w of windows) {
    if (w.axis !== 1 || !w.gate || w.gate.at[2] <= tray.plane) continue
    const t = (w.gate.at[1] - h.from[1]) / dy
    if (t > 0 && t < near) {
      y = w.gate.at[1]
      near = t
    }
  }
  if (y === undefined) return
  return { y, sign: Math.sign(dy), z: tray.plane, candidates }
}

export function rearArrival(feed: ReturnType<typeof rearFeed>, tracks: Conductor[]) {
  if (!feed || !tracks?.length) return true
  const { y, sign, z, candidates } = feed
  return candidates.some((w) => {
    const g = aperture(w, false)
    return (
      g &&
      tracks.every(({ p, r }) => {
        const exit = witness({ points: p, radius: r }, g, 1)
        if (!exit) return false
        let rear = false
        for (let i = 1; i < p.length && i <= Math.floor(exit.order); i++) {
          if (!rear && (p[i]![1] - y) * sign >= 0) {
            const a = p[i - 1]!,
              b = p[i]!
            const t = (y - a[1]) / (b[1] - a[1])
            if (!(t >= 0 && t <= 1) || a[2] + t * (b[2] - a[2]) + r > z) return false
            rear = true
          }
          if (rear && p[i]![2] + r > z) return false
        }
        return rear
      })
    )
  })
}
