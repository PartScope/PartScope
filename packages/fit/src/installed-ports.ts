import type { HardwareProduct, RigFields, ModelData, PowerSocket, Triple } from './types.ts'
import type { PsuInfo, SupplyLead } from './hardware.ts'
import { gpuPlug } from './gpu-plug.ts'

// Installation measurements for archived v1 packages. These describe mating
// faces and lead stock only, never an installation or a route. An updated
// package supplies the same data through rig.info and takes precedence.
const legacySockets = new Map<string, PowerSocket & { part: string; reference: string; offset: Triple }>([
  [
    '521954ef5cc29e5e3938bf3181ea35feb5c034e49abd86114cbacb3ec27a68e4',
    {
      part: 'workstation-power',
      datum: 'peg',
      reference: 'pcie-adapter-edge',
      offset: [107.188, 127.253, 15.713],
      out: [Math.SQRT1_2, Math.SQRT1_2, 0],
      up: [-Math.SQRT1_2, Math.SQRT1_2, 0],
      grade: 'inferred',
    },
  ],
])
// Seasonic's Cables table lists three separate 700 mm CPU (8/4-pin)
// leads. The legacy package counted two. These are independent of the
// six 750 mm PCIe leads and the two 700 mm 12V-2x6 leads.
const primeNative = {
  hash: 'v-3e1b062e22b94b',
  eps: 3,
  gpu16Ports: 1,
  gpu16Sockets: 2,
  boardLead: 610,
  cpuLead: 700,
  gpuLead: 700,
  gpuExitGuide: {
    mm: 35,
    source: 'https://seasonic.com/wp-content/uploads/2024/04/Manual-cable-Native-180-12V-2x6-1.pdf#page=2',
  },
  source: 'https://seasonic.com/product/prime-tx-1600-noctua-edition/',
}
interface LeadLengths {
  hash?: string
  source: string
  eps?: number
  gpu16Ports?: number
  gpu16Sockets?: number
  boardLead: number
  gpuLead: number
  cpuLead: number
  strandDiameter?: number
  gpuExitGuide?: { mm: number; source: string }
}
const leadLengths = new Map<string, LeadLengths>([
  ['prime-tx-1600-noctua-edition@1.0.0', primeNative],
  ['prime-tx-1600-noctua-edition@1.0.1', primeNative],
  ['prime-tx-1600-noctua-edition@1.1.1', primeNative],
  [
    'corsair-sf1000@1.1.2',
    {
      hash: 'v-3a90238a668346',
      boardLead: 300,
      cpuLead: 400,
      gpuLead: 400,
      // Type 5 individually sleeved leads. Estimated OD of one covered
      // conductor, not an approved bend rating. Never apply to 12+4.
      strandDiameter: 1.8,
      source:
        'https://www.corsair.com/uk/bp/explorer/diy-builder/power-supply-units/sf750sf850sf1000-platinum-atx-31-everything-you-need-to-know/',
    },
  ],
  [
    'fsp-hydro-ti-pro-1000w@1.0.0',
    {
      source: 'https://hwbusters.com/psus/fsp-hydro-ti-pro-1000w-psu-review/2/',
      boardLead: 600,
      cpuLead: 700,
      gpuLead: 700,
    },
  ],
])

