import type { ChassisSpec, MountPoint } from './chassis.ts'
// A page or clip is evidence for one visible segment in one layout. It never
// supplies solver coordinates, compatibility claims or a collision waiver.
import { z } from 'zod'
const token = z.string().regex(/^[a-zA-Z0-9_.:-]{1,96}$/)
const caption = z.string().trim().min(1).max(256)
const sec = z.number().finite().min(0).max(86400)
const url = z
  .string()
  .url()
  .max(768)
  .refine((s) => {
    try {
      const u = new URL(s)
      return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password
    } catch {
      return false
    }
  }, '只允许公开网页')
const point = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()])
const type = z.enum([
  'ac',
  'atx',
  'eps',
  'gpu',
  'pwm',
  'hose',
  'gpu-hose',
  'usb19',
  'type-e',
  'usb2',
  'audio',
  'panel',
  'sata',
  'sata-data',
  'argb',
  'pcie',
])
const family = z.union([type, z.enum(['harness', 'other'])])
const scope = z.enum(['exact', 'series', 'other'])
const range = { start: sec, end: sec }
const sight = z.enum(['direct', 'partial', 'hidden', 'conflict', 'context'])
const shot = z
  .object({ id: token, layout: caption, family, visible: sight, note: caption, ...range })
  .refine((s) => s.end > s.start, '镜头时间范围无效')
const citation = {
  id: token,
  url,
  build: caption,
  author: caption,
  scope: z.enum(['exact', 'series']),
  family,
  visible: z.enum(['direct', 'partial']),
  note: caption,
  layout: caption,
}
// Preserve the original video shape so a pre-existing ledger round-trips.
// Manual pages are counted from 1 in the PDF, never converted into seconds.
const manual = z
  .object({
    ...citation,
    scope: z.literal('exact'),
    kind: z.literal('manual'),
    page: z.number().int().min(1).max(10000),
  })
  .strict()
const publicShot = z.union([
  z
    .object({ ...citation, ...range })
    .strict()
    .refine((s) => s.end > s.start, '来源时间范围无效'),
  manual,
])
const film = z.object({
  id: token,
  url,
  author: caption,
  scope,
  build: caption,
  shots: z.array(shot).max(512),
})
const refs = z.array(token).min(1).max(48)
const condition = z
  .object({
    psuMount: refs.optional(),
    rail: refs.optional(),
    rearMount: refs.optional(),
    fanSlots: refs.optional(),
    bays: refs.optional(),
    circuit: z
      .enum(['case-fan', 'radiator-fan', 'hub-control', 'hub-input', 'hub-fan', 'front-io', 'drive'])
      .optional(),
    pins: z.union([z.literal(3), z.literal(4)]).optional(),
    tach: z.boolean().optional(),
    flipRail: z.boolean().optional(),
    present: refs.optional(),
    absent: refs.optional(),
  })
  .strict()
const box = {
  at: point.refine((v) => v.every((n) => Math.abs(n) <= 5000)),
  size: point.refine((v) => v.every((n) => n > 0 && n <= 5000)),
}
const axis = z.union([z.literal(0), z.literal(1), z.literal(2)])
const mm = z.number().finite().positive().max(5000)
const tieSlot = z.object({ ...box, axis, maxWidth: mm, maxThickness: mm }).strict()
// A broad video hint can straddle a panel. Only the separately measured
// throat is used for a physical crossing. A tie slot accepts a band only.
const zone = z
  .object({
    id: token,
    owner: token,
    label: caption,
    role: z.enum(['channel', 'window', 'anchor', 'slack']),
    guideOnly: z.literal(true).optional(),
    ...box,
    axis: axis.optional(),
    gate: z.object(box).strict().optional(),
    open: z.boolean().optional(),
    branch: z.boolean().optional(),
    style: z.enum(['strap', 'bridge', 'rail', 'loop', 'clip']).optional(),
    tieSlot: tieSlot.optional(),
    thickness: mm.optional(),
  })
  .strict()
  .refine((s) => !s.gate || (s.axis != null && ['window', 'anchor'].includes(s.role)), '穿线口须声明穿越轴')
  .refine((s) => !s.open || s.role === 'window', '开放边缘仅用于穿线区域')
  .refine(
    (s) => !s.guideOnly || !(s.gate || s.tieSlot || s.style || s.open),
    '走向参考区域不能兼作实测通孔或扎带座',
  )
  .refine((s) => !s.branch || s.role === 'channel', '支路仅用于走线槽')
  .refine((s) => !(s.tieSlot || s.style) || s.role === 'anchor', '理线结构仅用于固定点')
const passage = zone.refine(
  (s) => s.role === 'window' && s.axis != null && !!s.gate,
  '额外通孔须提供穿越轴和实测净截面',
)
const pattern = z
  .object({
    id: token,
    label: caption,
    family: type,
    via: z.array(token).min(1).max(6),
    when: condition.optional(),
    steps: z.array(caption).min(1).max(6),
    evidence: z.array(token).min(1).max(8),
  })
  .strict()
