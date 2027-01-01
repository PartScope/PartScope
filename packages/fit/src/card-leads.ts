import type { Pose } from './layout.ts'
import type { PsuInfo } from './hardware.ts'
import type {
  Evaluation,
  BuildConfig,
  ModelData,
  ModelComponent,
  AssemblyAssets,
  Wire,
  Pair,
  PowerEnd,
  SocketTools,
  CableRequest,
  ProposedWire,
  OutletBuilder,
  CardInfo,
  Bounds,
  AssemblyLayout,
} from './types.ts'
import { PowerPlug } from './specs-power.ts'
import { Box3, Ray, Vector3 } from 'three'
import { bendLimits, preferredLeadRadius } from './flex.ts'

// Evidence is tied to a specific PSU package. The PCIe 6+2 device end is
// standardised mechanically. Neither colours nor connector keying establish
// the PSU-side electrical map. Never borrow modular cables across packages.
interface LeadSpec {
  hash: string
  ports: { test: (id: string) => boolean }
  pitch: number
  dedicated?: boolean
  sixPin?: { depth: number; plug: Pair; drawing: string }
  registered?: boolean
  singles: number
  overallLength: number
  source: string
  note?: string
  sample?: string
  twinLength?: number
  twinPorts?: string[]
  twinSource?: string
  twinGuide?: { mm: number; source: string }
  rowOffset?: number
  fromStraight?: number
  strandDiameter?: number
  angledReferences?: Wire['angledReferences']
}
type PcieLead = NonNullable<CardInfo['power']>[number]
const leads: Record<string, LeadSpec> = {
  'fsp-hydro-ti-pro-1000w': {
    hash: 'v-95255591457c4f',
    ports: /^pcie-[1-4]$/,
    pitch: 4.2,
    // Five device heads in FSP's table, four receptacles on the unit.
    // Count only the three documented independent, single-ended runs.
    dedicated: true,
    // SD-45559-001, PCI Express 2x3 plug. 19.60 overall, 10.70 from
    // the shoulder to the wire exit. The 8.90 nose seats in the header.
    // Use a nominal shoulder datum only on an identified individual lead.
    // This describes the device end, never the modular end or its pinout.
    sixPin: {
      depth: 10.7,
      plug: [13.8, 11.6],
      drawing:
        'https://www.molex.com/content/dam/molex/molex-dot-com/products/automated/en-us/salesdrawingpdf/455/45559/455590002_sd.pdf',
    },
    singles: 3,
    overallLength: 650,
    source: 'https://hwbusters.com/psus/fsp-hydro-ti-pro-1000w-psu-review/2/',
    note: '按实测的三条单头 PCIe 线分配。串接的第二个插头不另计线束。',
  },
  'prime-tx-1600-noctua-edition': {
    hash: 'v-3e1b062e22b94b',
    ports: /^cpu-pcie-[1-9]$/,
    pitch: 4.2,
    singles: 6,
    overallLength: 750,
    source: 'https://www.gdm.or.jp/review/2024/1221/568408/3',
    note: '同版拆箱有六条单头 PCIe 线，每条约 750 mm。模组口与 CPU 供电共用。',
  },
  'corsair-sf1000': {
    hash: 'v-3a90238a668346',
    ports: /^cpu-pcie-[1-6]$/,
    pitch: 3,
    // Same pin-plane offset on all three Type 5 housing widths,
    // measured between the two rows in the released connector model.
    rowOffset: -0.7135,
    // One 12+4 end on two Type 5 plugs. Combined test and cable table:
    // https://hwbusters.com/psus/corsair-sf1000-atx-v3-1-psu-review/2/
    twinLength: 400,
    // Guidance for the common GPU end only. Not a Type 5 socket dimension.
    twinGuide: {
      mm: 30,
      source:
        'https://www.corsair.com/us/en/explorer/diy-builder/power-supply-units/is-bending-a-12v-2x6-cable-bad/',
    },
    // Reference only. The vendor specifies the cable length and which side
    // of the 90° bend the clip is on, but not the installed backshell depth.
    // https://www.corsair.com/ww/en/explorer/diy-builder/power-supply-units/corsair-12v-2x6-90-degree-angled-gpu-power-cable/
    angledReferences: [
      {
        sku: 'CP-8920349',
        style: 'A',
        exit: 'opposite-latch',
        length: 650,
        source:
          'https://www.corsair.com/eu/en/p/pc-components-accessories/cp-8920349/corsair-type-5-psu-90-12v-2x6-style-a-cable-cp-8920349',
      },
      {
        sku: 'CP-8920350',
        style: 'B',
        exit: 'latch',
        length: 650,
        source:
          'https://www.corsair.com/ww/en/p/pc-components-accessories/cp-8920350/corsair-type-5-psu-90-12v-2x6-style-b-cable-cp-8920350',
      },
    ],
    singles: 3,
    overallLength: 400,
    strandDiameter: 1.8, // Estimated for the separately sleeved 6+2 lead only.
    source:
      'https://www.corsair.com/ww/tw/explorer/diy-builder/power-supply-units/sf750sf850sf1000-platinum-atx-31-everything-you-need-to-know/',
    sample: 'https://hwbusters.com/psus/corsair-sf1000-atx-v3-1-psu-review/2/',
    note: '此款使用 Type 5 模组口。官网列四条 400 ± 10 mm 线，实测样品列三条。按三条分配，请核对随箱数量。',
  },
}

