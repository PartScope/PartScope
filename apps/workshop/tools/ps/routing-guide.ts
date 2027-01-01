import { readJSON as json } from './common.ts'
import { isRecord } from '../../../web/src/platform/products.ts'
interface GuideProduct {
  id: string
  category: string
  components: { id: string }[]
}
interface LayoutSpec {
  routing?: { zones: { id: string }[]; passages?: { id: string }[]; patterns: { family: string }[] }
  mounts?: { gpu?: { riser?: object }; psu?: { ac?: object } }
}
interface LayoutBody extends LayoutSpec {
  profiles?: { options: { id: string; spec?: LayoutSpec }[] }
}
interface LayoutEntry {
  id: string
  patterns: number
  families: string[]
  independent?: number
  shots?: number
}
// The private guide covers more cable families than the solver supports.
// Only the existing, separately checked chassis.routing data enters a package.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { libraryRoot } from '@partscope/store'
import { safeId } from '../../engine/util.ts'
import { chassisFor } from './chassis.ts'
import { coverage, sourceKey } from './wiring.ts'

export const guideFamilies = Object.freeze([
  'atx',
  'eps',
  'gpu',
  'pcie',
  'sata',
  'sataData',
  'ac',
  'pwm',
  'pump',
  'argb',
  'usb2',
  'usb3',
  'typeE',
  'audio',
  'frontPanel',
  'display',
  'riser',
  'hose',
  'gpu-hose',
])
const text = z
  .string()
  .trim()
  .min(1)
  .max(1200)
  .refine(
    (s) =>
      /[\p{L}\p{N}]/u.test(s) &&
      !/^(?:待补充?|待核对?|待定|待查|待写|待测|未知|无|暂无|不适用|略|同上|none|n\/?a|tbd|todo|null|unknown|not applicable)[.。！! ]*$/i.test(
        s,
      ),
    '缺少实质内容',
  )
