import type { WorkshopProduct } from '../installed.ts'
import type { FitReport } from '../project-types.ts'
import type { Library } from '../library.ts'
import { writeFileSync } from 'node:fs'
import { need, sha } from '../util.ts'
import { products, search, sampleInfo, revision, lookup, recipeLibrary } from './source.ts'
import { buildSample, checkSample, initialize, inspectAssembly } from './build.ts'
import { referenceLinks } from './plan.ts'
import { prepare, binary } from './write.ts'
import { renderSheet } from '../stock/preview.ts'
import { validFit } from '../fit-record.ts'

import { relations, findRelation, pairSummary, pmicOf, pairPath } from '@partscope/renderer/recipes/relations'
const compact = (p: WorkshopProduct) => {
  const d = p.drive,
    m = p.module,
    info = sampleInfo(p)
  const props = d
    ? {
        form: p.form,
        bus: p.bus,
        controllerMark: d.ctrlMark || '',
        mediumMark: d.flashMark || '',
        cache: d.cache || '',
        cacheMark: d.cacheMark || '',
        packages: d.packages || null,
        visible: d.visiblePackages || null,
        faces: d.faces || null,
        channels: d.channels || null,
        dies: d.dies || null,
        dieGb: d.bits || null,
        mediumGb: d.mediumGb || null,
        deckCount: d.decks || null,
        empty: d.vacancies
          ? { medium: d.vacancies, unidentified: d.otherSites }
          : { medium: d.empty || null },
        extra: d.hybrid
          ? { controller: 'Intel ' + d.aux, medium: 'Intel 3D XPoint', capacity: '32 GB' }
          : null,
      }
    : m
      ? {
          form: p.generation,
          mediumMark: m.ic || m.mark || '',
          packages: m.count,
          rank: p.rank,
          power: m.gen === 4 ? 'DDR4 主板供电' : m.pmic || '',
          powerMark: pmicOf(p) || '',
          spd: m.spd || '',
        }
      : p.fan
        ? { bearing: p.fan.bearing || '', blades: p.fan.count }
        : {}
  const { links, ...item } = info
  return { ...item, ...props, sources: links.length }
}
export function materials({ id, other, match }: { id?: string; other?: string; match?: string } = {}) {
  const { products: live } = recipeLibrary.catalog()
  const index = new Map(live.filter((p) => p.type === 4 || p.module).map((p) => [p.id, p]))
  const crossIndex = relations(live)
  const byId = (id: string) => index.get(id) || lookup(id)
  if (id) byId(id)
  if (other) {
    need(id, '指定对照样品时请提供基准样品')
    byId(other)
  }
  const related =
    other && id
      ? [findRelation(crossIndex, id, other)].filter((v) => v != null)
      : id
        ? crossIndex
            .filter((x) => [x.a.id, x.b.id].includes(id))
            .map((e) => (e.a.id === id ? e : { ...e, a: e.b, b: e.a }))
        : crossIndex
  const result = related.filter((q) => !match || q.facts.some((t) => t.key === match))
  const items = result.map((q) => ({
    left: q.a.id,
    right: q.b.id,
    link: pairPath(q.a, q.b),
    matches: q.facts,
    summary: pairSummary(q),
  }))
  return {
    count: items.length,
    items,
    ...(id && other && items.length ? { records: [compact(byId(id)), compact(byId(other))] } : {}),
    scope: '只匹配资料可核实的字段。封装标记、主控型号与介质代际分别比较。未匹配时不可据此断定批次或兼容性。',
  }
}
export function listSamples({
  q = '',
  category,
  page = 1,
  limit = 15,
}: { q?: string; category?: string; page?: number; limit?: number } = {}) {
  const matches = search(q, category)
  const index = new Map(products.map((p) => [p.id, p]))
  return {
    revision,
    total: matches.length,
    page,
    limit,
    items: matches
      .slice((page - 1) * limit, page * limit)
      .map((v) => compact(index.get(v.id) ?? lookup(v.id))),
  }
}
export function sampleRecipe(id: string) {
  const p = lookup(id)
  return {
    ...compact(p),
    revision,
    related: materials({ id }).items,
    note: p.note || '',
    grade: p.grade || '图鉴建模',
    basis: '样品描述按标注来源记录。几何位置来自重建，不能用来确认其他批次、PCB 版本或隐藏的电气连接。',
    sources: referenceLinks(p).map(({ url, title, note }) => ({ url, title, note })),
    features: p.parts.map(([name, title], index) => ({ index, name, title })),
    specification: p.specs,
  }
}
export const fitSummary = (r: FitReport) => ({
  instances: r.instances,
  candidates: r.candidates,
  holes: r.passages?.length || 0,
  inserts: r.passages?.filter((q) => q.shaft).length || 0,
  blocked: r.passages?.filter((q) => q.failed.length).length || 0,
  unresolved: r.intersections.length,
})
export function installed(lib: Library, id: string) {
  const status = checkSample(lib, id)
  const publicPart = compact(lookup(id))
  if (!status.rev) return { ...publicPart, ...status }
  const { doc } = lib.read(id)
  const check = validFit(doc)
  return {
    ...publicPart,
    ...status,
    fit: check ? fitSummary(check) : null,
    short: doc.model?.summary || null,
  }
}
export async function inspectRecipe(id: string, options: { inside?: boolean } = {}) {
  const m = await prepare(lookup(id))
  const { data, summary, bom, fit, counts } = await inspectAssembly(m)
  const visible = options.inside ? m.places.filter((x) => x.step != null && x.step <= 2) : m.places
  const view = options.inside ? binary(m, visible).data : data
  return {
    data: view,
    info: {
      ...compact(m.product),
      revision,
      size: summary.size,
      ...counts,
      sha256: sha(data),
      ...(options.inside ? { visibleNodes: visible.length, visibleHash: sha(view), layer: 'internal' } : {}),
      inferred: bom.parts.filter((p) => p.level === 'inferred').length,
      fit: fitSummary(fit),
    },
  }
}
export async function renderRecipe(id: string, view = 'hero') {
  const inside = ['inside', 'inside-top', 'inside-bottom', 'inside-sheet'].includes(view)
  const { data, info } = await inspectRecipe(id, { inside })
  const mode = inside ? view.split('-')[1] || 'hero' : view
  return {
    info: { ...info, mode: view, preview: '#' + id },
    png: await renderSheet(data, mode, { assembly: true }),
  }
}
interface SampleFlags {
  category?: string
  match?: string
  view?: string
  out?: string
  all?: boolean
  readonly?: boolean
  rev?: string | number
  strict?: boolean
  json?: boolean
  force?: boolean
}
export async function samplesCLI(
  lib: Library,
  args: string[],
  flags: SampleFlags,
  output: (value: unknown) => void,
) {
  const [op = 'list', id, ...more] = args
  if (op === 'list')
    return output(listSamples({ q: args.slice(1).join(' '), category: flags.category, limit: 1000 }))
  if (op !== 'pairs' && !flags.all) need(id, 'Missing sample ID')
  if (op === 'inspect' && id) return output(sampleRecipe(id))
  if (op === 'pairs') return output(materials({ id, other: more[0], match: flags.match }))
  if (op === 'view' || op === 'glb') {
    need(id && !flags.all && flags.out, '单型号输出需提供 --out 路径')
    const row = op === 'view' ? await renderRecipe(id, flags.view || 'sheet') : await inspectRecipe(id)
    writeFileSync(flags.out, 'png' in row ? row.png : row.data, { flag: 'wx' })
    return output({ ...row.info, out: flags.out })
  }
  need(
    ['status', 'preview', 'checkin', 'verify', 'init'].includes(op),
    '图鉴命令支持 list / pairs / inspect / view / glb / status / init / verify / preview / checkin',
  )
  need(!flags.readonly || op === 'verify' || op === 'status', '只读模式不能变更工坊工程')
  need(
    !more.length && (!flags.all || !id) && (!flags.all || flags.rev == null),
    '--all 不能和单独的编号或修订号混用',
  )
  const ids = flags.all
    ? products.filter((p) => !flags.category || flags.category === (p.kind || 'cpu')).map((p) => p.id)
    : id
      ? [lookup(id).id]
      : []
  need(ids.length, '没有匹配的配方')
  const results: (
    | ReturnType<typeof installed>
    | Awaited<ReturnType<typeof inspectRecipe>>['info']
    | Awaited<ReturnType<typeof buildSample>>
    | { id: string; rev: number; created?: boolean; skipped?: string }
  )[] = []
  for (const id of ids) {
    const status = checkSample(lib, id)
    if (op === 'status') {
      results.push(installed(lib, id))
      continue
    }
    if (op === 'verify') {
      const { info } = await inspectRecipe(id)
      results.push(info)
      if (flags.strict && (info.fit.unresolved || info.fit.blocked)) process.exitCode = 2
      continue
    }
    if (op === 'init') {
      const { rev } = initialize(lib, id)
      results.push({ id, rev, created: !status.rev })
      continue
    }
    if (flags.all && status.reason) {
      results.push({ id, rev: status.rev, skipped: status.reason })
      if (flags.strict) process.exitCode = 2
      continue
    }
    const notify = (data: import('./build.ts').Progress) => {
      if (!flags.json) process.stderr.write(data.id + ' · ' + (data.seq || 0) + ' · ' + data.label + '\n')
    }
    const result = await buildSample(lib, id, {
      commit: op === 'checkin',
      rev: flags.rev == null ? status.rev : Number(flags.rev),
      notify,
    })
    results.push(result)
  }
  return output(flags.all ? { total: results.length, results } : results[0])
}