const point = (a?: number[]): a is import('./types.ts').Triple =>
  Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)

// The published seat is expressed in the card's own GLB, not in motherboard
// coordinates. The selected socket may use a different x4/x8/x16 edge datum.
function receptacle(p: Pose, lead: PcieLead, profile?: LeadSpec['sixPin']): PowerEnd | undefined {
  if (
    !point(lead.at) ||
    !point(lead.out) ||
    !point(lead.up) ||
    !p.center?.isVector3 ||
    !p.datum?.isVector3 ||
    !p.rot?.isQuaternion
  )
    return
  const at = new Vector3(...lead.at).sub(p.datum).applyQuaternion(p.rot).add(p.center)
  const axis = new Vector3(...lead.out).applyQuaternion(p.rot).normalize()
  const up = new Vector3(...lead.up).applyQuaternion(p.rot).normalize()
  if (
    !point(at.toArray()) ||
    !(axis.lengthSq() > 0.99 && up.lengthSq() > 0.99) ||
    Math.abs(axis.dot(up)) > 0.0005
  )
    return
  if (profile) return { at, axis, up, depth: profile.depth, plug: [...profile.plug] }
  // Keep the legacy allowance for packages without a housing reference.
  return { at, axis, up, depth: 16, plug: [13.2, 9.6] }
}

// Keep the cable inventory and outlet grid in the same asset revision.
// Modular-side pitch and straight exit can differ from the equipment plug.
function leadSpec(data?: ModelData, power?: PsuInfo): LeadSpec | undefined {
  const legacy = data?.id ? leads[data.id] : undefined
  if (legacy?.hash && legacy.hash === data?.hash) return legacy
  const p = power?.pcieLead,
    bank = power?.outlets
  if (
    !data?.hash ||
    !power ||
    !bank ||
    p?.singles == null ||
    !Number.isInteger(p.singles) ||
    p.singles <= 0 ||
    !Number.isFinite(p.overallLength) ||
    p.overallLength <= 0 ||
    typeof p.source !== 'string' ||
    !p.source.startsWith('https://') ||
    !Array.isArray(p.ports) ||
    !p.ports.length ||
    new Set(p.ports).size !== p.ports.length ||
    !p.ports.every(
      (id) =>
        Object.hasOwn(bank ?? {}, id) &&
        PowerPlug.has([PowerPlug.CPU_PCIE, PowerPlug.PCIE, PowerPlug.PCIE8], bank[id]?.role),
    )
  )
    return
  const ports = p.ports
  const feed = power.gpuLead
  const twin =
    power.gpu16Ports === 2 &&
    !!feed &&
    Number.isFinite(feed.overallLength) &&
    feed.overallLength > 0 &&
    typeof feed.source === 'string' &&
    feed.source.startsWith('https://') &&
    Array.isArray(feed.ports) &&
    feed.ports.length >= 2 &&
    feed.ports.every((id) => ports.includes(id))
  return {
    registered: true,
    hash: data.hash,
    ports: { test: (id: string) => ports.includes(id) },
    pitch: p.pitch === 3 ? 3 : 4.2,
    rowOffset: 0,
    singles: p.singles,
    overallLength: p.overallLength,
    source: p.source,
    ...(p.fromStraight != null &&
      Number.isFinite(p.fromStraight) &&
      p.fromStraight >= 0 && { fromStraight: p.fromStraight }),
    ...(twin && { twinLength: feed.overallLength, twinPorts: feed.ports, twinSource: feed.source }),
  }
}

