import type { GrantRef, DonorContext } from './types.ts'
import type { Library } from '../../library.ts'
import { z } from 'zod'
import { need } from '../../util.ts'
import { current, loadState } from './state.ts'
import { donorAnnotationState, donorAnnotationResult } from './annotation.ts'
import { ledger, offer, prepare, bind, snapshot, verifyLedger } from './stock-ledger.ts'

const groupId = z.string().regex(/^g-[a-f0-9]{12}$/)
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const key = z.string().regex(/^[a-z0-9][a-z0-9._-]+@[0-9]+\.[0-9]+\.[0-9]+$/)
const limits = ['仅锁定实测范围内可见的中性外形。未知丝印、芯片身份、焊球排列、背面和电路不随选型转用。']
export const donorStockInstructions = [
  '本轮仅实做 donorStock 选型，不修改目标项目、不进入建模、不签核。先调用 model_search({q:"SMD",origin:"library"}) 等实际检索，再读 donor_stock 的实测分组和高度参考。每个组内的每个中心与方向独立实测，同一公件可复用。禁止猜芯片、针脚和焊球阵列。',
  '优先用 options 里的合规 key 逐版 model_preview，检查材料、方向、尺寸及无丝印。无适配中性件或只有超出实测最小跨度的选项，才按组调用 donor_package。height 是毫米估值，优先参考 height.examples 中同类公件的第三维及 bounds，记录为推断，不能借用具体器件型号。',
  '若返回 ticket，必须以该 ticket 执行 model_preview，再明确调用 model_add({ticket,expected:sha256,review:几何复核与局限})；若返回 existing 则按版本 key 执行 model_preview。已有相同版本可跨组复用同次预览。只允许这些可见体或既有合规无字公件；不要创建型号专用、带隐藏脚位的封装。',
  '使用 donor_lock({stamp,items:[{groups:[分组编号],key:入库后的完整版本键,expected:sha256}]}) 批量锁定，不用传 turn 时自动比较 0/90°。stamp 是最近一次 donor_stock 或 donor_lock 给出的当前指纹。临时件不能直接锁。若碰撞则核实实际大小，不能移动、缩放或删除已实测件。锁齐后执行一次 donor_stock_verify，确认原始档案、位置与预览凭据仍可复算。',
].join('\n')

function read(lib: Library, id: string, grant: GrantRef) {
  const state = loadState(lib, id, grant)
  const a = donorAnnotationState(lib, id, grant)
  need(
    state.verified &&
      'registration' in a &&
      a.registration === state.proof &&
      a.progress === 1 &&
      a.parts?.length,
    '请先完成银色参照标注并独立复测',
  )
  return ledger(lib, id, grant, a)
}
export function donorStockState(lib: Library, id: string, grant: GrantRef) {
  try {
    return snapshot(read(lib, id, grant))
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    return {
      schema: 'PartScope/donor-stock/1',
      progress: 0,
      level: 'inferred',
      parts: [],
      zones: [],
      locks: [],
      missing: [],
      issues: [e.message],
      limits,
    }
  }
}
export async function verifiedStock(lib: Library, id: string, grant: GrantRef) {
  const report = await donorAnnotationResult(lib, id, grant)
  need(report.ok, report.issues?.[0] || '参照标注未通过复验')
  const view = read(lib, id, grant)
  need(report.metrics.proof === view.m.proof, '复测时实测位置已更新', 409, 'STALE')
  const value = await verifyLedger(view)
  const fresh = read(lib, id, grant)
  need(
    fresh.book.proof === value.proof && fresh.m.proof === value.annotation,
    '重放期间资料或公件锁已变化',
    409,
    'STALE',
  )
  return value
}
export async function donorStockResult(lib: Library, id: string, grant: GrantRef) {
  try {
    const { bytes: _bytes, ...metrics } = await verifiedStock(lib, id, grant)
    return { ok: true as const, issues: [], metrics }
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    return { ok: false as const, issues: [e.message], metrics: donorStockState(lib, id, grant) }
  }
}
export function donorStockTools(ctx: DonorContext) {
  const { lib, id, role, order, session } = ctx,
    grant = order?.donor?.grant
  need(role === 'donorStock' && order?.id === id && grant?.job === order.key && session, '仅限本单选型工位')
  const view = () => {
    current(ctx)
    return read(lib, id, grant)
  }
  const transaction = <T>(fn: () => T) =>
    ctx.serialize(async () => (lib.db.isTransaction ? fn() : lib.tx(fn)))
  ctx.tool(
    'donor_stock',
    '读取实测尺寸组、可复用无字封装版本、预览高度范围和选型指纹。公件尺寸不得缩放。',
    z.strictObject({
      offset: z.number().int().min(0).optional(),
      limit: z.number().int().min(1).max(48).optional(),
      groups: z.array(groupId).min(1).max(64).optional(),
    }),
    (q) => offer(view(), q),
  )
  ctx.tool(
    'donor_package',
    '检索后仍无适用中性件才用。按实测组自动生成可见体并暂存，需再预览、加库和锁定。height 为估值。',
    z.strictObject({
      group: groupId,
      height: z.number().positive().max(2),
    }),
    async (q) => {
      const v = view(),
        item = await prepare(v, session, q.group, q.height)
      need(v.m.proof === view().m.proof, '生成期间参照已更新，请重新测量', 409, 'STALE')
      return item
    },
  )
  ctx.tool(
    'donor_lock',
    '绑定已检索、实际预览、入库的公共件版本。撤回只影响该份参照的选型。',
    z.strictObject({
      stamp: digest,
      items: z
        .array(
          z.strictObject({
            groups: z.array(groupId).min(1).max(100),
            key,
            expected: digest,
            turn: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
          }),
        )
        .max(100)
        .default([]),
      remove: z.array(groupId).max(100).default([]),
    }),
    (q) => transaction(() => bind(view(), session, q)),
  )
  ctx.tool(
    'donor_stock_verify',
    '回放标注与公库 GLB、版次、位置、禁区和检索预览收据，返回锁定及未完成数量。',
    z.strictObject({}),
    async () => {
      current(ctx)
      const { ok, issues, metrics: m } = await donorStockResult(lib, id, grant)
      current(ctx)
      return {
        ok,
        issues,
        proof: 'proof' in m ? m.proof : undefined,
        level: m.level,
        progress: m.progress,
        locked: 'locked' in m ? m.locked : undefined,
        total: 'total' in m ? m.total : undefined,
        placements: m.parts.length,
        versions: m.locks.length,
        missing: m.missing,
        limits: m.limits,
      }
    },
  )
}
