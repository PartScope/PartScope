import { mapVector } from './coordinates.ts'
import type { Project, BomPart, Component, Vector, InspectedModel } from './project-types.ts'
// Datum of the host board, including its detachable accessory station.
// Identify the *entire* installed group. A prefix or a user-supplied flag is
// insufficient to exclude arbitrary geometry from the board height check.
export const riser = Object.freeze({
  station: 'DIMM2',
  root: 'DIMM2_CARD',
  members: Object.freeze([
    'DIMM2_CARD',
    'DIMM2_CARD_1',
    'DIMM2_CARD_2',
    'DIMM2_CARD_1_FIX',
    'DIMM2_CARD_2_FIX',
    'DIMM2_SENSOR',
    'DIMM2_SINK_1',
    'DIMM2_SINK_2',
    'DIMM2_HINGE',
  ]),
  x: 253.19,
  y: 93.705,
  key: 88.73,
  orientationStop: 37.86,
  pcb: [147.75, 158.9, -20.56] as const,
  // Separate outer bound for the fitted accessory. The working value is
  // a check on the estimated assembly, never a factory clearance claim.
  minHeight: 65,
  maxHeight: 83,
})
export const seatingFor = (id: string) => (id === 'edition-20' ? riser : null)
const numeric = (a: number[]) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
const pt = (p: BomPart | Component): Vector => ('center' in p ? p.center : [p.x, p.y, p.z])
const extent = (p: BomPart | Component): Vector => ('size' in p ? p.size : [p.w, p.h, p.d])
export function mounting(id: string, parts: (BomPart | Component)[]) {
  const r = seatingFor(id)
  if (!r || !parts?.length) return
  const byId = new Map(parts.filter((p) => !('physical' in p) || p.physical !== false).map((p) => [p.id, p]))
  const slot = byId.get(r.station),
    root = byId.get(r.root)
  if (!slot || !byId.has('PCB')) return
  const issue = (why: string) => ({ pose: 'loose' as const, reason: 'Q-DIMM.2 ' + why })
  if (!root) return r.members.some((k) => byId.has(k)) ? issue('缺少扩展卡本体') : { pose: 'empty' as const }
  if (![slot, root].every((p) => numeric(pt(p)) && numeric(extent(p)))) return issue('没有可测坐标')
  const [x, y, z] = pt(root),
    [w, h, d] = extent(root),
    [a, b, c] = pt(slot)
  if (w > 2.3 || w < 1.2 || h < 123 || h > 135 || d < 39 || d > 52)
    return issue('卡面应垂直于主板，检修平放状态不能作为默认装机视图')
  if (Math.abs(a - r.x) > 0.35 || Math.abs(b - r.y) > 0.5 || Math.abs(x - a) > 0.12 || Math.abs(y - b) > 0.85)
    return issue('卡边与专用槽或槽体基准偏离')
  const foot = z - d / 2
  if (foot < c - 1.2 || foot > c + 1.65) return issue('金手指未落入槽内的配合高度')
  for (const k of r.members) {
    const p = byId.get(k)
    if (!p || p.parent !== (k === r.root ? r.station : r.root)) return issue(k + ' 未归入槽体下的整卡装配')
    const m = pt(p),
      s = extent(p)
    if (
      !numeric(m) ||
      !numeric(s) ||
      s.some((n) => n <= 0) ||
      Math.abs(m[0] - a) + s[0] / 2 > 13 ||
      Math.abs(m[1] - b) + s[1] / 2 > 75 ||
      m[2] - s[2] / 2 < foot - 0.6 ||
      m[2] + s[2] / 2 > r.maxHeight - 26.865
    )
      return issue(k + ' 超出扩展卡装配范围')
  }
  return { pose: 'mounted' as const, rule: r, dx: x - a, dy: y - b, foot }
}
export function poseText(pose: 'loose' | 'mounted' | 'empty') {
  return {
    mounted: 'Q-DIMM.2 竖插 · 装机态',
    empty: 'Q-DIMM.2 空槽 · 未装扩展卡',
    loose: 'Q-DIMM.2 装配待修 · 检修帧',
  }[pose]
}

// In the installed state, the removable riser grows upwards, and the
// transport covers are off. Check the mechanical datum at the actual PCB,
// *not* the centre of a box including the removable lid or riser.
// No rescaling or compensating transform is applied to any vertex.
export type AssemblyInput = Pick<Project, 'bom'> &
  Partial<Pick<Project, 'id' | 'category'>> & {
    identity: Pick<Project['identity'], 'width' | 'height' | 'depth'>
  }
export function measuredBody(
  doc: AssemblyInput,
  meta: InspectedModel,
  error: (code: string, message: string, ids?: string[]) => void,
) {
  const fit = mounting(doc.id ?? '', doc.bom.parts)
  if (fit?.pose !== 'mounted' || doc.category !== 'board') return meta
  const { width, height, depth } = doc.identity,
    { rule: r } = fit
  const board: { min: Vector; max: Vector } = {
    min: [Infinity, Infinity, Infinity],
    max: [-Infinity, -Infinity, -Infinity],
  }
  let pcb: InspectedModel['meshNodes'][number] | undefined
  for (const mesh of meta.meshNodes) {
    const id = mesh.chain.at(-1)?.name || ''
    const card = r.members.includes(id)
    if (id === 'PCB') pcb = mesh
    if (!card)
      for (const k of [0, 1, 2] as const) {
        board.min[k] = Math.min(board.min[k], mesh.min[k])
        board.max[k] = Math.max(board.max[k], mesh.max[k])
      }
    if (
      mesh.min[0] < -width * 0.5 - 0.05 ||
      mesh.max[0] > width * 0.5 + 0.05 ||
      mesh.min[1] < -height * 0.5 - 0.05 ||
      mesh.max[1] > height * 0.5 + 0.05 ||
      mesh.min[2] < -depth * 0.5 - 0.05 ||
      mesh.max[2] > (card ? r.maxHeight - depth * 0.5 : depth * 0.5) + 0.05
    )
      error('outside_mesh', id + ' 实测网格超出对应的安装包络', [id])
  }
  if (!pcb || meta.size[2] < r.minHeight || meta.size[2] > r.maxHeight) {
    error('assembly_height', '主板与已插扩展卡的安装高度异常', ['PCB', r.root])
    return meta
  }
  const nominal: Vector = [r.pcb[0] - width / 2, height / 2 - r.pcb[1], r.pcb[2]]
  const offset = mapVector(pcb.min, (v, k) => (v + pcb.max[k]) / 2 - nominal[k])
  if (Math.abs(pcb.max[0] - pcb.min[0] - 277) > 0.25 || Math.abs(pcb.max[1] - pcb.min[1] - 305) > 0.25)
    error('pcb_size', '实测 PCB 与 E-ATX 277 × 305 mm 板边不符', ['PCB'])
  const size = mapVector(board.min, (v, k) => board.max[k] - v)
  if (Math.abs((board.max[2] + board.min[2]) / 2) > 0.5)
    error('body_center', '主板本体高度中心偏离装配基准', ['PCB'])
  return { size, center: offset }
}