// Only interchangeable sockets on a measured shared bank may participate.
// CPU and PCIe cables keep their own device ends and electrical roles.
export function sharedOutlet(data: ModelData, part: ModelComponent | undefined, power: PsuInfo) {
  if (!part) return
  const spec = leadSpec(data, power)
  if (!spec || spec.dedicated || spec.hash !== data.hash || !spec.ports.test(part?.id)) return
  if (spec.registered)
    return PowerPlug.is(power.outlets?.[part.id]?.role, PowerPlug.CPU_PCIE) ? spec.hash : undefined
  const label = part.label || part.name || ''
  if (!/PCIe/i.test(label) || !/CPU|EPS/i.test(label)) return
  return spec.hash
}

// The 8/10/18-position modular outlets share the same pitch and latch
// offset on this measured revision. Keep the motherboard end at 4.2 mm.
export function boardPowerOutlet(data: ModelData, part: ModelComponent, port: PowerEnd) {
  if (port?.registered) return port
  const spec = data?.id ? leads[data.id] : undefined
  if (
    spec?.rowOffset == null ||
    data.hash !== spec.hash ||
    !(spec.ports.test(part.id) || /^(mb|atx)-?(10|18)$/i.test(part.id))
  )
    return port
  return { ...port, at: port.at.clone().addScaledVector(port.up, spec.rowOffset), pitch: spec.pitch }
}

export function twinOutlets(data: ModelData, dc: ModelComponent[], outlet: OutletBuilder, power: PsuInfo) {
  const spec = leadSpec(data, power)
  if (!spec?.twinLength || spec.hash !== data.hash) return
  const ports = outlets(
    spec,
    dc.filter((p) => (!spec.twinPorts || spec.twinPorts.includes(p.id)) && sharedOutlet(data, p, power)),
    outlet,
    new Set(),
  )
  if (ports.length < 2) return
  return {
    ports,
    length: spec.twinLength,
    source: spec.twinSource ?? spec.source,
    ...(spec.twinGuide && { exitGuide: spec.twinGuide }),
    angledReferences: spec.angledReferences,
  }
}
function outlets(spec: LeadSpec, dc: ModelComponent[], outlet: OutletBuilder, used: Set<string>) {
  const choices: { id: string; source: NonNullable<ReturnType<typeof outlet>>; tail: Vector3 }[] = []
  const small = spec.pitch === 3
  const body = small ? [13.09, 15.65, 8.797] : [16.33, 18, 11.185]
  for (const part of dc) {
    if (
      !spec.ports.test(part.id) ||
      used.has(part.id) ||
      part.kind !== 'connector' ||
      (!spec.registered && !/PCIe/i.test(part.label || part.name || '')) ||
      !point(part.center) ||
      !point(part.size) ||
      (!spec.registered && body.some((d, i) => Math.abs(part.size[i]! - d) > 0.05))
    )
      continue
    const port = outlet(part)
    if (!port?.at?.isVector3 || !port.axis?.isVector3 || !port.up?.isVector3) continue
    // outlet() returns the AABB face centre and PSU +Z. Pin row midpoints
    // from the released GLBs differ from the latch-inclusive body centres.
    const at = port.at.clone().addScaledVector(port.up, spec.rowOffset ?? 0.7925)
    const up = port.up.clone().multiplyScalar(small || spec.registered ? 1 : -1)
    const tail = at.clone().addScaledVector(port.axis, port.depth)
    if (point(tail.toArray())) choices.push({ id: part.id, source: { ...port, at, up }, tail })
  }
  return choices
}

