import type { Project, Source } from '../project-types.ts'
import type { Library } from '../library.ts'
import { basename, dirname, join } from 'node:path'
import { readFileSync, statSync } from 'node:fs'
import { z } from 'zod'
import { collect, remote } from '../collect.ts'
import { design } from '../project.ts'
import { sha, need, requireValue, round, safeId, exactKey } from '../util.ts'
import { policy } from '../../rules/contract.ts'
import { object, ident, sha256, sourceType, planType, instanceType } from './contract.ts'
import { calibrate, project } from '../../lib/spatial.ts'

const capture = object({
  label: z.string().trim().min(1).max(180),
  origin: z.string().trim().min(2).max(300),
  url: z.url().max(1200).optional(),
  download: z.url().max(1200).optional(),
  sha256: sha256.optional(),
  owner: z.enum(['maker', 'review', 'measurement', 'community', 'own']),
  role: z.enum(Object.keys(policy.roles)),
  view: z.enum(Object.keys(policy.views)),
  batch: z.string().trim().max(95),
  note: z.string().max(700).optional(),
  terms: z.string().trim().max(290).default('仅供本机核对，未经许可不得分发'),
  revision: z.string().max(85).optional(),
})
export const remoteCapture = object({
  rev: z.number().int().positive(),
  source: capture.extend({ download: z.url().max(1200) }),
})
export async function addSource(
  lib: Library,
  doc: Project,
  raw: unknown,
  local?: { name: string; bytes: Buffer },
  limits: Parameters<typeof collect>[3] = {},
) {
  const { download, sha256: expected, ...meta } = capture.parse(raw)
  if (expected) {
    const old = doc.sources.find((s) => s.hash === expected)
    if (old) {
      need(
        old.role === meta.role && old.batch === meta.batch && !old.quarantine,
        '同一原件已有不同用途或批次，请核对',
      )
      lib.get(old.hash)
      return old
    }
  }
  const file = local || (await remote(requireValue(download, 'Missing source URL')))
  const digest = sha(file.bytes)
  need(!expected || digest === expected, '资料更新或原件内容不一致，请先核对新版', 409, 'SOURCE_CHANGED')
  const old = doc.sources.find((s) => s.hash === digest)
  if (old) {
    need(!old.quarantine && old.batch === meta.batch, '不能跨批次复用隔离原件')
    return old
  }
  const s = await collect(
    lib,
    file.bytes,
    { ...meta, url: meta.url || download, filename: file.name },
    limits,
  )
  need(
    ['image', 'pdf', 'report', 'board'].includes(s.format),
    '请提供原图、正式图纸、检测报告或点位图，网页文字不能作为装配依据',
  )
  doc.sources.push(s)
  return s
}
export async function acquire(lib: Library, id: string, rev: number, raw: unknown) {
  lib.compare(id, rev)
  const { doc } = lib.read(id),
    count = doc.sources.length
  need(!doc.approval && !doc.factory?.freeze, '已锁定版本请使用独立取证修订')
  const source = await addSource(lib, doc, raw)
  lib.compare(id, rev)
  const saved = doc.sources.length !== count ? lib.commit(doc, rev, '归档原始资料并记录指纹') : null
  const { hash, format, width, height, pages, view, batch } = source
  return { rev: saved?.rev || rev, hash, format, width, height, pages, view, batch }
}
// CLI-only: resolve an operator-provided packet of source basenames. No agent
// tool can supply a path. A repeated import never aliases a different revision.
const kitSchema = z.object({
  format: z.string(),
  id: z.string(),
  category: z.string(),
  identity: z.looseObject({ sku: z.string(), batch: z.string() }),
  raw: z.array(capture.extend({ id: ident, file: z.string().optional() })),
})
export async function archiveKit(
  lib: Library,
  file: string | undefined,
  rev: number,
  { offline = false } = {},
) {
  need(file, 'Missing intake manifest')
  const kit = kitSchema.parse(JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')))
  need(
    kit.format === 'PartScope/evidence/2' &&
      Array.isArray(kit.raw) &&
      kit.raw.length > 0 &&
      kit.raw.length <= 400,
    '资料包格式无效',
  )
  const id = safeId(kit.id)
  lib.compare(id, rev)
  const doc = rev ? lib.read(id).doc : design(kit)
  const prior = doc.sources.length
  need(
    !doc.approval && !doc.model && !doc.stock && !doc.recipe && !doc.bom.parts.length,
    '请勿覆盖独立模型。新品或不同批次请单独建档',
  )
  need(
    exactKey(doc.identity.sku) === exactKey(kit.identity.sku) && doc.category === kit.category,
    '型号不同，不能混合',
  )
  if (!prior && !doc.factory) doc.identity = design(kit).identity
  need(doc.identity.batch === kit.identity.batch, '实物批次与项目不一致')
  const result: Record<string, Pick<Source, 'id' | 'hash' | 'width' | 'height' | 'pages'>> = {},
    names = new Set<string>()
  for (const raw of kit.raw) {
    const { id: alias, file: part, ...meta } = raw
    ident.parse(alias)
    need(!names.has(alias), '资料别名重复')
    names.add(alias)
    let local: { name: string; bytes: Buffer } | undefined
    if (part) {
      need(
        part === basename(part) && !/[/\\:]/.test(part) && !['.', '..'].includes(part),
        '原件应与清单在同一目录',
      )
      const path = join(dirname(file), part)
      const st = statSync(path)
      need(st.isFile() && st.size <= 64 * 1024 ** 2, '资料过大，请先整理')
      local = { name: part, bytes: readFileSync(path) }
    } else need(!offline && meta.download, '缺少本地原件或公开下载地址')
    const s = await addSource(lib, doc, meta, local)
    result[alias] = { id: s.id, hash: s.hash, width: s.width, height: s.height, pages: s.pages }
  }
  lib.compare(id, rev)
  if (prior !== doc.sources.length)
    rev = lib.commit(doc, rev, '导入同批次取证清单，归档 ' + (doc.sources.length - prior) + ' 份原件').rev
  return { id, rev, sources: result }
}

// Measurement shorthands are resolved to explicit immutable millimetre
// positions before the plan can be submitted. A point without a traced box
// or supplied by another sample is rejected by the independent verifier.
const measurement = z.looseObject({
  id: ident,
  size: planType.shape.size,
  sources: z.array(z.unknown()),
  parts: z.array(
    z.looseObject({
      x: z.number().nullish(),
      y: z.number().nullish(),
      box: instanceType.shape.box,
      proof: ident,
    }),
  ),
})
export function materialize(input: unknown) {
  const plan = measurement.parse(input)
  const [w, h] = plan.size,
    photos = new Map<string, ReturnType<typeof calibrate>>()
  for (const raw of plan.sources) {
    const s = sourceType.parse(raw)
    if (s.registration) photos.set(s.id, calibrate(s.registration.points, s.registration.side, w, h))
  }
  return {
    ...plan,
    parts: plan.parts.map((p) => {
      if (p.x != null && p.y != null) return p
      const [a, b, c, d] = p.box
      const [x, y] = project(requireValue(photos.get(p.proof), '未标定的照片 ' + p.proof).H, [
        a + c / 2,
        b + d / 2,
      ])
      return { ...p, x: p.x ?? round(x, 5), y: p.y ?? round(y, 5) }
    }),
  }
}
