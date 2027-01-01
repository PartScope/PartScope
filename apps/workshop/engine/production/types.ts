import type { z } from 'zod'
import type { Box3 } from 'three'
import type { Vector, Zone } from '../project-types.ts'
import type { planType, bindingType, familyType, sourceType, instanceType } from './contract.ts'

export type FactoryPlan = z.output<typeof planType>
export type FactoryFamily = z.output<typeof familyType>
export type FactorySource = z.output<typeof sourceType>
export type FactoryBinding = z.output<typeof bindingType>
export type FactoryInstance = z.output<typeof instanceType>
export type FactoryGauge = FactoryPlan['gauges'][number]
export interface MeasuredFace {
  position: Float32Array
  index: Uint32Array | Uint16Array | Uint8Array
  color: number[]
  metal: number
  maxMetal?: number
  spans: [number, number, number, number, string][]
}
export interface MeasuredPart {
  id: string
  primitives: MeasuredFace[]
}
export interface MeasuredAssembly {
  size: Vector
  bores: Zone[]
  places: MeasuredPart[]
}
export interface GaugeHeap extends Pick<MeasuredFace, 'index' | 'position'> {
  owner: string
  box: Box3
  gold: boolean
  conductor: boolean
  possible: boolean
}
export interface GaugeContact {
  id: string
  metal: boolean
  gold: boolean
  z: number
  depth: number
}
export type GaugeReader = ReturnType<typeof import('./gauges.ts').execute>
export interface ProbeLine {
  at: Vector
  to: Vector
  number?: string | number
  expect: 'surface' | 'conductor' | 'free' | 'body'
}
export interface ProbeHit {
  expect: ProbeLine['expect']
  number?: string | number
  depth?: number
}
export interface GaugeSpec {
  type: string
  id: string
  owner: string
  contacts: number | null
  pitch: number | null
}
export interface ProbeSpec extends GaugeSpec {
  lines: ProbeLine[]
}
export type ProbeReport = ReturnType<typeof import('./gauges.ts').verifyProbe>
export interface MemoryTestPlan {
  size: [number, number] | Vector
  thickness: number
  base: string
  assemblyDatum?: string
  parts: {
    id: string
    family: string
    x: number
    y: number
    z?: number
    lift?: number
    angle: number | string
    side: string
  }[]
  families: { id: string; footprint: string }[]
  zones: Zone[]
}
export interface M2Check extends GaugeSpec {
  pins: {
    pin: number
    face: number
    y: number
    leading: number
    width: number
    depth: number
    visibleLength: number
    length: number
  }[]
  keys: { y: number; depth: number; widths: number[] }[]
  edge?: number
  thickness?: number
  bevel?: number
  radius?: number
  land?: number[]
  rays?: number
  deviations?: { id: string; observed: number; limit: number; overlap: number; note: string }[]
}
export type Evidence = ReturnType<typeof import('./evidence.ts').checkEvidence>
export type Pattern = z.output<typeof import('./patterns.ts').patternInput>
export type SolidBody = Awaited<ReturnType<import('../stock/shape.ts').StockMesh['write']>>
export type Solids = ReturnType<typeof import('./solids.ts').solids>
export interface SolidInput {
  ctx: Evidence
  f: FactoryFamily
  p: Pattern
  lib: import('../library.ts').Library
}
export type Housing = NonNullable<Pattern['enterprise']>
export type HousingProfile<K extends Housing['profile']> = Extract<Housing, { profile: K }>
export type ArtworkBox = FactoryInstance['box']
export type StockItem = ReturnType<typeof import('../stock/registry.ts').stored>
export type Inventory = ReturnType<typeof import('./resolve.ts').searchParts>
export type SelectionMap = Map<string, { record: StockItem; entry: FactoryBinding }>
export interface GaugePlan extends MemoryTestPlan {
  backPhoto?: string | null
  parts: (MemoryTestPlan['parts'][number] & { proof?: string })[]
  families: (MemoryTestPlan['families'][number] &
    Partial<Pick<FactoryFamily, 'kind' | 'material' | 'scope' | 'size'>>)[]
  gauges: (GaugeSpec & { lines?: ProbeLine[] })[]
}
export type GaugeFixture = Pick<GaugePlan, 'size' | 'gauges'> & Partial<Omit<GaugePlan, 'size' | 'gauges'>>
export interface Measurement {
  size: [number, number] | Vector
  places: { id: string; primitives: Omit<MeasuredFace, 'spans'>[] }[]
  bores?: Zone[]
}
export type GaugeRoutine = (io: GaugeReader, g: GaugeSpec, plan: GaugePlan, offset: number) => GaugeResult
export type GaugeResult =
  | (M2Check & { rays: number })
  | ProbeReport
  | ReturnType<typeof import('./enterprise/gauge.ts').enterpriseGauge>
  | ReturnType<typeof import('./dram/gauge.ts').verifyEdge>
  | ReturnType<typeof import('./graphics/index.ts').graphicsGauge>
  | ReturnType<typeof import('./fans/gauge.ts').fansGauge>
export interface GaugeSummary {
  contacts: number | null
  rays: number
  pitch?: number | null
  thickness?: number
  mechanical?: boolean
  checks?: object | number
  keys?: object[] | number
  deviations?: M2Check['deviations']
}
export type StandardSource = { title: string; url: string; page?: number }
export interface FabricationFamily {
  scope: string
  footprint: string
  pins?: number | null
  pitch?: number | null
}
export interface FanRequest {
  product: string
  part: string
}
