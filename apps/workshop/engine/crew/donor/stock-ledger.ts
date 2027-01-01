import { z } from 'zod'
import { at } from '../../coordinates.ts'
import { stockSchema } from '../../stock/registry.ts'
import type { Obstacle } from './annotation-frame.ts'
import type { StockRecord } from '../../stock/registry.ts'
import type { PackagePart, PackageGroup } from './package.ts'
import type { GrantRef } from './types.ts'
import type { LayoutMetrics } from './annotation.ts'
import type { SQLOutputValue } from 'node:sqlite'
// The read model is independent of the registry initializer: a view or a
// replay must never seed the public library or create a missing receipt.
import type { Library } from '../../library.ts'
import { hash, need, requireValue, round } from '../../util.ts'
import { rectCorners } from '../../../lib/spatial.ts'
import { choices, groupsOf, fits, heightGuide, profile, preparePackage, verifyPackage } from './package.ts'
import { interference } from './annotation-frame.ts'

const schema = 'PartScope/donor-stock/1'
const text = z.string(),
  seq = z.number().int()
const receiptSchema = z.strictObject({
  session: text,
  search: seq,
  preview: seq,
  add: seq.nullable(),
  token: text,
  proof: text,
})
const entrySchema = z.strictObject({
  group: text,
  key: text,
  turn: seq,
  model: text,
  record: text,
  evidence: receiptSchema,
})
const bookSchema = z.strictObject({
  schema: text,
  grant: text,
  registration: text,
  annotation: text,
  entries: z.array(entrySchema),
  proof: text,
})
const traceSchema = z.looseObject({
  job: text,
  name: text,
  success: z.boolean(),
  query: text.optional(),
  model: text.optional(),
  key: text.optional(),
  preview: text.optional(),
})
type Trace = ReturnType<typeof trail>[number]
type TraceLog = Map<string, Map<number, Trace>>
type Lock = Pick<StockRecord, 'key' | 'model' | 'version' | 'footprint' | 'datum' | 'size' | 'license'> & {
  record: string
  level: string
}
interface Seat {
  size: number[]
  face: string
  left: number
  right: number
  top: number
  bottom: number
  seatZ: number
}
interface Layout {
  proof: string
  registration: string
  parts: PackagePart[]
  zones: Obstacle[]
  frame: Seat
  limits: string[]
  unresolved: (string | LayoutMetrics['unresolved'][number])[]
  inventory?: LayoutMetrics['inventory']
}
type Ledger<M extends Layout = Layout> = ReturnType<typeof ledger<M>>
interface Binding {
  stamp: string
  items?: { groups: string[]; key: string; expected: string; turn?: number }[]
  remove?: string[]
}
const cache = (grant: GrantRef) => 'crew/donor/stock/1/' + grant.proof
const seal = <T extends object>(data: T) => ({ ...data, proof: hash(data) })
const checked = (row: Record<string, SQLOutputValue>) => {
  const item = stockSchema.parse(JSON.parse(z.string().parse(row.record)))
  need(
    hash(item) === row.digest && item.key === row.key && item.key === item.id + '@' + item.version,
    '公共件版本或摘要不一致',
  )
  return item
}
const one = (lib: Library, key: string) =>
  checked(
    requireValue(
      lib.db.prepare('SELECT key,record,digest FROM stock WHERE key=?').get(key),
      '未入库的公共件 ' + key,
    ),
  )
