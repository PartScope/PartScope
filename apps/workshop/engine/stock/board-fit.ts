// Registration record for the compatibility checker, available before WebGL.
// PCB top left origin, X toward front, Y up, Z out of component surface.
import type { Vector, XY } from '../project-types.ts'
import { mapVector } from '../coordinates.ts'
interface BoardComponent {
  id: string
  size: Vector
  center: Vector
}
interface BoardMounts {
  targets?: Record<string, string>
  mounts?: { origin?: Vector }[]
}
interface BoardPlacement {
  rules?: { frame?: { turns?: number } }
  w?: number
  h?: number
  extension?: { members?: string[] }
}
export function boardFit(
  data: { components?: BoardComponent[] },
  profile?: BoardMounts | null,
  info: BoardPlacement = {},
) {
  const parts = data?.components || []
  const get = (id: string) => parts.find((c) => c.id === id)
  const pcb = get('PCB') || get('pcb')
  if (!pcb || !Array.isArray(pcb.size) || !Array.isArray(pcb.center)) return
  const turns = info.rules?.frame?.turns || 0
  if (!Number.isInteger(turns)) return
  const orientation = (a: Vector): Vector => (Math.abs(turns % 2) ? [a[1], a[0], a[2]] : a)
  const [boardW, boardH, t] = orientation(pcb.size)
  const w = info.w || boardW,
    h = info.h || boardH
  if (!(w > 0 && h > 0 && t > 0) || Math.abs(w - boardW) > 1 || Math.abs(h - boardH) > 1) return
  const [x, y, z] = pcb.center,
    front = z + t / 2
  const cos = Math.round(Math.cos((turns * Math.PI) / 2)),
    sin = Math.round(Math.sin((turns * Math.PI) / 2))
  const round = (n: number) => +n.toFixed(4)
  const pt = (a: Vector): Vector => {
    const u = a[0] - x,
      v = y - a[1]
    return mapVector([w / 2 + u * cos - v * sin, -h / 2 + u * sin + v * cos, a[2] - front], round)
  }
  const box = (c: BoardComponent) => {
    const ctr = pt(c.center),
      size = orientation(c.size)
    return {
      id: c.id,
      min: mapVector(ctr, (n, i) => round(n - size[i] / 2)),
      max: mapVector(ctr, (n, i) => round(n + size[i] / 2)),
    }
  }
  const env = parts.filter((c) => c.center && c.size).map(box)
  const pick = (id?: string) => env.find((b) => b.id === id)
  const cpu = pick(profile?.targets?.cpu),
    peg = pick(profile?.targets?.peg)
  // Only retain envelopes relevant to the case and peripheral mounts.
  const outliers = env.filter(
    (c) =>
      c.id !== pcb.id &&
      (c.max[0] > w - 0.05 || c.max[2] > 35 || c.min[2] < -t - 2 || info.extension?.members?.includes(c.id)),
  )
  const io = pick(profile?.targets?.io) || pick('IO_SHIELD') || pick('shield')
  return {
    width: w,
    height: h,
    thickness: t,
    holes: (profile?.mounts || []).flatMap(({ origin }): XY[] => {
      if (!origin) return []
      const [x, y] = pt(origin)
      return [[x, y]]
    }),
    io,
    cpu,
    peg,
    outliers,
  }
}
