import type {
  Evaluation,
  BuildConfig,
  SignalPorts,
  SignalHeader,
  AssemblyLayout,
  AssemblyAssets,
  WireEnd,
  MakeWire,
  ModelData,
  Triple,
  ProposedWire,
  LightLead,
  BoardFrame,
  BoardHeader,
  ChassisInfo,
  CoolerInfo,
} from './types.ts'
import { SignalPlug } from './specs-signal.ts'
import { Vector3 } from 'three'
import { leadRoot } from './case-equipment.ts'
import { radiatorFrame, removedLoopFans } from './loop-leads.ts'
import { fanSeat } from './cooling.ts'

// Housing envelopes, not pinouts. Registered typed fixtures override these
// older vertical/right-angle socket drawings. Type-E is distinct from USB19.
// Archived drawing key, label, width, height, projection, cable radius, pin counts
interface SignalLead {
  type?: string
  source?: string
  pins?: number
  volts?: number
  at?: Triple | null
  fixed?: Triple[]
  axis?: Triple | null
  radius?: number
  length?: number
}
const types: Record<string, [string, string, number, number, number, number, number[]]> = {
  [SignalPlug.USB19]: ['usb3', 'USB-A · 19-pin', 23, 9, 17, 2.7, [19, 20]],
  [SignalPlug.TYPE_E]: ['typeE', 'USB-C · Type-E', 14, 7, 14, 2.35, [20]],
  [SignalPlug.PANEL]: ['panel', 'F_PANEL', 12.7, 5.3, 7, 1.43, [9, 10, 20]],
  [SignalPlug.AUDIO]: ['audio', 'HD AUDIO', 13, 5.5, 7, 1.56, [9, 10]],
  [SignalPlug.USB2]: ['usb2', 'USB 2.0', 13, 5.5, 7, 1.75, [9, 10]],
  [SignalPlug.ARGB]: ['argb', 'ARGB · 5 V', 10.5, 3.5, 7, 1.38, [3, 4]],
}
// These revisions changed the cooler mount. The registered housing centres,
// sizes, sides and IDs on both the board and its removable I/O card are identical.
// Keep the front panel and auxiliary USB on the same verified drawing.
const retainedHeaders = new Map([
  ['v-145140d9375980', 'v-21affb6816414d'],
  ['v-54d775f3486b28', 'v-f592a2c4b76b45'],
])
export const panelDrawing = (hash?: string) => retainedHeaders.get(hash ?? '') ?? hash
const archived: Record<string, Record<string, string[]>> = {
  'v-f592a2c4b76b45': {
    typeE: ['JUSBC1'],
    usb3: ['USBC4'],
    panel: ['JFP1'],
    audio: ['JAUD1'],
    argb: ['JARGB_V2_1'],
  },
  'v-6c27fd56a60444': {
    typeE: ['JUSBC1', 'JUSBC2'],
    usb3: ['JUSB2', 'JUSB3'],
    panel: ['JFP1'],
    audio: ['JAUD1'],
    argb: ['JARGB_V2_1'],
  },
  'v-be210c6dcf8943': { typeE: ['FU3C_10G'], usb3: ['FU3A_5G'], panel: ['F_PANEL'], audio: ['F_AUDIO'] },
  'v-21affb6816414d': { typeE: ['FU3C_10G'], usb3: ['FU3A_5G'], panel: ['F_PANEL'], audio: ['F_AUDIO'] },
  'v-62b4d476063349': { typeE: ['U32G2X2_C6'], usb3: ['U32G1_1011'], panel: ['F_PANEL'], audio: ['AAFP'] },
  'v-cae3243b3ecd4b': { panel: ['panel'] },
  'v-40fb58e48fc84c': { typeE: ['usb-c-front'], usb3: ['usb23'], audio: ['audio-fp'] },
}
// The older editable boards have no viewer digest. Only recognize the
// individual keyed housing IDs and dimensions of their internal headers.
const legacy: Record<string, string[]> = {
  typeE: ['JUSBC1', 'FU3C_20G_1', 'FU3C_20G_2', 'F_U32C'],
  usb3: ['F_U32_1', 'JUSB1', 'JUSB2', 'FU3A_5G'],
  audio: ['JAUD1', 'F_AUDIO'],
  panel: ['JFP1', 'F_PANEL'],
  argb: ['JARGB_V2_1', 'JARGB_V2_2', 'ARGB_V2_1', 'ADD_GEN2_3'],
  usb2: ['FUSB', 'USB_2829', 'USB_1617', 'USB_1415', 'JUSB3', 'JUSB4'],
}
const xyz = (p: unknown): p is Triple => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
export type PanelLayout = Pick<AssemblyLayout, 'center' | 'hidden'> & {
  b?: (Pick<BoardFrame, 'valid' | 'q'> & Partial<Pick<BoardFrame, 'point'>>) | null
}
export type PanelHeader = Pick<BoardHeader, 'id' | 'type'>
type FrontLead = NonNullable<ChassisInfo['frontIO']>[number]
export type PanelChassis = Pick<ChassisInfo, 'manual'> & {
  frontIO?: (Omit<FrontLead, 'source'> & { source?: string })[]
}
type SignalContext = {
  v: { chassis?: PanelChassis; cooler?: Pick<CoolerInfo, 'manual'>; board?: { headers?: PanelHeader[] } }
  unplaced?: ReadonlySet<string>
}
function housingTargets(type: string, data: ModelData | undefined, layout: PanelLayout) {
  const { b, hidden, center } = layout
  const result: Omit<SignalHeader, 'pins'>[] = []
  if (!center || !b?.valid || !b.point || !b.q || !Array.isArray(data?.components)) return result
  const bank = archived[panelDrawing(data.hash) ?? ''] || (data.hash?.startsWith('v-') ? {} : legacy)
  for (const id of bank[types[type]![0]] || []) {
    const part = data.components.find((c) => c.id === id)
    if (!xyz(part?.size) || !xyz(part.center) || hidden.has(id)) continue
    const [x, y, z] = part.size
    const side = part.side === 'back' ? -1 : 1
    const right = (id === 'U32G1_1011' && x > 14 && y > 22) || (x > 9 && z < 10 && y >= 10)
    const vertical = z >= 9.5 && z < 18
    if (!right && !vertical) continue
    const width = right ? y : Math.max(x, y)
    const thickness = right ? z : Math.min(x, y)
    const adapter = id === 'USBC4'
    if (type === SignalPlug.USB19 && !adapter && (width < 22 || width > 26)) continue
    if (type === SignalPlug.TYPE_E && (width < 13 || width > 16)) continue
    if (type === SignalPlug.PANEL && (width > 16 || thickness > 7)) continue
    if ((type === SignalPlug.AUDIO || type === SignalPlug.USB2) && (width < 12 || width > 17)) continue
    const axis = (right ? new Vector3(1, 0, 0) : new Vector3(0, 0, side)).applyQuaternion(b.q)
    const up = (
      right ? new Vector3(0, 0, 1) : x > y ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)
    ).applyQuaternion(b.q)
    const at = b
      .point(part.center)
      .add(center)
      .addScaledVector(axis, (right ? x : z) / 2)
    result.push({ id, at, axis, up, adapter })
  }
  return result
}
export function frontLines(
  result: SignalContext,
  layout: PanelLayout,
  assets: AssemblyAssets,
  config: BuildConfig,
  ports: SignalPorts,
  used: Set<string>,
  wire: MakeWire,
) {
  const h = result.v.chassis
  if (!Array.isArray(h?.frontIO) || result.unplaced?.has('chassis')) return []
  return signalLines(result, layout, assets, config, ports, used, wire, 'chassis', h.frontIO)
}

