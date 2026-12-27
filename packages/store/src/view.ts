import { requireValid } from '@partscope/contract'
import type { Category } from '@partscope/contract'
import type { Product } from './inspect.ts'
const obj = (v: unknown): v is Product => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown) => typeof v === 'string' && v.trim().length > 0
const positive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0
const vector = (v: unknown): v is number[] => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
const size = (v: unknown) => vector(v) && v.every(positive)
const strings = (v: unknown) => Array.isArray(v) && v.length > 0 && v.every(text)
const direction = (v: unknown): v is number[] => vector(v) && Math.abs(Math.hypot(...v) - 1) < 1e-4
function surface(v: unknown, second = 'normal') {
  if (!obj(v)) return false
  const a = v.along,
    b = v[second]
  return (
    vector(v.at) && direction(a) && direction(b) && Math.abs(a.reduce((n, x, i) => n + x * b[i]!, 0)) < 0.0001
  )
}
function distinct(rows: unknown, check: (item: Product) => boolean, limit = 32, empty = false) {
  if (!Array.isArray(rows) || (!empty && !rows.length) || rows.length > limit) return false
  const ids = new Set()
  for (const r of rows) {
    if (!obj(r) || !text(r.id) || ids.has(r.id) || !check(r)) return false
    ids.add(r.id)
  }
  return true
}
const physical: Record<Category, (v: Product) => boolean> = {
  board: (v) =>
    text(v.socket) &&
    text(v.shape) &&
    positive(v.w) &&
    positive(v.h) &&
    text(v.type) &&
    positive(v.positions) &&
    Array.isArray(v.slots) &&
    v.slots.every((s) => obj(s) && text(s.name) && Array.isArray(s.formats)),
  cpu: (v) => text(v.socket) && positive(v.power),
  gpu: (v) => size(v.size) && positive(v.tgp),
  ram: (v) => text(v.type) && text(v.kind) && positive(v.gb) && positive(v.height),
  ssd: (v) => text(v.form) && text(v.bus) && positive(v.length),
  fan: (v) => positive(v.diameter) && positive(v.thickness),
  cooler: (v) =>
    size(v.size) &&
    strings(v.sockets) &&
    vector(v.contact) &&
    (v.ramClearance === undefined || positive(v.ramClearance)) &&
    (v.offset === undefined || vector(v.offset)),
  psu: (v) => size(v.size) && text(v.factor) && positive(v.watts),
  bay: (v) =>
    positive(v.span) &&
    Number.isInteger(v.span) &&
    Number(v.span) <= 6 &&
    positive(v.height) &&
    positive(v.depth) &&
    text(v.output) &&
    surface(v.face) &&
    distinct(
      v.trays,
      (t) => surface(t) && strings(t.bus) && positive(t.maxHeight) && (t.dock == null || vector(t.dock)),
    ) &&
    (v.banks == null || distinct(v.banks, (b) => text(b.label))),
  aic: (v) =>
    [1, 2, 4, 8, 16].includes(Number(v.mechanical)) &&
    positive(v.lanes) &&
    positive(v.slots) &&
    Number.isInteger(v.slots) &&
    Number(v.slots) <= 16 &&
    positive(v.length) &&
    surface(v.edge, 'up') &&
    (v.drives == null ||
      distinct(
        v.drives,
        (s) =>
          surface(s) &&
          text(s.label) &&
          Array.isArray(s.formats) &&
          s.formats.length > 0 &&
          s.formats.every(positive),
        32,
        true,
      )),
  chassis: (v) =>
    size(v.size) &&
    strings(v.formats) &&
    strings(v.power) &&
    Array.isArray(v.fanSizes) &&
    v.fanSizes.every(positive) &&
    positive(v.maxGpu) &&
    positive(v.maxPsu) &&
    positive(v.maxAir),
}
// Explicitly unmeasured parts stay visible in the atlas. The builder
// never has to guess a socket or silently fill in their dimensions.
export function validateFit(info: Product, category: Category, card: Product) {
  if (info.unavailable === true) return
  requireValid(physical[category](info), '装机参数无效 · ' + category + '。无实测数据时请声明 unavailable')
  if (category === 'board') {
    if (info.headers != null)
      requireValid(
        distinct(
          info.headers,
          (q) =>
            text(q.type) &&
            positive(q.pins) &&
            Number.isInteger(q.pins) &&
            surface({ ...q, along: q.out }, 'up'),
          128,
          true,
        ),
        '主板排针或方向基准无效',
      )
    if (info.expansionSlots != null)
      requireValid(
        distinct(
          info.expansionSlots,
          (s) =>
            positive(s.position) &&
            Number.isInteger(s.position) &&
            [1, 2, 4, 8, 16].includes(Number(s.mechanical)),
          32,
          true,
        ),
        '主板扩展槽无效',
      )
  }
  if (info.fanSites != null)
    requireValid(
      distinct(
        info.fanSites,
        (s) =>
          surface({ ...s, along: s.into }, 'up') &&
          direction(s.flow) &&
          positive(s.size) &&
          positive(s.pitch) &&
          positive(s.stockThickness) &&
          strings(s.fanParts) &&
          Array.isArray(s.fanZones) &&
          Array.isArray(s.clipZones),
        16,
      ),
      '风扇安装面无效',
    )
  if (category === 'chassis') {
    const v = card.chassis
    requireValid(obj(v) && physical.chassis(v), '机箱安装基准无效')
    if (v.mounts)
      requireValid(obj(v.mounts) && obj(v.mounts.gpu) && positive(v.mounts.gpu.slots), '显卡安装基准无效')
  }
}
type Component = Product & { id: string; center: number[]; size: number[] }
export function checkComponents(value: unknown, id: string) {
  requireValid(obj(value) && value.id === id, '分件所属型号不符')
  const { dimensions, components } = value
  requireValid(
    obj(dimensions) && [dimensions.width, dimensions.height, dimensions.depth].every(positive),
    'GLB 外形尺寸无效',
  )
  requireValid(Array.isArray(components) && components.length > 0, '缺少模型分件')
  const ids = new Set<string>()
  for (const c of components) {
    requireValid(obj(c) && typeof c.id === 'string' && text(c.id) && !ids.has(c.id), '分件 ID 缺失或重复')
    requireValid(
      vector(c.center) && vector(c.size) && c.size.every((n) => n >= 0) && c.size.some(positive),
      '分件位置或包围盒无效',
    )
    requireValid(c.explode === undefined || vector(c.explode), '分件爆炸位移无效')
    const w = c.explodeWindow
    requireValid(
      w === undefined ||
        (Array.isArray(w) &&
          w.length === 2 &&
          w.every(Number.isFinite) &&
          0 <= w[0] &&
          w[0] < w[1] &&
          w[1] <= 1),
      '分件爆炸时间窗无效',
    )
    ids.add(c.id)
  }
  return { ...value, dimensions, components: components as Component[] }
}

