import type { RegisteredBoard } from '../../profile.ts'
import type { GeometryInputs } from './contract.ts'
import type { GeometryState } from './types.ts'
import type { Project } from '../../project-types.ts'
import type { JobContext } from '../types.ts'
// The host produces mechanical anchors and the public catalog from the
// reviewed work order. No topology, memory type, absent endpoint, width,
// controller or lane assignment is inferred from part names or photographs.
import { format, order, palette } from '../../../standard/board.ts'
import { hash, need, requireValue, sha } from '../../util.ts'
import { profileRequired, setProfile, profileIssue } from '../../profile.ts'
import { publicURL } from '../evidence/network.ts'
import { checkStamp, checkpoint, result, save } from './state.ts'

const byModel = 'crew/geometry/board/1/'
const allowed = new Set(
  (
    'platform targets absent parts pick shots views hubs edges memory loads routes wires drives defaults controls variants ' +
    'budgets auto muxes references evidence storageRef sata sataNames sataParts sataOrigins usbController usb usbLabels notes mounts markers ports'
  ).split(' '),
)
type Fields = Record<string, unknown>
const dict = (q: unknown): q is Fields => !!q && typeof q === 'object' && !Array.isArray(q)
function sources(doc: Project) {
  const refs: {
    id: string
    title: string
    role: string
    owner: string
    pages: number | undefined
    url: string
  }[] = []
  for (const s of doc.sources) {
    if (s.quarantine || s.productionLog || s.board || (s.batch && s.batch !== doc.identity.batch)) continue
    if (!['maker', 'review'].includes(s.owner) || !s.url) continue
    try {
      refs.push({
        id: s.id,
        title: s.label,
        role: s.role,
        owner: s.owner,
        pages: s.pages,
        url: publicURL(s.url).href,
      })
    } catch {}
  }
  return refs
}
const entries = (value: object): [string, unknown][] => Object.entries(value)
function known(q: unknown, urls: ReturnType<typeof sources>, depth = 0) {
  need(depth < 26, '交互定义层级过深')
  if (typeof q === 'string' && /^https?:\/\//i.test(q)) {
    const item = urls.find(
      (s) =>
        q === s.url ||
        (s.pages &&
          q.startsWith(s.url + '#page=') &&
          /^[1-9]\d*$/.test(q.slice(s.url.length + 6)) &&
          Number(q.slice(s.url.length + 6)) <= s.pages),
    )
    need(item, '必须使用工单已归档的公开链接或有效原件页码')
  } else if (q && typeof q === 'object')
    for (const [k, val] of entries(q)) {
      need(!['__proto__', 'prototype', 'constructor'].includes(k), '不支持该属性')
      known(val, urls, depth + 1)
    }
}
function view(view: string, direction?: number[]) {
  return { view, fitX: 1.16, fitY: 1.145, clay: false, ...(direction ? { direction } : {}) }
}
function base(doc: Project, refs: ReturnType<typeof sources>) {
  const maker = requireValue(
    refs.find((s) => s.owner === 'maker' && s.role === 'spec') || refs.find((s) => s.owner === 'maker'),
    '缺少已登记的官方公开链接',
  )
  const physical = doc.bom.parts.filter((p) => p.physical),
    parts: {
      id: string
      label: string
      title: string
      kind: string
      description: string
      anchor: number[]
      role: string
      trace: string
      group: string
      view: string
    }[] = [],
    pick: Record<string, string> = {},
    shots: Fields = {}
  const hidden = physical.filter((p) => ['guard', 'spreader'].includes(p.kind)).map((p) => p.id)
  const views = {
    normal: view('angle', [-0.4, -0.58, 1]),
    front: view('front'),
    bare: { ...view('inside'), hidden },
    back: view('back'),
    io: view('side', [-1, 0, 0]),
    ioBack: view('detail', [-0.85, -0.26, -1]),
    explode: view('explode', [-0.37, -0.68, 1]),
  }
  for (const p of physical.filter((p) => p.hotspot)) {
    need(!['__proto__', 'constructor', 'prototype'].includes(p.id), '请核对交互实体编号')
    parts.push({
      id: p.id,
      label: p.name,
      title: p.name,
      kind: p.kind,
      description: p.description || '',
      anchor: [p.x, p.y, p.z],
      role: p.role || '',
      trace: '',
      group: '',
      view: p.side === 'back' ? 'back' : 'front',
    })
    pick[p.id] = p.id
    shots[p.id] = {
      main: {
        ...view('detail', [0.14, -0.32, p.side === 'back' ? -1 : 1]),
        fitX: 1.62,
        fitY: 1.7,
        frame: p.id,
        target: p.id,
        hidden: [],
        lit: [],
      },
    }
  }
  const { sku, name, manufacturer } = doc.identity
  const facts = doc.facts.filter((f) => f.status === 'accepted')
  const tags = facts.filter((f) => ['芯片组', '板型', 'CPU 插座'].includes(f.field)).map((f) => f.value)
  const catalog = {
    type: 0,
    name,
    brand: manufacturer,
    url: maker.url,
    tags,
    specs: [['已核对规格', facts.map((f) => [f.field, f.value])]],
  }
  return {
    format,
    engine: 'glb',
    id: doc.id,
    sku,
    catalog,
    parts,
    pick,
    shots,
    views,
    targets: {},
    absent: {},
    platform: '',
    hubs: [],
    edges: {},
    routes: {},
    wires: {},
    memory: { slots: [], parts: [], channels: [], topologies: [], description: '' },
    controls: [],
    defaults: {},
    variants: [],
    drives: [],
    usb: [],
    sata: 0,
    notes: {},
    loads: [],
    muxes: {},
    budgets: [],
    auto: {},
    references: [[maker.title, maker.url]],
    storageRef: [maker.title, maker.url],
  }
}
// Each patch is data only. Arrays replace atomically. Dictionaries are
// merged by first-level key, e.g. one wire group or one physical shot.
export function boardDraft(doc: Project, previous: unknown = {}, patch: unknown = {}) {
  need(profileRequired(doc) && doc.model?.geometry, '需要已检入的主板几何工单')
  need(dict(patch), '交互定义应为 JSON 对象')
  const refs = sources(doc),
    seed = base(doc, refs),
    out: Fields = {
      ...seed,
      ...Object.fromEntries(Object.entries(dict(previous) ? previous : {}).filter(([k]) => allowed.has(k))),
    }
  known(patch, refs)
  for (const [k, val] of Object.entries(patch)) {
    need(allowed.has(k), '不可覆写型号、目录或未知交互字段 ' + k)
    out[k] = dict(val) && dict(out[k]) ? { ...out[k], ...val } : val
  }
  need(Buffer.byteLength(JSON.stringify(out)) < 9_500_000, '交互定义超过单件容量')
  return out
}
export function inspectBoard(doc: Project, data: unknown) {
  const d = data as RegisteredBoard
  known(d, sources(doc))
  const copy = { ...doc },
    bytes = Buffer.from(JSON.stringify(d))
  const summary = setProfile({ putJSON: (x) => sha(JSON.stringify(x)) }, copy, bytes)
  const physical = new Set(doc.bom.parts.filter((p) => p.physical).map((p) => p.id))
  const chipset = doc.facts.find((f) => f.status === 'accepted' && f.field === '芯片组')?.value || ''
  const platform = chipset.toUpperCase().match(/X870E|Z890/)?.[0]
  if (platform) need(d.platform === platform, '请按已核平台核对芯片组级联 ' + platform)
  if (
    doc.board.mode !== 'bound' ||
    doc.sources.find((s) => s.id === doc.board.source)?.board?.level !== 'copper'
  ) {
    for (const [key, bundles] of Object.entries(d.wires)) {
      const node = d.edges[key] || d.hubs.find((h) => h.key === key)
      if (bundles.length) need(node?.inferred === true, '没有铜层证据，路径需明确标推定 ' + key)
    }
  }
  need(
    d.platform?.trim() && d.hubs.some((h) => h.key === 'cpu' && h.part === d.targets.cpu),
    '处理器根节点与实物插座不一致',
  )
  need(
    d.memory.parts?.length === d.memory.slots.length &&
      d.memory.parts.every((k) => physical.has(k)) &&
      new Set(d.memory.parts).size === d.memory.parts.length,
    '每个内存插槽必须对应独立的真实实体',
  )
  need(
    d.memory.channels?.length && ['cpu', 'ram'].every((k) => d.targets[k] && d.routes[k]?.length),
    '缺少处理器或内存实际追踪路径',
  )
  for (const key of ['cpu', 'ram'])
    need(
      d.routes[key]?.some((k) => d.wires[k]?.length),
      '缺少实测或显式推定的路径坐标 ' + key,
    )
  for (const part of d.parts) {
    if (part.trace) need(d.shots[part.id]?.route, '走线追踪缺少专用视角 ' + part.id)
  }
  for (const slot of d.drives)
    need(
      slot.name &&
        Number.isInteger(slot.n) &&
        (!slot.cover || physical.has(slot.cover)) &&
        (slot.coverParts == null ||
          (Array.isArray(slot.coverParts) && slot.coverParts.every((id) => physical.has(id)))),
      'M.2 编号或盖板未与实物绑定 ' + slot.part,
    )
  return { bytes, summary }
}
const hints = {
  hubs: '[{key,part,parent,label,speed,lanes}]，根 key=cpu。按真实级联拆开桥片。part 用 parts.id。',
  edges:
    '{端点key:{part,parent,speed,title,lanes,gate?,inferred}}。每条没有铜层证据的路径需标 inferred=true。',
  memory:
    '{slots:[标签],parts:[实体编号],channels:[通道名],topologies:[single/chain/t],description}。保持槽序。',
  shots:
    '{交互编号:{main:{view:detail,frame,target,hidden,lit,direction},route:{view:inside,...}}}。frame 可为多实体数组。',
  targets: '{角色:交互编号}。缺项填 absent 的原因。parts 的 trace 引用 routes 的作用域。',
  drives:
    '[{part,key,n,name,origin:[x,y,z],axis:[x,y,z],lengths:[毫米],widths?,cover?,coverParts?:[随盖板移除的零件 ID]}]。axis 使用单位向量。',
  variants:
    'controls 为 [{key,label,options:[[值,显示名]],scopes}]，defaults 为默认值字典。variants 为 [{when:取值字典,allocation:{端点key:{lanes,speed,off}}}]。',
  routes:
    '{作用域:[节点key]}。wires 为 {节点key:[{pcie?,width?,paths:[[[x,y,z],...]],hops?}]}，每个 PCIe 通道一条。',
  muxes:
    '{开关key:{root,title,part,side,source,width,packages:[{part,center,size:[宽,高],lanes}],branches:{端点key:{宽度:[输入编号或null]}}}}。hops 为 [{gate,lane,package,pin,input,at}]，at 指向该 lane 的封装内拐点。',
}
const count = (q: unknown) => (Array.isArray(q) ? q.length : dict(q) ? Object.keys(q).length : 0)
function nested(root: unknown, path: string[]) {
  let node = root
  for (const k of path) {
    need(
      (dict(node) || Array.isArray(node)) &&
        Object.hasOwn(node, k) &&
        !['__proto__', 'constructor', 'prototype'].includes(k),
      '无效交互路径 ' + k,
    )
    node = (node as Fields)[k]
  }
  return node
}
export function boardPage(
  data: Fields,
  q: Pick<GeometryInputs['geometry_profile'], 'path' | 'fields' | 'offset' | 'limit'>,
) {
  if (!q.path) {
    const fields = q.fields || Object.keys(data)
    const subset = Object.fromEntries(fields.map((k) => [k, nested(data, [k])]))
    if (JSON.stringify(subset).length <= 59000) return { data: subset }
    return {
      sizes: Object.fromEntries(fields.map((k) => [k, count(data[k])])),
      tip: '内容较多，按 fields 或 path 分页读取。',
    }
  }
  const section = nested(data, q.path)
  const keys = Array.isArray(section) ? null : Object.keys(section || {})
  need(keys === null || dict(section), 'path 应指向数组或字典')
  const total = count(section),
    values: unknown[] = [],
    fields: [string | number, unknown][] = []
  let used = 0,
    next = q.offset
  while (next < total && next < q.offset + q.limit) {
    const k = keys ? keys[next]! : next,
      value = (section as Fields)[k],
      size = JSON.stringify(value).length + String(k).length + 8
    if (used + size > 59000) {
      if (values.length) break
      return {
        path: q.path,
        total,
        subpath: [...q.path, String(k)],
        tip: '此组较大，请继续深入 subpath 读取。',
      }
    }
    values.push(value)
    fields.push([k, value])
    used += size
    next++
  }
  return {
    path: q.path,
    offset: q.offset,
    total,
    next: next < total ? next : null,
    data: keys ? Object.fromEntries(fields) : values,
  }
}
function tracker(draft: Fields, key: string) {
  const data = draft as Partial<RegisteredBoard>
  const hubs = Array.isArray(data.hubs) ? data.hubs : []
  const members = [
    ...hubs.filter((h) => h?.key && h.key !== 'cpu').map((h) => h.key),
    ...Object.keys(data.edges || {}),
  ]
  const wired = members.filter(
    (k) => Array.isArray(data.wires?.[k]) && data.wires[k]!.some((x) => x?.paths?.length),
  ).length
  const channels = Array.isArray(data.memory?.parts) ? data.memory.parts.length : 0
  const stages = [
    hubs.some((h) => h?.key === 'cpu' && h.part && h.part === data.targets?.cpu),
    channels > 0 && channels === data.memory?.slots?.length && data.memory?.channels?.length,
    data.variants?.length && data.variants.every?.((m) => m?.when && m?.allocation),
    data.routes?.cpu?.length && data.routes?.ram?.length && data.targets?.ram,
  ].filter(Boolean).length
  return { key, blob: sha(JSON.stringify(data)), stages, channels, nodes: members.length, wired }
}
export async function profileAction(
  ctx: JobContext,
  q: GeometryInputs['geometry_profile'],
  v: GeometryState,
) {
  const { lib, id } = ctx,
    { doc } = v
  need(v.preview?.full && v.preview.asset === doc.model?.hash && doc.model.geometry, '需先预览并检入完整几何')
  const key = byModel + id,
    binding = hash({ id, basis: v.basis, model: doc.model?.hash, bom: doc.bom })
  const old = lib.cache(key) as { binding: string; data: Fields } | undefined
  const saved =
    old?.binding === binding
      ? old.data
      : doc.profile?.blob && !profileIssue(lib, doc)
        ? lib.data(doc.profile.blob)
        : undefined
  const cursor = hash({ binding, saved })
  let patch: unknown = {}
  if (q.patch)
    try {
      patch = JSON.parse(q.patch)
    } catch {
      need(false, '交互补丁必须是纯 JSON 对象')
    }
  const splice = !!q.path && q.action === 'stage'
  need(!q.path || splice || q.action === 'template', 'path 仅适用于读取和暂存数组')
  const data = boardDraft(doc, q.reset ? {} : saved, splice ? {} : patch)
  if (q.action === 'template') {
    const refs = sources(doc),
      references: {
        id: string
        title: string
        role: string
        owner: string
        pages: number | undefined
        url: string
      }[] = []
    let bytes = 0
    for (const ref of refs) {
      bytes += JSON.stringify(ref).length
      if (bytes > 13000) break
      references.push(ref)
    }
    return {
      stamp: v.stamp,
      cursor,
      fields: Object.keys(data),
      editable: [...allowed],
      ...boardPage(data, q),
      hints,
      required: order,
      rates: Object.keys(palette),
      references,
      totalReferences: refs.length,
    }
  }
  need(cursor === q.cursor, '交互草稿已变化，请重读 template', 409, 'STALE')
  checkStamp(ctx, q.expected)
  if (q.action === 'stage') {
    if (splice && q.path) {
      need(
        allowed.has(q.path[0]!) && Array.isArray(patch) && patch.length <= 1500,
        '需指定可编辑数组和不超过 1500 项的数组补丁',
      )
      known(patch, sources(doc))
      const list = nested(data, q.path)
      need(Array.isArray(list) && q.offset + q.remove <= list.length, '数组编辑范围越界')
      list.splice(q.offset, q.remove, ...patch)
      need(Buffer.byteLength(JSON.stringify(data)) < 9_500_000, '交互定义超过单件容量')
    }
    v.draft.profilePlan = tracker(data, v.key)
    const stamp = lib.tx(() => {
      const token = save(ctx, v.draft, q.expected)
      lib.cache(key, { binding, data })
      return token
    })
    return {
      stamp,
      cursor: hash({ binding, saved: data }),
      changed: splice ? q.path : Object.keys(patch as Fields),
      progress: v.draft.profilePlan,
    }
  }
  const { bytes, summary } = inspectBoard(doc, data)
  if (q.action === 'check') return { stamp: v.stamp, cursor, checked: summary }
  need(q.validated === summary.blob, '请先 check 完整交互，并传入其 checked.blob', 409, 'STALE')
  checkStamp(ctx, q.expected)
  await ctx.change('profile', { rev: v.rev }, bytes)
  need(ctx.read().doc.profile?.blob === summary.blob, '交互定义未持久保存')
  lib.tx(() => {
    lib.cache(key, { binding, data })
    delete v.draft.profilePlan
    save(ctx, v.draft)
  })
  const latest = checkpoint(lib, id)
  return { ...result(latest, 'model'), stamp: latest.stamp, profile: latest.doc.profile }
}
