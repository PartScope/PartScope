import type {
  BuildConfig,
  ModelData,
  AssemblyAssets,
  Wire,
  SocketTools,
  ProposedWire,
  MakeWire,
  WireEnd,
  Pair,
  Triple,
  ChassisInfo,
  SupplyLead,
  CableRequest,
  PendingWire,
  PsuInfo,
} from './types.ts'
import { PowerPlug } from './specs-power.ts'
import { SignalPlug } from './specs-signal.ts'
import {
  frontLines,
  panelDrawing,
  type PanelHeader,
  type PanelLayout,
  type PanelChassis,
} from './front-io.ts'
import { Vector3 as V } from 'three'

// Some v1 products predate the explicit usb2 and sataLead interfaces.
// Bind only to those exact archived drawings. No card/case pair, waypoint,
// or modular pinout is inferred from a marketing name or connector colour.
type PanelDisplay = Pick<NonNullable<ChassisInfo['pixelDisplay']>, 'data' | 'power' | 'leads'> & {
  source?: string
}
type CircuitContext = {
  v: {
    chassis?: PanelChassis & Pick<ChassisInfo, 'fanHub'> & { pixelDisplay?: PanelDisplay }
    board?: { headers?: PanelHeader[] }
    psu?: PsuInfo
  }
  unplaced?: ReadonlySet<string>
}
type DisplayOnly = CircuitContext & {
  v: { chassis: { pixelDisplay: PanelDisplay; frontIO?: never; fanHub?: never } }
}
type UsbHeaders = ReturnType<typeof import('./routing.ts').boardHeaders>
type CircuitInputs = [
  layout: PanelLayout,
  assets: AssemblyAssets,
  config: BuildConfig,
  fans: Pick<Wire, 'hub' | 'control'>[],
  usb: UsbHeaders,
]
type PanelEnd = { at: Triple; axis: Triple; up?: Triple; length?: number }
type SataLoad = { name: string; hub?: boolean; source?: string; end?: PanelEnd; tether?: boolean }
const oldUSB = new Map<string, [string, Triple][]>([
  ['v-40fb58e48fc84c', [['usb-0-1', [-1, 0, 0]]]],
  ['v-cae3243b3ecd4b', [['usb2', [0, 0, 1]]]],
  ['v-6c27fd56a60444', [['JUSB1', [1, 0, 0]]]],
  ['v-f592a2c4b76b45', [['JUSB1', [0, 0, 1]]]],
  [
    'v-be210c6dcf8943',
    [
      ['FUSB_1', [0, 0, -1]],
      ['FUSB_2', [0, 0, -1]],
    ],
  ],
  [
    'v-62b4d476063349',
    [
      ['USB_P8_9', [0, 0, 1]],
      ['USB_1617', [1, 0, 0]],
    ],
  ],
  [
    'v-21affb6816414d',
    [
      ['FUSB_2', [0, 0, 1]],
      ['FUSB_1', [0, 0, 1]],
    ],
  ],
])
const oldSATA = new Map<string, Partial<SupplyLead>>([
  [
    'v-95255591457c4f',
    {
      parts: ['per-1', 'per-2', 'per-3', 'per-4'],
      pins: 5,
      overallLength: 950,
      source: 'https://hwbusters.com/psus/fsp-hydro-ti-pro-1000w-psu-review/2/',
    },
  ],
  [
    'v-3a90238a668346',
    {
      parts: ['peripheral-1', 'peripheral-2', 'peripheral-3'],
      pins: 6,
      pitch: 3,
      overallLength: 445,
      source: 'https://hwbusters.com/psus/corsair-sf1000-atx-v3-1-psu-review/2/',
    },
  ],
  [
    'v-3e1b062e22b94b',
    {
      parts: Array.from({ length: 6 }, (_, i) => 'peripheral-' + (i + 1)),
      pins: 6,
      overallLength: 950,
      source: 'https://seasonic.com/product/prime-tx-1600-noctua-edition/',
    },
  ],
  ['v-63faff87232449', { parts: ['drive-1', 'drive-2', 'drive-3'], pins: 6 }],
])
const positive = (x?: number): x is number => x != null && Number.isFinite(x) && x > 0
const xyz = (p: unknown): p is Triple => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
const vec = (p: number[]) => new V(...p)
function local(end?: PanelEnd) {
  if (!xyz(end?.at) || !xyz(end.axis)) return
  const axis = vec(end.axis).normalize()
  if (!axis.lengthSq()) return
  const up = xyz(end.up) ? vec(end.up) : Math.abs(axis.y) < 0.9 ? new V(0, 1, 0) : new V(0, 0, 1)
  up.addScaledVector(axis, -up.dot(axis)).normalize()
  if (!up.lengthSq()) return
  return { at: vec(end.at), axis, up, depth: 0 }
}
function archivedUSB(data: ModelData | undefined, layout: PanelLayout, headers: PanelHeader[]) {
  // A hidden or rejected declared socket cannot fall back to an older drawing.
  if (headers.some((p) => SignalPlug.is(p.type, SignalPlug.USB2))) return []
  const { b, hidden, center } = layout
  if (!center || !data || !b?.valid || !b.point || !b.q) return []
  const targets: { id: string; at: V; axis: V; up: V; depth: number; plug: Pair }[] = []
  for (const [id, out] of oldUSB.get(panelDrawing(data?.hash) ?? '') || []) {
    if (headers.some((p) => p.id === id)) continue
    const part = data.components?.find((p) => p.id === id)
    if (!xyz(part?.size) || !xyz(part.center) || hidden?.has(id)) continue
    const dir = vec(out)
    const length = part.size[out.findIndex(Boolean)]!
    const at = b.point(part.center).add(center)
    // Matrix and device IDs only select a measured fixture. Model X,Y,Z
    // directions below are right-handed local 3D, not PCB image pixels.
    const axis = dir.applyQuaternion(b.q)
    const up = vec(out[0] ? [0, 0, 1] : [0, 1, 0]).applyQuaternion(b.q)
    // Reserve the female housing outside the exposed pin field. The
    // 6.1 mm insertion is an estimate; keep that grade in the ledger.
    at.addScaledVector(axis, length / 2 - 6.1)
    targets.push({ id, at, axis, up, depth: 13, plug: [13.1, 5.8] as Pair })
  }
  return targets
}
function unknown(item: CableRequest, reason: string): PendingWire {
  return { ...item, unassessed: true, unavailable: reason }
}
function byReach(source: WireEnd) {
  const distance = (p: WireEnd) =>
    p.at.distanceTo(source.at) + Math.max(0, -p.axis.dot(source.at.clone().sub(p.at)))
  return (a: WireEnd, b: WireEnd) => distance(a) - distance(b)
}
function matrixUSB(
  display: PanelDisplay,
  data: ModelData | undefined,
  layout: PanelLayout,
  config: BuildConfig,
  usb: UsbHeaders,
  wire: MakeWire | undefined,
  headers: PanelHeader[],
) {
  const base = {
    kind: 'wire',
    family: SignalPlug.USB2,
    id: '点阵 · USB 2.0',
    owner: 'chassis',
    chassisCircuit: '点阵控制器',
    partSource: display.source,
    datumGrade: 'inferred',
    note: '主板九针插座连接模拟。需另核对是否已被前置接口或控制器占用。',
  }
  const end = display.leads?.data
  const source = local(end)
  if (!source || !end) return unknown(base, '尚无控制器数据线出线坐标，需接主板 USB 2.0 双排针座')
  const ports = usb?.length
    ? usb
        .filter((s) => s.pins === 9 || s.pins === 10)
        .map((s) => ({ ...s, depth: 13, plug: [13.1, 5.8] as Pair }))
    : archivedUSB(data, layout, headers)
  const dest = ports.sort(byReach(source))[0]
  if (!dest || !wire) return unknown(base, '未找到已配准且空闲的主板 USB 2.0 九针座')
  return {
    ...base,
    header: dest.id,
    ...wire(
      SignalPlug.USB2,
      base.id + ' → ' + dest.id,
      source,
      dest,
      { length: end.length, radius: 1.95, source: display.source, fromStraight: 5, toStraight: 6 },
      config.wireBend,
    ),
  }
}
function sataCircuit(
  circuit: SataLoad,
  psu: PsuInfo | undefined,
  assets: AssemblyAssets,
  config: BuildConfig,
  utils: SocketTools | undefined,
) {
  const { name, source, end, tether } = circuit
  const base = {
    kind: 'wire',
    family: PowerPlug.SATA,
    ...(circuit.hub ? { hubInput: true } : {}),
    owner: 'chassis',
    id: 'SATA · ' + name,
    chassisCircuit: name,
    partSource: source,
    datumGrade: 'inferred',
  }
  const load = local(end)
  if (!load || !end) return unknown(base, '尚未确认 SATA 电源接头的位置或方向')
  const meta = psu?.sataLead || oldSATA.get(assets.psu?.data?.hash ?? '')
  if (
    !meta ||
    !utils?.dc ||
    !utils.occupied ||
    meta.pins == null ||
    !Array.isArray(meta.parts) ||
    ![5, 6].includes(meta.pins) ||
    !utils.outlet
  )
    return unknown(base, '请接本电源配套 SATA 供电线，未找到已核对的外设模组口')
  const options = utils.dc
    .filter(
      (p) =>
        meta.parts!.includes(p.id) &&
        !utils.occupied!.has(p.id) &&
        (!psu?.outlets || PowerPlug.is(psu.outlets[p.id]?.role, PowerPlug.SATA)),
    )
    .map((p) => ({ ...utils.outlet!(p), id: p.id }))
    .sort(byReach(load))
  if (!options.length) return unknown(base, '没有空闲的 SATA 外设供电接口')
  const outlet = options[0]!
  utils.occupied.add(outlet.id)
  if (meta.pitch === 3) outlet.depth = 15
  const extension = tether && positive(end.length) ? end.length : 0
  const overall =
    positive(meta.overallLength) && (!tether || extension) ? meta.overallLength + extension : null
  const dest: WireEnd = tether ? load : { ...load, depth: 17, plug: [23, 7.8] }
  const result = utils.wire(
    PowerPlug.SATA,
    base.id,
    outlet,
    dest,
    {
      radius: 3.2,
      overallLength: overall,
      source: meta.source,
      fromStraight: 13,
      toStraight: tether ? 6 : 12,
    },
    config.wireBend,
  )
  result.plugs[0]!.pins = meta.pins
  result.plugs[0]!.pitch = meta.pitch || 4.2
  if (tether) {
    // The two free ends must actually meet on a straight, unobstructed
    // interval. Neither wire may borrow unused length from the opposite one.
    result.joint = {
      label: 'SATA 对接头',
      size: [24, 8, 29],
      before: overall ? meta.overallLength! - outlet.depth : null,
      after: extension || null,
    }
    result.tail = { axis: load.axis.toArray(), up: load.up.toArray(), tether: true }
  } else result.plugs[1]!.sata = true
  return {
    ...base,
    ...result,
    cores: 5,
    psuPort: outlet.id,
    note:
      (tether ? '机箱预接线与电源线在直段对接。' : '使用电源自带 SATA 线。') +
      '按五根绝缘导线估算外形，不标示模组口线序。' +
      (overall ? '按供电线末端可达长度计算，中间分头位置与余线收纳待实物复核。' : '供电线长度待核。'),
  }
}