const detail = text.refine((s) => [...s.matchAll(/[\p{L}\p{N}]/gu)].length >= 3, '请写明具体情况')
const video = z.strictObject({
  url: z
    .string()
    .trim()
    .max(1024)
    .refine((s) => {
      try {
        const u = new URL(s)
        return (
          ['http:', 'https:'].includes(u.protocol) &&
          !u.username &&
          !u.password &&
          !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
        )
      } catch {
        return false
      }
    }, '需要无凭据的公开视频链接'),
  kind: z.enum(['build', 'teardown']),
  observed: detail,
})
const mode = z.strictObject({ name: text, tradeoff: detail, check: detail })
const route = z.strictObject({
  via: z.array(text).min(1).max(48),
  route: detail,
  basis: z.enum(['observed', 'inferred']),
})
const notApplicable = z.strictObject({ na: detail })
const header = z.strictObject({
  id: z.string(),
  videos: z.array(video).min(1).max(256),
  modes: z.array(mode).min(1).max(128),
  routes: z.record(z.string(), z.unknown()),
})
function addErrors(
  issues: string[],
  parsed: { error: { issues: { path: PropertyKey[]; message: string }[] } },
  prefix = '',
) {
  for (const issue of parsed.error.issues) issues.push(prefix + issue.path.join('.') + ' · ' + issue.message)
}
function layouts(body?: LayoutBody) {
  if (!body) return []
  return (body.profiles?.options || [{ id: 'default' }]).map((option) => ({
    id: option.id,
    spec: ('spec' in option && option.spec) || body,
  }))
}
export function checkRoutingGuide(data: unknown, p: GuideProduct, body?: LayoutBody) {
  const issues: string[] = [],
    warnings: string[] = [],
    rows: (
      | { na: string; key: string }
      | { refs: string[]; via: string[]; route: string; basis: 'observed' | 'inferred'; key: string }
    )[] = [],
    missing: string[] = []
  const h = header.safeParse(data)
  if (!h.success) addErrors(issues, h)
  if (!isRecord(data) || data.id !== p.id) issues.push('routing-guide.json · 产品编号不匹配，应为 ' + p.id)
  const videos = h.success ? h.data.videos : [],
    modes = h.success ? h.data.modes : []
  const films = new Set(videos.map((v) => sourceKey(v.url)))
  const kinds = new Set(videos.map((v) => v.kind))
  if (films.size < videos.length) warnings.push('同一视频的多个时间点或重复链接只计一次')
  for (const kind of ['build', 'teardown'] as const)
    if (!kinds.has(kind)) warnings.push('未记录' + (kind === 'build' ? '装机' : '拆解') + '视频')
  if (new Set(modes.map((m) => m.name)).size !== modes.length) issues.push('modes · 玩法名称重复')
  const specs = layouts(body).map((l) => l.spec)
  const known = new Set((p.components || []).map((c) => c.id))
  const published = new Set<string>()
  for (const spec of specs) {
    for (const area of [...(spec.routing?.zones || []), ...(spec.routing?.passages || [])]) known.add(area.id)
    for (const pattern of spec.routing?.patterns || []) published.add(pattern.family)
  }
  const all = isRecord(data) && isRecord(data.routes) ? data.routes : {}
  for (const key of Object.keys(all || {}))
    if (!guideFamilies.includes(key)) issues.push('routes.' + key + ' · 未登记的线种')
  const counts = { observed: 0, inferred: 0, na: 0 }
  for (const key of guideFamilies) {
    const prefix = 'routes.' + key
    if (!Object.hasOwn(all, key)) {
      missing.push(key)
      continue
    }
    const raw = all[key]
    const parsed = (isRecord(raw) && Object.hasOwn(raw, 'na') ? notApplicable : route).safeParse(raw)
    if (!parsed.success) {
      addErrors(issues, parsed, prefix + '.')
      continue
    }
    const item = parsed.data
    if ('na' in item) {
      if (published.has(key)) issues.push(prefix + ' · 与公开的同类走线建议矛盾')
      if (key === 'riser' && specs.some((s) => s.mounts?.gpu?.riser))
        issues.push(prefix + ' · 机箱已登记转接线')
      if (key === 'ac' && specs.some((s) => s.mounts?.psu?.ac))
        issues.push(prefix + ' · 机箱已登记交流延长线')
      counts.na++
      rows.push({ key, ...item })
      continue
    }
    const refs: string[] = []
    for (const via of item.via) {
      const id = via.replace(/^#/, '')
      if (known.has(id)) refs.push(id)
      else if (via.startsWith('#')) issues.push(prefix + '.via · 找不到分件或走线区域 ' + via)
    }
    counts[item.basis]++
    rows.push({ key, ...item, refs })
  }
  if (missing.length) issues.push('routes · 尚未覆盖 ' + missing.join(' / '))
  if (!counts.observed && !counts.inferred) issues.push('routes · 至少需要一条可执行的走线建议')
  const manual = rows.filter((r) => 'refs' in r && !r.refs.length).map((r) => r.key)
  if (manual.length) warnings.push('借道使用结构名称，需对照实物及模型复核 · ' + manual.join(' / '))
  return {
    id: p.id,
    ok: !issues.length,
    issues,
    warnings,
    missing,
    counts,
    films: films.size,
    videos,
    modes,
    rows,
  }
}

// Read the registration without creating a library during preview. At
// release the publisher supplies the actual previous edition instead.
export function installedChassis(id: string, root = libraryRoot()) {
  const dbPath = join(root, 'index.sqlite')
  if (!existsSync(dbPath)) return false
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    return !!db
      .prepare(
        "SELECT 1 FROM active a JOIN packages p ON p.id=a.id AND p.version=a.version WHERE a.id=? AND p.category='chassis'",
      )
      .get(id)
  } finally {
    db.close()
  }
}
export function auditRoutingGuide(
  dir: string,
  p: GuideProduct,
  { guides, body }: { guides?: string; body?: LayoutBody } = {},
) {
  const id = safeId(p.id)
  if (p.category !== 'chassis') throw Error(id + ' · 仅适用于机箱')
  const file = guides ? join(guides, id + '.json') : join(dir, 'routing-guide.json')
  const setup = body ? { body, issues: [] } : chassisFor(dir, p)
  const issues = [...setup.issues]
  let guide: unknown
  if (!existsSync(file))
    issues.push(
      '缺少 ' + (guides ? id + '.json' : 'routing-guide.json') + '，请按机箱规范补齐视频、玩法与走线',
    )
  else
    try {
      guide = json(file)
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

      issues.push('routing-guide.json · ' + e.message)
    }
  const entries: LayoutEntry[] = []
  const report = { ...checkRoutingGuide(guide, p, setup.body), layouts: entries }
  if (guide === undefined) report.issues = []
  const ledgerFile = join(dir, 'evidence', 'wiring.json')
  let ledger: unknown
  if (existsSync(ledgerFile))
    try {
      ledger = json(ledgerFile)
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

      issues.push('evidence/wiring.json · ' + e.message)
    }
  for (const { id: layout, spec } of layouts(setup.body)) {
    const routing = spec.routing
    const entry: LayoutEntry = {
      id: layout,
      patterns: routing?.patterns?.length || 0,
      families: [...new Set(routing?.patterns.map((p) => p.family) || [])],
    }
    report.layouts.push(entry)
    if (routing?.patterns.length && !ledger)
      issues.push(layout + ' · 公开建议缺少 evidence/wiring.json 视频账本')
    if (ledger)
      try {
        const proof = coverage(ledger, routing)
        entry.independent = proof.independent
        entry.shots = proof.shots
      } catch (caughtReason) {
        const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

        issues.push(layout + ' · 走线账本 · ' + e.message)
      }
  }
  report.issues = [...new Set([...issues, ...report.issues])]
  report.ok = !report.issues.length
  return report
}
// --guide always audits a historical model. Normal unrelated updates may
// omit the sidecar when the same chassis is already installed.
export function routingGate(
  dir: string,
  p: GuideProduct,
  { body, existing }: { body?: LayoutBody; existing?: boolean } = {},
) {
  if (p.category !== 'chassis') return
  try {
    if (!existsSync(join(dir, 'routing-guide.json')) && (existing ?? installedChassis(p.id))) return
    const { id, ok, issues, warnings, counts, missing, films, videos, modes, layouts } = auditRoutingGuide(
      dir,
      p,
      { body },
    )
    return {
      id,
      ok,
      issues,
      warnings,
      counts,
      missing,
      films,
      modes: modes.length,
      videoKinds: [...new Set(videos.map((v) => v.kind))],
      layouts,
    }
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

    return { id: p.id, ok: false, issues: [e.message], warnings: [] }
  }
}
