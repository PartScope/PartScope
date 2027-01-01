import { isDeepStrictEqual } from 'node:util'
import { requireValid, checkBoardRegistration, PackageError } from '@partscope/contract'
import type { Category, ShellOff } from '@partscope/contract'
import type { Product } from './inspect.ts'
const isList = (v: unknown): v is unknown[] => Array.isArray(v)
const obj = (v: unknown): v is Product => !!v && typeof v === 'object' && !isList(v)
const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0
const positive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0
const vector = (v: unknown): v is number[] => isList(v) && v.length === 3 && v.every(Number.isFinite)
const size = (v: unknown) => vector(v) && v.every(positive)
const strings = (v: unknown): v is string[] => isList(v) && v.length > 0 && v.every(text)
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
  if (!isList(rows) || (!empty && !rows.length) || rows.length > limit) return false
  const ids = new Set<string>()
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
    isList(v.slots) &&
    v.slots.every((s) => obj(s) && text(s.name) && isList(s.formats)),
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
  support: (v) =>
    size(v.size) &&
    positive(v.minHeight) &&
    positive(v.maxHeight) &&
    Number(v.maxHeight) >= Number(v.minHeight) &&
    vector(v.base) &&
    vector(v.pad) &&
    strings(v.moving),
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
          isList(s.formats) &&
          s.formats.length > 0 &&
          (s.dock === undefined
            ? s.formats.every(positive)
            : vector(s.dock) &&
              strings(s.bus) &&
              s.formats.every(text) &&
              s.formats.every((k) => ['E1.S', 'E3.S'].includes(k)) &&
              s.formats.every((k: string) => {
                const values = obj(s.heightsByForm) && s.heightsByForm[k]
                const hide = obj(s.hideByForm) && s.hideByForm[k]
                const normal = obj(s.normalByForm) && s.normalByForm[k]
                return (
                  isList(values) &&
                  values.length > 0 &&
                  values.every(positive) &&
                  (!hide || (isList(hide) && hide.every(text))) &&
                  (!normal || surface({ ...s, normal }))
                )
              })),
        32,
        true,
      )),
  chassis: (v) =>
    size(v.size) &&
    strings(v.formats) &&
    strings(v.power) &&
    isList(v.fanSizes) &&
    v.fanSizes.every(positive) &&
    (positive(v.maxGpu) ||
      (v.maxGpu === 0 && obj(v.mounts) && obj(v.mounts.gpu) && v.mounts.gpu.slots === 0)) &&
    (positive(v.maxPsu) ||
      (v.maxPsu === 0 && obj(v.mounts) && obj(v.mounts.psu) && v.mounts.psu.external === true)) &&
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
          isList(s.fanZones) &&
          isList(s.clipZones),
        16,
      ),
      '风扇安装面无效',
    )
  if (category === 'chassis') {
    const v = card.chassis
    requireValid(obj(v) && physical.chassis(v), '机箱安装基准无效')
    if (v.mounts)
      requireValid(
        obj(v.mounts) &&
          obj(v.mounts.gpu) &&
          (v.maxGpu === 0 ? v.mounts.gpu.slots === 0 : positive(v.mounts.gpu.slots)),
        '显卡安装基准无效',
      )
  }
}
// Shell data is opt-in. Its two disjoint lists must account for all physical
// owners, including the parts that remain in the assembly model.
function checkShell(
  category: Category,
  card: Product,
  info: Product,
  nodes: ReadonlySet<string>,
  fitNodes?: ReadonlySet<string>,
  viewer?: Product,
) {
  const sceneOf = (v?: Product) => (obj(v?.scene) ? v.scene.shellOff : undefined)
  const copies = [sceneOf(viewer), sceneOf(card)]
  requireValid(
    card.shellOff === undefined && viewer?.shellOff === undefined,
    'shellOff · 仅允许登记在装机资料和场景中',
  )
  if (info.shellOff === undefined && copies.every((copy) => copy === undefined)) return
  const path = 'rig.info.shellOff'
  requireValid(
    category === 'aic' && info.shellOff !== undefined && info.unavailable !== true,
    path + ' · 缺少扩展卡拆壳登记',
  )
  requireValid(nodes.size && card.modelUrl, path + ' · 需要原始 GLB')
  requireValid(!card.fitUrl || fitNodes, path + ' · 试装模型缺少场景')
  // assemblySchema validated the closed shape, units, ranges and uniqueness.
  const off = info.shellOff as ShellOff
  for (const copy of copies)
    if (copy !== undefined)
      requireValid(
        isDeepStrictEqual(copy, {
          ids: off.ids,
          length: off.length,
          stockLength: info.length,
          note: off.note,
        }),
        'viewer.scene.shellOff · 拆壳声明与装机资料不一致',
      )
  const data = viewer?.data ?? card.data
  requireValid(obj(data) && typeof card.id === 'string', path + ' · 缺少分件目录')
  const { components, dimensions } = checkComponents(data, card.id)
  const removed = new Set(off.ids)
  const kept = new Map(off.keepouts.map((q, i) => [q.id, { q, i }]))
  const critical = new Set<string>()
  const protect = (id: unknown) => {
    if (typeof id === 'string') critical.add(id.toLowerCase())
  }
  const brackets = new Set<string>()
  for (const key of ['drives', 'power', 'storagePorts', 'headers']) {
    const list = info[key]
    if (list == null) continue
    requireValid(isList(list) && list.every(obj), 'rig.info.' + key + ' · 端口声明无效')
    for (const [i, r] of list.entries()) {
      protect(r.id)
      protect(r.owner)
      if (key === 'drives' && r.shellOffTailSupport === false) {
        const id = r.owner ?? r.id
        const socket = typeof id === 'string' && kept.get(id)?.q
        requireValid(
          socket &&
            vector(r.at) &&
            r.at.every((v, j) => v >= socket.min[j]! && v <= socket.max[j]!) &&
            !off.disabledDrives?.includes(String(r.id)),
          'rig.info.drives.' + i + '.shellOffTailSupport · 需保留具有插入基准的可用插座',
        )
      }
    }
  }
  if (obj(info.edge)) {
    protect(info.edge.id)
    protect(info.edge.owner)
  }
  if (isList(info.keepouts))
    for (const box of info.keepouts)
      if (obj(box) && ['pcb', 'port', 'bracket'].includes(String(box.kind))) protect(box.id)
  for (const options of [info.brackets, data.brackets])
    if (obj(options))
      for (const r of Object.values(options))
        if (obj(r)) {
          if (typeof r.id === 'string') brackets.add(r.id)
          protect(r.id)
          if (isList(r.hide)) r.hide.forEach(protect)
        }

  const byId = new Map(components.map((c) => [c.id, c]))
  for (const [i, id] of off.ids.entries()) {
    const c = byId.get(id)
    const where = path + '.ids.' + i
    requireValid(c, where + ' · 未登记分件 ' + id)
    // Board contacts, terminals and the chip thermal stack stay in place.
    // A detachable plug belongs to the cable, unlike its board receptacle.
    const fixed =
      critical.has(id.toLowerCase()) ||
      /^(?:pcb|card-edge|bracket|core|contacts?|ext-pwr|fan-port)(?:[-_.]|$)/i.test(id) ||
      ['pcb', 'contact', 'ic', 'passive', 'bracket', 'port'].includes(String(c.kind)) ||
      (c.kind === 'socket' && !/(?:^|[-_.])plug(?:[-_.]|$)/i.test(id))
    requireValid(!fixed, where + ' · 不得拆除关键分件 ' + id)
  }
  for (const [i, { id }] of off.keepouts.entries())
    requireValid(byId.has(id), path + '.keepouts.' + i + '.id · 未登记分件 ' + id)
  for (const [source, rotors] of [
    ['rig.info', info.rotors],
    ['viewer.data', data.rotors],
  ] as const) {
    if (rotors == null) continue
    requireValid(isList(rotors), source + '.rotors · 旋转组件无效')
    for (const [i, r] of rotors.entries()) {
      requireValid(
        obj(r) && strings(r.ids) && r.ids.every((id) => byId.has(id)),
        source + '.rotors.' + i + '.ids · 旋转组件缺少实体',
      )
      const hidden = r.ids.filter((id) => removed.has(id)).length
      requireValid(!hidden || hidden === r.ids.length, path + '.ids · 旋转组件必须整组保留或拆除')
    }
  }
  if (info.fitHidden !== undefined)
    requireValid(
      isList(info.fitHidden) && info.fitHidden.every((id) => typeof id === 'string' && removed.has(id)),
      'rig.info.fitHidden · 不得隐藏拆壳后登记的保留分件',
    )

  // Dimensions use drawing coordinates (+Y down). Keepouts use the centred
  // GLB basis in mm (+Y up). Moving the tail cannot move the bracket datum.
  const { width, height, depth } = dimensions
  requireValid(
    typeof width === 'number' &&
      typeof height === 'number' &&
      typeof depth === 'number' &&
      obj(info.edge) &&
      direction(info.edge.along) &&
      typeof info.length === 'number',
    path + ' · 缺少外形或插槽基准',
  )
  const along = info.edge.along
  const limits = [width, height, depth]
  const tolerance = 0.001 // mm, accommodates independently rounded drawing and GLB bounds
  let stockTail = -Infinity,
    bareTail = -Infinity,
    nose = Infinity
  for (const c of components) {
    const { id, size } = c,
      entry = kept.get(id)
    requireValid(nodes.has(id), path + ' · 原始 GLB 缺少实体 ' + id)
    if (fitNodes) requireValid(fitNodes.has(id), path + ' · 试装模型缺少实体 ' + id)
    requireValid(removed.has(id) || entry, path + '.keepouts · 保留分件缺少包围盒 ' + id)
    const center = [c.center[0]! - width / 2, height / 2 - c.center[1]!, c.center[2]!]
    let projection = 0,
      radius = 0
    for (const [j, p] of center.entries()) {
      const half = size[j]! / 2
      requireValid(Math.abs(p) + half <= limits[j]! / 2 + tolerance, path + ' · 分件超出外形 ' + id)
      if (entry) {
        const { q, i } = entry
        requireValid(
          Math.abs(q.min[j]! - (p - half)) <= tolerance && Math.abs(q.max[j]! - (p + half)) <= tolerance,
          path + '.keepouts.' + i + ' · 包围盒与实体不符 ' + id,
        )
      }
      projection += p * along[j]!
      radius += half * Math.abs(along[j]!)
    }
    stockTail = Math.max(stockTail, projection + radius)
    nose = Math.min(nose, projection - radius)
    if (entry) bareTail = Math.max(bareTail, projection + radius)
  }
  requireValid(
    info.length <= stockTail - nose + tolerance &&
      Math.abs(info.length - stockTail + bareTail - off.length) <= tolerance,
    path + '.length · 拆壳长度与保留分件卡尾不符',
  )
  // Independently measured sweeps may coincide numerically. A reported
  // obstacle must still exist in the selected geometry.
  for (const table of ['boardChecks', 'lowProfileChecks'] as const) {
    const checks = off[table]
    if (!checks) continue
    for (const [key, board] of Object.entries(checks))
      for (const [slot, trial] of Object.entries(board)) {
        for (const [i, hit] of (trial.interference || []).entries())
          requireValid(
            kept.has(hit.key) || brackets.has(hit.key),
            path + '.' + table + '.' + key + '.' + slot + '.interference.' + i + '.key · 未保留 ' + hit.key,
          )
      }
  }
}

