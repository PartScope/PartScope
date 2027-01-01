import { z } from 'zod'
const branch = z.object({
  format: z.string(),
  items: z.array(
    z.object({ id: z.string(), path: z.string(), label: z.string(), research: z.string().optional() }),
  ),
})
interface Entry {
  id: string
  label: string
  rev: number
  at: string
  phase: string
  title: string
  photos: number
  facts: number
  points: number
  parts: number
  steps: number
  blocked: boolean
}
// Local CLI session. Only forwards verified revisions from the declared
// workers. The destination's current project history must remain a prefix.
import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { Library } from '../engine/library.ts'
import { mergeBranch } from '../engine/production/branch.ts'
import { entryStatus, enroll } from '../engine/production/entry.ts'
import { safeId, need, hash } from '../engine/util.ts'
const [source, ...targets] = process.argv.slice(2).filter((s) => !s.startsWith('--'))
need(source && targets.length, 'node tools/follow-line.ts manifest.json <central-library> [...] [--once]')
const spec = branch.parse(JSON.parse(readFileSync(source, 'utf8')))
need(spec.format === 'PartScope/branch-line/1', '批次描述版本不符')
const open = (base: string) => {
  need(existsSync(join(base, 'workshop.sqlite')), '找不到工坊 ' + base)
  return new Library(base)
}
const workers = spec.items.map(({ id, path, label, research }) => {
  safeId(id)
  const lib = open(resolve(dirname(source), path))
  enroll(lib, id)
  return {
    lib,
    id,
    label,
    research,
    message: '',
    probe: lib.db.prepare(
      'SELECT (SELECT max(rev) FROM revisions WHERE id=?) rev,(SELECT rowid FROM cached WHERE key=?) frame,(SELECT count(*) FROM stock) stock,(SELECT max(rev) FROM revisions WHERE id=?) research',
    ),
  }
})
const destinations = targets.map((path) => ({
  db: open(path),
  queue: new Map<string, Entry>(),
  seen: new Map<string, string>(),
}))
const info = 'production/active-line/1'
let running = true
function close() {
  if (!running) return
  running = false
  workers.forEach((w) => w.lib.close())
  destinations.forEach((d) => d.db.close())
}
function poll() {
  if (!running) return
  for (let d of destinations) {
    let changed = false
    for (const w of workers) {
      const { id, label, lib, research } = w
      const q = w.probe.get(id, 'render/live/2/' + id, research || '')
      const mark = JSON.stringify(q)
      if (!q?.rev || d.seen.get(id) === mark) continue
      try {
        const db = d.db,
          ids = [id, ...(q.research && research ? [research] : [])]
        enroll(db, id)
        mergeBranch(lib, db, ids, { includeStandards: true })
        const gate = entryStatus(db, id),
          f = db.cache(`render/live/2/${id}`),
          snap = db.read(id)
        need(gate, 'Missing entry inspection ' + id)
        const usable = !gate.blocked && f && f.proof === gate.proof
        const entry = {
          id,
          label,
          rev: snap.rev,
          at: usable ? f.at : snap.at,
          phase: usable ? f.phase : gate.blocked ? 'review' : snap.doc.model ? 'committed' : 'queued',
          title: usable ? f.label : gate.text,
          photos: gate.photos,
          facts: gate.accepted,
          points: gate.align.length,
          parts: usable ? f.model?.components?.length || 0 : 0,
          steps: usable ? f.seq : 0,
          blocked: gate.blocked,
        }
        d.queue.set(id, entry)
        d.seen.set(id, mark)
        changed = true
        if (d === destinations[0])
          console.log(new Date().toISOString(), id, 'r' + entry.rev, entry.phase, entry.title)
      } catch (caughtReason) {
        const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

        if (w.message !== e.message) {
          console.error(id, e.message)
          w.message = e.message
        }
        if (process.argv.includes('--once')) throw e
      }
    }
    if (changed) {
      const entries = workers.map((w) => d.queue.get(w.id)).filter(Boolean)
      if (hash(d.db.cache(info) || []) !== hash(entries)) d.db.cache(info, entries)
    }
  }
}
poll()
if (process.argv.includes('--once')) close()
else {
  const t = setInterval(poll, 830)
  const stop = () => {
    clearInterval(t)
    close()
  }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (s) => {
    if (String(s).trim() === 'stop') stop()
  })
}
