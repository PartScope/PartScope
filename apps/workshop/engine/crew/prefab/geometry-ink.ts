import type { BomPart } from '../../project-types.ts'
import type { GeometrySegment } from '../geometry/contract.ts'
import type { PrefabAssembly } from './geometry.ts'
import { z } from 'zod'
import { createCanvas } from '@napi-rs/canvas'
import sharp from 'sharp'
import { need, requireValue, hash, sha, round } from '../../util.ts'
import { inputs } from '../geometry/contract.ts'
import { sourceOf, projection } from '../geometry/evidence.ts'
import { checkGroup, localKey } from '../geometry/build.ts'
import { probeSurface } from '../geometry/surface.ts'
import { drawWord } from './geometry-type.ts'
import { lettering } from './geometry-trace.ts'

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/)
const pixel = z.number().int().min(0).max(60000)
const row = z.strictObject({
  label: z.string().trim().min(1).max(90),
  box: z
    .tuple([pixel, pixel, pixel, pixel])
    .describe('单行或整标原始像素框 [左,上,宽,高]。各行可不同大小及偏移。'),
  channel: z.enum(['luma', 'red', 'green', 'blue', 'chroma', 'distance']).default('luma'),
  match: color.optional().describe('distance 模式下取样的印墨颜色，dark 选接近此色的字样'),
  polarity: z.enum(['dark', 'light']).default('dark'),
  threshold: z
    .number()
    .int()
    .min(0)
    .max(254)
    .optional()
    .describe('省略时用框内双峰阈值。数值表示通道或归一化颜色距离。'),
  minArea: z
    .number()
    .min(0.05)
    .max(14)
    .default(0.45)
    .describe('去掉小于此面积的杂色点，单位为原片像素的平方'),
  smooth: z.number().min(0.06).max(0.8).default(0.23).describe('原片轮廓允许简化距离，单位为像素'),
  ink: color.default('#27201d'),
})
export const imprintInput = z.strictObject({
  expected: inputs.geometry_commit.shape.expected,
  owner: inputs.geometry_surface.shape.owner,
  source: inputs.geometry_photo.shape.source,
  rows: z.array(row).min(1).max(6),
  action: z.enum(['preview', 'apply']).default('preview'),
  proof: inputs.geometry_commit.shape.expected
    .optional()
    .describe('apply 时必须填写上次 preview 提供的 proof'),
})
export type PrintRow = z.output<typeof row>
type Request = z.output<typeof imprintInput>
type PrintSpec = Pick<Request, 'owner' | 'source' | 'rows'>
export type PrintEntry = PrintSpec & {
  meta: Awaited<ReturnType<typeof render>>['meta']
  proof: string
  placement: string
}
const word = (s: string) =>
  s
    .normalize('NFKC')
    .replace(/[\s|]+/gu, '')
    .toLocaleLowerCase('en')
