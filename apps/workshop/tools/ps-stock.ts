import type { Source } from '../engine/project-types.ts'
import { z } from 'zod'
type Summary = Partial<ReturnType<typeof find>['results'][number]> & { ticket?: string; existing?: boolean }
interface Query {
  q: string
  origin: string
  group?: string
  pins?: number
  pitch?: number
  limit?: number
  page?: number
}
const imageTypes: Record<string, string> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  avif: 'avif',
  tiff: 'tiff',
  svg: 'svg',
  gif: 'gif',
}
import type { Library } from '../engine/library.ts'
import { resolve, dirname } from 'node:path'
import fs from 'node:fs'
import sharp from 'sharp'
import { args, library, getSlot, slots, output, readJSON, writeJSON, save, run } from './ps/common.ts'
import {
  find,
  stored,
  draft,
  drafts,
  createShape,
  importShape,
  download,
  preview,
  register,
} from '../engine/stock/registry.ts'
import { liveBytes } from '../engine/live.ts'

const usage =
  'ps-stock search [text] [--origin library|all|kicad] [--pins N] [--limit N] | export KEY --out FILE.glb | preview KEY --out FILE.jpg | download CANDIDATE | create spec.json | import spec.json path.glb | drafts | add TICKET --review "..." | project SLOT [--out DIR] | slots'
const brief = ({
  ticket,
  key,
  title,
  footprint,
  size,
  pins,
  triangles,
  license,
  existing,
  candidate,
  origin,
}: Summary) => ({
  ticket,
  key,
  title,
  footprint,
  size,
  pins,
  triangles,
  license,
  existing,
  candidate,
  origin,
})
async function project(lib: Library, id: string, dir: string) {
  const { doc, rev } = lib.read(id)
  const live = lib.cache(`render/live/2/${id}`)
  if (fs.existsSync(resolve(dir, 'baseline.json'))) throw Error('该目录已有交接快照。另选 --out 以保留原版。')
  const usePreview =
    live?.model?.hash &&
    live.rev >= (doc.model?.revision ?? 0) &&
    fs.existsSync(resolve(lib.base, 'previews', id, live.model.hash + '.glb'))
  const model = usePreview ? live.model : doc.model
  const data = model?.hash ? (usePreview ? liveBytes(lib, id, model.hash) : lib.get(model.hash)) : null
  const committed = doc.model?.hash && doc.model.hash !== model?.hash
  if (committed && doc.model) save(resolve(dir, 'saved.glb'), lib.get(doc.model.hash))
  if (data) save(resolve(dir, 'baseline.glb'), data)
  const sources: (Source & { path: string })[] = []
  for (const s of doc.sources) {
    const bytes = lib.get(s.hash)
    const ext =
      s.format === 'image'
        ? imageTypes[(await sharp(bytes).metadata()).format] || 'img'
        : s.format === 'pdf'
          ? 'pdf'
          : 'txt'
    if (!/^[a-z0-9_-]+$/i.test(s.id)) throw Error('资料编号非法')
    const path = 'sources/' + s.id + '.' + ext
    save(resolve(dir, path), bytes)
    if (s.extracted && lib.present(s.extracted))
      save(
        resolve(dir, 'sources/' + s.id + '.pages.txt'),
        z.array(z.string()).parse(lib.data(s.extracted)).join('\n\f\n'),
      )
    sources.push({ ...s, path })
  }
  writeJSON(resolve(dir, 'document.json'), doc)
  writeJSON(resolve(dir, 'inventory.json'), lib.cache('crew/geometry/1/' + id) || {})
  writeJSON(resolve(dir, 'baseline.json'), {
    id,
    category: doc.category,
    identity: doc.identity,
    rev,
    frame: usePreview ? live.seq : null,
    label: usePreview ? live.label : data ? '已保存' : '新项目',
    saved: committed ? 'saved.glb' : data ? 'baseline.glb' : null,
    model: data ? 'baseline.glb' : null,
    dimensions:
      model && 'dimensions' in model
        ? model.dimensions
        : { width: doc.identity.width, height: doc.identity.height, depth: doc.identity.depth },
    components: model?.components || [],
    triangles: model && 'triangles' in model ? model.triangles || 0 : 0,
    sources,
  })
  return {
    id,
    rev,
    dir,
    sources: sources.length,
    frame: usePreview ? live.seq : null,
    parts: model?.components?.length || 0,
    stored: !!committed,
  }
}
await run(async () => {
  const [[op, key, file], o] = args('out origin pins pitch group limit page session mode review')
  if (o.help || !op) return console.log(usage)
  if (op === 'slots') return output(slots())
  const session = 'skill-' + (o.session || process.env.PS_SLOT || 'local')
  const lib = library()
  try {
    const at = () => {
      if (!o.out) throw Error('缺少 --out')
      return resolve(o.out)
    }
    if (op === 'search') {
      const query: Query = { q: key || '', origin: o.origin || 'library' }
      for (const k of ['pins', 'pitch', 'limit', 'page'] as const) if (o[k] != null) query[k] = Number(o[k])
      if (o.group) query.group = o.group
      const data = find(lib, query)
      if (o.out) writeJSON(at(), data)
      return output({ total: data.total, library: data.library, results: data.results.map(brief) })
    }
    if (op === 'drafts') return output(drafts(lib, session).map(brief))
    if (!key) throw Error(usage)
    if (op === 'project') {
      const row = slots().find((s) => [String(s.slot), s.id, s.dir].includes(key))
      return output(await project(lib, row?.id || key, o.out ? at() : resolve(getSlot(key).path, 'input')))
    }
    if (op === 'create') return output(brief(await createShape(lib, session, readJSON(key))))
    if (op === 'import' && !file) throw Error(usage)
    if (op === 'import' && file)
      return output(brief(await importShape(lib, session, readJSON(key), fs.readFileSync(file))))
    if (op === 'download') return output(brief(await download(lib, session, key)))
    if (op === 'add') return output(brief(register(lib, session, { ticket: key, review: o.review })))
    if (op === 'preview') {
      const { png, info } = await preview(lib, session, key, o.mode || 'sheet')
      fs.mkdirSync(dirname(at()), { recursive: true })
      await sharp(png).resize(1500, 1500, { fit: 'inside', withoutEnlargement: true }).toFile(at())
      return output({ ...brief(info), file: at() })
    }
    if (op === 'export') {
      if (!at().toLowerCase().endsWith('.glb')) throw Error('导出文件请用 .glb 后缀')
      const r = key.startsWith('draft-') ? draft(lib, session, key) : stored(lib, key)
      save(at(), lib.get(r.model))
      writeJSON(at().slice(0, -4) + '.json', r)
      return output({ ...brief(r), file: at() })
    }
    throw Error(usage)
  } finally {
    lib.close()
  }
})