// Declared moving parts must survive both mesh exports and the public
// component index. The full GLB remains the fallback if no fit file is declared.
export async function validateRegistration(
  category: Category,
  card: Product,
  info: Product,
  example: Product | undefined,
  nodes: ReadonlySet<string>,
  fitNodes?: ReadonlySet<string>,
  viewer?: Product,
) {
  checkShell(category, card, info, nodes, fitNodes, viewer)
  const owners = () => {
    const data = viewer?.data ?? card.data
    const entries = obj(data) && isList(data.components) ? data.components : undefined
    const indexed = entries && new Set(entries.filter(obj).map((c) => c.id))
    return new Set(
      [...nodes].filter((id) => (!indexed || indexed.has(id)) && (!fitNodes || fitNodes.has(id))),
    )
  }
  const target = (value: unknown) => (obj(value) && obj(value.targets) ? value.targets.peg : undefined)
  if (info.pegMount !== undefined) {
    requireValid(category === 'board', 'rig.info.pegMount · 仅用于主板')
    const peg = target(card.profile) ?? target(viewer?.profile)
    const issues = checkBoardRegistration(info, peg, owners())
    if (issues.length) throw new PackageError(issues[0]!)
    if (viewer?.profile)
      requireValid(target(viewer.profile) === peg, 'viewer.profile.targets.peg · 与主板登记不符')
    if (obj(info.mount) && obj(info.mount.peg))
      requireValid(info.mount.peg.id === peg, 'rig.info.mount.peg.id · 与主插槽不符')
  }
  const h = card.chassis
  if (h !== undefined)
    requireValid(
      category === 'chassis' && obj(h) && ['direct', 'riser', 'bkb'].includes(String(h.layout)),
      'chassis.layout · 机箱结构未登记',
    )
  if (category !== 'chassis') return
  const selected = example?.caseProfile
  const modern = (v: unknown) =>
    obj(v) &&
    (v.profiles !== undefined ||
      v.layout === 'bkb' ||
      v.activeProfile !== undefined ||
      (obj(v.mounts) && obj(v.mounts.gpu) && v.mounts.gpu.rearDirect !== undefined))
  // Earlier packages used reduced nominal dimensions in assembly.info.
  if (!modern(h) && !modern(info) && !modern(viewer?.chassis)) {
    requireValid(selected === undefined, 'example.caseProfile · 此机箱未提供布局')
    return
  }
  requireValid(obj(h) && modern(h) && info.unavailable !== true, 'chassis · 缺少机箱布局登记')
  const { inspectChassis } = await import('@partscope/contract/chassis')
  const checked = inspectChassis(h, { components: [...owners()].map((id) => ({ id })) })
  if (!checked.body) throw new PackageError('chassis · ' + checked.issues[0])
  if (selected !== undefined)
    requireValid(
      obj(h.profiles) &&
        isList(h.profiles.options) &&
        h.profiles.options.some((o) => obj(o) && o.id === selected),
      'example.caseProfile · 示例布局未登记',
    )
  // The catalog is used before the viewer loads. Do not let a second,
  // inconsistent copy replace it after geometry or assembly data arrives.
  for (const [name, copy] of [
    ['rig.info', info],
    ['viewer.chassis', viewer?.chassis],
  ] as const) {
    if (name === 'viewer.chassis' && copy === undefined) continue
    requireValid(obj(copy), name + ' · 缺少机箱布局')
    for (const key of new Set([...Object.keys(h), 'profiles', 'activeProfile']))
      requireValid(isDeepStrictEqual(copy[key], h[key]), name + '.' + key + ' · 与机箱登记不符')
  }
  return checked.body
}
type Component = Product & { id: string; center: number[]; size: number[] }
export function checkComponents(value: unknown, id: string) {
  requireValid(obj(value) && value.id === id, '分件所属型号不符')
  const { dimensions, components } = value
  requireValid(
    obj(dimensions) && [dimensions.width, dimensions.height, dimensions.depth].every(positive),
    'GLB 外形尺寸无效',
  )
  requireValid(isList(components) && components.length > 0, '缺少模型分件')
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
        (isList(w) &&
          w.length === 2 &&
          typeof w[0] === 'number' &&
          typeof w[1] === 'number' &&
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
      isList(scene?.parts) &&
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