// Measured from archived GLBs. Keep a larger E1.S heatsink out of a
// 15 mm tray. The device tip, not the far side of the carrier, is the datum.
const drives = new Map([
  ['SSDPF21Q800GB01', { size: [69.85, 100.3, 15], height: 15 }],
  [
    'SSDPFR1Q400GBF',
    {
      size: [118.75, 33.75, 25],
      height: 25,
      length: 118.75,
      dock: { type: 'E1.S', at: [-59.375, 4.46, -7.745], out: [-1, 0, 0], up: [0, 0, -1] },
    },
  ],
  [
    'MTFDLCE7T6THA-1BK1DABYY',
    {
      size: [118.75, 33.75, 15],
      height: 15,
      length: 118.75,
      dock: { type: 'E1.S', at: [-59.375, -4.46, 2.755], out: [-1, 0, 0], up: [0, 0, 1] },
    },
  ],
])
// Axis centre and four bores probed on each archived frame. One blade
// count can have a visibly off-axis AABB. The mirror spins with the hub.
const bearings = new Map([
  [
    'e7e8750175e06e5dc26ac0efd2549c08c0af7596038a8de6190d97721eaf2784',
    { pitch: 124.5, thickness: 25, spin: ['impeller'] },
  ],
  [
    '78b8c28b79e394938b7a481910d6ab38e59d54d6461ed9e0fcf476a65f4e5951',
    { pitch: 105, thickness: 25, spin: ['impeller', 'center-mirror'], reverse: true },
  ],
  [
    '245fee135e3feb238641813be169069743f0ec601a31f34bb231b2497e195f3f',
    { pitch: 105, thickness: 25, spin: ['impeller'] },
  ],
  [
    '95095074314e4634772bd9e90489ecaddaa43e287f6cd040b3d6ceaa081bb0ec',
    { pitch: 105, thickness: 27, spin: ['impeller'], padIds: ['cushion'] },
  ],
])
export function measuredFan(p?: Pick<HardwareProduct, 'type' | 'assembly'>) {
  if (p?.type !== 5) return
  const f = bearings.get(p.assembly?.hash ?? '')
  if (!f) return
  return {
    pitch: f.pitch,
    thickness: f.thickness,
    center: [0, 0, 0],
    inlet: [0, 0, f.reverse ? -1 : 1],
    ...(f.reverse ? { reverse: true } : {}),
    ...(f.padIds ? { padIds: [...f.padIds] } : {}),
    rotors: [
      { ids: [...f.spin], center: [0, 0, 0] satisfies Triple, axis: [0, 0, 1] satisfies Triple, sign: 1 },
    ],
  }
}
// Archived NH-C14S packages did not declare the stock NF-A14 bores.
// Both faces measure 124.5 mm on a 140 × 25 frame (141 × 27 with pads).
// Only reuse that survey for the same lower frame and two wire clips.
function lowerFrame(p: HardwareProduct, info: RigFields) {
  if (p.type !== 8 || p.sku !== 'NH-C14S' || Number(p.diameter) !== 140 || Number(p.bladeDepth) !== 25)
    return false
  const { fanParts, clipParts, fanCenter, swapMount } = info
  if (
    !Array.isArray(fanParts) ||
    !['fan-frame', 'fan-cushion', 'fan-impeller'].every((id) => fanParts.includes(id)) ||
    !Array.isArray(clipParts) ||
    !['clip-north', 'clip-south'].every((id) => clipParts.includes(id)) ||
    !Array.isArray(info.zones)
  )
    return false
  const zone = info.zones.find((z) => z.role === 'fan')
  if (!zone || !fanCenter) return false
  return [141, 141, 27].every(
    (span, i) =>
      swapMount?.into?.[i] === [0, 0, -1][i] &&
      Math.abs(zone.max[i]! - zone.min[i]! - span) < 0.05 &&
      Math.abs(zone.max[i]! - fanCenter[i]! - span / 2) < 0.05,
  )
}
type MeasuredLead = Omit<SupplyLead, 'source'> & { source?: string }
type StockInputs = Pick<PsuInfo, 'eps' | 'gpu16Ports' | 'gpu16Sockets'> &
  Partial<Record<'boardLead' | 'cpuLead' | 'gpuLead', MeasuredLead>>