export const wiringSpec = z
  .object({
    version: z.literal(1),
    // Require separate swept envelopes even for flexible leads sharing a channel.
    separateWires: z.literal(true).optional(),
    zones: z.array(zone).max(96),
    passages: z.array(passage).max(192).optional(),
    patterns: z.array(pattern).max(48),
    sources: z.array(publicShot).max(128),
  })
  .strict()

export function unique(list: readonly string[], label: string, issues: string[]) {
  const ids = new Set<string>()
  for (const id of list) {
    if (ids.has(id)) issues.push(label + ' 重复 · ' + id)
    ids.add(id)
  }
  return ids
}
type WiringRef = { id: string }
type WiringReferences = Pick<ChassisSpec, 'routing'> & {
  mounts: { psu: { positions?: WiringRef[] }; radiators?: WiringRef[]; fans?: WiringRef[] }
  storage?: { bays?: WiringRef[] }
  rearOptions?: WiringRef[]
}
export function inspectWiring(
  body: WiringReferences,
  ids: Set<string>,
  verify: (label: string, point: MountPoint) => void,
  issues: string[],
) {
  const routing = body.routing
  if (!routing) return
  const { patterns, zones, sources } = routing
  const zs = unique(
    zones.map((s) => s.id),
    '走线区域',
    issues,
  )
  const es = unique(
    sources.map((s) => s.id),
    '走线镜头',
    issues,
  )
  unique(
    patterns.map((p) => p.id),
    '建议走线',
    issues,
  )
  const allowed = {
    psuMount: new Set(body.mounts.psu.positions?.map((s) => s.id)),
    rail: new Set(body.mounts.radiators?.map((s) => s.id)),
    fanSlots: new Set(body.mounts.fans?.map((s) => s.id)),
    bays: new Set(body.storage?.bays?.map((s) => s.id)),
    rearMount: new Set(['default', ...(body.rearOptions?.map((s) => s.id) || [])]),
    present: ids,
    absent: ids,
  }
  const areas = [...zones, ...(routing.passages || [])]
  if (routing.passages)
    unique(
      areas.map((a) => a.id),
      '穿线区域',
      issues,
    )
  for (const area of areas) {
    verify('走线区域 ' + area.label, area)
    if (area.gate) verify('穿线截面 ' + area.label, { ...area.gate, owner: area.owner })
    if (area.tieSlot) verify('扎带孔 ' + area.label, { ...area.tieSlot, owner: area.owner })
  }
  for (const p of patterns) {
    const label = '建议走线 ' + p.id
    const w = p.when ?? {}
    const circuits = {
      'case-fan': ['pwm'],
      'radiator-fan': ['pwm'],
      'hub-control': ['pwm'],
      'hub-input': ['sata', 'argb', 'usb2'],
      'hub-fan': ['pwm'],
      'front-io': ['audio', 'usb19', 'usb2', 'type-e', 'panel'],
      drive: ['sata', 'sata-data'],
    }
    if (w.circuit && !circuits[w.circuit]?.includes(p.family)) issues.push(label + ' 回路与线种不符')
    if (w.bays && !circuits.drive.includes(p.family)) issues.push(label + ' 盘位条件仅用于盘线')
    if (w.fanSlots && !['pwm', 'argb'].includes(p.family)) issues.push(label + ' 风扇位与线种不符')
    if ((w.tach !== undefined || w.pins !== undefined) && p.family !== 'pwm')
      issues.push(label + ' 调速条件与线种不符')
    unique(p.via, label + ' 借道', issues)
    unique(p.evidence, label + ' 依据', issues)
    for (const name of p.via) if (!zs.has(name)) issues.push(label + ' 找不到区域 · ' + name)
    for (const id of p.evidence) {
      const sample = sources.find((x) => x.id === id)
      if (!es.has(id) || !sample) issues.push(label + ' 找不到镜头 · ' + id)
      else if (![p.family, 'harness'].includes(sample.family)) issues.push(label + ' 镜头线种不匹配 · ' + id)
    }
    if (
      !p.evidence.some((id) => sources.find((x) => x.id === id)?.family === p.family) &&
      ['hose', 'gpu-hose', 'ac'].includes(p.family)
    )
      issues.push(label + ' 不能用未辨别的线束推断交流线或水管')
    for (const key of Object.keys(allowed) as (keyof typeof allowed)[])
      for (const id of p.when?.[key] || [])
        if (!allowed[key].has(id)) issues.push(label + ' 条件无对应件 · ' + key + ' · ' + id)
    if (
      p.when?.absent?.some(
        (id) => p.when?.present?.includes(id) || zones.some((z) => p.via.includes(z.id) && z.owner === id),
      )
    )
      issues.push(label + ' 依赖已拆部件')
  }
}

export const ledgerSchema = z.object({
  videos: z.array(film).max(2000),
  manuals: z.array(manual).max(2000).optional(),
})
export const families = type.options
