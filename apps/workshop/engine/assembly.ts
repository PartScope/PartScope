import type { Project, BoardMap, SourceProof, BomPart, XY, Source, FitReport } from './project-types.ts'
import { at } from './coordinates.ts'
import { z } from 'zod'
import { parse } from 'csv-parse/sync'
import { hash, need, round, Problem } from './util.ts'
import { validFit } from './fit-record.ts'
import { mounting } from './mounted.ts'
import { policy } from '../rules/contract.ts'
import { bounds, project, rectCorners, overlap, inCircle, orientedBox } from '../lib/spatial.ts'
import { independent, samePopulation } from '../lib/reconciliation.ts'
import { validExplodeWindow } from '../lib/motion-space.ts'

const id = z
  .string()
  .trim()
  .min(1)
  .max(88)
  .regex(/^[\p{L}\p{N}_@+.-]+$/u)
const title = z.string().trim().min(1).max(160)
const coord = z.number().finite().min(-5000).max(5000)
const size = z.number().finite().min(0.001).max(5000)
const vector = z.tuple([coord, coord, coord])
const progress = z.number().min(0).max(1)
export const explodeWindow = z
  .tuple([progress, progress])
  .refine(validExplodeWindow, '分解起点应早于终点')
  .optional()
export const partSchema = z
  .object({
    id,
    name: title,
    kind: z.enum(Object.keys(policy.parts)),
    side: z.enum(['front', 'back', 'both']).default('front'),
    x: coord,
    y: coord,
    z: coord,
    w: size,
    h: size,
    d: size,
    angle: z.number().finite().min(-360).max(360).default(0),
    material: z.enum(Object.keys(policy.surfaces)),
    parent: z.string().trim().max(88).default(''),
    proof: z.string().max(80).default(''),
    detail: z.string().trim().max(400).default(''),
    level: z.enum(Object.keys(policy.levels)).default('observed'),
    ref: z.string().trim().max(100).default(''),
    sourceBox: z
      .tuple([
        coord.or(z.number().max(60000)),
        coord.or(z.number().max(60000)),
        size.or(z.number().positive().max(60000)),
        size.or(z.number().positive().max(60000)),
      ])
      .optional(),
    explode: vector.default([0, 0, 0]),
    explodeWindow,
    hotspot: z.boolean().default(true),
    description: z.string().trim().max(420).default(''),
    physical: z.boolean().default(true),
    role: z.string().max(64).default(''),
    marking: z.string().trim().max(190).default(''),
    repeat: z
      .object({
        seed: id,
        proof: z.string().min(1).max(80),
        note: z.string().trim().min(4).max(300),
        data: z.string().length(64),
      })
      .strict()
      .optional(),
  })
  .strict()
export const zoneSchema = z
  .object({
    id,
    name: title,
    kind: z.enum(['bore', 'sweep', 'plug', 'keepout']),
    x: coord,
    y: coord,
    z: coord,
    d: size,
    angle: coord.default(0),
    w: size.optional(),
    h: size.optional(),
    r: size.optional(),
    allowed: z.array(z.string().max(88)).max(50).default([]),
    reason: z.string().trim().max(300).default(''),
    proof: z.string().max(80).default(''),
  })
  .strict()
  .transform((q, ctx) => {
    if (q.kind === 'bore' || q.kind === 'sweep') {
      if (q.r) return { ...q, kind: q.kind, r: q.r }
      ctx.addIssue({ code: 'custom', message: '请填写区域半径' })
    } else {
      if (q.w && q.h) return { ...q, kind: q.kind, w: q.w, h: q.h }
      ctx.addIssue({ code: 'custom', message: '请填写区域宽高' })
    }
    return z.NEVER
  })
export const exemptionSchema = z
  .object({ a: id, b: id, reason: z.string().trim().min(4).max(300), proof: z.string().min(1).max(80) })
  .strict()
export const bomSchema = z
  .object({
    parts: z.array(partSchema).max(policy.maxParts),
    zones: z.array(zoneSchema).max(1000),
    exemptions: z.array(exemptionSchema).max(2000).default([]),
  })
  .strict()
