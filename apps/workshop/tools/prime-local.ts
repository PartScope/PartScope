import type { SourceLink } from '../engine/project-types.ts'
import { requireValue } from '../engine/util.ts'
// Local migration helper for this workstation. Excluded from builds.
import { Library } from '../engine/library.ts'
import { seed, metaFromLink, intake } from '../engine/queue.ts'
import { edit } from '../engine/project.ts'
import { readFileSync, existsSync } from 'node:fs'
const lib = new Library('../../storage/workshop')
await seed(lib)
async function attachFile(
  id: string,
  filter: (source: SourceLink) => boolean,
  file: string,
  filename: string,
) {
  const { doc, rev } = lib.read(id),
    link = doc.links.find(filter)
  if (!link || !existsSync(file) || doc.sources.some((s) => s.url === link.url)) return
  const meta = metaFromLink(link, { filename })
  try {
    const r = await edit(lib, id, 'source', { rev, meta }, readFileSync(file))
    const s = requireValue(r.doc.sources.at(-1), 'Missing imported source')
    console.log(id, s.label, s.chars, s.pages, r.message)
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    console.log('cannot import', file, e.message)
  }
}
for (const id of ['rog', 'hero', 'apex', 'strix', 'gpu'])
  await attachFile(id, (l) => l.role === 'spec', '../' + id + 'spec.html', id + '.html')
await attachFile(
  'rog',
  (l) => l.role === 'photo' && l.view === 'front',
  '../app/staging/rog/front.source',
  'front.png',
)
await attachFile('rog', (l) => l.role === 'manual', '../manual4.pdf', 'manual4.pdf')
await attachFile('ram', (l) => l.role === 'spec', '../kingston-module.pdf', 'KF560C30BBEK2-32.pdf')
const ram = lib.read('ram')
const pdf = ram.doc.sources.find((s) => s.format === 'pdf')
if (!ram.doc.sources.find((s) => s.parent) && pdf) {
  const r = await edit(lib, 'ram', 'page', { rev: ram.rev, source: pdf.id, page: 2 })
  console.log('drawing ', requireValue(r.doc.sources.at(-1), 'Missing extracted page').width)
}
for (const id of ['rog', 'gpu', 'ssd', 'cpu', 'fan', 'hero', 'apex', 'strix', 'gig']) {
  console.log(id)
  await intake(lib, id, { log: (v) => console.log(v.id, v.state, v.message) })
}
lib.close()
