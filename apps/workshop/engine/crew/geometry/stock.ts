import type { GeometrySegment, GeometryInputs, GeometryItem } from './contract.ts'
import type { BuildChoice, GeometryChoice, GeometryDraft } from './types.ts'
import type { Project, BomPart } from '../../project-types.ts'
import type { Library } from '../../library.ts'
import { need, requireValue, hash } from '../../util.ts'
import { catalog, canonical, compatibleSize, suggestModels } from '../../stock/registry.ts'
import { placements, stockProblems } from '../../stock/bindings.ts'
import { boundBoard, evidenceKey, physical } from './evidence.ts'
import { inputs } from './contract.ts'

export const localKey = (
  doc: { bom?: Pick<Project['bom'], 'zones'> },
  p: Pick<BomPart, 'id'>,
  d: BuildChoice,
  segments: GeometrySegment[],
) =>
  hash({
    owner: p.id,
    choice: d,
    zones: segments
      .flatMap((x) => x.holes || [])
      .filter((h) => h.kind === 'zone')
      .map((h) => requireValue(doc.bom, 'Missing assembly zones').zones.find((z) => z.id === h.zone)),
  })
const wrap = (n: number) => ((n % 360) + 360) % 360
export const ownerKey = (basis: string, p: BomPart) => hash({ basis, p })
export const instanceId = (id: string) => 'i-' + hash(id).slice(0, 22)
export function paginated(
  rows: BomPart[],
  q: Pick<GeometryInputs['geometry_state'], 'ids' | 'limit' | 'offset'>,
) {
  const ids = q.ids ? new Set(q.ids) : null
  const filtered = ids ? rows.filter((p) => ids.has(p.id)) : rows
  return { count: filtered.length, page: filtered.slice(q.offset, q.offset + q.limit) }
}
function context(lib: Library, doc: Project, locked = true) {
  const board = boundBoard(lib, doc)
  return {
    parts: new Map(physical(doc).map((p) => [p.id, p])),
    refs: new Map(board?.parts.map((p) => [p.ref, p]) || []),
    inventory: new Map(catalog(lib).map((s) => [s.key, s])),
    basis: locked ? evidenceKey(doc) : undefined,
  }
}
export function candidates(lib: Library, doc: Project, q: GeometryInputs['geometry_candidates']) {
  const { refs, inventory } = context(lib, doc, false)
  const { count, page } = paginated(physical(doc), q)
  const all = [...inventory.values()]
  const items = page.map((p) => {
    const ref = refs.get(p.ref),
      pins = q.pins ?? ref?.pins?.length,
      footprint = q.footprint || ref?.footprint
    const matches = suggestModels(p, all, footprint, pins).map((m) => {
      const el = requireValue(inventory.get(m.key), 'Missing inventory entry')
      return {
        ...m,
        size: el.size,
        title: el.title,
        pins: el.pins,
        pitch: el.pitch,
        footprint: el.footprint,
        group: el.group,
        version: el.version,
        license: el.license,
        standard: el.revision?.startsWith('PartScope/standard/1 ') || false,
      }
    })
    return { owner: p.id, kind: p.kind, pins, footprint, ref: p.ref, size: [p.w, p.h, p.d], matches }
  })
  return { count, items }
}
function validateProbes(item: GeometryItem, count: number | null) {
  if (!item.probes?.length) return
  const numbers = new Set<number>(),
    rays = new Set<string>()
  for (const l of item.probes) {
    need(Math.hypot(...l.at.map((a, i) => a - l.to[i]!)) > 0.001, '射线起终点重合 ' + item.owner)
    if (l.expect !== 'conductor') continue
    const tag = l.at.map((n) => n.toFixed(3)).join(',')
    need(l.number && !numbers.has(l.number) && !rays.has(tag), '导电面需使用独立针号与独立位置 ' + item.owner)
    numbers.add(l.number)
    rays.add(tag)
  }
  if (count) need(numbers.size === count, '导电面量规数量与引脚数不匹配 ' + item.owner)
}
export function decision(doc: Project, ctx: ReturnType<typeof context>, item: GeometryItem, initial = false) {
  const { parts, refs, inventory, basis } = ctx
  const p = requireValue(parts.get(item.owner), '未知、未装或已移除的实体 ' + item.owner)
  const ref = refs.get(p.ref)
  if (p.ref) need(ref && !ref.dnp && ref.side === p.side, '当前位号未实装或面别不符 ' + p.id)
  const pinCount = ref?.pins?.length
  if (pinCount && item.pins) need(item.pins === pinCount, '声明针数与点位图不符 ' + p.id)
  const pose = ownerKey(requireValue(basis, 'Missing lock basis'), p)
  if (item.mode === 'custom') {
    need(!item.key && !item.turn, '非标件不得带有公共件版本或额外转向')
    if (initial) {
      const alternatives = suggestModels(
        p,
        [...inventory.values()],
        item.footprint || ref?.footprint,
        item.pins || pinCount,
      )
      need(
        !alternatives.some(
          (m) =>
            m.level === 'exact' &&
            requireValue(inventory.get(m.key), 'Missing inventory entry').license !== 'needs-review',
        ),
        '已有封装和外形均符合的公共模型，请先核对版本 ' + p.id,
      )
    }
    need(
      doc.sandbox || !['socket', 'contact', 'passive'].includes(p.kind),
      '标准接口、触点和贴片需先经公共库复核入库 ' + p.id,
    )
    const contacts = pinCount || item.pins || 0
    if (contacts && !pinCount)
      need(item.probes?.length, '声明带引脚的非标件需要同版焊盘或逐脚实测量规 ' + p.id)
    validateProbes(item, contacts)
    return { item, pose, contacts, pitch: item.pitch ?? null }
  }
  const el = requireValue(item.key && inventory.get(item.key), '指定公共件版本尚未入库 ' + p.id)
  need(
    el.license !== 'needs-review' && (el.license !== 'private' || doc.sandbox),
    '此公共件没有可分发授权 ' + el.key,
  )
  need(p.side !== 'both', '公共件需要明确正面或背面 ' + p.id)
  const turn = item.turn ?? 0
  need([0, 90, 180, 270].includes(turn), '公共件只允许绕安装轴按直角转向')
  need(compatibleSize(p, el, turn).ok, '锁定件尺寸与实测不匹配，禁止缩放 ' + p.id)
  if (item.pins || pinCount) need(el.pins === (item.pins || pinCount), '公共件针数与点位或实测不符 ' + p.id)
  if (item.pitch) need(el.pitch && Math.abs(item.pitch - el.pitch) < 0.001, '节距与公共件不符 ' + p.id)
  if (item.footprint)
    need(
      [el.footprint, ...(el.aliases || []), ...(el.mpn || [])].some(
        (name) => canonical(name) === canonical(item.footprint!),
      ),
      '封装与公共件不符 ' + p.id,
    )
  const standard = el.revision?.startsWith('PartScope/standard/1 ')
  if (doc.category === 'ram' && standard && /^DDR[45]-(?:U|SO)DIMM-.*-Edge$/.test(el.footprint)) {
    need(p.side === 'front' && wrap(p.angle + turn) === 0, '内存卡边必须按一脚侧正面装配')
    const iface = doc.facts
      .filter((f) => f.status === 'accepted' && f.field === '接口')
      .map((f) => f.value)
      .join(' ')
    const found = new Set([...iface.toUpperCase().matchAll(/DDR[ -]?([45])/g)].map((m) => m[1]))
    if (found.size === 1) need(found.has(el.footprint[3]), '接插件与已核实的 DDR 代际不符')
  }
  if (['socket', 'contact'].includes(p.kind)) need(el.pins && el.pitch, '接口缺少核对过的针数、节距 ' + p.id)
  if (el.pins && !standard && !pinCount)
    need(item.probes?.length, '无专用量规或点位图，需提供各触点实测射线 ' + p.id)
  if (!standard && p.kind === 'socket')
    need(
      item.probes?.some((q) => q.expect === 'free'),
      '普通插座需给出插合净空射线 free，按实测同时核对所有触点 ' + p.id,
    )
  validateProbes(item, el.pins)
  return {
    item,
    pose,
    stock: hash(el),
    model: el.model,
    contacts: el.pins,
    pitch: el.pitch,
    footprint: el.footprint,
    license: el.license,
    datum: el.datum,
    version: el.version,
  }
}
const row = (p: BomPart, d: GeometryChoice) => ({
  owner: p.id,
  instance: instanceId(p.id),
  key: d.item.key!,
  x: p.x,
  y: p.y,
  z: p.z,
  side: p.side,
  angle: wrap(p.angle + (d.item.turn ?? 0)),
  note: d.item.note,
})
export function lock(
  lib: Library,
  doc: Project,
  draft: Pick<GeometryDraft, 'choices'>,
  q: GeometryInputs['geometry_lock'],
) {
  const ctx = context(lib, doc)
  const decisions = new Map(draft.choices.map((d) => [d.item.owner, d]))
  const rows = placements(lib, doc).filter((r) => ctx.parts.has(r.owner))
  const touched = new Set<string>()
  for (const it of q.items) {
    need(!touched.has(it.owner), '同一批次不能重复指定 ' + it.owner)
    touched.add(it.owner)
    decisions.set(it.owner, decision(doc, ctx, it, true))
  }
  const entries = rows.filter((r) => !touched.has(r.owner))
  for (const owner of touched) {
    const record = decisions.get(owner)!
    if (record.item.mode === 'library') entries.push(row(ctx.parts.get(owner)!, record))
  }
  draft.choices = [...decisions.values()].filter((d) => ctx.parts.has(d.item.owner))
  return { expected: doc.stock?.digest || '', entries }
}
export function checkLocks(lib: Library, doc: Project, choices: GeometryChoice[]) {
  const ctx = context(lib, doc)
  need(choices.length === ctx.parts.size, '锁定清单与实物数量不同')
  const rows = new Map(placements(lib, doc).map((q) => [q.owner, q]))
  need(rows.size === (doc.stock?.count || 0), '公共件重复或缺失')
  const seen = new Set<string>()
  for (const d of choices) {
    const item = inputs.geometry_lock.shape.items.element.parse(d.item)
    const p = ctx.parts.get(item.owner)
    need(
      !seen.has(item.owner) && hash(decision(doc, ctx, item)) === hash(d),
      '物料和证据锁已失效 ' + item.owner,
    )
    seen.add(item.owner)
    if (item.mode === 'library') {
      const r = requireValue(rows.get(item.owner), '公共件未装配 ' + item.owner)
      const actual = row(p!, d)
      need(
        (Object.keys(actual) as (keyof typeof actual)[]).every((k) => {
          const a = actual[k],
            b = r[k]
          return typeof a === 'number' ? typeof b === 'number' && Math.abs(b - a) < 0.00002 : b === a
        }),
        '公共件朝向或坐标有误 ' + item.owner,
      )
      rows.delete(item.owner)
    }
  }
  need(!rows.size, '还有未核对的公共件')
  const why = stockProblems(lib, doc)
  need(!why.length, why[0] || 'Invalid stock lock')
}
