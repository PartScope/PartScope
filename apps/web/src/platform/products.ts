import type { OpticsRecord } from '../features/atlas/assembly-catalog.ts'
import type { PrintAssembly } from '../features/atlas/PrintReview.tsx'
import type { PackagePlate } from '../features/atlas/PackageCompare.tsx'
import type { PowerModel } from '../features/atlas/power/routes.ts'
import type {
  HardwareProduct,
  ProfilePart,
  AtlasScene,
  ModelData,
  AtlasAssembly,
  RigFields,
  ChassisInfo,
} from '@partscope/fit/types'
import type { LedProfile } from '@partscope/renderer/studio/types'
import { categories } from '@partscope/contract/client'

type Fields = Record<string, unknown>
export const isRecord = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const strings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x: unknown) => typeof x === 'string')
const optionalText = (v: unknown): v is string | undefined => v === undefined || typeof v === 'string'
type Specification = [string, ([string, string] | [string, string, number | null])[]]
function specification(group: unknown): group is Specification {
  if (!Array.isArray(group) || group.length !== 2 || typeof group[0] !== 'string' || !Array.isArray(group[1]))
    return false
  return group[1].every(
    (row: unknown) =>
      Array.isArray(row) &&
      typeof row[0] === 'string' &&
      typeof row[1] === 'string' &&
      (row.length === 2 || (row.length === 3 && (row[2] === null || Number.isInteger(row[2])))),
  )
}

export type CustomMark = { src: string; cn?: string; width?: number; tone?: string }
export type ModelInsert = {
  label?: string
  default: string
  options: { id: string; label: string; ids: string[] }[]
}
export type ProductDetail = ProfilePart & {
  part?: string
  name?: string
  sourceText?: string
  gradeText?: string
  provisional?: boolean
}
export type DieInfo = {
  id: string
  name: string
  area?: string
  part?: number
  relationship?: string
  kind?: string
  architecture?: boolean
  subtitle?: string
  die?: string
}
export type OpticalIndex = {
  dies?: DieInfo[]
  receipt?: {
    gauges?: NonNullable<AtlasAssembly['receipt']>['gauges']
    deviations?: { note: string; overlap: number }[]
  }
}
export type IndexedProduct = HardwareProduct & {
  _bundle: HardwareProduct['_bundle'] & { scope?: string; notice?: string; adapter?: string }
  rig?: NonNullable<HardwareProduct['rig']> & {
    info?: RigFields & { fanKits?: ChassisInfo['fanKits']; pixelDisplay?: ChassisInfo['pixelDisplay'] }
  }
  lightDefinition?: LedProfile
  installOrder?: number
  evidence?: [string, string, string?][]
  power?: PowerModel
  sample?: string
  modelReview?: {
    inside?: string
    parts: number
    grades: { observed?: number; verified?: number; inferred?: number }
    highlight: string
    limit: string
  }
  verification?: { retrieved: string; details: { label: string; value: string }[]; sourceHash: string }
  release?: { type: string; revision: number; references: number; screens: number; models: number }
  insights?: [number, string, string, string | null][]
  sourceLabel?: string
  scripted?: boolean
  study?: OpticsRecord
  opticsUrl?: string
  ink?: Record<string, string>
  optics?: NonNullable<HardwareProduct['optics']> & OpticalIndex
  density?: string
  maker?: string
  memoryCode?: string
  bladeCount?: number
  stack?: number
  deck?: number
  buses?: number
  rear?: number
  partIds?: number[]
  partSets?: { name: string; stock?: string; root: number; indices: number[]; banks?: [string, number[]][] }[]
  spin?: string[]
  rotating?: boolean
  rotorViews?: number[]
  insideBack?: boolean
  targets?: Record<string, number>
  chipLayout?: {
    view: string
    bounds: string
    marks: [number, number | boolean, number, number, number, number, number?][]
  }
  module?: NonNullable<HardwareProduct['module']> & {
    packMark?: string
    memoryId?: string
    ranks?: number
    powerMark?: string
    hub?: string
    rate?: number
    cl?: number
    unit?: string
    sku?: string
    approx?: boolean
  }
  drive?: NonNullable<HardwareProduct['drive']> & {
    packager?: string
    vacancies?: number
    otherSites?: number
    empty?: number
    hybrid?: boolean
    aux?: string
    sample?: string
  }
  coBrands?: string[]
  brandMark?: CustomMark
  assembly?: AtlasAssembly &
    PrintAssembly &
    OpticalIndex & {
      coverage?: string
      exterior?: boolean
      interior?: boolean
      rev?: string | number
      missing?: { name: string; reason: string }[]
    }
  detail?: ProductDetail[]
  scene?: AtlasScene & { shellOff?: { ids: string[]; stockLength?: number; length: number; note?: string } }
  data?: ModelData & {
    inserts?: ModelInsert
    skill?: NonNullable<ModelData['skill']> & { packages?: PackagePlate[]; focus?: string[] }
    rotors?: (NonNullable<ModelData['rotors']>[number] & { module?: string })[]
  }
}
function ledProfile(value: unknown): value is LedProfile {
  return (
    isRecord(value) &&
    strings(value.inks) &&
    Array.isArray(value.groups) &&
    value.groups.every(
      (g: unknown) =>
        isRecord(g) && typeof g.id === 'string' && (g.count === null || typeof g.count === 'number'),
    )
  )
}

// Validate the search index and the shared light registry at the catalog boundary.
function isProduct(p: unknown): p is IndexedProduct {
  if (!isRecord(p) || !isRecord(p._bundle)) return false
  const optics = p.optics
  if (
    optics !== undefined &&
    (!isRecord(optics) ||
      (optics.dies !== undefined &&
        !(
          Array.isArray(optics.dies) &&
          optics.dies.every(
            (die: unknown) => isRecord(die) && typeof die.name === 'string' && typeof die.id === 'string',
          )
        )))
  )
    return false
  return (
    typeof p.id === 'string' &&
    typeof p.name === 'string' &&
    typeof p.brand === 'string' &&
    typeof p.type === 'number' &&
    Number.isInteger(p.type) &&
    p.type >= 0 &&
    p.type < categories.length &&
    optionalText(p.cn) &&
    strings(p.tags) &&
    (p.keywords === undefined || strings(p.keywords)) &&
    typeof p._bundle.version === 'string' &&
    typeof p._bundle.source === 'string' &&
    (p.lightDefinition === undefined || ledProfile(p.lightDefinition)) &&
    Array.isArray(p.parts) &&
    p.parts.every(strings) &&
    Array.isArray(p.specs) &&
    p.specs.every(specification)
  )
}
export function indexable(rows: unknown): IndexedProduct[] {
  if (!Array.isArray(rows) || !rows.every(isProduct)) throw Error('Invalid model catalog entry')
  return rows
}
