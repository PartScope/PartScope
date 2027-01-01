import type { Order, JobContext } from './types.ts'
// An operator's picture points at a problem. It is deliberately kept out of
// the sources, evidence counts and approval digest of the product.
import type { Library } from '../library.ts'
import { z } from 'zod'
import { join } from 'node:path'
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { atomic, need, requireValue, safeId } from '../util.ts'
import { liveSnapshot } from '../live.ts'
const axis = z.number().finite().min(-100).max(100)
const v = z.tuple([axis, axis, axis])
const ratio = z.number().finite().min(0).max(1)
const context = z.strictObject({
  id: z.string().max(55),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  seq: z.number().int().min(0),
  rev: z.number().int().min(1),
  source: z.enum(['live', 'projects', 'prefab']),
  part: z.string().max(144).optional(),
  point: z.tuple([ratio, ratio]).optional(),
  pose: z.strictObject({
    eye: v,
    aim: v,
    up: v,
    view: z.string().max(45),
    target: z.string().max(144).optional(),
  }),
})
export async function picture(bytes?: Buffer) {
  if (!bytes) return
  need(
    Buffer.isBuffer(bytes) && bytes.length > 12 && bytes.length <= 12 * 1024 * 1024,
    '只接受小于 12 MiB 的预览截图',
  )
  const { default: sharp } = await import('sharp')
  try {
    const src = sharp(bytes, { limitInputPixels: 26000000, failOn: 'warning' })
    const h = await src.metadata()
    need(
      ['png', 'jpeg', 'webp'].includes(h.format) && !((h.pages ?? 1) > 1) && h.width >= 16 && h.height >= 16,
      '截图格式不可用',
    )
    return await src
      .resize({ width: 1680, height: 1260, fit: 'inside', withoutEnlargement: true })
      .removeAlpha()
      .png()
      .toBuffer()
  } catch {
    need(false, '无法解码预览截图，请重新取景', 422, 'IMAGE')
  }
}
export function reference(lib: Library, o: Order, input: unknown, image?: Buffer) {
  if (!input) {
    need(!image, '截图需关联工单与画面')
    return
  }
  const p = context.safeParse(input)
  need(p.success, '缺少预览构图或帧信息，请重新选取画面')
  const q = p.data
  need(o.id === q.id, '截图不属于当前工单', 409, 'STALE')
  const snap = liveSnapshot(lib, o.id, q.source !== 'projects' && q.seq ? q.seq : null, false)
  const model =
    q.source === 'prefab'
      ? snap.prefab?.model
      : q.source === 'live' && snap.source === 'live'
        ? snap.model
        : q.source === 'projects'
          ? snap.saved
          : null
  const steps = q.source === 'prefab' ? snap.prefab?.steps : snap.steps
  need(
    q.rev === snap.rev &&
      q.hash === model?.hash &&
      (!q.seq || steps?.some((f) => f.seq === q.seq && f.hash === q.hash)),
    '这张画面的资料或帧已更新，请重新取景或仅发送文字',
    409,
    'STALE',
  )
  const part = q.part && model.components.find((p) => p.id === q.part)
  need(!q.part || part, '所选部件已不在本帧', 409, 'STALE')
  need(!q.point || image, '标记点需要附上截图')
  return {
    ...q,
    part: part
      ? { id: part.id, label: part.label, side: part.side, center: part.center, size: part.size }
      : undefined,
    image: image ? lib.put(image) : undefined,
  }
}
export function imageOf(lib: Library, o: Order, id: string) {
  const r = requireValue(
    o.feedback.find(
      (f) => f.id === safeId(id) && f.by === 'user' && f.context?.id === o.id && f.context?.image,
    ),
    '未找到这张工单的反馈图',
    404,
    'NOT_FOUND',
  )
  const image = requireValue(r.context?.image, 'Missing image')
  return lib.get(typeof image === 'string' ? image : image.hash)
}
const included = (ctx: JobContext) =>
  ctx.feedback.filter(
    (f): f is typeof f & { id: string; context: NonNullable<typeof f.context> } =>
      !!f?.id && f.by === 'user' && !!f.context?.image && f.context.id === ctx.id,
  )
export function remarkTools(ctx: JobContext) {
  const items = included(ctx)
  if (!items.length) return
  ctx.tool(
    'crew_feedback_image',
    '打开当前工单操作员指出问题的预览截图。point 为从左上开始的横纵比例，pose 为取景相机。截图只供排查，不能作为实物原件。',
    z.strictObject({ id: z.enum(items.map((i) => i.id)) }),
    ({ id }) => {
      ctx.valid()
      const { note, context } = requireValue(
        items.find((v) => v.id === id),
        'Missing feedback',
      )
      return { note, context, image: imageOf(ctx.lib, ctx.order, id) }
    },
  )
}
export function cellImages(ctx: JobContext, site: string) {
  const items = included(ctx)
  if (!items.length) return ''
  const records: [string, string, [number, number] | null][] = []
  for (const s of items) {
    ctx.valid()
    const image = imageOf(ctx.lib, ctx.order, s.id)
    const name = safeId(s.id) + '.png'
    const dest = join(site, name)
    if (existsSync(dest)) {
      need(
        !lstatSync(dest).isSymbolicLink() && realpathSync(dest) === dest && readFileSync(dest).equals(image),
        '工位反馈图片冲突',
      )
    } else atomic(dest, image)
    records.push([s.id, name, s.context.point || null])
  }
  return (
    '请实际打开当前工单反馈截图，按左上角为原点的横纵比例 point 和随附部件编号排查。仅供定位，不能作为实物证据。' +
    JSON.stringify(records)
  )
}
