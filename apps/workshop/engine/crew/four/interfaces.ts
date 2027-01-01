import type { Project, BomPart, PhysicalBox, PhysicalIndex, Vector } from '../../project-types.ts'
// Dimensional observation of the assembled terminals. Never converts the
// observations to an approval or claims that a particular vendor was fitted.
import { formatOf, wording } from './methods.ts'
const dims = (b: PhysicalBox): Vector => [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]]
const mid = (b: PhysicalBox, j: number) => (b.min[j]! + b.max[j]!) * 0.5
const fmt = (x: number) => +x.toFixed(3)
function cluster<T>(list: T[], coordinate: (v: T) => number, epsilon: number) {
  const result: T[][] = []
  for (const t of [...list].sort((a, b) => coordinate(a) - coordinate(b))) {
    const last = result.at(-1)
    if (last && Math.abs(coordinate(last[0]!) - coordinate(t)) <= epsilon) last.push(t)
    else result.push([t])
  }
  return result
}
const marks = <T>(row: T[], measure: (v: T) => number) =>
  cluster(row, measure, 0.045).map((r) => [fmt(measure(r[0]!)), r.length] as const)
const contactDimensions = (t: PhysicalBox): Vector => [
  Math.min(...dims(t).slice(0, 2)),
  Math.max(...dims(t).slice(0, 2)),
  dims(t)[2],
]
function profile(row: PhysicalBox[], axis: number) {
  const pitch: number[] = [],
    u = row.map((t) => mid(t, axis)).sort((a, b) => a - b)
  for (let j = 1; j < u.length; j++) pitch.push(u[j]! - u[j - 1]!)
  return {
    contacts: row.length,
    z: fmt(mid(row[0]!, 2)),
    widthMM: marks(row, (t) => contactDimensions(t)[0]),
    lengthMM: marks(row, (t) => contactDimensions(t)[1]).slice(0, 16),
    pitchMM: marks(pitch, (x) => x).slice(0, 12),
  }
}
export function inspectInterface(doc: Project, index: PhysicalIndex, subjects: BomPart[]) {
  const format = formatOf(doc)
  const all = subjects.filter((p) => p.physical !== false)
  const problems: { code: string; reason: string }[] = []
  const pads = all.flatMap((p) =>
    (index.get(p.id)?.pads || []).filter((t) => {
      const [w, l, d] = contactDimensions(t)
      // Reject lands, mounting tabs, plating islands and lettering that aren't
      // plausible edge contacts. Do not discard an unexpected contact pitch.
      return l > 1.15 && l < 12 && w >= 0.14 && w <= 1.13 && d < 0.25 && d > 0.002
    }),
  )
  const axis = pads.filter((t) => dims(t)[0] < dims(t)[1]).length > pads.length / 2 ? 0 : 1
  const faces = cluster(pads, (t) => mid(t, 2), 0.095).map((row) => profile(row, axis))
  const issue = (code: string, reason: string) => problems.push({ code, reason })
  const stats = {
    termination: undefined as { pieces: number; geometries: number; materials: string[] } | undefined,
    format,
    axis: axis ? 'y' : 'x',
    sites: pads.length,
    faces,
  }
  const hasPitch = (row: ReturnType<typeof profile>, mm: number, n: number) =>
    row?.pitchMM.some(([v, num]) => Math.abs(v - mm) < 0.045 && num >= n)
  if (format === 'U.2') {
    const signal = faces.find((f) => f.contacts === 22),
      key = faces.find((f) => f.contacts === 6),
      reverse = faces.find((f) => f.contacts === 40)
    if (pads.length !== 68 || !signal || !key || !reverse)
      issue('contact-blocks', '检查 15+7、凸键 6、反面 40 三层独立触点，非单面 22 针。')
    if (
      (signal && (!hasPitch(signal, 1.27, 20) || signal.pitchMM.length !== 2)) ||
      (reverse && !hasPitch(reverse, 0.8, 39)) ||
      (key && !hasPitch(key, 0.8, 5))
    )
      issue('pitch', '实测接触面节距分段异常。')
    if (key && signal && reverse && (key.z - signal.z) * (reverse.z - signal.z) >= 0)
      issue('keystep', '反面触排须与凸键触排异侧。')
    if (signal && reverse && (signal.lengthMM.length < 2 || reverse.lengthMM.length < 2))
      issue('stagger', '请检查两面触片的先后接触长度。')
    const tail = all.filter((p) => /焊脚|焊尾|焊端|弯脚|压爪|solder.?tail|smt.?lead/i.test(wording(p)))
    const bodies = tail.map((p) => index.get(p.id)).filter((g) => g !== undefined)
    const surfaces = new Set(bodies.flatMap((g) => [...(g.finish || [])]))
    stats.termination = {
      pieces: tail.length,
      geometries: bodies.length,
      materials: [...surfaces].slice(0, 12),
    }
    if (!bodies.length) issue('termination', '库件仅描述插合端，板侧落脚、肩部、压爪与固定结构需对照拆板照。')
    else if (bodies.every((g) => g.meshes < 2) || surfaces.size < 2)
      issue('foot', '焊端只有单体或单一表面。微距比对颈部收窄、肩、镀层、焊盘和焊锡轮廓。')
  } else if (/^E[13]\./.test(format)) {
    const spec = (doc.facts || [])
      .filter((f) => f.status === 'accepted')
      .map((f) => f.field + ' ' + f.value)
      .join(' ')
    const target = /\b[24]C\b/i.test(spec)
      ? null
      : /\b1C\b|单舌|56\s*(针|触点|位|pin)/i.test(spec + ' ' + all.map(wording).join(' '))
        ? 28
        : null
    if (
      target &&
      (faces.length !== 2 || !faces.every((row) => row.contacts === target && hasPitch(row, 0.6, 27)))
    )
      issue('edsff', '1C 需要两面各 28 个独立触点，核实 0.60 mm 节距与板舌。')
    if (!target && !pads.length) issue('variant', '查明 1C / 2C / 4C 与 PCB 厚度后核对双面触片。')
    if (target && faces.some((f) => f.lengthMM.length < 2))
      issue('stagger', '长短指分级缺失，请查接口选项与接地先后。')
  } else if (format === 'DDR5') {
    if (
      !/SO.?DIMM|CAMM|LPDDR|板载|CSODIMM/i.test(JSON.stringify(doc.identity)) &&
      (faces.length !== 2 || !faces.every((f) => f.contacts === 144))
    )
      issue('dimm', '桌面 DDR5 DIMM 应核对正反各 144 位以及防呆缺口。')
  }
  return { ...stats, problems }
}
