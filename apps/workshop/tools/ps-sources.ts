interface SourceFile {
  file: string
  label: string
  url?: string
  role: string
  view: string
  owner: string
  note?: string
  batch?: string
  terms?: string
  origin?: string
}
// Import the original photos already attributed in a fixed modeling slot.
// Reuse the workshop's source intake (including the private redistribution flag).
import type { Library } from '../engine/library.ts'
import { basename, resolve, isAbsolute, relative } from 'node:path'
import { realpathSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { keepReferences } from '../engine/station-references.ts'
import { addSource } from '../engine/production/intake.ts'
import { getSlot, readJSON, writeJSON, output, run, library, args } from './ps/common.ts'
import { need } from '../engine/util.ts'

export function originals(dir: string) {
  const base = realpathSync(dir)
  const list = readJSON<SourceFile[]>(resolve(base, 'sources.json'))
  need(Array.isArray(list) && list.length > 0, '没有可导入的实物资料清单')
  return list.map((item) => {
    const { file, label, url, role, view, owner, note, batch, terms } = item
    const path = realpathSync(resolve(base, file)),
      rel = relative(base, path)
    need(rel && !rel.startsWith('..') && !isAbsolute(rel), '原件路径应在当前工位内')
    if (!url) {
      const { origin } = item
      need(
        ['own', 'measurement'].includes(owner) && typeof origin === 'string' && origin.trim().length >= 2,
        '本机原件需登记自有资料或实测记录，并写明来源与版次',
      )
      need(!/(?:[a-z]:[\\/]|file:|\\\\|^\/)/i.test(origin), '使用资料名称和版次，不要写入本机路径')
      return { file, path, meta: { label, origin: origin.trim(), role, view, owner, note, batch, terms } }
    }
    const source = new URL(url)
    need(
      ['http:', 'https:'].includes(source.protocol) && !source.username && !source.password,
      '请输入公开实拍或原文网址',
    )
    return {
      file,
      path,
      meta: { label, url, origin: source.hostname, role, view, owner, note, batch, terms },
    }
  })
}

// For a rebuild, the old archive can already have live BOM references.
// Stage the photographed specimens separately, without a recipe revision.
export async function supplement(lib: Library, slot: string | number) {
  const row = getSlot(slot),
    list = originals(row.path)
  const { rev } = lib.read(row.id),
    items: {
      station: true
      hash: string
      format: string
      title: string
      url?: string
      size: [number, number]
      finding: string
      at: string
      limit: string
    }[] = [],
    seen = new Set<string>()
  for (const { path, meta } of list) {
    const bytes = readFileSync(path),
      m = await sharp(bytes).metadata()
    need(
      ['jpeg', 'png', 'webp'].includes(m.format) && m.width && m.height,
      '工位参考需为 JPEG、PNG 或 WebP 图片',
    )
    const hash = lib.put(bytes)
    if (seen.has(hash)) continue
    seen.add(hash)
    items.push({
      station: true,
      hash,
      format: m.format,
      title: meta.label || basename(path),
      url: meta.url,
      size: [m.width, m.height],
      finding: meta.note || '',
      at: new Date().toISOString(),
      limit: meta.terms || '本次建模的参考原片，实际型号与可推断范围见观察记录。',
    })
  }
  keepReferences(lib, row.id, rev, items)
  return { id: row.id, rev, photos: items.length }
}

export async function syncSources(lib: Library, slot: string | number, save = false) {
  const row = getSlot(slot),
    list = originals(row.path)
  const { doc, rev } = lib.read(row.id)
  const before = doc.sources.length
  if (!save)
    return {
      id: row.id,
      rev,
      existing: before,
      originals: list.length,
      hosts: [...new Set(list.filter((q) => q.meta.url).map((q) => q.meta.origin))],
      local: list.filter((q) => !q.meta.url).length,
    }
  need(
    !doc.model && !doc.stock && !doc.recipe && !doc.approval && !doc.bom.parts.length,
    '此版已有独立装配，请在工位资料中保留原片与引用，不改动旧模型修订。',
  )
  const entries: { file: string; id: string; label: string; view: string; batch: string }[] = []
  for (const { path, file, meta } of list) {
    const row = await addSource(
      lib,
      doc,
      { ...meta, batch: meta.batch ?? doc.identity.batch ?? '' },
      { bytes: readFileSync(path), name: basename(path) },
    )
    entries.push({ file, id: row.id, label: row.label, view: row.view, batch: row.batch })
  }
  lib.compare(row.id, rev)
  const added = doc.sources.length - before
  const version = added ? lib.commit(doc, rev, '工位原图归档 · ' + added + ' 份拍摄和拆解依据').rev : rev
  writeJSON(resolve(row.path, 'source-index.json'), { id: row.id, rev: version, entries })
  return { id: row.id, rev: version, added, total: doc.sources.length }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await run(async () => {
    const [slots, opt] = args('', 'save supplement')
    if (!slots.length || opt.help) return console.log('ps-sources SLOT [SLOT ...] [--save | --supplement]')
    need(!opt.save || !opt.supplement, '请选择归档或独立补充参考')
    const lib = library()
    try {
      for (const slot of slots)
        output(opt.supplement ? await supplement(lib, slot) : await syncSources(lib, slot, opt.save))
    } finally {
      lib.close()
    }
  })
