import { stripTypeScriptTypes } from 'node:module'
import { reviewMessages } from '@partscope/i18n/review'
import { z } from 'zod'
import type { CatalogFields, StationProduct } from './ps/station.ts'
type DeskRow = ReturnType<typeof workbenchSnapshot>['slots'][number]
type Inspection = Awaited<ReturnType<typeof import('./ps/inspect.ts').inspect>>['result']
interface ReviewOptions {
  out?: string
  brief?: string
  base?: string
  slots?: string
  attach?: boolean
}
interface Note {
  frame?: number
  title?: string
  highlight?: string
  limit?: string
  inside?: string
  facets?: Record<string, string>
  shots?: { title?: string; file: string; caption?: string }[]
  targets?: [string, string, string][]
}
interface Brief {
  items?: Record<string, Note>
  focus?: string
  extra?: { route?: string; title: string; text: string; url?: string; label?: string; file?: string }[]
}
interface Picture {
  view?: 'hero' | 'inside' | 'port'
  title?: string
  caption?: string
  src: string
}
interface Extra {
  title: string
  text: string
  link: string | null
  url?: string
  label?: string
  src?: string
}
type Row = ReturnType<typeof collect> & {
  title?: string
  highlight?: string | null
  limit?: string | null
  targets?: [string, string][]
}
export interface ReviewPage {
  at: string
  home: string
  focus?: string
  rows: Row[]
  media: Record<string, Picture[]>
  extra: Extra[]
  messages: typeof reviewMessages
}
const chips = z.object({ dies: z.array(z.unknown()).optional() })
const trialRecord = z.object({
  data: z.object({
    hash: z.string(),
    components: z.array(z.unknown()),
    skill: z.object({ packages: z.array(z.unknown()).optional() }).optional(),
  }),
  parts: z.array(z.unknown()).optional(),
  evidence: z.array(z.tuple([z.string(), z.string()]).rest(z.unknown())).optional(),
  optics: chips.optional(),
  assembly: chips.optional(),
  power: z.object({ nodes: z.array(z.unknown()) }).optional(),
})
const viewerRecord = z.object({
  data: z.object({
    components: z.array(z.object({ id: z.string(), description: z.string().optional() })),
    triangles: z.number(),
  }),
  assembly: z.object({ areas: z.array(z.object({ id: z.string() })).optional() }).optional(),
})
const housing = z.object({ groups: z.object({ open: z.array(z.string()), frame: z.array(z.string()) }) })
// Local handout. The optional --attach updates captions on existing releases,
// never publishes candidates and never changes queue state.
import type { Library } from '../engine/library.ts'
import { existsSync, readFileSync } from 'node:fs'
import { resolve, dirname, extname, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { workbenchSnapshot, slotDir, fixedSlots } from '../engine/skill-slots.ts'
import { liveSnapshot, liveBytes } from '../engine/live.ts'
import { revise } from '@partscope/publisher'
import { ModelStore } from '@partscope/store'
import { sceneFor } from './ps/product-view.ts'

import { args, library, output, save, run, writeJSON, readJSON } from './ps/common.ts'

const help =
  'ps-review --out review.html [--brief review-notes.json] [--base http://127.0.0.1:5193/] [--slots 1,2,3] [--attach]'
const urlOf = (value?: string) => {
  if (!value) return
  try {
    const url = new URL(value)
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href
  } catch {}
}
const jsonAt = <T>(file: string) => (existsSync(file) ? readJSON<T>(file) : null)
export function embeddedJson(value: unknown) {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
}
const picture = async (file: string | undefined, limit = 1440) => {
  if (!file || !existsSync(file)) return
  if (!['.png', '.jpg', '.jpeg', '.webp'].includes(extname(file).toLowerCase()))
    throw Error('复核图只接受静态图像')
  const data = await sharp(file)
    .rotate()
    .resize({ width: limit, height: limit, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 91 })
    .toBuffer()
  return 'data:image/webp;base64,' + data.toString('base64')
}
function collect(lib: Library, s: DeskRow, base: string) {
  const dir = slotDir(s),
    p = jsonAt<StationProduct>(resolve(dir, 'product.json')),
    q = jsonAt<Inspection>(resolve(dir, 'inspection.json'))
  const frame = s.frame,
    root = base + '#live/' + encodeURIComponent(s.id)
  const trial = frame ? trialRecord.safeParse(lib.cache('skill-trial/' + s.id + '/' + frame)).data : undefined
  const r = {
    slot: s.slot,
    id: s.id,
    name: p?.name || s.name,
    brand: p?.brand,
    sku: p?.sku,
    category: s.category,
    frame,
    state: s.state,
    references: s.references,
    live: root,
    chat: base + '#workshop/crew/' + encodeURIComponent(s.id),
  }
  if (!p || p.id !== s.id || !frame || !q || q.id !== s.id)
    return { ...r, issue: reviewMessages.en['review.waiting'], issueKey: 'review.waiting' as const }
  const snap = liveSnapshot(lib, s.id, null, false)
  const match =
    snap.seq === frame &&
    snap.model?.skill &&
    liveBytes(lib, s.id, snap.model.hash).equals(readFileSync(resolve(dir, p.model)))
  if (!match || !snap.model)
    return { ...r, issue: reviewMessages.en['review.stale'], issueKey: 'review.stale' as const }
  if (q.parts !== p.components.length || q.triangles !== s.triangles || !q.ok)
    return { ...r, issue: reviewMessages.en['review.retry'], issueKey: 'review.retry' as const }
  if (!trial || trial.data.hash !== snap.model.hash || trial.data.components.length !== p.components.length)
    return { ...r, issue: reviewMessages.en['review.trial'], issueKey: 'review.trial' as const }
  const links = (trial.evidence || []).map(([title, url]) => [title, urlOf(url)]).filter(([a, b]) => a && b)
  const contacts = q.contacts?.map((c) => ({
    owner: c.owner,
    count: c.count,
    checks: c.checks.map(({ name, amount, hits, expect, ok }) => ({ name, amount, hits, expect, ok })),
  }))
  const catalog = s.state === 'released' && s.catalog ? base + '#' + encodeURIComponent(s.id) : null
  return {
    ...r,
    trial: root + '/trial',
    catalog,
    links,
    scope: p.scopeNote,
    parts: q.parts,
    triangles: q.triangles,
    materials: q.materials,
    grades: q.grades,
    contacts,
    warnings: q.warnings,
    findings: q.findings,
    hotspots: trial.parts?.length,
    plates: trial.data?.skill?.packages?.length,
    study: trial.optics?.dies?.length || trial.assembly?.dies?.length,
    power: trial.power?.nodes?.length,
  }
}
export async function annotate(store: ModelStore, rows: Row[], notes?: Brief['items']) {
  // No additions to the product list. A verdict only annotates its own
  // already released asset, leaving unreviewed and older products alone.
  const allowed = [
    'maker',
    'memory',
    'grade',
    'cell',
    'generation',
    'form',
    'rank',
    'pmic',
    'capacity',
    'bus',
    'die',
  ]
  const updated = new Set<string>()
  for (const r of rows) {
    const note = notes?.[r.id]
    if (
      ('issue' in r && r.issue) ||
      !('catalog' in r) ||
      !r.catalog ||
      !note ||
      !note.highlight ||
      !note.limit ||
      note.frame !== r.frame
    )
      continue
    await revise(store, r.id, async ({ manifest, folder, read, json }) => {
      const rec = await read(manifest.entries.catalog)
      if (manifest.adapter !== 'workbench' || !rec.scripted) throw Error('此模型并非工坊交付 ' + r.id)
      const before = JSON.stringify(rec)
      let changed = false
      const slot = fixedSlots().find((s) => s.id === r.id)
      if (!slot) throw Error('Missing station ' + r.id)
      const dir = slotDir(slot),
        product = readJSON<StationProduct>(resolve(dir, 'product.json'))
      const bytes = readFileSync(resolve(dir, product.model))
      if (!bytes.equals(readFileSync(resolve(folder, manifest.entries.geometry))))
        throw Error('已发布模型与所审版本不一致 ' + r.id)
      const viewerFile = manifest.entries.viewer
      if (!viewerFile) throw Error('Missing viewer ' + r.id)
      const viewer = await read(viewerFile)
      const { data, assembly } = viewerRecord.parse(viewer)
      if (
        data.components.length !== r.parts ||
        data.triangles !== r.triangles ||
        data.components.some(
          (c, i) =>
            c.id !== product.components[i]?.id || c.description !== product.components[i]?.description,
        )
      )
        throw Error('已发布分件与所审版本不一致 ' + r.id)
      if (assembly?.areas && viewer.scene) {
        // Version only the scene metadata when a previously released GLB gains
        // new camera rules. Older copies of the catalogue remain usable.
        const body = viewer.chassis || rec.chassis
        const scene = sceneFor(
          product,
          assembly.areas,
          jsonAt<CatalogFields>(resolve(dir, 'catalog.json'))?.exterior,
          body ? housing.parse(body) : undefined,
        )
        if (JSON.stringify(scene) !== JSON.stringify(viewer.scene)) {
          viewer.scene = scene
          await json(viewerFile, viewer)
          changed = true
        }
      }
      rec.modelReview = {
        frame: r.frame,
        parts: r.parts,
        grades: r.grades,
        highlight: note.highlight,
        limit: note.limit,
        inside: note.inside,
      }
      for (const k of allowed)
        if (typeof note.facets?.[k] === 'string' && note.facets[k]) rec[k] = note.facets[k]
      if (JSON.stringify(rec) !== before) {
        await json(manifest.entries.catalog, rec)
        changed = true
      }
      return changed ? undefined : false
    })
    updated.add(r.id)
  }
  if (!updated.size) throw Error('未找到与复核记录对应的已发布版本')
  return [...updated]
}
export function renderReviewPage(data: Omit<ReviewPage, 'messages'>) {
  const template = readFileSync(new URL('./ps/review.html', import.meta.url), 'utf8')
  const client = stripTypeScriptTypes(readFileSync(new URL('./ps/review-client.ts', import.meta.url), 'utf8'))
  if (!template.includes('/*REVIEW_DATA*/') || !template.includes('/*REVIEW_SCRIPT*/'))
    throw Error('Missing review template markers')
  const payload: ReviewPage = { ...data, messages: reviewMessages }
  return template
    .replace('/*REVIEW_SCRIPT*/', () => client.replace(/<\/script/gi, '<\\/script'))
    .replace('/*REVIEW_DATA*/', () => embeddedJson(payload))
}
export async function buildReview(
  lib: Library,
  { out, brief, base: site = 'http://127.0.0.1:5193/', slots, attach = false }: ReviewOptions,
) {
  if (!out || extname(out).toLowerCase() !== '.html') throw Error(help)
  const base = urlOf(site)
  if (!base || !base.endsWith('/') || new URL(base).hash || new URL(base).search)
    throw Error('请提供站点根地址')
  const plan: Brief = brief ? readJSON<Brief>(brief) : {},
    here = brief ? dirname(resolve(brief)) : process.cwd()
  const selected = slots?.split(',').map(Number)
  const list = workbenchSnapshot(lib).slots.filter((s) => !selected || selected.includes(s.slot))
  if (!list.length) throw Error('没有选择可复核的工位')
  const rows: Row[] = [],
    media: Record<string, Picture[]> = {}
  for (const s of list) {
    const row: Row = collect(lib, s, base)
    const note = plan.items?.[s.id] || {}
    const bound = !!note.frame && note.frame === s.frame && !('issue' in row)
    row.title = note.title || row.name
    row.highlight = bound ? note.highlight : null
    row.limit = bound ? note.limit : null
    const imgs: Picture[] = []
    media[s.id] = imgs
    const add = async (
      title: string | undefined,
      file: string,
      caption?: string,
      limit?: number,
      view?: Picture['view'],
    ) => {
      const src = await picture(file, limit)
      if (src) imgs.push({ title, caption, src, view })
    }
    if (!('issue' in row)) {
      if (bound) {
        for (const item of note.shots || [])
          await add(item.title, resolve(here, item.file), item.caption, 2048)
        row.targets = (note.targets || []).map(([label, id, view]) => [
          label,
          row.live +
            '/part/' +
            encodeURIComponent(id) +
            '?view=' +
            encodeURIComponent(view) +
            '&step=' +
            row.frame,
        ])
      }
      for (const key of ['hero', 'inside', 'port'] as const)
        await add(undefined, resolve(slotDir(s), 'proof', key + '.jpg'), undefined, undefined, key)
    }
    rows.push(row)
  }
  const at = new Date().toISOString(),
    extra: Extra[] = []
  for (const x of plan.extra || []) {
    const link = x.route?.startsWith('#') ? base + x.route : null
    extra.push({
      title: x.title,
      text: x.text,
      link,
      url: urlOf(x.url),
      label: x.label,
      src: await picture(x.file && resolve(here, x.file), 1760),
    })
  }
  const data = {
    at,
    home: base + '#workshop/crew',
    focus: plan.focus,
    rows,
    extra: extra.map(({ src: _src, ...v }) => v),
  }
  const page = renderReviewPage({ ...data, media, extra })
  if (attach) {
    const store = new ModelStore()
    try {
      await annotate(store, rows, plan.items)
    } finally {
      store.close()
    }
  }
  save(out, page)
  writeJSON(resolve(dirname(out), basename(out, extname(out)) + '.json'), data)
  return {
    out,
    slots: rows.length,
    ready: rows.filter((r) => 'trial' in r).length,
    issues: rows.flatMap((r) => ('issue' in r && r.issue ? [[r.slot, r.issue]] : [])),
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await run(async () => {
    const [, o] = args('out brief base slots', 'attach')
    if (o.help) return output(help)
    const lib = library()
    try {
      output(await buildReview(lib, o))
    } finally {
      lib.close()
    }
  })
