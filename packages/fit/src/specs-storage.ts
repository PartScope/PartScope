import { defineSpec } from './spec-enum.ts'

// A tray's legacy "bus" is a list of admissible drive ends. A drive's
// "bus" describes its link. U.2 and U.3 can share a 2.5-inch tray without
// sharing its wiring. EDSFF sizes: https://www.snia.org/node/14267
const edsff = {
  E1_S: ['E1.S', 'E1S', 'E1-S', 'EDSFF E1.S', 'EDSFF E1S'],
  E1_L: ['E1.L', 'E1L', 'E1-L', 'EDSFF E1.L', 'EDSFF E1L'],
  E3_S: ['E3.S', 'E3S', 'E3-S', 'EDSFF E3.S', 'EDSFF E3S'],
  E3_L: ['E3.L', 'E3L', 'E3-L', 'EDSFF E3.L', 'EDSFF E3L'],
  E3_S_1T: ['E3.S 1T', 'E3S 1T', 'E3.S-1T', 'EDSFF E3.S 1T'],
  E3_S_2T: ['E3.S 2T', 'E3S 2T', 'E3.S-2T', 'EDSFF E3.S 2T'],
  E3_L_1T: ['E3.L 1T', 'E3L 1T', 'E3.L-1T', 'EDSFF E3.L 1T'],
  E3_L_2T: ['E3.L 2T', 'E3L 2T', 'E3.L-2T', 'EDSFF E3.L 2T'],
}
const modules = {
  M2: ['M.2', 'M2', 'M-2', 'NGFF'],
  MSATA: ['mSATA', 'm-SATA', 'mini SATA'],
  MSATA_HALF: ['Half-size mSATA', 'Half mSATA', 'mSATA Half Size'],
  AIC: ['AIC', 'Add-in card', 'Add in card'],
  ...edsff,
}
const serial = {
  SATA: ['SATA', 'S-ATA', 'Serial ATA', 'Serial-ATA'],
  SAS: ['SAS', 'Serial Attached SCSI', 'Serial-Attached SCSI'],
  PATA: ['PATA', 'P-ATA', 'Parallel ATA'],
}
export const DriveForm = defineSpec({
  ...modules,
  ...serial,
  U2: ['U.2', 'U2', 'U-2'],
  U3: ['U.3', 'U3', 'U-3'],
  ESATA: ['eSATA', 'External SATA'],
  SLIMLINE_SATA: ['Slimline SATA', 'Slimline-SATA'],
  MICRO_SATA: ['Micro SATA', 'Micro-SATA'],
  SATA_EXPRESS: ['SATA Express', 'SATAe'],
  CF: ['CompactFlash', 'Compact Flash', 'CF'],
  CFAST: 'CFast',
  CFEXPRESS_A: ['CFexpress Type A', 'CFexpress A'],
  CFEXPRESS_B: ['CFexpress Type B', 'CFexpress B'],
  CFEXPRESS_C: ['CFexpress Type C', 'CFexpress C'],
  SD: 'SD',
  MICRO_SD: ['microSD', 'micro SD'],
})

const inch = (n: string) => [
  n,
  n + '"',
  n + '″',
  n + ' inch',
  n + ' inches',
  n + '-inch',
  n + 'in',
  n + ' 英寸',
  n + '英寸',
]
// Numeric package codes such as 2280 and their text spellings describe
// the same fixing pattern. Physical dimensions in mm remain numbers.
// https://www.kingston.com/en/ssd/ssd-faq
const moduleSizes: Record<string, string[]> = {}
for (const code of ['2230', '2242', '2260', '2280', '22110', '2580', '25110']) {
  const width = code.slice(0, 2),
    length = code.slice(2)
  moduleSizes['M2_' + code] = [
    code,
    'M.2 ' + code,
    'M2 ' + code,
    'M.2-' + code,
    'M2-' + code,
    'Type ' + code,
    ...['×', 'x'].flatMap((sep) => [width + sep + length + ' mm', width + ' ' + sep + ' ' + length + ' mm']),
  ]
}
export const DriveSize = defineSpec({
  ...modules,
  ...moduleSizes,
  D18: inch('1.8'),
  D25: inch('2.5'),
  D35: inch('3.5'),
  D525: inch('5.25'),
  SLIM_95: ['Slimline 9.5 mm', 'Slim ODD 9.5 mm'],
  SLIM_127: ['Slimline 12.7 mm', 'Slim ODD 12.7 mm'],
})
const patterns = new Set(Object.values(moduleSizes).map(([name]) => name))
export const isM2Size = (value: unknown) => patterns.has(DriveSize.of(value))
const edsffForms = Object.values(edsff).map(([name]) => name)
export const isEdsff = (value: unknown) => DriveForm.has(edsffForms, value)

