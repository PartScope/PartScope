import type {
  BoardMemory,
  BoardProfile,
  Triple,
  BoardOptions,
  BoardSession,
  ProfileDrive,
  TracePlan,
  BoardEdge,
  BoardMux,
  ProfilePart,
  BoardPhysical,
  Pair,
  ActiveEdge,
  BoardMode,
  TraceGate,
  TraceLink,
  TraceTag,
} from '@partscope/fit/types'
// PartScope Board UX 1.0. Pure data and pure functions only. Both browser and
// workshop run this file. A profile may contain presets, never executable code.
type BoardCheck = (ok: unknown, code: string, path: string | undefined, reason: string) => void
export const format = 'PartScope/BoardUX/1'
export function channelLabel(memory: BoardMemory) {
  const n = memory.channels?.length || 0
  return (['全部', '单', '双', '三', '四', '五', '六', '七', '八'][n] || n) + '通道'
}
const unit3 = (a: unknown) =>
  Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) && Math.abs(Math.hypot(...a) - 1) < 1e-4

type SataDirections = Pick<BoardProfile, 'sataAxis' | 'sataAxes' | 'sataAcross'>
function sataAxes(def: SataDirections, n: number): Triple {
  return def.sataAxes?.[n] || def.sataAxis || [1, 0, 0]
}

function validAcross(normal: Triple, across: Triple | undefined) {
  return (
    unit3(normal) &&
    across !== undefined &&
    unit3(across) &&
    Math.abs(normal.reduce((d, v, i) => d + v * across[i]!, 0)) < 1e-4
  )
}