export function validateBom(bom: unknown) {
  const out = bomSchema.parse(bom)
  const ids = new Set<string>()
  for (const v of [...out.parts, ...out.zones]) {
    need(!ids.has(v.id), '清单里有重复编号 ' + v.id)
    ids.add(v.id)
  }
  return out
}
const pair = (a: string, b: string) => (a < b ? a + '|' + b : b + '|' + a)
export function csvParts(src: string) {
  let table: Record<string, string>[]
  try {
    table = parse<Record<string, string>>(src, {
      columns: true,
      bom: true,
      skip_empty_lines: true,
      trim: true,
      max_record_size: 8000,
    })
  } catch {
    throw new Problem('BOM 列数或引号有误，请使用样板 CSV')
  }
  return table.map((row, i) => {
    const r: Record<string, unknown> = { ...row }
    for (const k of ['x', 'y', 'z', 'w', 'h', 'd', 'angle']) {
      if (k === 'angle' && !r.angle) r.angle = '0'
      need(r[k] !== '' && Number.isFinite(Number(r[k])), '第 ' + (i + 2) + ' 行的 ' + k + ' 需要毫米数值')
      r[k] = Number(r[k])
    }
    r.explode = [Number(r.dx) || 0, Number(r.dy) || 0, Number(r.dz) || 0]
    delete r.dx
    delete r.dy
    delete r.dz
    if (r.explodeWindow) {
      try {
        r.explodeWindow = JSON.parse(String(r.explodeWindow))
      } catch {
        throw new Problem('第 ' + (i + 2) + ' 行的 explodeWindow 需要 [起点,终点]')
      }
    } else delete r.explodeWindow
    for (const k of ['hotspot', 'physical']) if (k in r) r[k] = !['0', 'false', '否'].includes(String(r[k]))
    return partSchema.parse(r)
  })
}
export function partAt(doc: Project, s: Source, rawBox: number[]) {
  const a = doc.align[s.id]
  need(a, '先标定原图再提取零件')
  const [x = NaN, y = NaN, w = NaN, h = NaN] = rawBox
  need(
    s.width &&
      s.height &&
      [x, y, w, h].every(Number.isFinite) &&
      x >= 0 &&
      y >= 0 &&
      w > 0 &&
      h > 0 &&
      x + w <= s.width + 0.01 &&
      y + h <= s.height + 0.01,
    '图像框不在原图范围内',
  )
  const points = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ].map((p) => project(a.H, p))
  const b = orientedBox(points)
  return { x: round(b.x), y: round(b.y), w: round(b.w), h: round(b.h), angle: round(b.angle) }
}
// partAt and the source images always stay in their surveyed board frame.
// Only the card receiver adds this field to a server-recomputed fit report.
// Invalidate it together with the fit or a changed camera registration.
function boardOffset(doc: Project, verified: FitReport | null): XY {
  const f = verified?.cardFrame
  if (
    doc.category !== 'gpu' ||
    f?.schema !== 'PartScope/crew/card-frame/1' ||
    f.id !== doc.id ||
    f.asset !== doc.model?.hash ||
    !f.proof ||
    f.proof !== doc.model?.proof ||
    f.registration !== hash(doc.align) ||
    !Array.isArray(f.xy) ||
    f.xy.length !== 2 ||
    !f.xy.every(Number.isFinite)
  )
    return [0, 0]
  return f.xy
}
export function assemblyPhotoPoint(doc: Project, [x, y]: XY): XY {
  const [dx, dy] = doc.model?.cell ? boardOffset(doc, validFit(doc)) : [0, 0]
  return [x + dx, y + dy]
}
export function placementChecks(
  doc: Project,
  board?: BoardMap | null,
  reportLimit = 250,
  provisionalFrame?: object,
) {
  const maxReports = Number.isSafeInteger(reportLimit) ? Math.max(250, Math.min(20000, reportLimit)) : 250
  type CheckIssue = { code: string; message: string; ids: string[] }
  const out: CheckIssue[] = [],
    warnings: CheckIssue[] = [],
    bom = doc.bom,
    { width, height } = doc.identity
  const parts = new Map(bom.parts.map((q) => [q.id, q])),
    t = policy.maxCollisionMM
  const src = new Map(doc.sources.filter((s) => !s.quarantine).map((s) => [s.id, s]))
  const refs = new Map(board?.parts.map((p) => [p.ref, p]) || [])
  const boardRefs = new Set<string>()
  const add = (code: string, message: string, ids: string[] = [], warn = false) => {
    const list = warn ? warnings : out
    if (list.length < maxReports) list.push({ code, message, ids })
  }
  const pairs = new Map<string, SourceProof & { a: string; b: string }>()
  const verified = validFit(doc)
  // Before the cell receipt exists the receiver can use the exact object
  // it just measured and bound. A serialized copy cannot enable this path.
  const [dx, dy] =
    doc.model?.cell || (provisionalFrame && provisionalFrame === verified?.cardFrame)
      ? boardOffset(doc, verified)
      : [0, 0]
  const apart = new Set(verified?.separated.map(([a, b]) => pair(a, b)))
  for (const q of bom.exemptions) {
    if (!parts.has(q.a) || !parts.has(q.b) || q.a === q.b || !src.has(q.proof))
      add('waiver', '接触豁免缺少有效零件或依据', [q.a, q.b])
    else pairs.set(pair(q.a, q.b), q)
  }
  const world: { p: BomPart; b: { x: number; y: number; w: number; h: number } }[] = []
  const seat = doc.category === 'board' ? mounting(doc.id, bom.parts) : undefined
  const link = doc.board?.source
  for (const p of bom.parts) {
    const chain = new Set([p.id])
    let cursor = p
    while (cursor.parent) {
      const parent = parts.get(cursor.parent)
      if (!parent) {
        add('missing_parent', p.id + ' 的父件不存在', [p.id])
        break
      }
      if (chain.has(cursor.parent) || chain.size > 64) {
        add('cycle', p.id + ' 的装配树出现循环或超出 64 层', [p.id])
        break
      }
      chain.add(cursor.parent)
      cursor = parent
    }
    const s = src.get(p.proof)
    if (!s || !p.detail) add('unproven', p.id + ' 缺少可回查的证据或位置说明', [p.id])
    if (p.level === 'unknown' && p.physical) add('unknown', p.id + ' 缺乏证据，改为待查记录或补证', [p.id])
    if (p.level === 'inferred') add('estimated', p.id + ' 采用推定结构，展示时保留说明', [p.id], true)
    if (p.level === 'verified' && !['measurement', 'maker', 'fixture'].includes(s?.owner || ''))
      add('grade', p.id + ' 的原厂或实测等级没有直接依据', [p.id])
    if (p.level === 'corroborated')
      add('grade', p.id + ' 请把交叉印证登记到规格页，零件位置按实际可见等级填写', [p.id])
    if (!p.physical) continue
    if (p.repeat) {
      const sample = parts.get(p.repeat.seed)
      if (
        !sample?.physical ||
        sample.repeat ||
        sample.id === p.id ||
        !independent(src.get(p.repeat.proof)) ||
        p.repeat.data !== src.get(link)?.data ||
        !samePopulation(refs.get(p.ref), refs.get(sample?.ref))
      )
        add('repeat_proof', p.id + ' 的同封装样件、实装依据或点位文件发生变化', [p.id])
      else if (
        (['kind', 'material', 'w', 'h', 'd', 'side', 'z'] as const).some((key) => sample[key] !== p[key])
      )
        add('repeat_shape', p.id + ' 与样件 ' + sample.id + ' 的封装参数不一致，需独立核对', [
          p.id,
          sample.id,
        ])
    }
    if (p.hotspot && !p.description) add('interaction', p.id + ' 的热点缺少功能说明', [p.id])
    if (s?.format === 'image' || p.sourceBox) {
      const a = doc.align[p.proof]
      if (!a || !p.sourceBox || !s || s.format !== 'image')
        add('region', p.id + ' 缺少已标定的原图框选区域', [p.id])
      else
        try {
          const fit = partAt(doc, s, p.sourceBox)
          if (Math.hypot(fit.x + dx - p.x, fit.y + dy - p.y) > policy.maxCenterErrorMM)
            add('misaligned', p.id + ' 偏离证据框中心超过 ' + policy.maxCenterErrorMM + ' mm', [p.id])
          if (p.side !== 'both' && a.side !== p.side) add('face', p.id + ' 的正反面与标定不一致', [p.id])
        } catch {
          add('region', p.id + ' 的原图位置无效', [p.id])
        }
    }
    if (p.ref || s?.format === 'board') {
      if (boardRefs.has(p.ref)) add('duplicate_ref', p.id + ' 的位号已经被其他实体使用', [p.id])
      boardRefs.add(p.ref)
      const hit = refs.get(p.ref),
        a = doc.align[link]
      if (!hit || !a || doc.board?.mode !== 'bound' || (s?.board && s.id !== link))
        add('board_unbound', p.id + ' 引用了未核对的点位或不存在的位号', [p.id])
      else {
        const [x, y] = project(a.H, [hit.x, hit.y])
        if (Math.hypot(x + dx - p.x, y + dy - p.y) > policy.maxCenterErrorMM)
          add('board_distance', p.id + ' 偏离同位号焊盘中心超过 ' + policy.maxCenterErrorMM + ' mm', [p.id])
        if (hit.side === 'unknown' || (hit.side !== p.side && p.side !== 'both'))
          add('board_side', p.id + ' 与点位面别不一致', [p.id])
        if (hit.dnp) add('dnp', p.id + ' 是点位图中的未装器件', [p.id])
      }
    }
    if (s?.format === 'report') add('report_layout', p.id + ' 检测报告不能作为几何位置的唯一证据', [p.id])
    const b = bounds(rectCorners(p))
    const top =
      seat?.pose === 'mounted' && seat.rule.members.includes(p.id)
        ? seat.rule.maxHeight - doc.identity.depth / 2
        : doc.identity.depth / 2
    const tolX = Math.max(1.5, width * 0.03),
      tolY = Math.max(1.5, height * 0.03),
      tolZ = Math.max(1.5, doc.identity.depth * 0.03)
    if (
      b.x < -tolX ||
      b.y < -tolY ||
      b.x + b.w > width + tolX ||
      b.y + b.h > height + tolY ||
      p.z - p.d / 2 < -doc.identity.depth / 2 - tolZ ||
      p.z + p.d / 2 > top + tolZ
    )
      add('outside', p.id + ' 超出产品标称包络，请核对原点或尺寸', [p.id], true)
    world.push({ p, b })
  }
  for (const z of bom.zones) {
    if (!src.has(z.proof)) add('zone_proof', z.name + ' 缺少禁放范围依据', [z.id])
    if (z.allowed.length && (!z.reason || z.allowed.some((v) => !parts.has(v))))
      add('zone_waiver', z.name + ' 放行零件无效或没有理由', [z.id])
    const gauge = verified?.passages?.find((q) => q.zone === z.id)
    for (const { p } of world) {
      if (gauge && !gauge.failed.some(([id]) => id === p.id)) continue
      if (Math.abs(p.z - z.z) >= (p.d + z.d) / 2 - t) continue
      if (z.allowed.includes(p.id)) continue
      if (z.r ? inCircle(p, { ...z, r: z.r }, t) : z.w && z.h && overlap(p, { ...z, w: z.w, h: z.h }, t))
        add('keepout', p.id + ' 侵入「' + z.name + '」区域', [p.id, z.id])
    }
  }
  world.sort((u, v) => u.b.x - v.b.x)
  let checks = 0
  outer: for (let i = 0; i < world.length; i++) {
    const { p, b } = at(world, i)
    for (let j = i + 1; j < world.length; j++) {
      const { p: q, b: c } = at(world, j)
      if (c.x >= b.x + b.w - t) break
      if (++checks > 3000000) {
        add('density', '同一区域零件过多，请检查坐标或单位')
        break outer
      }
      if (c.y >= b.y + b.h - t || b.y >= c.y + c.h - t || Math.abs(p.z - q.z) >= (p.d + q.d) / 2 - t) continue
      if (overlap(p, q, t) && !pairs.has(pair(p.id, q.id)) && !apart.has(pair(p.id, q.id)))
        add('collision', p.id + ' 与 ' + q.id + ' 的包围体交叠，请复核结构', [p.id, q.id], true)
    }
  }
  return { errors: out, warnings, checks, physical: world.length }
}