// Keep each generation and width identifiable. Only the host-protocol
// warning needs to ask whether an entire label denotes a PCIe link.
const pci = ['PCIe', 'PCI-E', 'PCI Express', 'PCI-Express']
const links: Record<string, string[]> = {}
const laneCounts = new Map<string, number>()
for (const gen of [null, 1, 2, 3, 4, 5, 6, 7]) {
  const base = gen ? 'PCIE_' + gen : 'PCIE'
  const prefixes = gen
    ? pci.flatMap((name) => [
        name + ' ' + gen + '.0',
        name + gen + '.0',
        name + ' ' + gen,
        name + ' Gen' + gen,
        name + ' Gen ' + gen,
      ])
    : pci
  links[base] = prefixes
  for (const width of [1, 2, 4, 8, 16]) {
    const id = base + '_X' + width
    links[id] = prefixes.flatMap((name) => [
      name + ' ×' + width,
      name + ' x' + width,
      name + ' × ' + width,
      name + 'x' + width,
      name + '×' + width,
    ])
    const canonical = links[id][0]
    if (canonical) laneCounts.set(canonical, width)
  }
}
const speed = (type: string, rate: number) => [
  type + ' ' + rate + ' Gb/s',
  type + ' ' + rate + ' Gbps',
  type + ' ' + rate + 'Gb/s',
  type + ' ' + rate + 'Gbps',
]
export const DriveBus = defineSpec({
  ...serial,
  ...links,
  SATA_1_5: speed('SATA', 1.5),
  SATA_3: speed('SATA', 3),
  SATA_6: speed('SATA', 6),
  SAS_3: speed('SAS', 3),
  SAS_6: speed('SAS', 6),
  SAS_12: speed('SAS', 12),
  SAS_24: speed('SAS', 24),
  NVME: ['NVMe', 'NVM Express', 'Non-Volatile Memory Express'],
  AHCI: ['AHCI', 'Advanced Host Controller Interface'],
  SCSI: 'SCSI',
  USB: 'USB',
  USB4: ['USB4', 'USB 4'],
  THUNDERBOLT: 'Thunderbolt',
  CXL: ['CXL', 'Compute Express Link'],
  PCI: 'PCI',
  PCI_X: 'PCI-X',
  FC: ['Fibre Channel', 'FC'],
})
const pcieLinks = new Set(Object.values(links).map(([name]) => name))
export const isPcieBus = (value: unknown) => pcieLinks.has(DriveBus.of(value))
export const pcieLanes = (value: unknown) => laneCounts.get(DriveBus.of(value) ?? '')
type DriveInterface = { form?: string; bus?: string; sata?: boolean }
const sasLinks = [DriveBus.SAS, DriveBus.SAS_3, DriveBus.SAS_6, DriveBus.SAS_12, DriveBus.SAS_24]
export const driveUsesSas = (info?: DriveInterface) =>
  DriveForm.is(info?.form, DriveForm.SAS) || DriveBus.has(sasLinks, info?.bus)
const sataLinks = [DriveBus.SATA, DriveBus.SATA_1_5, DriveBus.SATA_3, DriveBus.SATA_6]
// M.2 SATA uses a socket's SATA channel, without needing a SATA data
// cable or a separate PSU plug. Count those only for DriveForm.SATA.
export const driveUsesSata = (info?: DriveInterface) =>
  info?.sata === true || DriveForm.is(info?.form, DriveForm.SATA) || DriveBus.has(sataLinks, info?.bus)

// Only legacy drive cages use bare "Molex" to mean their LP4 input.
export const LegacyBayFeed = defineSpec({ MOLEX: 'Molex' })
export const BayBridge = defineSpec({ FIXED: 'fixed', REMOVABLE: 'removable', OPEN: 'open' })
export const DriveThread = defineSpec({
  M2: ['M2', 'M2x0.4', 'M2×0.4'],
  M2_5: ['M2.5', 'M2.5x0.45', 'M2.5×0.45'],
  M3: ['M3', 'M3x0.5', 'M3×0.5', 'M3 x 0.5', 'M3 × 0.5'],
  UNC6_32: ['6-32 UNC', '#6-32 UNC', 'UNC 6-32', 'UNC #6-32', '#6-32', '6-32'],
})
export const CardProfile = defineSpec({
  FULL: ['full', 'full-height', 'full height', 'FH', '全高'],
  LOW: ['low', 'low-profile', 'low profile', 'lowprofile', 'LP', 'half-height', 'half height', '半高'],
})
export const CardLayout = defineSpec({ DIRECT: 'direct', RISER: 'riser', BKB: 'bkb' })
export const PegMount = defineSpec({ REAR_DIRECT: ['rear-direct', 'rear direct'], DIRECT: 'direct' })
export const PegDatum = defineSpec({ PEG: 'peg', PEG_TIP: ['pegTip', 'peg-tip'] })

// Look up a specification-keyed map without interpreting product IDs,
// instance names or free text as aliases. Unknown keys cannot match.
export function specEntry<T>(
  spec: { of(value: unknown): string | undefined; same(a: unknown, b: unknown): boolean },
  map: Record<string, T> | null | undefined,
  value: unknown,
) {
  if (!map) return
  const key = spec.of(value)
  if (key === undefined) return
  if (Object.hasOwn(map, key)) return map[key]
  const alias = Object.keys(map).find((k) => spec.same(k, key))
  if (alias !== undefined) return map[alias]
}
