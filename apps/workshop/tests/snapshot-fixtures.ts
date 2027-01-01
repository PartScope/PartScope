import { join } from 'node:path'
import { z } from 'zod'
import { Library } from '../engine/library.ts'
import { sha, hash, need } from '../engine/util.ts'

// The read-only constructor skips setup and migrations. In addition to the
// database restrictions, prevent any object writes and verify every source.
export function snapshotLibrary(root: string) {
  const lib = new Library(root, { snapshot: join(root, 'workshop.sqlite') })
  const get = lib.get.bind(lib)
  lib.get = (h) => {
    const bytes = get(h)
    need(sha(bytes) === h, 'object digest mismatch')
    return bytes
  }
  lib.put = () => {
    throw Error('Read-only object store')
  }
  return lib
}

const revision = z.object({
  rev: z.number(),
  at: z.string(),
  note: z.string(),
  content: z.string(),
  digest: z.string(),
  parent: z.string().nullable(),
})
export function copyRevision(source: Library, destination: Library, id: string, rev?: number) {
  const r = revision.parse(
    rev === undefined
      ? source.db.prepare('SELECT * FROM revisions WHERE id=? ORDER BY rev DESC LIMIT 1').get(id)
      : source.db.prepare('SELECT * FROM revisions WHERE id=? AND rev=?').get(id, rev),
  )
  const { doc } = source.read(id, r.rev)
  need(doc.id === id && r.digest === hash(doc), 'revision digest mismatch')
  destination.db
    .prepare('INSERT INTO revisions VALUES(?,?,?,?,?,?,?)')
    .run(id, r.rev, r.at, r.note, r.content, r.digest, r.parent)
  return doc
}

const stock = z.object({
  key: z.string(),
  id: z.string(),
  version: z.string(),
  record: z.string(),
  digest: z.string(),
  at: z.string(),
})
export function copyStock(source: Library, destination: Library) {
  const insert = destination.db.prepare('INSERT OR IGNORE INTO stock VALUES(?,?,?,?,?,?)')
  for (const row of source.db.prepare('SELECT key,id,version,record,digest,at FROM stock').iterate()) {
    const s = stock.parse(row)
    insert.run(s.key, s.id, s.version, s.record, s.digest, s.at)
  }
}