function enclosure(rows: PrintRow[]): [number, number, number, number] {
  const frames = rows.map((q) => q.box)
  const left = Math.min(...frames.map((b) => b[0])),
    top = Math.min(...frames.map((b) => b[1]))
  const right = Math.max(...frames.map((b) => b[0] + b[2])),
    bottom = Math.max(...frames.map((b) => b[1] + b[3]))
  return [left, top, right - left, bottom - top]
}
function boxes(a: PrefabAssembly, p: BomPart, q: PrintSpec) {
  const s = sourceOf(a.doc, q.source),
    box = enclosure(q.rows)
  const [u, v, w, h] = box
  need(
    a.recipe.allowed.includes(s.id) && a.doc.align[s.id]?.side === p.side && p.side === 'front',
    '字标只限可见且已核准的正面原片',
  )
  need(
    p.marking && word(q.rows.map((r) => r.label).join('')) === word(p.marking),
    '各行文字必须合成原片已核对的 marking，字样不足请先核实',
  )
  need(
    s.width &&
      s.height &&
      w * h <= s.width * s.height * 0.135 &&
      w * h <= 500000 &&
      w / h >= 0.45 &&
      w / h <= 48 &&
      u + w <= s.width &&
      v + h <= s.height,
    '请只框局部已确认字标，不能使用完整表面',
  )
  const aligned = projection(a.doc, s, box),
    theta = (p.angle * Math.PI) / 180
  const dx = aligned.x - p.x,
    dy = aligned.y - p.y,
    x = dx * Math.cos(theta) + dy * Math.sin(theta),
    y = dy * Math.cos(theta) - dx * Math.sin(theta)
  need(Math.abs(p.angle - aligned.angle) < 3, '文字排印需要同向、已配准正面')
  need(
    Math.abs(x) + aligned.w / 2 <= p.w / 2 + 0.12 &&
      Math.abs(y) + aligned.h / 2 <= p.h / 2 + 0.12 &&
      aligned.w * aligned.h < p.w * p.h * 0.5,
    '字标越过已测印刷面，请重新核对原片字框',
  )
  return { s, box, aligned, x, y }
}
async function render(a: PrefabAssembly, p: BomPart, q: PrintSpec) {
  const { s, box, aligned, x, y } = boxes(a, p, q)
  const original = a.lib.get(s.hash)
  need(sha(original) === s.hash, '字标原件指纹变化')
  const [u, v, w, h] = box
  const W = Math.round((2048 * w) / Math.max(w, h)),
    H = Math.round((2048 * h) / Math.max(w, h))
  const canvas = createCanvas(W, H),
    ctx = canvas.getContext('2d')
  const records: (PrintRow & Awaited<ReturnType<typeof lettering>>['details'])[] = []
  for (const r of q.rows) {
    const { word, details } = await lettering(original, r)
    const [x, y, a, b] = r.box
    drawWord(ctx, word, [((x - u) * W) / w, ((y - v) * H) / h, (a * W) / w, (b * H) / h], r.ink)
    records.push({ ...r, ...details })
  }
  const png = await canvas.encode('png')
  const data = await sharp(png).extractChannel(3).raw().toBuffer()
  let n = 0
  for (const alpha of data) if (alpha > 95) n++
  need(n > W * H * 0.002 && n < W * H * 0.7, '未能分离出可靠的笔画')
  const meta = {
    schema: 'PartScope/wordmark/1',
    owner: p.id,
    source: s.id,
    original: s.hash,
    registration: hash(a.doc.align[s.id]),
    box,
    width: W,
    height: H,
    rows: records,
    asset: sha(png),
  }
  return { png, meta, proof: hash(meta), x, y, aligned }
}
export async function imprint(a: PrefabAssembly, q: Request, signal: AbortSignal) {
  const v = a.recipe
  const p = requireValue(a.partById.get(q.owner), '未知印刷面')
  const group = requireValue(a.groups.get(p.id), '请先按原片创建有可印刷表面的实体')
  const choice = requireValue(a.decisions.get(p.id), '还需完成实体锁定')
  need(choice.item.mode === 'custom' && !['EDGE', 'EDGE_PCB'].includes(q.owner), '禁止在标准接口上加字')
  const { png, meta, proof, x, y, aligned } = await render(a, p, q)
  const [X, Y] = [round(x, 6), round(y, 6)]
  const { points } = await probeSurface(a, { owner: p.id, face: 'upper', points: [[X, Y]] }, signal)
  const at = requireValue(points[0]?.textAt, '目标签名位于开孔或倾斜面，请分开选择可靠的平整区域')
  const line = p.marking
    .split(/\r?\n|[|]/)
    .map((s) => s.trim())
    .find(Boolean)
  need(line && line.length <= 90, '请按已核原行拆分字样')
  need(q.rows[0], 'Missing wordmark placement')
  const stamp: GeometrySegment = {
    type: 'text',
    at,
    size: [aligned.w, aligned.h, 0.001],
    rotate: [0, 0, round(aligned.angle - p.angle, 6)],
    text: { label: line, source: q.source, box: meta.box, ink: q.rows[0].ink, family: 'bold-italic' },
  }
  const segments = group.segments.filter((s) => s.type !== 'text').concat(stamp)
  const next = { ...group, segments, pose: localKey(a.doc, p, choice, segments) }
  checkGroup(a.doc, p, next)
  const image = await sharp(png)
    .resize({ width: 1240, height: 740, fit: 'inside' })
    .flatten({ background: '#b79e78' })
    .png()
    .toBuffer()
  const summary = { proof, meta, at, size: stamp.size, image }
  if (q.action === 'preview') return summary
  need(q.proof === proof, '请先按相同框及参数预览，认真核对原字形后用正确的 proof 应用', 409, 'STALE_IMPRINT')
  const entry = { owner: p.id, source: q.source, rows: q.rows, meta, proof, placement: hash(stamp) }
  v.imprints = [...(v.imprints || []).filter((r) => r.owner !== p.id), entry]
  v.groups = v.groups.map((g) => (g.owner === p.id ? next : g))
  delete v.frame
  return summary
}
export async function replayPrints(a: PrefabAssembly, parts: BomPart[]) {
  const letters = new Map<string, { png: Buffer; proof: string }>()
  for (const p of parts) {
    const entry = a.recipe.imprints?.find((r) => r.owner === p.id)
    if (!entry) continue
    const text = a.groups.get(p.id)?.segments.filter((s) => s.text)
    need(text?.length === 1 && entry.placement === hash(text[0]), '印刷面位置变化，需重新核对原片 ' + p.id)
    const { png, proof } = await render(a, p, entry)
    need(
      proof === entry.proof && hash(entry.meta) === proof,
      '标志轮廓或原始字号已变化，请重新生成并核对 ' + p.id,
    )
    letters.set(p.id, { png, proof })
  }
  return letters
}