function catalog(lib: Library) {
  return lib.db.prepare('SELECT key,record,digest FROM stock ORDER BY key').all().map(checked)
}
function trail(lib: Library, id: string, session: string) {
  const rows = lib.db
    .prepare(
      `SELECT seq,action,result FROM stock_traces
   WHERE job=? AND project=? AND action IN ('model_search','model_preview','model_add') ORDER BY seq`,
    )
    .all(session, id)
  return rows
    .map(({ seq, action, result }) => {
      const entry = traceSchema.parse(JSON.parse(z.string().parse(result)))
      need(entry.job === session && entry.name === action, '公共件检索记录不一致')
      return { ...entry, seq: z.number().int().parse(seq) }
    })
    .filter((q) => q.success)
}
const searched = (q: Trace) => q.name === 'model_search' && q.query?.trim()
function receipt(lib: Library, id: string, session: string, r: StockRecord) {
  const rows = trail(lib, id, session)
  const search = requireValue(rows.find(searched), '请先在本工单使用 model_search 检索公共库')
  const add = rows.findLast((q) => q.name === 'model_add' && q.key === r.key && q.model === r.model)
  const image = requireValue(
    rows.findLast(
      (q) =>
        q.name === 'model_preview' &&
        q.seq > search.seq &&
        q.model === r.model &&
        q.preview &&
        (q.key === r.key || (q.key?.startsWith('draft-') && add && add.seq > q.seq)),
    ),
    '请用 model_preview 预览所选版本或先复核同一张暂存件 ' + r.key,
  )
  const linked = image.key === r.key ? null : add
  return {
    session,
    search: search.seq,
    preview: image.seq,
    add: linked?.seq || null,
    token: requireValue(image.preview, 'Missing preview'),
    proof: hash([search, image, linked]),
  }
}
function replayTrace(
  lib: Library,
  id: string,
  r: StockRecord,
  stamp: z.output<typeof receiptSchema>,
  logs: TraceLog,
) {
  const { session } = stamp
  if (!logs.has(session)) logs.set(session, new Map(trail(lib, id, session).map((q) => [q.seq, q])))
  const map = requireValue(logs.get(session), 'Missing stock trace'),
    q = map.get(stamp.search),
    p = map.get(stamp.preview),
    a = stamp.add ? map.get(stamp.add) : null
  need(
    q &&
      searched(q) &&
      p?.name === 'model_preview' &&
      q.seq < p.seq &&
      p.model === r.model &&
      p.preview === stamp.token &&
      (a
        ? a.name === 'model_add' &&
          a.seq > p.seq &&
          a.model === r.model &&
          a.key === r.key &&
          p.key?.startsWith('draft-')
        : p.key === r.key) &&
      hash([q, p, a]) === stamp.proof,
    '无法复核本单的检索、预览及入库记录 ' + r.key,
  )
  const image = lib.get(stamp.token)
  need(image.length > 64 && image.readUInt32BE(0) === 0x89504e47, '公共件预览缺失或格式不符')
}
function check(g: PackageGroup, r: StockRecord, turn: number | undefined): asserts turn is number {
  need(
    turn !== undefined && [0, 90, 180, 270].includes(turn) && g.members.every((p) => fits(p, r, turn)),
    '公件与实测范围或封装类别不符。不能使用器件专属标记、隐蔽引脚或缩放 ' + g.id,
  )
}
function readBook(lib: Library, key: string) {
  const cached = lib.cache(key)
  if (!cached) return
  return requireValue(bookSchema.safeParse(cached).data, '封装锁版本或内容不符')
}
export function ledger<M extends Layout>(lib: Library, id: string, grant: GrantRef, m: M) {
  need(
    grant.id === id && grant.job && m.proof && m.registration && m.parts?.length && m.frame?.face === 'back',
    '需要本工单已校准的可见面标注',
  )
  const groups = groupsOf<M['parts'][number]>(m.parts),
    byId = new Map(groups.map((g) => [g.id, g]))
  const key = cache(grant)
  let book = readBook(lib, key)
  const original = book?.proof || null
  if (book) {
    const { proof, ...body } = book
    need(proof === hash(body) && body.schema === schema && body.grant === grant.proof, '封装锁版本或内容不符')
  }
  if (!book || book.annotation !== m.proof || book.registration !== m.registration) {
    book = seal({
      schema,
      grant: grant.proof,
      registration: m.registration,
      annotation: m.proof,
      entries: [],
    })
  }
  const entries = new Map(book.entries.map((e) => [e.group, e]))
  need(
    entries.size === book.entries.length && book.entries.every((e) => byId.has(e.group)),
    '实测分组与供料清单不一致',
  )
  return { key, id, lib, m, groups, byId, book, entries, original }
}
const status = (v: Ledger) => ({
  stamp: v.book.proof,
  total: v.groups.length,
  locked: v.entries.size,
  progress: round(v.entries.size / v.groups.length),
  missing: v.groups.filter((g) => !v.entries.has(g.id)).map((g) => g.id),
})
export function offer(
  v: Ledger,
  { offset = 0, limit = 36, groups }: { offset?: number; limit?: number; groups?: string[] } = {},
) {
  const rows = catalog(v.lib),
    wanted = groups && new Set(groups)
  const all = wanted ? v.groups.filter((g) => wanted.has(g.id)) : v.groups
  return {
    ...status(v),
    level: 'inferred',
    role: 'donorStock',
    annotation: v.m.proof,
    instructions:
      '单位 mm，按本组实测分件选择。只允许中性可见外形。选中库件等距使用，不会缩放或更换实测位置。',
    count: all.length,
    offset,
    groups: all.slice(offset, offset + limit).map((g) => {
      const [p] = g.members,
        prior = v.entries.get(g.id)
      return {
        group: g.id,
        owners: g.members.map((x) => x.id),
        category: p.category,
        package: p.package,
        form: profile(p),
        w: g.w,
        h: g.h,
        height: heightGuide(g, rows),
        options: choices(g, rows).slice(0, 5),
        locked: prior?.key || null,
      }
    }),
  }
}
export async function prepare(v: Ledger, session: string, group: string, height: number) {
  const g = requireValue(v.byId.get(group), '未知分组')
  need(trail(v.lib, v.id, session).some(searched), '请先调用 model_search 查看已有封装')
  const rows = catalog(v.lib)
  const matches = choices(g, rows)
  const available = matches.find(
    (r) => r.size[r.turn ? 1 : 0] <= g.w + 0.0002 && r.size[r.turn ? 0 : 1] <= g.h + 0.0002,
  )
  if (available)
    return { existing: true, ...available, group, tip: '已有适配中性公件，直接按版本键预览和锁定。' }
  const r = await preparePackage(v.lib, session, g, height)
  need(
    g.members.every((p) => fits(p, r, 0)),
    '实测尺寸组不相容，不能生成通用件',
  )
  return {
    group,
    ticket: r.ticket,
    key: r.key,
    sha256: r.model,
    size: r.size,
    footprint: r.footprint,
    level: 'inferred',
    note: '只含外观体，高度估计。用 ticket 执行 model_preview，再以相同 sha256 执行 model_add。最后用版本键和 sha256 锁定本组。',
  }
}
function position<P extends PackagePart>(p: P, r: StockRecord, turn: number, frame: Seat) {
  const [w, h, d] = r.size
  need(
    Math.abs(p.z - frame.seatZ) < 0.0001 && Math.abs(frame.seatZ - d) <= at(frame.size, 2) / 2 + 0.01,
    '落板侧或估高超出包络 ' + p.id,
  )
  const dw = round((turn % 180 ? h : w) - p.w, 5),
    dh = round((turn % 180 ? w : h) - p.h, 5)
  const z = round(frame.seatZ - d / 2, 7)
  const { d: _measuredDepth, ...body } = p
  const row = {
    ...body,
    stockKey: r.key,
    stockModel: r.model,
    turn,
    z,
    w,
    h,
    d,
    angle: round(((p.angle + turn + 540) % 360) - 180, 5),
    zBasis: 'center',
    seatZ: frame.seatZ,
    level: 'inferred',
    measured: { w: p.w, h: p.h, angle: p.angle },
    delta: [dw, dh],
    heightBasis: r.id.startsWith('local.visible-') ? 'envelope-estimate' : 'library-estimate',
  }
  need(
    rectCorners(row).every(
      ([x, y]) =>
        x >= frame.left - 0.003 &&
        x <= frame.right + 0.003 &&
        y >= frame.top - 0.003 &&
        y <= frame.bottom + 0.003,
    ),
    '候选实体已超出实测板边 ' + p.id,
  )
  return row
}
const limits = [
  '仅按可见几何选择候选，封装高度按库尺寸估计。本次匹配不能证明目标器件料号、内部管脚或精确厚度。',
  '银色参照层与金色外观工单分离，禁止同步到正式物料及推定不可见一侧。',
]
function assemble<M extends Layout>(v: Ledger<M>, book = v.book) {
  const { m, lib } = v,
    items = new Map<string, StockRecord>(),
    locks = new Map<string, Lock>()
  const assigned = new Map<string, ReturnType<typeof position<M['parts'][number]>>>()
  for (const e of book.entries) {
    const g = requireValue(v.byId.get(e.group), '锁件引用了另一组实测点')
    if (!items.has(e.key)) items.set(e.key, one(lib, e.key))
    const r = requireValue(items.get(e.key), 'Missing stock record')
    need(r.model === e.model && hash(r) === e.record, '锁定的公共件已变更 ' + e.key)
    check(g, r, e.turn)
    for (const p of g.members) assigned.set(p.id, position(p, r, e.turn, m.frame))
    const { key, model, version, footprint, datum, size, license } = r
    locks.set(e.key, {
      key,
      model,
      version,
      footprint,
      datum,
      size,
      license,
      record: e.record,
      level: 'inferred',
    })
  }
  const parts = m.parts.map((p) => assigned.get(p.id)).filter((value) => value !== undefined)
  const zones: M['zones'] = m.zones || [],
    issues = interference(parts, zones)
  const frame: M['frame'] = m.frame,
    unresolved: M['unresolved'] = m.unresolved || []
  need(!issues.length, issues.slice(0, 5).join('、') + '。请选择原图容差内且不侵占禁区的公件。')
  const statusNow = status({ ...v, entries: new Map(book.entries.map((e) => [e.group, e])) })
  return {
    schema,
    level: 'inferred',
    proof: book.proof,
    annotation: book.annotation,
    registration: book.registration,
    frame,
    parts,
    zones,
    locks: [...locks.values()],
    limits: [...m.limits, ...limits],
    unresolved,
    inventory: m.inventory,
    ...statusNow,
  }
}
export function snapshot<M extends Layout>(v: Ledger<M>) {
  return assemble(v)
}
export function bind(v: Ledger, session: string, { stamp, items = [], remove = [] }: Binding) {
  need(v.book.proof === stamp, '选型内容已更新，请重新读取 donor_stock', 409, 'STALE')
  need(items.length || remove.length, '请选择要锁定或撤回的封装组')
  const entries = new Map(v.entries),
    seen = new Set<string>()
  for (const id of remove) {
    need(!seen.has(id) && entries.delete(id), '该组尚未锁定 ' + id)
    seen.add(id)
  }
  for (const item of items) {
    const r = one(v.lib, item.key)
    need(item.expected === r.model, '预览 SHA 与已入库版本不符')
    const evidence = receipt(v.lib, v.id, session, r)
    for (const id of item.groups) {
      const group = requireValue(v.byId.get(id), '分组不属于本工单 ' + id)
      need(!seen.has(id), '同一批内分组不能重复 ' + id)
      seen.add(id)
      const turn = item.turn ?? choices(group, [r])[0]?.turn
      check(group, r, turn)
      entries.set(id, { group: id, key: r.key, turn, model: r.model, record: hash(r), evidence })
    }
  }
  const { proof: _proof, ...prior } = v.book
  const book = seal({
    ...prior,
    entries: v.groups.map((g) => entries.get(g.id)).filter((value) => value !== undefined),
  })
  const report = assemble(v, book)
  need(
    (readBook(v.lib, v.key)?.proof || null) === (v.original || null),
    '选型已被其他线程更新，请重新读取',
    409,
    'STALE',
  )
  v.lib.cache(v.key, book)
  const { locked, progress, total, missing } = report
  return {
    stamp: book.proof,
    locked,
    total,
    progress,
    missing,
    library: report.locks.length,
    placements: report.parts.length,
  }
}
export async function verifyLedger<M extends Layout>(v: Ledger<M>) {
  const metrics = assemble(v),
    bytes = new Map<string, Buffer>(),
    logs: TraceLog = new Map()
  need(
    !metrics.missing.length && metrics.parts.length === v.m.parts.length,
    '尚未锁定的实测分组 ' + metrics.missing.slice(0, 10).join('、'),
  )
  for (const entry of v.book.entries) {
    const r = one(v.lib, entry.key)
    replayTrace(v.lib, v.id, r, entry.evidence, logs)
    if (!bytes.has(r.key))
      bytes.set(
        r.key,
        await verifyPackage(
          v.lib,
          r,
          requireValue(v.byId.get(entry.group), 'Missing stock group').members[0],
        ),
      )
  }
  need(readBook(v.lib, v.key)?.proof === metrics.proof, '复验期间选型已更新，请重新读取')
  // A library migration must not substitute a different version in the
  // course of a multi-model replay.
  for (const lock of metrics.locks)
    need(hash(one(v.lib, lock.key)) === lock.record, '公库版次在复验期间发生变化')
  return { ...metrics, bytes }
}
