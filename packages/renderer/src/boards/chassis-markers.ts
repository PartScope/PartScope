import { map3 } from '../../../fit/src/axes.ts'
import type { AtlasParts, Triple, CaseMarker, ChassisInfo, ModelComponent } from '@partscope/fit/types'
// Warehouse component bounds use millimetres from the upper left (+Y down).
// Camera vectors and mechanical datums use the GLB basis (+Y up).
interface MarkerFrame extends Pick<ChassisInfo, 'markerOrigins'> {
  groups?: Pick<
    NonNullable<ChassisInfo['groups']>,
    'open' | 'top' | 'bottom' | 'front' | 'rearBracket' | 'power' | 'looseCable' | 'sideBracket' | 'back'
  >
  mounts?: Record<'board' | 'gpu' | 'psu', { owner?: string }>
}
export function chassisMarkers(parts: AtlasParts, { groups: g, mounts: m, markerOrigins }: MarkerFrame) {
  if (!g || !m) return []
  const rows: CaseMarker[] = [],
    seen = new Set<undefined | string>()
  const members = (ids: string[]) =>
    (ids || []).map((k) => parts.get(k)).filter((v): v is ModelComponent => !!v)
  const firstOf = (ids: string[], ...kinds: string[]) =>
    members(ids).find((v) => kinds.includes(v.kind ?? ''))
  function mark(
    part: string | undefined,
    axis: CaseMarker['axis'],
    sign: number,
    modes: string[],
    uv: Record<string, number> = {},
  ) {
    if (!part) return
    const c = parts.get(part)
    if (!c || seen.has(part)) return
    const pos: Record<string, number> = { ...uv, [axis]: sign },
      hit = Object.hasOwn(markerOrigins ?? {}, part) && markerOrigins?.[part],
      origin: Triple =
        Array.isArray(hit) && hit.length === 3 && hit.every(Number.isFinite)
          ? [...hit]
          : map3(c.center, (v, i) => v + (pos['xyz'[i]!] || 0) * (i === 1 ? -1 : 1) * c.size[i]! * 0.5)
    seen.add(part)
    rows.push({ part, owner: part, axis, sign, modes, origin })
  }
  const outer = ['normal', 'back', 'rear', 'inside', 'frame', 'explode'],
    open = ['inside', 'frame', 'explode']
  mark(g.open[0], 'z', 1, outer)
  mark(g.top[0], 'y', 1, outer)
  mark(g.bottom[0], 'y', -1, outer)
  mark(firstOf(g.front, 'cover', 'base', 'shell')?.id, 'x', 1, outer)
  mark(m.board.owner, 'z', -1, outer)
  mark(m.gpu.owner, 'x', -1, outer)
  mark(g.rearBracket[0], 'x', -1, outer, { y: 0.35 })
  mark(
    firstOf(
      g.power.filter((k) => !g.looseCable.includes(k)),
      'socket',
      'connector',
    )?.id,
    'x',
    -1,
    outer,
  )
  mark(g.sideBracket[0], 'z', 1, open, { y: 0.96 })
  mark(m.psu.owner, 'z', 1, open)
  mark(firstOf(g.back, 'fastener')?.id, 'z', 1, ['frame', 'explode'])
  mark(firstOf(g.looseCable, 'socket', 'connector')?.id, 'z', 1, ['frame'])
  return rows
}
export function chassisMarkerVisible(
  mark: CaseMarker,
  direction: Record<'x' | 'y' | 'z', number>,
  mode: string,
  hidden?: string[],
) {
  return direction[mark.axis] * mark.sign > 0.25 && mark.modes.includes(mode) && !hidden?.includes(mark.owner)
}