// A standalone display can be inspected before board and PSU routing tools exist.
// The inspection returns pending circuits only. Complete installations still require a wire builder.
export function chassisCircuits(
  result: DisplayOnly,
  ...args: [...CircuitInputs, tools: { wire?: never }]
): PendingWire[]
export function chassisCircuits(
  result: CircuitContext,
  ...args: [...CircuitInputs, tools: SocketTools]
): ProposedWire[]
export function chassisCircuits(
  result: CircuitContext,
  layout: PanelLayout,
  assets: AssemblyAssets,
  config: BuildConfig,
  fans: Pick<Wire, 'hub' | 'control'>[],
  usb: UsbHeaders,
  tools: SocketTools | { wire?: never },
) {
  const utils = tools.wire ? tools : undefined
  const h = result.v.chassis
  if (!h || result.unplaced?.has('chassis')) return []
  const items: ProposedWire[] = []
  if (h.fanHub && fans.some((f) => f.hub && !f.control)) {
    items.push(
      sataCircuit(
        { name: h.fanHub.label, source: h.fanHub.source, end: h.fanHub.power, hub: true },
        result.v.psu,
        assets,
        config,
        utils,
      ),
    )
  }
  const headers = Array.isArray(result.v.board?.headers) ? result.v.board.headers : []
  const display = h.pixelDisplay
  if (display) {
    if (SignalPlug.is(display.data, SignalPlug.USB2) || (display.data == null && display.leads?.data))
      items.push(matrixUSB(display, assets.board?.data, layout, config, usb, utils?.wire, headers))
    if (PowerPlug.is(display.power, PowerPlug.SATA) || (display.power == null && display.leads?.power))
      items.push(
        sataCircuit(
          { name: '机箱点阵', source: display.source, end: display.leads?.power, tether: true },
          result.v.psu,
          assets,
          config,
          utils,
        ),
      )
  }
  if (h.frontIO?.length && utils) {
    const bank = usb?.length
      ? usb
      : archivedUSB(assets.board?.data, layout, headers).map((p) => ({
          ...p,
          pins: 9,
          at: p.at.clone().addScaledVector(p.axis, 6.1),
        }))
    const used = new Set(items.map((q) => q.header).filter((q) => q != null))
    items.push(
      ...frontLines(
        result,
        layout,
        assets,
        config,
        { ...utils.signalPorts, [SignalPlug.USB2]: bank },
        used,
        utils.wire,
      ),
    )
  }
  return items
}