// Prefer a port with room to turn after the straight exit. The closest
// Type 5 outlet can otherwise point directly into the card's blower. This
// is an ordering heuristic only. The full solver still checks every bend.
function firstTurnBlocked(
  cards: (Pose & { info?: CardInfo })[],
  choice: ReturnType<typeof outlets>[number],
  rule: { radius: number; fromStraight: number },
  turn: number,
  gpu: Bounds | false | undefined,
) {
  const hit = new Vector3()
  const blocked = (solid: Bounds, ray: Ray) => {
    if (!point(solid?.min) || !point(solid?.max)) return false
    const box = new Box3(new Vector3(...solid.min), new Vector3(...solid.max)).expandByScalar(rule.radius)
    return (
      box.containsPoint(ray.origin) ||
      (ray.intersectBox(box, hit) && hit.distanceTo(ray.origin) <= rule.fromStraight + turn)
    )
  }
  if (gpu && blocked(gpu, new Ray(choice.tail, choice.source.axis))) return true
  for (const p of cards) {
    if (!p.info?.keepouts || !p.rot?.isQuaternion || !p.center?.isVector3 || !p.datum?.isVector3) continue
    const inv = p.rot.clone().invert()
    const origin = choice.tail.clone().sub(p.center).applyQuaternion(inv).add(p.datum)
    const ray = new Ray(origin, choice.source.axis.clone().applyQuaternion(inv))
    for (const solid of p.info.keepouts) {
      if (solid.kind !== 'intake' && !p.hide?.includes(solid.id) && blocked(solid, ray)) return true
    }
  }
  return false
}