// A workshop preview may have only the installed viewer fingerprint.
// Match the exact revision and preserve any measurements supplied by the pack.
export function installedStock<T extends StockInputs>(
  info: T | undefined,
  data?: Pick<ModelData, 'id' | 'hash'> | ModelData,
): (T & StockInputs) | undefined {
  if (!info || !data?.hash) return info
  for (const [key, sizes] of leadLengths) {
    if (sizes.hash !== data.hash || key.split('@')[0] !== data.id) continue
    const stock = { ...info }
    applyStock(stock, sizes)
    return stock
  }
  return info
}
function applyStock(info: StockInputs, sizes: LeadLengths) {
  if (sizes.eps != null) info.eps = sizes.eps
  for (const key of ['gpu16Ports', 'gpu16Sockets'] as const) if (sizes[key]) info[key] ??= sizes[key]
  for (const key of ['boardLead', 'cpuLead', 'gpuLead'] as const) {
    if (!info[key] && sizes[key]) {
      info[key] = { overallLength: sizes[key], source: sizes.source }
      if (key === 'gpuLead' && info.gpu16Ports === 1 && sizes.gpuExitGuide)
        info[key].exitGuide = { ...sizes.gpuExitGuide }
    }
    if (
      key !== 'gpuLead' &&
      sizes.strandDiameter &&
      info[key] &&
      !info[key].boot &&
      !info[key].minBendRadius &&
      !info[key].maxBendDegPer10
    ) {
      info[key] = { strandDiameter: sizes.strandDiameter, ...info[key] }
    }
  }
}
export function portMeasurements(p: HardwareProduct, info: RigFields) {
  // This export put the PWM keys on the pin side of the moulded guide.
  // Match the original geometry and original axes only. A new pack can
  // correct its own metadata without reversing the keys a second time.
  if (
    p.type === 0 &&
    p.id === 'asrock-b850i-lightning-wifi' &&
    p._bundle?.version === '1.0.0' &&
    p._bundle.geometrySha256 === 'b046f4f54c80c2683e422c741e755b70f5756c684402827e7e0ff201af347122'
  ) {
    // Re-baked from the same GLB with the two masked PG label planes
    // separated from the metal. The rectangular UV sheet covered the EPS
    // cutout in the original routing contours. All coordinates are local.
    info.routingContours = {
      version: 1,
      shapes: {
        VRM_COVER: [
          [-13.896, -74.251, 2.441, -11.578, 74.252, 5.444],
          [-11.581, -74.251, -2.439, -9.262, 74.252, 5.444],
          [-9.265, -74.251, -2.439, -6.946, 72.987, 5.444],
          [-6.949, -74.251, -2.439, -4.63, 70.611, 5.444],
          [-4.633, -74.251, -2.439, 11.581, 57.351, 5.444],
          [11.578, -74.251, -5.459, 13.897, 57.351, 5.444],
        ],
      },
    }
    for (const header of info.headers || []) {
      if (header.type !== 'pwm' || header.pins !== 4) continue
      const side = header.id === 'SYS_FAN1'
      if (!side && header.id !== 'CPU_FAN' && header.id !== 'PUMP') continue
      // https://www.asrock.com/mb/AMD/B850I%20Lightning%20WiFi/#Specification
      // CPU_FAN1, CHA_FAN1 and AIO_PUMP auto-detect 3/4-pin fans, 3 A each.
      header.amps ??= 3
      header.volts ??= 12
      if (header.id === 'PUMP') header.acceptsFan ??= true
      if (header.up?.join() !== (side ? '1,0,0' : '0,1,0')) continue
      header.up = side ? [-1, 0, 0] : [0, -1, 0]
      if (header.source === 'https://download.asrock.com/Manual/B850I%20Lightning%20WiFi.pdf#page=43')
        header.source = header.source.replace('#page=43', side ? '#page=47' : '#page=48')
    }
  }
  if (p.type === 5) {
    const spec = measuredFan(p)
    if (spec && !info.pitch) Object.assign(info, spec)
    if (info.reverse && !info.inlet) info.inlet = [0, 0, -1]
  }
  if (info.stockFan == null && !info.fanSites && lowerFrame(p, info))
    info.stockFan = { size: 140, pitch: 124.5 }
  if (p.type === 4 && p._bundle?.version === '1.0.0' && p.sku && drives.has(p.sku) && !info.dock) {
    const measured = structuredClone(drives.get(p.sku))
    if (!info.size) Object.assign(info, measured)
  }
  const sizes = leadLengths.get(p.id + '@' + p._bundle?.version)
  if (p.type === 6 && sizes) applyStock(info, sizes)
  const socket = p.data?.hash && legacySockets.get(p.data.hash)
  if (
    p.type === 2 &&
    socket &&
    !info.powerSocket &&
    [socket.part, socket.reference].every((id) => p.data?.components?.some((c) => c.id === id))
  ) {
    const { at, up } = gpuPlug(
      { at: socket.offset, axis: socket.out, up: socket.up },
      { datum: 'housing', faceOffset: 0.01403 },
    )
    info.powerSocket = { ...structuredClone(socket), offset: at, up }
  }
}
