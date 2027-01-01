import type {
  Source,
  Project,
  BoardMap,
  Alignment,
  Disposition,
  BoardPart,
  Zone,
  BomPart,
} from '../engine/project-types.ts'
import { project } from './spatial.ts'

// A reference designator is a location in a drawing, not evidence that a chip
// was fitted. Matched rows link to physical entries. All other rows stay open
// until reconciled against an independent photograph, drawing or measurement.
export const dispositions = { empty: '确认空焊', pad: '仅焊盘或测试点', hole: '已对应机械孔' }
export const mechanical = (p: BoardPart) =>
  /SCREW|MOUNT|(?:^|_)(H\d+|BKT\d*|HOLE\d*|MH\d+|FIX\d*)(?:_|$)/i.test(p.ref)
export const independent = (s: Source | undefined): s is Source =>
  !!s && !s.quarantine && !['board', 'report'].includes(s.format)
export function reconcile(doc: Project, board: BoardMap | null | undefined, tolerance = 0.5) {
  const states: {
    ref: string
    status: 'open' | 'part' | 'dnp' | 'hole' | 'pad' | 'empty'
    item: BoardPart
    part?: BomPart
    choice?: Disposition
    hole?: Zone | null
    error: string
  }[] = []
  const rid = doc.board.source,
    s = doc.sources.find((x) => x.id === rid)
  const reg = doc.align[rid]
  const physical = new Map(doc.bom.parts.filter((p) => p.physical && p.ref).map((p) => [p.ref, p]))
  const evidence = new Set(doc.sources.filter(independent).map((s) => s.id))
  const drills = doc.bom.zones.filter((z) => z.kind === 'bore')
  const choices = new Map<string, Disposition>()
  for (const e of doc.dispositions || []) {
    if (e.board !== rid || e.data !== s?.data) continue
    for (const ref of e.refs) choices.set(ref, e)
  }
  const counts = { total: 0, open: 0, part: 0, dnp: 0, hole: 0, pad: 0, empty: 0 }
  for (const item of board?.parts || []) {
    const ref = item.ref,
      part = physical.get(ref),
      choice = choices.get(ref)
    let status: (typeof states)[number]['status'] = 'open',
      error = '',
      hole: undefined | Zone | null = null
    if (part) {
      status = 'part'
      if (choice) error = '该位号已登记为非实体，需撤销其单独判定'
    } else if (choice) {
      if (!evidence.has(choice.proof) || choice.note.trim().length < 4) error = '缺少有效的独立核对依据'
      else if (choice.kind === 'hole') {
        if (reg) {
          const [x, y] = project(reg.H, [item.x, item.y])
          hole = drills.find((z) => Math.hypot(z.x - x, z.y - y) <= tolerance)
        }
        if (hole) status = 'hole'
        else error = '找不到同一中心的机械孔禁区'
      } else if (choice.kind === 'pad' || choice.kind === 'empty') status = choice.kind
      else error = '核对结果无效'
    } else if (item.dnp) status = 'dnp'
    else if (reg && mechanical(item)) {
      const [x, y] = project(reg.H, [item.x, item.y])
      hole = drills.find((z) => z.id === ref && Math.hypot(z.x - x, z.y - y) <= tolerance)
      if (hole) status = 'hole'
    }
    const row = { ref, status, item, part, choice, hole, error }
    states.push(row)
    counts.total++
    counts[status]++
  }
  return { states, byRef: new Map(states.map((row) => [row.ref, row])), counts }
}

// Batch placement is intentionally narrow. A user-selected and physically
// checked template supplies geometry. The file never invents package sizes.
export function samePopulation(p: BoardPart | undefined, q?: BoardPart) {
  return !!(
    p &&
    q &&
    !p.dnp &&
    !q.dnp &&
    p.value &&
    p.footprint &&
    p.value === q.value &&
    p.footprint === q.footprint &&
    p.pins.length === q.pins.length &&
    p.side === q.side &&
    p.side !== 'unknown' &&
    !mechanical(p) &&
    !mechanical(q)
  )
}
export function projectedRotation(reg: Alignment, p: BoardPart) {
  const [x, y] = project(reg.H, [p.x, p.y]),
    r = ((p.angle || 0) * Math.PI) / 180
  const step = Math.max(0.00001, Math.min(p.w || 1, p.h || 1) * 0.001)
  const [u, v] = project(reg.H, [p.x + step * Math.cos(r), p.y + step * Math.sin(r)])
  return (Math.atan2(v - y, u - x) * 180) / Math.PI
}
