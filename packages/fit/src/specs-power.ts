import { defineSpec } from './spec-enum.ts'

// Shared envelope for the two branches of a 24-pin motherboard harness.
export const wireClearance = 0.6
type AtxLead = {
  bendGrade?: string
  strandDiameter?: number
  boot?: boolean
  radius?: number
  fromStraight?: number
  toStraight?: number
}
export const atxBranch = (power: { boardLead?: AtxLead; atxLead?: AtxLead }, index: number) => {
  const lead = power.boardLead ?? power.atxLead
  return {
    radius: index ? 4 : 5.2,
    fromStraight: 14,
    // The rigid plug has already been accounted for. Unbound conductors
    // can fan out after a short straight relief at the crimp exits.
    toStraight: lead?.strandDiameter && lead.strandDiameter > 0 && !lead.boot ? 3 * lead.strandDiameter : 12,
    ...lead,
  }
}

// PSU envelopes are independent of wattage, ATX revision and cable stock.
// Mount orientation, screw pattern and allowable depth are checked separately.
// https://www.intel.com/content/dam/www/public/us/en/documents/design-guides/resellers-power-supply-design-guide-changes.pdf
export const PsuForm = defineSpec({
  ATX: ['ATX', 'ATX PS/2', 'ATX PS2', 'PS/2', 'PS2', 'ATX12V'],
  SFX: ['SFX', 'SFX12V'],
  SFX_L: ['SFX-L', 'SFX L', 'SFX_L', 'SFXL'],
  FLEX_ATX: ['Flex ATX', 'FlexATX', 'Flex-ATX', 'Flex_ATX'],
  TFX: ['TFX', 'TFX12V'],
  CFX: ['CFX', 'CFX12V'],
  LFX: ['LFX', 'LFX12V'],
  PS3: ['PS/3', 'PS3'],
  CRPS: 'CRPS',
})

// Catalog roles (e.g. eps) and physical ends (e.g. eps8) carry different
// information. Equal pin counts, a split shell or a shared PSU bank do not
// establish an electrical pinout. Retain the serialized protocol names.
export const PowerPlug = defineSpec({
  ATX: 'atx',
  ATX20: ['atx20', 'ATX 20-pin', 'ATX 20 pin'],
  ATX24: ['atx24', 'ATX 24-pin', 'ATX 24 pin', 'ATX 24P'],
  ATX20_4: ['ATX 20+4', 'ATX 20+4-pin'],
  ATX12VO: ['ATX12VO', 'ATX12VO 10-pin'],
  EPS: ['eps', 'EPS12V'],
  EPS4: ['eps4', 'ATX12V 4-pin', 'CPU 4-pin'],
  EPS8: ['eps8', 'EPS 8-pin', 'EPS 8 pin', 'EPS12V 8-pin', 'CPU 8-pin'],
  EPS4_4: ['EPS 4+4', 'EPS 4+4-pin', 'CPU 4+4'],
  CPU_PCIE: ['cpu-pcie', 'CPU / PCIe', 'CPU/PCIe', 'CPU & PCI-E'],
  PCIE: ['pcie', 'PCI-E'],
  PCIE6: ['pcie6', 'PCIe 6-pin', 'PCIe 6 pin', 'PCI-E 6-pin', 'PCIe 6P'],
  PCIE8: ['pcie8', 'PCIe 8-pin', 'PCIe 8 pin', 'PCI-E 8-pin', 'PCIe 8P'],
  PCIE6_2: ['PCIe 6+2', 'PCIe 6+2-pin', 'PCI-E 6+2'],
  GPU16: ['gpu16', 'GPU 12+4', 'GPU 16-pin'],
  GPU_TWIN: 'gpu-twin',
  V12HPWR: ['12VHPWR', '12V HPWR'],
  V12_2X6: ['12V-2x6', '12V-2×6', '12V 2x6', '12V 2×6', '12V2x6', '12V2×6', '12V_2x6'],
  SATA: ['sata', 'S-ATA', 'SATA power', 'SATA 15-pin'],
  PERIPHERAL4: ['Peripheral 4-pin', 'Molex 4-pin', 'LP4'],
  FLOPPY4: ['Floppy 4-pin', 'Berg 4-pin'],
  C13: ['IEC C13', 'IEC 60320 C13', 'C13'],
  C14: ['IEC C14', 'IEC 60320 C14', 'C14'],
  C19: ['IEC C19', 'IEC 60320 C19', 'C19'],
  C20: ['IEC C20', 'IEC 60320 C20', 'C20'],
})

// Share only the 12+4 mechanical envelope and the ban on speculative elbows.
// A twin lead has a single GPU housing but two separate PSU-side terminations.
const sockets16 = new Set([PowerPlug.GPU16, PowerPlug.V12HPWR, PowerPlug.V12_2X6])
export const gpu16Socket = (type: unknown) => sockets16.has(PowerPlug.of(type) ?? '')
export function gpu16Lead(type: unknown) {
  const kind = PowerPlug.of(type)
  return sockets16.has(kind ?? '') || kind === PowerPlug.GPU_TWIN
}