// A GPU with a single 8-pin socket and USB cards with 6-pin sockets use
// the same stock of independent 6+2 leads. Reserve EPS first, then the GPU
// and finally each add-in card. Do not mutate the caller's occupied set.
export function expansionLeads(
  result: Evaluation,
  layout: AssemblyLayout,
  assets: AssemblyAssets,
  config: BuildConfig,
  utils: SocketTools,
) {
  const plan = layout.plan
  const blocked = result.unplaced
  const { dc, outlet, wire, occupied, gpu8 } = utils
  if (!plan?.board?.length || blocked?.has('board') || blocked?.has('chassis')) return []
  const cards = blocked?.has('aic') ? [] : plan.aic || []
  if (!cards.length && !gpu8) return []
  const used = new Set(occupied)
  const psu = result.rows?.psu
  const hash = psu?.product?.assembly?.hash
  const supply = assets.psu?.data
  const spec = leadSpec(supply, psu?.info)
  const ready =
    !blocked?.has('psu') &&
    plan.psu?.length &&
    assets.psu?.data &&
    Array.isArray(dc) &&
    outlet &&
    typeof wire === 'function' &&
    occupied instanceof Set
  const known =
    ready && spec && supply && psu && hash === spec.hash && supply.id === psu.id && supply.hash === hash
  let remaining = known ? spec.singles : 0
  if (known && spec.dedicated) for (const id of used) if (spec.ports.test(id)) remaining--
  const output: ProposedWire[] = []
  function connect(row: CableRequest, dest: PowerEnd, pins: number) {
    const pending = (unavailable: string) => output.push({ ...row, unavailable, unassessed: true })
    if (!ready || !known)
      return pending(
        !ready ? '电源尚未装入或模组端定位缺失' : '当前电源的随附 PCIe 6+2 线材或适用模组口待核实',
      )
    const end = dest.at.clone().addScaledVector(dest.axis, dest.depth)
    const rule = {
      radius: pins === 8 ? 3.7 : 3.1,
      fromStraight: spec.fromStraight ?? 12,
      toStraight: 10,
      ...(spec.strandDiameter && { strandDiameter: spec.strandDiameter }),
      overallLength: spec.overallLength,
      source: spec.source,
    }
    const turn = preferredLeadRadius(bendLimits({ ...rule, maxBendDegPer10: config?.wireBend }).radius)
    const choices = outlets(spec, dc, outlet, used).sort(
      (a, b) => a.tail.distanceToSquared(end) - b.tail.distanceToSquared(end),
    )
    const gpu = !blocked?.has('gpu') && result.fit.case?.gpu
    const choice = choices.find((c) => !firstTurnBlocked(cards, c, rule, turn, gpu)) || choices[0]
    if (!choice || remaining <= 0)
      return pending(
        !choice
          ? '未找到空闲且已核实的 PCIe 模组口，请核对 CPU 和显卡占用'
          : '已分配全部可核实的独立 PCIe 线束，请核对随箱线材',
      )
    used.add(choice.id)
    remaining--
    const line = wire(row.family, row.id, choice.source, dest, rule, config?.wireBend)
    Object.assign(line.plugs[0]!, { pins: 8, pitch: spec.pitch })
    if (pins === 8) line.plugs[0]!.keyed = true
    Object.assign(line.plugs[1]!, { pins, pitch: 4.2 })
    output.push({
      ...row,
      ...line,
      cores: pins,
      termination: pins === 6 ? PowerPlug.PCIE6 : PowerPlug.PCIE8,
      psuPort: choice.id,
      outletBank: sharedOutlet(
        supply,
        dc.find((p) => p.id === choice.id),
        psu.info,
      ),
      leadNote:
        pins === 6 && spec.sixPin
          ? spec.note + ' 卡端按 Molex 45559 六针插头本体外露 10.7 mm 估算，请核对实物护套及侧板余量。'
          : spec.note,
      ...(pins === 6 && spec.sixPin && { housingSource: spec.sixPin.drawing }),
      sampleSource: spec.sample,
    })
  }
  if (gpu8) for (const socket of Array.isArray(gpu8) ? gpu8 : [gpu8]) connect(socket.row, socket.dest, 8)
  for (const p of cards) {
    const card = result.fit.expansion?.cards?.find((c) => c.key === p.slot)
    const data = p.assetKey ? assets[p.assetKey]?.data : undefined
    if (
      !card?.place ||
      !card.row ||
      card.reason ||
      card.socket?.id !== p.location ||
      !data ||
      data.id !== card.id ||
      data.hash !== card.row?.product?.assembly?.hash ||
      p.hide?.includes('ext-pwr')
    )
      continue
    const ports = card.row?.info?.power
    const lead = Array.isArray(ports) ? ports.find((h) => h?.id === 'ext-pwr') : undefined
    if (!lead && card.id !== 'b650-prom21-aib') continue
    const row = {
      id: '扩展卡 · ' + p.location + ' · USB 6 针',
      kind: 'wire',
      family: 'pcie',
      owner: 'aic',
      slot: p.slot,
      location: p.location,
      port: 'ext-pwr',
      device: card.row.name,
      cardSource: lead?.source,
      note: lead?.note,
    }
    const dest =
      lead &&
      PowerPlug.is(lead.type, PowerPlug.PCIE6) &&
      lead.pins === 6 &&
      lead.requiredFor?.includes('usb') &&
      lead.source &&
      data.components?.some((c) => c.id === lead.id) &&
      receptacle(p, lead, known ? spec.sixPin : undefined)
    if (dest) connect(row, dest, 6)
    else output.push({ ...row, unavailable: '卡端 USB 辅助供电座的类型、位置或方向待核实', unassessed: true })
  }
  // Unoccupied, interchangeable seats only. All original allocations
  // (including any CPU or dual GPU feeds) remain reserved during a retry.
  for (const line of output)
    if (known && line.outletBank && line.psuPort && point(line.from)) {
      const start = new Vector3(...line.from)
      line.spareOutlets = outlets(spec, dc, outlet, used)
        .filter(
          (q) =>
            line.outletBank ===
            sharedOutlet(
              supply,
              dc.find((p) => p.id === q.id),
              psu.info,
            ),
        )
        .sort((a, b) => start.distanceToSquared(a.tail) - start.distanceToSquared(b.tail))
        .map(({ id, source, tail }) => ({
          psuPort: id,
          at: source.at.toArray(),
          from: tail.toArray(),
          fromAxis: source.axis.toArray(),
        }))
    }
  return output
}
