import type { Vector } from '../../project-types.ts'
import type { StandardSource, GaugeReader, GaugeContact, GaugeSpec } from '../types.ts'

export type FanTool = ReturnType<typeof import('./tooling.ts').dieTool>
export interface RotorForm {
  shape: string
  count: number
  hub: number
  tip: number
  section: number[]
  blade: string
  label: string
  printDiameter?: number
  profile?: number[][]
  hoop?: number[]
  reverse?: boolean
  stations?: number
  relief?: (r: number, u: number, side: number) => number
  bell?: (tool: FanTool, form: RotorForm) => void
}
export type CageForm = (typeof import('./assembly.ts').forms)[keyof typeof import('./assembly.ts').forms]
export interface FanStock {
  id: string
  title: string
  version: string
  footprint: string
  group: 'fan'
  mount: 'other'
  scope: 'common'
  mpn: string[]
  mechanical: true
  pins: null
  pitch: null
  size: Vector
  at: Vector
  role: string
  shape: 'noctua' | 'arctic' | 'infinity' | 'wings'
  side: 'front' | 'back'
  spin: boolean
  sources: StandardSource[]
  note: string
}
export type FanChecks = {
  radialMm: number[]
  axialMm: number[]
  bolts?: { pitch: number; minimumBore: number; flanges: number }
  tipClearance?: number
  sweepReferenceRadii?: number[]
  closedHoop?: boolean
  outerFace?: string
  duct?: number
  rippleCycles?: number
  blades?: number
  struts?: number
  screwPitch?: number
  bore?: number
  truncated?: boolean
  mode?: string
  steps?: number
  mount?: {
    shape: string
    nominalScrewSpacing: number
    measuredSlotWidth: number
    measuredSlotHeight: number
  }
  visualGoldLands?: number
  sprungTips?: number
  slideStrokeEstimate?: number
  openings?: { frame: number; powerModule: number }
  projection?: number
  airflow?: string
  curvedBraces?: number
  surface?: string
  opticalLayers?: number
  lightGuides?: number
  facing?: string[]
} & Partial<Record<`blades@${number}` | `struts@${number}`, number>>
export interface FanProbe {
  entry: FanStock
  g: GaugeSpec
  io: GaugeReader
  bounds: [number, number, number, number]
  checks: FanChecks
  ox: number
  oy: number
  oz: number
  probe: (x: number, y: number, a?: number, b?: number) => GaugeContact | undefined
  match: (x: number, y: number, a: number, b: number) => boolean
  scan: (a: number, r: number, z0: number, z1: number) => boolean
}
