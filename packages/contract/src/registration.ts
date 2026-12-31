import { pcieSurveyIssues } from './pcie.ts'
import { z } from 'zod'

// The selection travels in share links and assembly examples. Never use an
// option label, a URL or a path as a key to a physical configuration.
const safeKey = (s: string) => !['__proto__', 'prototype', 'constructor'].includes(s)
export const caseProfileId = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,36}$/)
  .refine(safeKey)
const slotId = z
  .string()
  .regex(/^[a-zA-Z0-9_.-]{1,60}$/)
  .refine(safeKey)
const owner = z
  .string()
  .regex(/^[a-zA-Z0-9_.:-]{1,96}$/)
  .refine(safeKey)
const mm = z.number().min(-5000).max(5000)
const point = z.tuple([mm, mm, mm])
const axis = point.refine((a) => Math.abs(Math.hypot(...a) - 1) < 1e-4, '安装方向需要单位向量')
const pegMount = z
  .strictObject({ kind: z.literal('rear-direct'), along: axis, up: axis })
  .refine(
    ({ along, up }) => Math.abs(along.reduce((v, x, i) => v + x * up[i]!, 0)) < 1e-4,
    '背面直插的长度轴与插拔轴需要正交',
  )
const slot = z.looseObject({
  id: slotId,
  position: z.int().min(1).max(16),
  primary: z.boolean().optional(),
  mechanical: z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(8), z.literal(16)]),
  coverParts: z.array(owner).max(512).optional(),
})
const seat = z.looseObject({ at: point })
// Existing single-face boards may predate numbered sockets and explicit
// contacts. Only boards declaring a rear PEG opt into this registration.
const rearBoard = z
  .looseObject({
    peg: slotId,
    pegMount,
    expansionSlots: z.array(slot).min(1).max(17),
    rules: z.looseObject({ frame: z.looseObject({ seats: z.record(z.string(), z.unknown()) }) }),
  })
  .superRefine((b, ctx) => {
    const ids = new Set<string>(),
      front = new Set<number>()
    const problem = (path: PropertyKey[], message: string) => ctx.addIssue({ code: 'custom', path, message })
    if (b.unavailable === true) problem(['unavailable'], '未登记装机基准的主板不能声明背面直插')
    const primary = b.expansionSlots.filter((s) => s.primary)
    if (primary.length !== 1 || primary[0]?.id !== b.peg)
      problem(['expansionSlots'], '主插槽必须唯一并与 peg 一致')
    for (const [i, s] of b.expansionSlots.entries()) {
      const field = (key: string, msg: string) => problem(['expansionSlots', i, key], msg)
      if (ids.has(s.id)) field('id', '插槽标识重复')
      ids.add(s.id)
      if (s.primary) {
        if (s.position !== 1) field('position', '背面主槽从 1 开始编号')
        if (s.mechanical !== 16) field('mechanical', '主显卡槽须接受 ×16 金手指')
      } else {
        if (front.has(s.position)) field('position', '正面扩展槽位置重复')
        front.add(s.position)
      }
      const parsed = seat.safeParse(b.rules.frame.seats[s.id])
      if (!parsed.success || (s.primary ? parsed.data.at[2] >= 0 : parsed.data.at[2] < 0))
        problem(
          ['rules', 'frame', 'seats', s.id, 'at'],
          '插槽需提供实际接点三坐标，背面主槽的 Z 必须为负，正面为非负',
        )
      if (s.coverParts && new Set(s.coverParts).size !== s.coverParts.length)
        field('coverParts', '插槽盖板重复')
    }
    if (front.size && !front.has(1)) problem(['expansionSlots'], '正面扩展槽从 1 开始编号')
  })
export const assemblyInfoSchema = z.record(z.string(), z.unknown()).superRefine((info, ctx) => {
  if (
    Array.isArray(info.expansionSlots) &&
    info.expansionSlots.some(
      (s: unknown) =>
        typeof s === 'object' &&
        s !== null &&
        (('maxEdge' in s && s.maxEdge != null) ||
          ('removableParts' in s && s.removableParts != null) ||
          ('fixedBlockers' in s && s.fixedBlockers != null)),
    )
  ) {
    for (const message of pcieSurveyIssues(info.expansionSlots, undefined))
      ctx.addIssue({ code: 'custom', path: ['expansionSlots'], message })
  }
  if (info.pegMount === undefined) return
  const checked = rearBoard.safeParse(info)
  if (!checked.success)
    for (const issue of checked.error.issues)
      ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message })
})
export const exampleSchema = z.looseObject({ caseProfile: caseProfileId.optional() })

export function checkBoardRegistration(info: unknown, peg: unknown, owners: ReadonlySet<string>) {
  const checked = rearBoard.safeParse(info)
  if (!checked.success)
    return checked.error.issues.map((x) => 'rig.info.' + x.path.join('.') + ' · ' + x.message)
  const board = checked.data,
    issues: string[] = []
  if (peg !== board.peg) issues.push('targets.peg · 主板交互目标与 rig.info.peg 不一致')
  for (const [i, s] of board.expansionSlots.entries()) {
    if (!owners.has(s.id)) issues.push('rig.info.expansionSlots.' + i + '.id · 缺少实体 ' + s.id)
    for (const [j, id] of (s.coverParts || []).entries())
      if (!owners.has(id))
        issues.push('rig.info.expansionSlots.' + i + '.coverParts.' + j + ' · 缺少盖板 ' + id)
  }
  return issues
}