/** A passive, generic GLB contract. No workshop database, SKU-specific code,
 * scene authoring tool or data copied from an existing product is needed.
 * The positions are in drawing coordinates (millimetres, +Y down). */
export function standardView(
  card: Product,
  id: string,
  labels: [string, string, string][],
  nodes: ReadonlySet<string>,
): Product {
  const data = checkComponents(card.data, id)
  if (card.profile || card.assembly) {
    const scene = (card.profile || card.scene) as Product
    requireValid(
      Array.isArray(scene?.parts) &&
        scene.parts.length === labels.length &&
        scene.views &&
        scene.pick &&
        scene.targets &&
        scene.shots,
      '定制视图缺少分件和镜头映射',
    )
    return {}
  }
  const { components, dimensions } = data
  requireValid(labels.length === components.length, '普通 GLB 每个分件都需要标题及说明')
  const parts = components.map(({ id }) => ({ id }))
  const areas = components.map((c, i) => {
    requireValid(nodes.has(c.id), 'GLB 缺少分件节点 · ' + c.id)
    const [label, title, description] = labels[i]!
    return {
      id: c.id,
      part: c.id,
      name: title,
      label,
      subtitle: label,
      title,
      description,
      side: c.side === 'back' ? 'back' : 'front',
      grade: c.grade || 'unknown',
      kind: c.kind || 'part',
    }
  })
  const hidden = areas.filter((a) => a.kind === 'cover').map((a) => a.id)
  const markers = components.map((c, i) => ({
    part: c.id,
    owner: c.id,
    origin: c.center,
    rear: areas[i]!.side === 'back',
    cover: c.kind === 'cover',
  }))
  const shots = Object.fromEntries(
    areas.map((a) => [
      a.id,
      {
        main: {
          view: 'detail',
          target: a.id,
          frame: [a.id],
          direction: [0.2, -0.3, a.side === 'back' ? -1 : 1],
          fit: 1.35,
          hidden: hidden.filter((key) => key !== a.id),
          lit: [],
        },
      },
    ]),
  )
  const views = {
    normal: { view: 'angle' },
    inside: { view: 'inside', hidden },
    back: { view: 'back' },
    explode: { view: 'explode' },
  }
  const scene = {
    assembly: true,
    parts,
    markers,
    targets: { m2all: '@none' },
    pick: Object.fromEntries(parts.map(({ id }) => [id, id])),
    shots,
    views,
  }
  return {
    scene,
    detail: areas,
    data: { ...data, atlas: true },
    assembly: { id, areas, ...dimensions, exterior: components.length === 1 },
  }
}
