interface ReviewTarget {
  id: string
  category: string
}
interface ReviewRecord extends ReviewTarget {
  sha256: string
  reviewer: string
  checks: { key: string; status: string; source: string; observation: string; images: string[] }[]
}
function isCategory(key: string): key is Exclude<keyof typeof regions, 'common'> {
  return key !== 'common' && Object.hasOwn(regions, key)
}
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'

// Keep in sync with the regional review tables in docs/partscope-modeling.
export const regions = {
  common: ['identity', 'silhouette', 'section', 'finish', 'marks', 'atlas', 'assembly'],
  chassis: [
    'nose',
    'filter',
    'left',
    'right',
    'badges',
    'roof',
    'io',
    'rear',
    'floor',
    'tray',
    'cables',
    'frames',
    'cooling',
    'modes',
  ],
  board: ['pcb', 'socket', 'armor', 'headers', 'slots'],
  cpu: ['lid', 'lands', 'stack'],
  gpu: ['pcb', 'shroud', 'cooling', 'bracket', 'power'],
  ram: ['module', 'spreaders', 'population'],
  ssd: ['drive', 'key', 'bay'],
  fan: ['blade', 'frame', 'spin'],
  psu: ['shell', 'ports', 'fan', 'seat'],
  cooler: ['base', 'sink', 'options'],
  bay: ['cage', 'ports', 'trial'],
  aic: ['pcb', 'fit', 'trial'],
  support: ['base', 'pad', 'display'],
}
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
export function checklist({ id, category }: ReviewTarget, bytes: Buffer): ReviewRecord {
  if (!isCategory(category)) throw Error('Missing review standard for ' + category)
  const checks = [...regions.common, ...regions[category]].map((key) => ({
    key,
    status: 'pending',
    source: '',
    observation: '',
    images: [],
  }))
  return { id, category, sha256: hash(bytes), reviewer: '', checks }
}
const filled = (s: unknown): s is string => typeof s === 'string' && s.trim().length > 0
export function visualIssues(dir: string, p: ReviewTarget, bytes: Buffer, record: ReviewRecord) {
  const expected = checklist(p, bytes),
    issues: string[] = []
  if (record?.id !== p.id || record.category !== p.category || record.sha256 !== expected.sha256)
    return ['Visual review does not match this GLB']
  if (!filled(record.reviewer)) issues.push('Missing independent reviewer')
  if (!Array.isArray(record.checks)) return ['Missing visual checks']
  const details = new Map<string, Set<string>>(),
    seen = new Set<string>(),
    files = new Map<string, string>(),
    notes = new Set<string>(),
    root = realpathSync(dir)
  for (const row of record.checks) {
    const k = row?.key
    if (!filled(k) || seen.has(k)) {
      issues.push('Invalid or duplicate review region ' + k)
      continue
    }
    seen.add(k)
    if (!filled(row.observation) || !filled(row.source) || notes.has(row.observation.trim()))
      issues.push(k + ' needs a source locator and distinct observation')
    else notes.add(row.observation.trim())
    if (row.status === 'na' && !regions.common.includes(k)) continue
    if (row.status !== 'pass') issues.push(k + ' has not passed')
    if (!Array.isArray(row.images) || !row.images.length) {
      issues.push(k + ' missing view')
      continue
    }
    const refs = new Set<string>()
    if (isCategory(p.category) && regions[p.category].includes(k)) details.set(k, refs)
    for (const name of row.images) {
      try {
        if (!filled(name) || isAbsolute(name) || !/[.](jpg|jpeg|webp|png)$/i.test(name)) throw Error()
        const path = realpathSync(resolve(dir, name)),
          rel = relative(root, path)
        if (isAbsolute(rel) || rel.startsWith('..') || !statSync(path).isFile()) throw Error()
        if (!files.has(path)) {
          const b = readFileSync(path)
          if (!(
            b.length > 64 &&
            (b.readUInt16BE() === 0xffd8 ||
              b.readUInt32BE() === 0x89504e47 ||
              b.toString('ascii', 8, 12) === 'WEBP')
          ))
            throw Error()
          files.set(path, hash(b))
        }
        const digest = files.get(path)
        if (!digest) throw Error('Missing review image digest')
        refs.add(digest)
      } catch {
        issues.push(k + ' invalid local image ' + name)
      }
    }
  }
  for (const { key } of expected.checks) if (!seen.has(key)) issues.push('Missing region ' + key)
  // Shared overviews are fine. Each applicable product region must also
  // have a distinct image, even when several files have the same contents.
  if (!details.size) issues.push('No applicable product regions')
  const owners = new Map<string, string>()
  function assign(key: string, visited: Set<string>): boolean {
    for (const digest of details.get(key) ?? []) {
      if (visited.has(digest)) continue
      visited.add(digest)
      const previous = owners.get(digest)
      if (previous === undefined || assign(previous, visited)) {
        owners.set(digest, key)
        return true
      }
    }
    return false
  }
  for (const key of details.keys())
    if (!assign(key, new Set())) issues.push(key + ' needs a distinct regional view')
  if (new Set(files.values()).size < 2) issues.push('Include local details as well as overview evidence')
  return issues
}
export function visualGate(dir: string, p: ReviewTarget, bytes: Buffer, required: boolean) {
  const file = join(dir, 'proof', 'visual.json')
  if (!existsSync(file)) return required ? ['Missing proof/visual.json. Run ps-visual.ts with --init.'] : []
  try {
    return visualIssues(dir, p, bytes, JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')))
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    return [e.message]
  }
}
