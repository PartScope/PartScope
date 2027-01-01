import type { GeometryInputs } from './contract.ts'
import type { GeometryRecord } from './types.ts'
import type { Project, Source, BomPart, Zone } from '../../project-types.ts'
import type { Library } from '../../library.ts'
import sharp from 'sharp'
import { reconcile, projectedRotation } from '../../../lib/reconciliation.ts'
import { policy } from '../../../rules/contract.ts'
import { project } from '../../../lib/spatial.ts'
import { need, requireValue, hash, round } from '../../util.ts'
import { partAt, placementChecks, validateBom } from '../../assembly.ts'

export const physical = (doc: Project) => doc.bom.parts.filter((p) => p.physical)
export const evidenceKey = (doc: Project) =>
  hash({
    identity: doc.identity,
    board: doc.board,
    sources: doc.sources.filter((s) => !s.quarantine).map((s) => s.hash),
    facts: doc.facts.filter((f) => f.status === 'accepted'),
    align: doc.align,
  })
export const boundBoard = (lib: Library, doc: Project) =>
  doc.board.mode === 'bound'
    ? lib.board(
        requireValue(
          doc.sources.find((s) => s.id === doc.board.source && !s.quarantine && s.board),
          '点位图失效',
        ),
      )
    : null
export function sourceOf(doc: Project, id: string, registered = true) {
  const s = requireValue(
    doc.sources.find((s) => s.id === id && !s.quarantine && s.format === 'image' && !s.productionLog),
    '没有可用的工单原始照片 ' + id,
  )
  const a = doc.align[id]
  if (registered)
    need(
      a && a.width === doc.identity.width && a.height === doc.identity.height,
      '原图未标定或尺寸、原片已变化 ' + id,
    )
  need(!s.batch || s.batch === doc.identity.batch, '原片批次不符 ' + id)
  return s
}
export function projection(doc: Project, s: Source, box: number[]) {
  const q = partAt(doc, s, box)
  need(Object.values(q).every(Number.isFinite) && q.w > 0 && q.h > 0, '配准投影失效')
  // In a mirrored view atan2 gives ±180 degrees for a horizontal box.
  // A package face and its pin-1 orientation are different decisions.
  q.angle = round(((q.angle + 270) % 180) - 90)
  return q
}
const crop = (s: Source, box = [0, 0, s.width, s.height]) => {
  const [x, y, w, h] = box
  need(x != null && y != null && w != null && h != null && s.width && s.height, 'Image size missing')
  need(w > 0 && h > 0 && x + w <= s.width + 0.001 && y + h <= s.height + 0.001, '取景框不在原图范围内')
  const left = Math.floor(x),
    top = Math.floor(y)
  return {
    left,
    top,
    width: Math.min(s.width, Math.ceil(x + w)) - left,
    height: Math.min(s.height, Math.ceil(y + h)) - top,
  }
}
async function picture(lib: Library, s: Source, pixels: number, box?: number[], binary = false) {
  const c = crop(s, box)
  const generator = sharp(lib.get(s.hash), { limitInputPixels: 150000000, pages: 1 })
    .autoOrient()
    .extract(c)
    .resize({ width: pixels, height: pixels, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#fff' })
  const { data, info } = await (binary ? generator.greyscale().raw() : generator.png()).toBuffer({
    resolveWithObject: true,
  })
  const scale: [number, number] = [c.width / info.width, c.height / info.height]
  return { data, w: info.width, h: info.height, scale, offset: [c.left, c.top] as [number, number] }
}
export async function photo(lib: Library, doc: Project, q: GeometryInputs['geometry_photo']) {
  const s = sourceOf(doc, q.source, false)
  const { data: image, w, h, scale, offset } = await picture(lib, s, q.pixels, q.box)
  return {
    image,
    source: s.id,
    imageSize: [w, h],
    scale,
    offset,
    original: [s.width, s.height],
    registration: doc.align[s.id]?.side || null,
    coordinates: '原图像素 = 预览像素 × scale + offset，再提交 geometry_project',
  }
}
// Connected components in a bounded 8-bit thumbnail. Segment area is
// reported in original pixel units. A component is never a populated part.
export async function scan(
  lib: Library,
  doc: Project,
  q: GeometryInputs['geometry_scan'],
  signal?: AbortSignal,
) {
  const s = sourceOf(doc, q.source)
  need(q.minArea <= q.maxArea, '面积上下界错误')
  const {
    data,
    w,
    h,
    scale: [sx, sy],
    offset: [x0, y0],
  } = await picture(lib, s, 1600, q.box, true)
  signal?.throwIfAborted()
  const queue = new Int32Array(w * h),
    flags = new Uint8Array(w * h)
  const light = q.polarity === 'light'
  for (let i = 0; i < data.length; i++)
    flags[i] = light ? +(data[i]! >= q.threshold) : +(data[i]! <= q.threshold)
  const rows: { box: number[]; area: number; fill: number }[] = []
  let count = 0
  for (let i = 0; i < flags.length; i++) {
    if (!flags[i]) continue
    let a = w,
      b = h,
      c = 0,
      d = 0,
      head = 0,
      tail = 1
    flags[i] = 0
    queue[0] = i
    while (head < tail) {
      const j = queue[head++]!,
        x = j % w,
        y = Math.floor(j / w)
      a = Math.min(a, x)
      b = Math.min(b, y)
      c = Math.max(c, x)
      d = Math.max(d, y)
      if (x && flags[j - 1]) {
        queue[tail++] = j - 1
        flags[j - 1] = 0
      }
      if (x + 1 < w && flags[j + 1]) {
        queue[tail++] = j + 1
        flags[j + 1] = 0
      }
      if (y && flags[j - w]) {
        queue[tail++] = j - w
        flags[j - w] = 0
      }
      if (y + 1 < h && flags[j + w]) {
        queue[tail++] = j + w
        flags[j + w] = 0
      }
    }
    const area = tail * sx * sy
    if (area < q.minArea || area > q.maxArea) continue
    count++
    if (rows.length === q.limit && area <= rows.at(-1)!.area) continue
    const box: [number, number, number, number] = [
      round(x0 + a * sx),
      round(y0 + b * sy),
      round((c - a + 1) * sx),
      round((d - b + 1) * sy),
    ]
    rows.push({ box, area: round(area), fill: round(area / (box[2] * box[3])) })
    rows.sort((a, b) => b.area - a.area)
    if (rows.length > q.limit) rows.pop()
  }
  return {
    source: s.id,
    scale: [sx, sy],
    count,
    candidates: rows.map((v) => ({ ...v, ...projection(doc, s, v.box) })),
    review: '亮暗连通域，不证明实装。请复核原图和位号。',
  }
}
function bounded(n: number | undefined, fit: number, caption: string) {
  const value = n ?? fit
  need(Math.abs(value - fit) <= Math.max(1.5, fit * 0.15), caption + ' 偏离实拍框，请复核倍率和轮廓')
  return value
}
function dimensions(
  u: { angle?: number; w?: number; h?: number; id: string },
  fit: ReturnType<typeof projection>,
) {
  const angle = u.angle ?? fit.angle
  const r = ((angle - fit.angle) * Math.PI) / 180,
    c = Math.abs(Math.cos(r)),
    s = Math.abs(Math.sin(r))
  const det = c * c - s * s
  let { w, h } = u
  if (!w && !h) {
    need(Math.abs(det) > 0.04, '斜置器件接近 45°，需另附实测长宽 ' + u.id)
    w = (c * fit.w - s * fit.h) / det
    h = (c * fit.h - s * fit.w) / det
  } else if (!w && h) w = c > s ? (fit.w - h * s) / c : (fit.h - h * c) / s
  else if (w && !h) h = c > s ? (fit.h - w * s) / c : (fit.w - w * c) / s
  need(w && h && w > 0 && h > 0, '角度、长宽与原图框矛盾 ' + u.id)
  bounded(c * w + s * h, fit.w, u.id + ' 投影宽度')
  bounded(c * h + s * w, fit.h, u.id + ' 投影高度')
  return { w: round(w), h: round(h), angle }
}
export function validateZone(
  doc: Project,
  z: Zone,
  v: GeometryRecord | undefined,
): asserts v is GeometryRecord {
  const s = sourceOf(doc, z.proof)
  need(
    v?.id === z.id && v.hash === s.hash && (!v.source || v.source === z.proof) && Array.isArray(v.box),
    '禁区缺少本版配准图框 ' + z.id,
  )
  const fit = projection(doc, s, v.box)
  need(Math.hypot(fit.x - z.x, fit.y - z.y) <= policy.maxCenterErrorMM, '禁区中心偏离实物 ' + z.id)
  if (z.r) bounded(z.r, Math.min(fit.w, fit.h) / 2, z.id + ' 半径')
  else dimensions(z, fit)
}
export function evidence(doc: Project, zones: GeometryRecord[]) {
  const parts = physical(doc).map((p) => {
    const s = sourceOf(doc, p.proof)
    need(p.sourceBox && p.level !== 'unknown' && p.detail, '零件缺少照片框或实装判断 ' + p.id)
    need(p.side === 'both' || p.side === doc.align[s.id]!.side, '装配面与原片不符 ' + p.id)
    const fit = projection(doc, s, p.sourceBox)
    need(Math.hypot(p.x - fit.x, p.y - fit.y) <= policy.maxCenterErrorMM, '中心偏离原片 ' + p.id)
    dimensions(p, fit)
    return {
      id: p.id,
      side: p.side,
      source: s.id,
      hash: s.hash,
      box: p.sourceBox,
      projected: fit,
      digest: hash(p),
    }
  })
  const byId = new Map(zones.map((z) => [z.id, z]))
  return {
    parts,
    zones: doc.bom.zones.map((z) => {
      const v = byId.get(z.id)
      validateZone(doc, z, v)
      return v
    }),
  }
}
export function annotate(
  lib: Library,
  doc: Project,
  draft: { zones: GeometryRecord[] },
  q: Omit<GeometryInputs['geometry_annotate'], 'expected'>,
) {
  const parts = new Map<string, Partial<BomPart>>(doc.bom.parts.map((p) => [p.id, p])),
    zones = new Map<
      string,
      {
        id: string
        name: string
        kind: string
        x: number
        y: number
        z: number
        d: number
        reason: string
        proof: string
        allowed?: string[]
      }
    >(doc.bom.zones.map((p) => [p.id, p]))
  const records = new Map(draft.zones.map((z) => [z.id, z]))
  const ids = [...q.remove, ...q.parts.map((p) => p.id), ...q.zones.map((z) => z.id)]
  need(ids.length || q.zoneNote, '未提供要更新的实体或禁区')
  need(new Set(ids).size === ids.length, '一批内不能重复填写或同时删除一个编号')
  for (const id of q.remove) {
    need(parts.delete(id) || zones.delete(id), '找不到要撤回的编号 ' + id)
    records.delete(id)
  }
  for (const v of q.parts) {
    const { source, box, ...u } = v
    const s = sourceOf(doc, source),
      fit = projection(doc, s, box)
    const side = u.side ?? doc.align[source]!.side
    need(side === 'both' || side === doc.align[source]!.side, '装配面与标定不一致 ' + v.id)
    need(!u.physical || u.level !== 'unknown', '不明器件只可登记为待查，不得建模 ' + v.id)
    const old = parts.get(u.id)
    const row = {
      ...old,
      ...u,
      side,
      ...dimensions(v, fit),
      x: fit.x,
      y: fit.y,
      proof: s.id,
      sourceBox: box,
      hotspot: u.hotspot ?? old?.hotspot ?? !!u.description,
    }
    delete row.repeat
    parts.set(v.id, row)
  }
  for (const u of q.zones) {
    const s = sourceOf(doc, u.source),
      fit = projection(doc, s, u.box)
    const roundZone = ['bore', 'sweep'].includes(u.kind)
    const shape = roundZone
      ? { r: bounded(u.r, round(Math.min(fit.w, fit.h) / 2), u.id + ' 半径') }
      : dimensions(u, fit)
    const z = {
      id: u.id,
      name: u.name,
      kind: u.kind,
      x: fit.x,
      y: fit.y,
      z: u.z,
      d: u.d,
      ...shape,
      reason: u.detail,
      proof: s.id,
      allowed: u.allowed || [],
    }
    zones.set(z.id, z)
    records.set(z.id, { id: z.id, box: u.box, hash: s.hash })
  }
  const bom = validateBom({
    parts: [...parts.values()],
    zones: [...zones.values()],
    exemptions: doc.bom.exemptions,
  })
  const issues = placementChecks({ ...doc, model: null, bom }, boundBoard(lib, doc)).errors
  const fatal = issues.filter(
    (v) =>
      !['missing_parent', 'collision', 'keepout'].includes(v.code) && v.ids.some((id) => ids.includes(id)),
  )
  need(
    !fatal.length,
    fatal
      .slice(0, 5)
      .map((q) => q.message)
      .join(' / '),
  )
  const changedZones = new Set(q.zones.map((z) => z.id))
  for (const z of bom.zones) if (changedZones.has(z.id)) records.get(z.id)!.source = z.proof
  draft.zones = [...records.values()]
  const exceptions = { ...doc.exceptions }
  for (const kind of new Set(bom.parts.filter((p) => p.physical).map((p) => p.kind))) delete exceptions[kind]
  for (const omission of q.omissions || []) {
    need(!['base', 'ic', 'rotor'].includes(omission.kind), '该类别缺件不可通过例外处理 ' + omission.kind)
    need(
      !bom.parts.some((p) => p.physical && p.kind === omission.kind),
      '本版已有该类别实体 ' + omission.kind,
    )
    const s = requireValue(
      doc.sources.find(
        (s) =>
          s.id === omission.source &&
          !s.quarantine &&
          !s.productionLog &&
          (!s.batch || s.batch === doc.identity.batch),
      ),
      '本版例外缺少同版原件',
    )
    exceptions[omission.kind] = { proof: s.id, reason: omission.reason }
  }
  return {
    bom,
    ...(q.omissions || JSON.stringify(exceptions) !== JSON.stringify(doc.exceptions || {})
      ? { exceptions }
      : {}),
    ...(q.zoneNote ? { zoneNote: q.zoneNote } : {}),
  }
}

function boardView(lib: Library, doc: Project, source: string) {
  const board = requireValue(boundBoard(lib, doc), '需要先核对同版点位文件')
  const file = requireValue(
    doc.sources.find((s) => s.id === doc.board.source),
    '点位原件不存在',
  )
  const boardMap = requireValue(doc.align[file.id], '同版点位未标定')
  need(boardMap.width === doc.identity.width && boardMap.height === doc.identity.height, '标定基准尺寸已改变')
  const photo = sourceOf(doc, source),
    map = doc.align[photo.id]
  need(map?.inverse && photo.width && photo.height, '原图未标定或缺少尺寸')
  const inventory = reconcile(doc, board, policy.maxCenterErrorMM)
  return { boardMap, map, photo, inventory }
}
function projectSite(
  v: ReturnType<typeof boardView>,
  q: ReturnType<typeof boardView>['inventory']['states'][number],
  margin: number,
) {
  const { map, boardMap, photo } = v
  need(map.inverse && photo.width && photo.height, 'Missing projection')
  const { item, ref, status, error } = q
  need(item.side === map.side || item.side === 'unknown', '位号和原片面别不对应 ' + ref)
  const projectToPx = (pos: number[]) => project(map.inverse!, project(boardMap.H, pos))
  const center = [item.x, item.y],
    px = projectToPx(center) as [number, number]
  const region = (item.pins || []).flatMap((pin) => {
    const w = (pin.w || 0) / 2,
      h = (pin.h || 0) / 2
    return [
      [pin.x - w, pin.y - h],
      [pin.x + w, pin.y + h],
      [pin.x + w, pin.y - h],
      [pin.x - w, pin.y + h],
    ].map((x) => project(boardMap.H, x))
  })
  const mm = project(boardMap.H, center)
  let x = mm[0],
    y = mm[1],
    X = x,
    Y = y
  for (const [a, b] of region) {
    x = Math.min(x, a)
    y = Math.min(y, b)
    X = Math.max(X, a)
    Y = Math.max(Y, b)
  }
  const corners = [
    [x - margin, y - margin],
    [X + margin, Y + margin],
    [x - margin, Y + margin],
    [X + margin, y - margin],
  ].map((m) => project(map.inverse!, m))
  const left = Math.max(0, Math.floor(Math.min(...corners.map((p) => p[0]))))
  const top = Math.max(0, Math.floor(Math.min(...corners.map((p) => p[1]))))
  const right = Math.min(photo.width, Math.ceil(Math.max(...corners.map((p) => p[0]))))
  const bottom = Math.min(photo.height, Math.ceil(Math.max(...corners.map((p) => p[1]))))
  return {
    ref,
    status,
    error: error || undefined,
    side: item.side,
    mm: mm.map((n) => round(n)),
    angle: round(projectedRotation(boardMap, item)),
    pins: item.pins?.length,
    footprint: item.footprint,
    px: [round(px[0], 2), round(px[1], 2)] as [number, number],
    crop: right > left && bottom > top ? [left, top, right - left, bottom - top] : null,
  }
}
export function sites(lib: Library, doc: Project, q: GeometryInputs['geometry_sites']) {
  const v = boardView(lib, doc, q.source),
    { inventory, map } = v
  const rows = q.refs
    ? q.refs.map((ref) => requireValue(inventory.byRef.get(ref), '找不到位号 ' + ref))
    : inventory.states.filter(
        (r) =>
          (r.item.side === map.side || r.item.side === 'unknown') &&
          (!q.pending || r.status === 'open' || r.error),
      )
  return {
    source: q.source,
    side: map.side,
    counts: inventory.counts,
    count: rows.length,
    sites: rows.slice(q.offset, q.offset + q.limit).map((row) => projectSite(v, row, q.margin)),
    note: '建议框只用于核对实拍。核实已装后按实际轮廓重新框选，空焊、孔和焊盘单独核对。',
  }
}
export function disposition(
  lib: Library,
  doc: Project,
  q: Omit<GeometryInputs['geometry_reconcile'], 'expected'>,
) {
  need(new Set(q.refs).size === q.refs.length, '重复位号')
  if (q.kind === 'clear') return { kind: q.kind, refs: q.refs }
  need(q.source && q.box && q.note, '需提供独立原片、核实区域和依据')
  const v = boardView(lib, doc, q.source)
  crop(v.photo, q.box)
  const [x, y, w, h] = q.box
  for (const ref of q.refs) {
    const row = requireValue(v.inventory.byRef.get(ref), '找不到位号 ' + ref)
    const { px } = projectSite(v, row, 0)
    need(px[0] >= x && px[1] >= y && px[0] <= x + w && px[1] <= y + h, '核实区域未覆盖 ' + ref)
  }
  const note = q.note + ' · px [' + q.box.map((n) => round(n, 2)).join(',') + ']'
  need(note.length <= 300, '请缩短位号说明，保留像素证据框')
  return { kind: q.kind, refs: q.refs, proof: q.source, note }
}