// The tower light has its own 5 V signal lead. Its captive run is
// part of the heatsink; only the free end starts at the exit datum.
export function coolerLightLines(
  result: Evaluation,
  layout: AssemblyLayout,
  assets: AssemblyAssets,
  config: BuildConfig,
  ports: SignalPorts,
  used: Set<string>,
  wire: MakeWire,
) {
  if (result.v.cooler?.loopLeads?.argb?.length && result.fit.case?.loop)
    return loopLightLines(result, layout, config, ports, used)
  const lead = result.v.cooler?.lightLead,
    frame = layout.plan?.cooler?.[0]
  if (!lead || !frame?.center?.isVector3 || !frame?.rot?.isQuaternion || result.unplaced?.has('cooler'))
    return []
  const world = (p: number[]) => new Vector3(...p).applyQuaternion(frame.rot!).add(frame.center!).toArray()
  const valid =
    lead.volts === 5 && lead.pins === 3 && (lead.type == null || SignalPlug.is(lead.type, SignalPlug.ARGB))
  const light = {
    ...lead,
    type: SignalPlug.ARGB,
    at: valid && xyz(lead.origin) ? world(lead.origin) : null,
    axis: xyz(lead.axis) ? new Vector3(...lead.axis).applyQuaternion(frame.rot!).toArray() : null,
    fixed: Array.isArray(lead.fixed) && lead.fixed.every(xyz) ? lead.fixed.map(world) : undefined,
  }
  return signalLines(result, layout, assets, config, ports, used, wire, 'cooler', [light])
}