export function sataFace(def: SataDirections, n: number) {
  const axis = sataAxes(def, n)
  const [x = 1, y = 0, z = 0] = Array.isArray(axis) ? axis : []
  const across = def.sataAcross?.[n]
  if (across && validAcross(axis, across)) {
    const [a, b, c] = across
    const up = [y * c - z * b, z * a - x * c, x * b - y * a].map((v) => v || 0)
    return { normal: [x, y, z], across, up }
  }
  return { normal: [x, y, z], across: z ? [1, 0, 0] : [y, x, 0], up: z ? [0, 1, 0] : [0, 0, 1] }
}
export function sataLabel(def: BoardProfile) {
  const planes = new Set(def.sataNames.map((_, i) => (sataFace(def, i).normal[2] ? '竖插' : '侧插')))
  return planes.size > 1 ? '侧插与竖插' : planes.has('竖插') ? '竖插' : def.sataParts ? '侧插' : '双层侧插'
}
export const palette: Record<string, string> = {
  DMI: '#ffdc7c',
  PCI: '#c3cbe2',
  TB5: '#ff86ca',
  USB20: '#bd93ff',
  USB10: '#919bff',
  USB5: '#69b2eb',
  USB2: '#93afb9',
  LAN10: '#49d3b5',
  G5: '#57f2e0',
  G4: '#ffb35b',
  G3: '#7cbaff',
  G2: '#c2d9ff',
  G1: '#c5d2a9',
  SATA: '#d199ff',
  A: '#60c5ff',
  B: '#f9a1cf',
  C: '#ffbd61',
  D: '#ef816f',
  E: '#87efba',
  F: '#e9eb67',
  G: '#ccabff',
  H: '#53e4e8',
  USB: '#93abff',
  USB4: '#69d7ff',
  DP: '#e3a4ff',
  display: '#b8c4da',
  idle: '#768397',
  net: '#a7c3dc',
  aux: '#adadff',
  uplink: '#b1d4ee',
}
export const rates: Record<string, string> = {
  DMI: 'DMI 4.0 · 16 GT/s',
  PCI: 'PCIe · 代际未注明',
  TB5: '雷电 5 · 80 Gb/s',
  USB20: 'USB · 20 Gb/s',
  USB10: 'USB · 10 Gb/s',
  USB5: 'USB · 5 Gb/s',
  USB2: 'USB 2.0',
  LAN10: '10 GbE',
  G5: 'Gen5 · 32 GT/s',
  G4: 'Gen4 · 16 GT/s',
  G3: 'Gen3 · 8 GT/s',
  G2: 'Gen2 · 5 GT/s',
  G1: 'Gen1 · 2.5 GT/s',
  SATA: 'SATA · 6 Gb/s',
  A: '通道 A · 2 × 32 bit',
  B: '通道 B · 2 × 32 bit',
  C: '通道 C · DDR5',
  D: '通道 D · DDR5',
  E: '通道 E · DDR5',
  F: '通道 F · DDR5',
  G: '通道 G · DDR5',
  H: '通道 H · DDR5',
  USB: 'USB',
  USB4: 'USB4 · 40 Gb/s',
  DP: 'DP · 视频',
  net: '网络支路',
  aux: '板载设备',
  display: '外设',
  uplink: '芯片组 ×4',
  idle: '空闲',
}
export const labels = {
  cpu: 'CPU 直连',
  pch: '芯片组 I/O',
  peg: '主显卡槽',
  lower: '下方 PCIe',
  ram: 'DDR5 双通道',
  sata: 'SATA 接口',
  m2all: 'M.2 安装区',
  usb4: 'USB4 控制器',
  lan: '有线网卡',
  wifi: 'Wi-Fi 7',
  audio: '板载音频',
  hub: 'USB Hub',
  peg2: '第二条长槽',
  lower2: '第四扩展槽',
  sio: 'Super I/O',
  bt: 'Bluetooth',
  pcie: 'PCIe 扩展槽',
}
export const baseViews: [string, string][] = [
  ['normal', '3D 视图'],
  ['explode', '爆炸视图'],
  ['bare', '裸板'],
  ['back', '背面'],
  ['io', '后置 I/O'],
]
export const requiredViews = [...baseViews.map(([k]) => k), 'front', 'ioBack']
const own = (o: object, k: string) => Object.hasOwn(o || {}, k)
const numeric = (n: number) => Number.isFinite(n) && Math.abs(n) < 1e5
const xyz = (v: number[]) => Array.isArray(v) && v.length === 3 && v.every(numeric)
const token = (s: unknown) =>
  typeof s === 'string' &&
  /^[a-zA-Z0-9_#.+-]{1,76}$/.test(s) &&
  !['__proto__', 'constructor', 'prototype'].includes(s)
export const order = ['cpu', 'pch', 'ram', 'peg', 'm2all', 'sata', 'usb4', 'lan', 'wifi']
export function stateFor(def: BoardProfile, request: Record<string, string> = {}, changed = '') {
  const values = { ...def.defaults, ...request }
  // A disabled option can force a second selection (e.g. APU without M2_2).
  // Keep as many choices as possible, preferring the last explicit control.
  let best: BoardMode | null = null,
    score = -1
  for (const mode of def.variants) {
    let weight = 0
    for (const name of Object.keys(def.defaults)) {
      if (mode.when[name] === values[name])
        weight += name === changed ? 10000 : name === 'platform' ? 1000 : 10
      else if (mode.when[name] === def.defaults[name]) weight += 0.1
    }
    if (weight > score) {
      best = mode
      score = weight
    }
  }
  if (!best) throw Error('No board variants')
  return best
}
export function reachable(def: BoardProfile, when: Record<string, string>, key: string, value: string) {
  return def.variants.some(
    (v) => v.when[key] === value && (key === 'platform' || when.platform === v.when.platform),
  )
}
export function routeChain(def: BoardProfile, key: string) {
  const elements = { ...def.edges, ...Object.fromEntries(def.hubs.map((h) => [h.key, h])) }
  const chain: string[] = []
  for (let k = key; k && own(elements, k) && !chain.includes(k); k = elements[k]!.parent) chain.unshift(k)
  return chain
}
export function sessionFor(def: BoardProfile, options: BoardOptions = {}): BoardSession {
  const {
    values,
    channel = '',
    memoryMode = 'chain',
    disabled = {},
    usb: requested = def.usb?.map(() => 'data') || [],
    loads = 0,
  } = options
  const mode = stateFor(def, values)
  const video = mode.video !== false
  const usb = requested.map((v) => (v === 'display' && !video ? 'off' : v))
  const edges: Record<string, ActiveEdge> = {}
  for (const [key, edge] of Object.entries(def.edges)) {
    const item = { ...edge, ...mode.allocation[key], key }
    const chain = routeChain(def, key)
    const inherited = chain.concat(edge.dependsOn || []).find((k) => disabled[k] || mode.allocation[k]?.off)
    if (item.port != null && usb[item.port] === 'off') {
      item.off = true
      item.sub = '端口关闭'
    }
    if (item.port != null && usb[item.port] === 'display' && !inherited) {
      item.speed = 'DP'
      item.sub = 'DP 显示'
    }
    if (inherited) {
      item.off = true
      item.lanes = item.lanes == null ? null : 0
      if (disabled[inherited] || inherited !== key) item.sub = '已禁用'
    }
    const speed = item.speed ?? ''
    edges[key] = {
      ...item,
      speed,
      chain,
      mux: gateFor(def, item),
      color: item.off ? palette.idle! : (palette[speed] ?? palette.idle!),
    }
  }
  return { def, mode, edges, values: mode.when, disabled, usb, video, loads, channel, memoryMode }
}
export const sizesOf = (def: BoardProfile) =>
  [...new Set(def.drives.flatMap((q) => q.lengths))].sort((a, b) => a - b)
// A choice of 80 retains the original 2280 value used in saved views.
// Non-default widths are encoded separately so 2580 does not match 2280.
export const widthOf = (size: number) => (size >= 1000 ? Math.floor(size / 1000) : 22)
export const lengthOf = (size: number) => size % 1000

// Drive-local length, width and component-side height in millimetres.
// A riser can turn the 22 mm edge vertically without changing its 80 mm axis.
export function drivePoint(d: ProfileDrive, u: number, v = 0, up = 0): Triple {
  const [a, b] = d.axis,
    across = d.across || [-b, a, 0],
    normal = d.normal || [0, 0, 1]
  const coord = (i: 0 | 1 | 2) => d.origin[i] + (d.axis[i] || 0) * u + across[i]! * v + normal[i]! * up
  return [coord(0), coord(1), coord(2)]
}
export const sizeText = (size: number) => (size ? String(widthOf(size)) + lengthOf(size) : '全部')
export const accepts = (q: ProfileDrive, size: number) =>
  !size || (q.lengths.includes(lengthOf(size)) && (q.widths || [22]).includes(widthOf(size)))
export const driveOptions = (def: BoardProfile, slot: ProfileDrive | null = null) => {
  const values = new Set<number>()
  for (const q of slot ? [slot] : def.drives)
    for (const w of q.widths || [22]) for (const l of q.lengths) values.add(w === 22 ? l : w * 1000 + l)
  return [...values].sort((a, b) => a - b)
}
export function routePlan(session: BoardSession, kind: string, length = 0): TracePlan {
  const { def, edges, channel, memoryMode, loads, usb } = session
  const links: TraceLink[] = [],
    tags: TraceTag[] = [],
    gates: Record<string, TraceGate> = {}
  const seen = new Set<string>()
  const match = new Set(def.drives.filter((r) => accepts(r, length)).map((r) => r.key))
  const plan = def.routes[kind] || []
  const frontOnly =
    kind === 'usb4' &&
    def.usbLabels &&
    (edges.usb4?.off ||
      (def.usbLabels.some((s, i) => s.independent && usb[i] !== 'off') &&
        !def.usbLabels.some((s, i) => !s.independent && usb[i] !== 'off')))
  const use = (key: string) => {
    if (frontOnly && !def.usbLabels?.[edges[key]?.port ?? -1]?.independent) return
    if (
      kind === 'm2all' &&
      def.hubs.some((h) => h.key === key) &&
      !def.drives.some((d) => match.has(d.key) && edges[d.key]?.chain.includes(key) && !edges[d.key]?.off)
    )
      return
    if (seen.has(key)) return
    seen.add(key)
    const edge = edges[key] || def.hubs.find((h) => h.key === key)
    if (!edge || edge.off || key === 'cpu') return
    if (!match.has(key) && def.drives.some((r) => r.key === key)) return
    const specs = def.wires[key] || []
    for (const x of specs) {
      if (x.for && !x.for.includes(kind)) continue
      if (
        x.via &&
        !x.via.some(
          (k) => edges[k] && !edges[k].off && (!x.whenSignal || usb[edges[k].port ?? -1] === x.whenSignal),
        )
      )
        continue
      if (x.width !== undefined && x.width !== edge.lanes) continue
      if ((x.topology && x.topology !== memoryMode) || (x.port != null && usb[x.port] !== x.signal)) continue
      const speed = x.speed || edge.speed || ''
      const reading = def.loads.indexOf(key)
      const muted = !!(
        (x.channel && channel && x.channel !== channel) ||
        (loads &&
          kind === 'pch' &&
          (reading >= 0
            ? !(loads & (1 << reading))
            : key === 'down'
              ? !def.loads.some((k, i) => loads & (1 << i) && edges[k]?.chain.includes('down'))
              : key !== 'up'))
      )
      const link = {
        id: x.id || key,
        paths: x.paths,
        speed,
        muted,
        junction: x.junction,
        bus: x.bus,
        key,
        pcie: !!x.pcie,
        inferred: edge.inferred,
        hops: x.hops,
      }
      for (const hop of x.hops || []) {
        const gate = def.muxes[hop.gate]
        if (!gate) throw Error('Unknown switch ' + hop.gate)
        const m = (gates[hop.gate] ??= {
          ...gate,
          id: hop.gate,
          slots: [],
          lanes: 0,
          outputs: {},
          speed,
          muted: true,
        })
        if (!muted) m.muted = false
        if (hop.package != null && Number.isInteger(hop.package) && !m.slots.includes(hop.package))
          m.slots.push(hop.package)
        m.lanes++
        m.outputs[key] = (m.outputs[key] || 0) + 1
      }
      if (x.pcie && edge.lanes !== x.paths.length) throw Error(key + ' 通道数与走线不一致')
      links.push(link)
      if (x.tag && (!x.tagFor || x.tagFor.includes(kind))) {
        const [a, b, c, t] = x.tag
        tags.push({ label: t.replace('{n}', String(edge.lanes || '')), x: a, y: b, z: c, speed })
      }
    }
  }
  for (const k of plan) use(k)
  return { links, tags, gates: Object.values(gates) }
}
// The mux is part of the electrical path, not a source of extra PCIe lanes.
// Only append it to the switched fraction of an active link.
export function gateFor(def: BoardProfile, edge: BoardEdge & { key: string }) {
  if (!edge.gate) return null
  const mux = def.muxes?.[edge.gate]
  const sw = mux?.branches[edge.key]?.[edge.lanes || 1]?.filter(Number.isInteger).length || 0
  if (!mux || !sw || edge.off) return null
  return { ...mux, id: edge.gate, sw, direct: (edge.lanes || 1) - sw }
}
// Resource sharing diagrams can prove a lane budget without identifying the
// switch, its pins or even the count of physical packages. Never ship a
// fabricated waypoint in a trial or catalogue. Preserve the electrical map.
export function hasPhysicalGate(g: BoardMux | null | undefined) {
  return !!g?.part && ['front', 'back'].includes(g.side) && (!g.inferred || g.verifiedBank === true)
}
export function publicRoutes(d: BoardProfile) {
  const logical = new Set<string>()
  for (const [k, g] of Object.entries(d.muxes || {})) {
    if (hasPhysicalGate(g)) continue
    logical.add(k)
    Object.assign(g, { side: 'logic', part: null, inferred: true, allocationOnly: true, packages: [] })
    delete g.labelAt
    delete g.proof
  }
  for (const [key, groups] of Object.entries(d.wires || {})) {
    if (!logical.has(d.edges?.[key]?.gate ?? '')) continue
    for (const g of groups) {
      if (!g.hops?.some((h) => logical.has(h.gate))) continue
      g.hops = g.hops.map(({ gate, lane, input }) => ({ gate, lane, input }))
      g.paths = g.paths.map((p) => [p[0]!, p.at(-1)!])
      if (/MUX|Q-SW/i.test(g.tag?.[3] || '')) delete g.tag
    }
  }
  return d
}
function validateSwitches(
  d: BoardProfile,
  parts: Map<string, ProfilePart>,
  product: BoardPhysical | undefined,
  check: BoardCheck,
) {
  const inputs = new Map<string, string>()
  for (const [id, g] of Object.entries(d.muxes || {})) {
    check(
      token(id) &&
        !!g.title &&
        g.source?.startsWith('https://') &&
        ['front', 'back', 'logic'].includes(g.side),
      'mux',
      id,
      '缺少切换器依据或安装侧',
    )
    const group = g.part ? parts.get(g.part) : undefined
    const bodies = group?.members || [g.part]
    check(
      g.side === 'logic' ? !g.part && g.inferred : !!g.part && parts.has(g.part),
      'muxPart',
      id,
      '没有切换芯片或逻辑位置说明',
    )
    const logical = g.side === 'logic' && g.allocationOnly === true
    if (logical)
      check(
        Number.isInteger(g.width) && g.width > 0 && !g.packages.length,
        'muxWidth',
        id,
        '逻辑分配只登记通道预算',
      )
    else
      check(
        g.width === g.packages.reduce((a, p) => a + p.lanes, 0) && g.width > 0,
        'muxWidth',
        id,
        '切换器位数与封装不匹配',
      )
    for (const p of g.packages) {
      check(
        xyz(p.center) &&
          p.size.length === 2 &&
          p.size.every((n) => numeric(n) && n > 0) &&
          Number.isInteger(p.lanes) &&
          p.lanes > 0,
        'muxPin',
        id,
        '缺少切换器位置',
      )
      if (g.side !== 'logic' && product) {
        const body = product.components.find((v) => v.id === (p.part || g.part))
        check(body && bodies.includes(body.id), 'muxShape', id, '未登记切换器实体')
        if (body)
          check(
            p.center.every((v, i) => Math.abs(v - body.center[i]!) <= body.size[i]! / 2 + 0.21) &&
              body.side === g.side,
            'muxBody',
            id,
            '走线与实际切换芯片不相交',
          )
      }
    }
    for (const [k, widths] of Object.entries(g.branches)) {
      check(
        d.edges[k]?.gate === id && d.edges[k].parent === g.root,
        'muxRoot',
        id + '/' + k,
        '上游或分支定义错误',
      )
      for (const [width, map] of Object.entries(widths)) {
        const group = d.wires[k]?.find((x) => (x.width || 1) === Number(width) && !x.signal)
        const switchCount = map.filter(Number.isInteger).length
        check(
          +width === map.length && switchCount > 0 && group?.hops?.length === switchCount,
          'muxLink',
          k,
          '未经过预期数量的切换器通道',
        )
        for (const [i, input] of map.entries()) {
          const hop = group?.hops?.find((h) => h.lane === i)
          if (input === null) {
            check(!hop, 'bypass', k, '固定直连通道不应通过切换器')
            continue
          }
          if (logical) {
            check(
              hop?.gate === id &&
                hop?.input === input &&
                Number.isInteger(input) &&
                input >= 0 &&
                input < g.width,
              'muxPort',
              k,
              '逻辑通道分配越界或不符',
            )
            check(
              hop?.at === undefined &&
                hop?.package === undefined &&
                hop?.pin === undefined &&
                group?.paths[i]?.length === 2,
              'muxPosition',
              k,
              '无封装定位依据的分配不得带实体坐标',
            )
            continue
          }
          const path = group?.paths[i]
          if (!hop || hop.package == null || hop.pin == null || hop.at == null || !path) {
            check(false, 'muxPort', k, 'Missing physical switch connection')
            continue
          }
          const p = g.packages[hop.package],
            at = hop.at
          const port = p && g.packages.slice(0, hop.package).reduce((a, p) => a + p.lanes, 0) + hop.pin
          check(
            hop?.gate === id &&
              hop?.input === input &&
              input === port &&
              hop.pin >= 0 &&
              p &&
              hop.pin < p.lanes &&
              at > 0 &&
              at < path.length - 1,
            'muxPort',
            k,
            '切换器输入与通道不符',
          )
          const q = path[at]
          check(
            q && p && q.every((v, t) => Math.abs(v - p.center[t]!) <= (t === 2 ? 0.24 : p.size[t]! * 0.5)),
            'muxPosition',
            k,
            '路径未穿过目标芯片',
          )
          const token = id + '/' + input,
            stem = JSON.stringify(path.slice(0, at + 1))
          check(
            !inputs.has(token) || inputs.get(token) === stem,
            'muxContinuity',
            token,
            '切换目的地时上游路径变化',
          )
          inputs.set(token, stem)
        }
      }
    }
  }
  for (const [k, e] of Object.entries(d.edges))
    if (e.gate) check(!!d.muxes?.[e.gate]?.branches[k], 'mux', k, '切换器绑定缺失')
  for (const mode of d.variants) {
    const used = new Set<string>()
    for (const [k, e] of Object.entries(d.edges)) {
      const a = { ...e, ...mode.allocation[k] }
      if (!a.gate || a.off) continue
      for (const input of d.muxes[a.gate]?.branches[k]?.[a.lanes || 1] || []) {
        if (input === null) continue
        const token = a.gate + '/' + input
        check(!used.has(token), 'muxConflict', k, '同时占用同一个切换器输入')
        used.add(token)
      }
    }
  }
}
export function validateProfile(def: BoardProfile, product?: BoardPhysical) {
  const issues: { code: string; path: string | undefined; message: string }[] = []
  const check = (ok: unknown, code: string, path: string | undefined, reason: string) => {
    if (!ok && issues.length < 80) issues.push({ code, path, message: path + ' · ' + reason })
  }
  try {
    check(def.format === format, 'format', 'format', '板型交互协议版本不匹配')
    check(token(def.id) && (!product || product.id === def.id), 'identity', 'id', '板型与产品不一致')
    const physical = new Set(product?.components.map((v) => v.id) || [])
    const parts = new Map(def.parts.map((p) => [p.id, p]))
    check(parts.size === def.parts.length, 'duplicate', 'parts', '部件编号重复')
    const hubs = new Set(def.hubs.map((h) => h.key)),
      nodes = new Set([...hubs, ...Object.keys(def.edges)])
    check(
      hubs.has('cpu') &&
        hubs.size === def.hubs.length &&
        nodes.size === hubs.size + Object.keys(def.edges).length,
      'hubs',
      'hubs',
      '处理器根节点缺失或编号冲突',
    )
    for (const key of order)
      check(
        parts.has(def.targets[key] ?? '') || (def.absent?.[key]?.length ?? 0) > 2,
        'role',
        key,
        '缺少业务入口或明确的缺省原因',
      )
    check(def.engine === 'glb' || def.engine === 'procedural', 'engine', 'engine', '未知的渲染适配器')
    check(
      Array.isArray(def.memory.slots) && def.memory.slots.length > 0 && def.memory.topologies?.length,
      'memory',
      'memory',
      '缺少内存通道拓扑',
    )
    if (def.memory.slots?.length === 2 && def.memory.channels?.length === 2)
      check(
        def.memory.topologies.every((a) => a === 'single'),
        '1dpc',
        'memory',
        '1DPC 不可展示双槽分叉',
      )
    if (def.platform === 'X870E')
      check(
        def.hubs.length === 3 && def.hubs[1]!.parent === 'cpu' && def.hubs[2]!.parent === def.hubs[1]!.key,
        'chipset',
        'hubs',
        '应分别定义两颗级联芯片',
      )
    if (def.platform === 'Z890')
      check(
        def.hubs.length === 2 &&
          def.hubs[1]!.parent === 'cpu' &&
          def.hubs[1]!.speed === 'DMI' &&
          def.hubs[1]!.lanes === 8,
        'chipset',
        'hubs',
        'Z890 通过 DMI 4.0 ×8 连接处理器',
      )
    const controls = new Set(def.controls.map((c) => c.key))
    check(
      controls.size === def.controls.length && Object.keys(def.defaults).length === controls.size,
      'control',
      'controls',
      '配置字段重复或缺少默认值',
    )
    for (const c of def.controls)
      check(
        token(c.key) && c.options.length && c.options.some(([v]) => v === def.defaults[c.key]),
        'value',
        c.key,
        '没有可用的初始选项',
      )
    for (const view of requiredViews) check(!!def.views[view], 'view', view, '缺少标准视角')
    for (const [role, id] of Object.entries(def.targets)) check(parts.has(id), 'target', role, '找不到 ' + id)
    for (const p of def.parts) {
      check(token(p.id) && p.label, 'part', p.id, '需要稳定编号和名称')
      if (p.trace)
        check(own(def.routes, p.trace) && def.routes[p.trace]?.length, 'trace', p.id, '找不到走线追踪方案')
      if (p.anchor) check(xyz(p.anchor), 'anchor', p.id, '定位点无效')
      if (def.engine === 'glb') {
        const shapes = p.members || [p.id]
        check(shapes.length && shapes.every((v) => !product || physical.has(v)), 'mesh', p.id, '缺少对应实体')
        check(!!def.shots[p.id]?.main, 'focus', p.id, '缺少取景参数')
      }
    }
    if (def.engine === 'glb' && product) {
      for (const [id, k] of Object.entries(def.pick))
        check(physical.has(id) && parts.has(k), 'hit', id, '点击目标无实体')
      for (const q of product.components.filter((c) => c.hotspot))
        check(parts.has(q.id) || own(def.pick, q.id), 'unmapped', q.id, '未映射可交互实体')
      const poses = [
        ...Object.values(def.shots).flatMap((s) => Object.values(s)),
        ...Object.values(def.views),
      ]
      for (const s of poses) {
        if (!s || typeof s !== 'object') continue
        const ids = [
          s.target,
          ...[s.frame].flat(),
          ...(s.lit || []),
          ...(s.hidden || []),
          ...Object.keys(s.offset || {}),
        ].filter((k): k is string => !!k && !k.startsWith('@'))
        check(
          ids.every((k) => physical.has(k)),
          'shot',
          s.target || s.view,
          '视角中存在无效节点 ' + ids.filter((k) => !physical.has(k)).join(' / '),
        )
        if (s.rotors)
          check(
            Array.isArray(s.rotors) &&
              s.rotors.length > 0 &&
              s.rotors.length <= 12 &&
              new Set(s.rotors).size === s.rotors.length &&
              s.rotors.every((k) => product.components.some((c) => c.id === k && c.kind === 'rotor')),
            'rotor',
            s.target,
            '旋转节点须对应独立叶轮',
          )
        if (s.linkage) {
          const { title, states, tracks } = s.linkage
          check(
            typeof title === 'string' &&
              !!title &&
              Array.isArray(states) &&
              states.length >= 2 &&
              states.length <= 8 &&
              states.every(
                ([name, t], i) =>
                  typeof name === 'string' &&
                  Number.isFinite(t) &&
                  t >= 0 &&
                  t <= 1 &&
                  (!i || t > states[i - 1]![1]),
              ) &&
              states[0]![1] === 0 &&
              states.at(-1)![1] === 1,
            'joint',
            s.target,
            '活动组件需要自闭合到完全展开的步骤',
          )
          check(
            tracks && Object.keys(tracks).length > 0 && Object.keys(tracks).length <= 12,
            'joint',
            s.target,
            '缺少机构运动数据',
          )
          for (const [id, tr] of Object.entries(tracks || {})) {
            if (tr.yaw != null)
              check(
                Number.isFinite(tr.yaw) && Math.abs(tr.yaw) <= 2 * Math.PI + 1e-5,
                'joint',
                id,
                '转轴方位角越界',
              )
            const keys = tr.keys
            check(
              physical.has(id) &&
                xyz(tr.pin) &&
                Array.isArray(keys) &&
                keys.length >= 2 &&
                keys.length <= 32 &&
                keys.every(
                  (v, i) =>
                    xyz(v) &&
                    v[0] >= 0 &&
                    v[0] <= 1 &&
                    (!i || v[0] > keys[i - 1]![0]) &&
                    Math.abs(v[1]) <= 360 &&
                    Math.abs(v[2]) <= 100,
                ) &&
                keys[0]!.every((x) => x === 0) &&
                keys.at(-1)![0] === 1,
              'joint',
              id,
              '实体、转轴位置或关键帧有误',
            )
          }
        }
        if (s.center) check(xyz(s.center), 'pose', s.view, '视角中心无效')
        if (s.direction)
          check(xyz(s.direction) && Math.hypot(...s.direction) > 0.001, 'pose', s.view, '相机方向无效')
      }
    }
    if (def.memory.axis)
      check(
        def.memory.axis.length === 2 &&
          def.memory.axis.every(numeric) &&
          Math.abs(Math.hypot(...def.memory.axis) - 1) < 1e-4,
        'axis',
        'memory',
        '需要内存插槽单位方向',
      )
    if (def.sataOrigins)
      check(
        def.sataOrigins.length === def.sataNames.length && def.sataOrigins.every(xyz),
        'axis',
        'sata',
        'SATA 端口坐标缺失',
      )
    if (def.sataAcross !== undefined)
      check(
        Array.isArray(def.sataAcross) &&
          def.sataAcross.length === def.sataNames.length &&
          def.sataAcross.every((axis, n) => validAcross(sataAxes(def, n), axis)),
        'axis',
        'sata',
        '各 SATA 接口需要与插入轴垂直的长边单位向量',
      )
    for (const q of def.drives) {
      check(
        parts.has(q.part) &&
          def.edges[q.key] &&
          q.lengths.length &&
          q.lengths.every((s) => Number.isInteger(s) && s > 0 && s <= 200),
        'drive',
        q.key,
        '盘体长度或落点无效',
      )
      if (q.widths)
        check(
          q.widths.includes(22) && q.widths.every((w) => [22, 25].includes(w)),
          'size',
          q.key,
          '缺少插座宽度',
        )
      if (def.engine === 'glb')
        check(
          xyz(q.origin) &&
            Array.isArray(q.axis) &&
            [2, 3].includes(q.axis.length) &&
            q.axis.every(numeric) &&
            (!q.axis[2] || (q.across && q.normal)) &&
            Math.abs(Math.hypot(...q.axis) - 1) < 1e-4,
          'axis',
          q.key,
          '缺少毫米原点与单位方向',
        )
      if (q.across || q.normal) {
        const unit = (v: number[]) => xyz(v) && Math.abs(Math.hypot(...v) - 1) < 1e-4
        const perp = (u: Pair | Triple, v: Triple) => Math.abs(u.reduce((s, n, i) => s + n * v[i]!, 0)) < 1e-4
        check(
          q.across &&
            q.normal &&
            unit(q.across) &&
            unit(q.normal) &&
            Array.isArray(q.axis) &&
            perp(q.axis, q.across) &&
            perp(q.axis, q.normal) &&
            perp(q.across, q.normal),
          'axis',
          q.key,
          '转接板的盘宽、盘长与器件面须互相垂直',
        )
      }
    }
    for (const [scope, keys] of Object.entries(def.routes)) {
      check(
        keys.every((k) => nodes.has(k)),
        'route',
        scope,
        '走线有未声明分支',
      )
    }
    const combined = [...def.hubs, ...Object.entries(def.edges).map(([key, q]) => ({ ...q, key }))]
    for (const q of combined) {
      const seq = routeChain(def, q.key)
      check(token(q.key) && parts.has(q.part), 'endpoint', q.key, '找不到实体映射 ' + q.part)
      check(
        seq[0] === 'cpu' && (q.key === 'cpu' ? !q.parent : nodes.has(q.parent)),
        'topology',
        q.key,
        '链路循环或未连接到 CPU',
      )
      if (q.key !== 'cpu' && hubs.has(q.key)) {
        check(hubs.has(q.parent), 'cascade', q.key, '缺少上一级节点')
        if (def.platform === 'X870E') check(q.lanes === 4, 'cascade', q.key, '核对 X870E 上行和级联宽度')
      }
    }
    validateSwitches(def, parts, product, check)
    const config = new Set<string>(),
      modeKey = (mode: Record<string, string>) =>
        Object.keys(def.defaults)
          .map((k) => mode[k])
          .join('/')
    for (const preset of def.variants) {
      const id = modeKey(preset.when)
      check(!config.has(id), 'duplicateMode', id, '配置重复')
      config.add(id)
      for (const k of Object.keys(def.defaults))
        check(
          def.controls.some((c) => c.key === k && c.options.some(([a]) => a === preset.when[k])),
          'control',
          id,
          '切换条件不完整 ' + k,
        )
      for (const q of combined) {
        if (q.key === 'cpu') continue
        const a = { ...q, ...preset.allocation[q.key] }
        check(
          a.speed && !!palette[a.speed] && (!a.off || !a.lanes),
          'speed',
          id + '/' + q.key,
          '缺少速率或停用后仍占用通道',
        )
        if (a.lanes != null)
          check([0, 1, 2, 4, 8, 16].includes(a.lanes), 'count', id + '/' + q.key, '通道宽度无效')
        if (a.lanes && !a.off) {
          const b = (def.wires[q.key] || []).filter((x) => x.pcie && (x.width == null || x.width === a.lanes))
          check(
            b.length === 1 && b[0]!.paths.length === a.lanes,
            'lanes',
            id + '/' + q.key,
            '通道数与投影走线数不一致',
          )
        }
      }
      for (const budget of def.budgets || []) {
        const active = budget.keys.map((k) => preset.allocation[k]?.lanes ?? def.edges[k]?.lanes ?? 0)
        const activeOutputs = budget.keys.filter((k) => !{ ...def.edges[k], ...preset.allocation[k] }.off)
        check(
          active.reduce((a, b) => a + b, 0) <= budget.width &&
            (!budget.exclusive || activeOutputs.length <= 1),
          'sharing',
          id + '/' + budget.keys.join('+'),
          '共享资源分配冲突',
        )
      }
    }
    check(config.has(modeKey(def.defaults)), 'initial', 'defaults', '默认模式不可达')
    for (const [key, groups] of Object.entries(def.wires)) {
      check(nodes.has(key), 'wire', key, '走线没有来源')
      for (const b of groups)
        check(
          b.paths.length && b.paths.every((a) => a.length > 1 && a.every(xyz)),
          'path',
          key,
          '走线坐标不完整',
        )
    }
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

    check(false, 'schema', 'profile', '结构不完整。' + e.message)
  }
  return issues
}
