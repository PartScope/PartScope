import type { BomPart, StockLock, StockPlacement } from './project-types.ts'
import type { Library } from './library.ts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { audit, alignmentProblems, compatible } from './audit.ts'
import { need, hash, root, round } from './util.ts'
import { project, rectCorners } from '../lib/spatial.ts'
import { policy, recipeFor } from '../rules/contract.ts'
import { placements, stockProblems } from './stock/bindings.ts'
import { notices } from './stock/notice.ts'
type Cell = string | number | boolean | undefined
const row = (v: Cell) =>
  '"' +
  String(v ?? '')
    .replace(/^\s*[=@+]/, (m) => "'" + m)
    .replace(/^-(?![.\d])/, (m) => "'" + m)
    .replaceAll('"', '""') +
  '"'
const csv = (a: readonly (readonly Cell[])[]) =>
  '\uFEFF' + a.map((line) => line.map(row).join(',')).join('\r\n') + '\r\n'
const columns = [
  'id',
  'name',
  'kind',
  'material',
  'side',
  'ref',
  'parent',
  'x',
  'y',
  'z',
  'w',
  'h',
  'd',
  'angle',
  'dx',
  'dy',
  'dz',
  'level',
  'proof',
  'detail',
  'physical',
  'hotspot',
  'description',
  'marking',
  'role',
] as const
export function bomCSV(parts: BomPart[] = []) {
  return csv([
    columns,
    ...parts.map((p) => {
      const [dx, dy, dz] = p.explode,
        q = { ...p, dx, dy, dz }
      return columns.map((k) => q[k])
    }),
  ])
}
export function makeOrder(lib: Library, id: string) {
  const { doc, rev } = lib.read(id),
    a = audit(lib, doc),
    d = doc.identity
  need(d.width && d.height && d.depth, '制作前请录入外形长、宽与厚度')
  need(
    doc.bom.parts.some((p) => p.physical),
    '请先添加至少一个实体',
  )
  const source = doc.sources.find((s) => s.id === doc.board.source),
    map = doc.align[doc.board.source]
  const bound =
    doc.board.mode === 'bound' &&
    source &&
    !source.quarantine &&
    compatible(d, source) &&
    map &&
    source.hash === map.hash &&
    !alignmentProblems(map, d).length &&
    !a.issues.some((i) => i.stage === 'board')
  const refs = new Map(bound ? lib.board(source).parts.map((p) => [p.ref, p]) : [])
  const parts = doc.bom.parts
    .filter((p) => p.physical)
    .map((p) => {
      const entry: BomPart & {
        pads?: { num: string; x: number; y: number; net: string; corners?: number[][]; shape: string }[]
      } = { ...p }
      const ref = refs.get(p.ref)
      if (!bound) delete entry.repeat
      if (map && ref && !ref.dnp && ref.side === p.side)
        entry.pads = ref.pins.map((v) => {
          const [x, y] = project(map.H, [v.x, v.y])
          const [w, h] = v.native || [v.w, v.h]
          const corners =
            w > 0 && h > 0
              ? rectCorners({ x: v.x, y: v.y, w, h, angle: v.turn || 0 }).map((a) =>
                  project(map.H, a).map((n) => round(n)),
                )
              : undefined
          return {
            num: v.num,
            x: round(x),
            y: round(y),
            net: v.net,
            corners,
            shape: v.shape || 'unspecified',
          }
        })
      return entry
    })
  const unresolved = a.issues.filter((i) => !['model', 'review', 'release'].includes(i.stage))
  let stock: { digest: string; entries: StockPlacement[]; locks: StockLock[] } | undefined
  const base = {
    project: id,
    name: d.name,
    category: doc.category,
    identity: d,
    parts,
    zones: doc.bom.zones,
    exemptions: doc.bom.exemptions,
  }
  if (doc.stock) {
    const problems = stockProblems(lib, doc)
    need(!problems.length, problems[0] || '模型锁定失效', 409, 'STALE')
    stock = { digest: doc.stock.digest, entries: placements(lib, doc), locks: doc.stock.locks }
  }
  const fields = stock ? { ...base, stock } : { ...base, stock: undefined }
  return {
    format: 'partscope.work/1',
    revision: rev,
    policy: policy.version,
    hash: hash(fields),
    draft: !!unresolved.length,
    sandbox: doc.sandbox,
    unit: 'mm',
    guide: recipeFor(doc.category).inspect,
    ...fields,
    problems: unresolved,
  }
}
export function orderPack(lib: Library, id: string) {
  const order = makeOrder(lib, id)
  const string = (s: string) => Buffer.from(s, 'utf8')
  const entries: Record<string, Buffer> = {
    'work-order.json': string(JSON.stringify(order, null, 2)),
    'parts.csv': string(bomCSV(order.parts)),
    'partscope.py': readFileSync(join(root, 'blender/partscope.py')),
    'README.md': readFileSync(join(root, 'manual/Blender制作.md')),
  }
  if (order.stock) {
    Object.assign(entries, notices(order.stock.locks))
    for (const q of order.stock.locks) entries['models/' + q.model + '.glb'] = lib.get(q.model)
  }
  return Buffer.from(zipSync(entries, { level: 6 }))
}