// Each light has a captive input and a short pass-through. Only the
// supplied adapter occupies a keyed motherboard header. Exclude removed
// fans before deriving the chain, including after a single fan swap.
function loopLightLines(
  result: Evaluation,
  layout: AssemblyLayout,
  config: BuildConfig,
  ports: SignalPorts,
  used: Set<string>,
): ProposedWire[] {
  if (result.unplaced?.has('cooler')) return []
  const cooler = result.v.cooler,
    data = cooler?.loopLeads,
    loop = result.fit.case?.loop
  if (!cooler || !data || !loop) return []
  const adapter = data.argbAdapter,
    head = layout.plan?.cooler?.[0],
    plate = radiatorFrame(loop, true)
  const removed = removedLoopFans(layout)
  const fail = (reason: string) => [
    {
      kind: 'wire',
      family: 'argb',
      owner: 'cooler',
      id: 'ARGB · 5 V',
      unassessed: true,
      unavailable: reason,
    },
  ]
  if (
    !head?.center ||
    !head.rot ||
    !plate ||
    !Array.isArray(data.argb) ||
    !adapter?.connector ||
    adapter.board !== '5v-4-1' ||
    !Number.isFinite(adapter.wireLength) ||
    adapter.wireLength <= 0
  )
    return fail('冷排灯线缺少配套转接线或安装基准')
  const devices = data.argb.filter((lead) => !removed.has(lead?.base))
  if (!devices.length) return []
  if (devices.length > 4) return fail('灯线串接数量待核')
  const header =
    !result.unplaced?.has('board') &&
    ports[SignalPlug.ARGB]?.find(
      (p) =>
        [3, 4].includes(p.pins) &&
        (p.volts == null || p.volts === 5) &&
        !used.has(p.id) &&
        !layout.hidden.has(p.id),
    )
  if (!header) return fail('没有可用且已定位的 5 V 灯效接口')
  const base = {
    kind: 'wire',
    family: 'argb',
    owner: 'cooler',
    usage: 'cpu',
    header: header.id,
    lengthMode: 'maximum',
    maxBendDegPer10: config.wireBend,
    bendGrade: config.wireBend ? 'manual' : 'inferred',
    fromStraight: 4,
    toStraight: 3,
    datumGrade: 'inferred',
    looseTail: true,
  }
  const rows: LightLead[] = []
  for (const lead of devices) {
    const atHead = lead?.base === 'head'
    const fan = /^rad-[1-9]$/.test(lead?.base)
      ? cooler.radiator?.fans?.[Number(lead.base.slice(4)) - 1]
      : undefined
    if (
      !lead?.chain ||
      lead.connector !== adapter.connector ||
      lead.volts !== 5 ||
      lead.pins !== 3 ||
      !xyz(lead.at) ||
      !xyz(lead.axis) ||
      (!atHead && !xyz(fan?.center)) ||
      ![lead.radius, lead.wireLength, lead.outputLength].every((v) => Number.isFinite(v) && v > 0) ||
      lead.outputLength >= lead.wireLength
    )
      return fail('冷头或风扇的灯线长度、端子或出线位置待核')
    const frame = atHead ? head : plate
    const at = new Vector3(...lead.at)
    if (!atHead && fan && cooler.radiator)
      at.add(new Vector3(...fanSeat(cooler.radiator, fan).center!)).sub(new Vector3(...cooler.radiator.at!))
    const length = lead.wireLength - lead.outputLength
    rows.push({
      ...base,
      id: 'ARGB · ' + lead.base,
      slot: 'cooler/' + lead.base,
      radius: lead.radius,
      device: lead.device,
      budget: length,
      length,
      source: lead.source,
      note: lead.note,
      fromStraight: lead.fromStraight || 4,
      from: at.applyQuaternion(frame.rot!).add(frame.center!).toArray(),
      fromAxis: new Vector3(...lead.axis).applyQuaternion(frame.rot!).normalize().toArray(),
      lightChain: { tail: lead.outputLength },
    })
  }
  used.add(header.id)
  const depth = 7
  rows.push({
    ...base,
    id: 'ARGB · 5 V → ' + header.id,
    slot: 'cooler/' + adapter.id,
    radius: 1.24,
    budget: adapter.wireLength,
    length: adapter.wireLength,
    note: adapter.note,
    source: adapter.source,
    from: header.at.clone().addScaledVector(header.axis, depth).toArray(),
    fromAxis: header.axis.toArray(),
    plugs: [
      {
        at: header.at.toArray(),
        up: header.up.toArray(),
        axis: header.axis.toArray(),
        depth,
        size: [10.5, 3.5],
        socketId: header.id,
      },
    ],
    lightChain: {
      adapter: true,
      along: loop.along,
      into: loop.into,
      front: new Vector3(0, 0, 1).applyQuaternion(head.rot).toArray(),
    },
  })
  return rows
}

function signalLines(
  result: SignalContext,
  layout: PanelLayout,
  assets: AssemblyAssets,
  config: BuildConfig,
  ports: SignalPorts,
  used: Set<string>,
  wire: MakeWire,
  owner: 'cooler' | 'chassis',
  leads: SignalLead[],
) {
  const h = result.v[owner]
  const rows: ProposedWire[] = []
  for (const lead of leads.slice(0, 16)) {
    const type = SignalPlug.of(lead?.type)
    if (!type || !Object.hasOwn(types, type)) continue
    const [, label, w, t, depth, defaultRadius, pins] = types[type]!
    const power = type === SignalPlug.PANEL && lead.pins === 2
    const name = power ? 'PWR SW' : label
    const base = {
      owner,
      kind: 'wire',
      family: type,
      id: name,
      ...(owner === 'chassis' ? { usage: 'chassis', chassisCircuit: name } : { usage: 'cpu' }),
      partSource: lead.source || h?.manual,
      datumGrade: 'inferred',
    }
    const fail = (reason: string) => rows.push({ ...base, unassessed: true, unavailable: reason })
    if (!xyz(lead.at) || !xyz(lead.axis) || !new Vector3(...lead.axis).lengthSq()) {
      fail(owner === 'chassis' ? '机箱出线口待核' : '散热器灯线接口待核')
      continue
    }
    const src = { at: new Vector3(...lead.at), axis: new Vector3(...lead.axis).normalize(), depth: 0 }
    const headers = result.v.board?.headers || []
    const known = headers.some((h) => SignalPlug.same(h.type, type))
    const valid = (p: SignalHeader) =>
      pins.includes(p.pins) &&
      (p.type == null || SignalPlug.is(p.type, type)) &&
      (type !== SignalPlug.ARGB || p.volts == null || p.volts === 5)
    const candidates =
      known || ports[type]?.length
        ? (ports[type] || []).filter(valid)
        : housingTargets(type, assets.board?.data, layout).filter((p) => !headers.some((h) => h.id === p.id))
    const target =
      (type !== SignalPlug.ARGB || lead.volts == null || lead.volts === 5) &&
      !result.unplaced?.has('board') &&
      layout.b?.valid &&
      candidates
        .filter((p) => !used.has(p.id) && !layout.hidden.has(p.id))
        .sort((a, b) => a.at.distanceTo(src.at) - b.at.distanceTo(src.at))[0]
    if (!target) {
      fail('没有可用且已定位的同类主板接口')
      continue
    }
    used.add(target.id)
    const dst: WireEnd = { ...target, depth, plug: power ? [5.08, 2.7] : target.adapter ? [10, 5.6] : [w, t] }
    const radius =
      lead.radius != null && Number.isFinite(lead.radius) && lead.radius >= 0.4 && lead.radius < 6
        ? lead.radius
        : defaultRadius
    rows.push({
      ...base,
      ...wire(
        type,
        name + ' → ' + target.id,
        src,
        dst,
        {
          radius,
          length: lead.length,
          source: base.partSource,
          fromStraight: 4,
          toStraight: 5,
          looseTail: true,
        },
        config.wireBend,
      ),
      header: target.id,
      fixed: leadRoot({ ...lead, at: lead.at }),
      note: target.adapter
        ? '需使用主板随附的前置 USB 分线转接线，转接段按外形估算。'
        : type === SignalPlug.PANEL
          ? '按面板线束估算路径，安装前核对开关和指示灯针脚。'
          : '按接口外形估算插头和出线方向。',
    })
  }
  return rows
}
