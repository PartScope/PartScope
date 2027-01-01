// Station documents feed both projections. A bundle is assigned after publication.
import type {
  AtlasView,
  AtlasShot,
  BoardProfile,
  BuildConfig,
  HardwareProduct,
  ModelComponent,
  ModelData,
  SkillLighting,
  Triple,
} from '@partscope/fit/types'
import type { FrameModel } from '../../engine/project-types.ts'

export type Dimensions = FrameModel['dimensions']
export type StationPart = ModelComponent & {
  label: string
  kind: string
  explode: Triple
  grade?: string
  evidenceKind?: string
}
export type View = AtlasView & { yaw?: number; joint?: number }
export type Crop = [number, number, number, number]
export interface Reference {
  path: string
  view: string
  label?: string
  crop?: Crop
  renderCrop?: Crop
}
export interface StationViews {
  top?: string | Triple
  bottom?: string | Triple
  hero?: string | Triple
  macro?: string | Triple
  macroHide?: string[]
  isolate?: boolean
  references?: string | Reference | (string | Reference)[]
  yaw?: number
  exposure?: number
  hide?: string[]
  focus?: string[]
  defaultHidden?: string[]
  port?: string
  exterior?: string[]
  insideIsExposed?: boolean
  inside?: string | Triple
  insideBack?: boolean
  anchors?: unknown
  camera?: Record<string, View>
  shots?: Record<string, AtlasShot>
}
export type Citation = [string, string, string?]
export type SourceCitation =
  string | Citation | { url?: string; note?: string; title?: string; label?: string; role?: string }
export type CatalogFields = Partial<
  Pick<
    HardwareProduct,
    | 'name'
    | 'url'
    | 'brand'
    | 'cn'
    | 'tags'
    | 'note'
    | 'specs'
    | 'chip'
    | 'socket'
    | 'form'
    | 'capacity'
    | 'bus'
    | 'cell'
    | 'memory'
    | 'pmic'
    | 'cooling'
    | 'grade'
    | 'rank'
    | 'generation'
    | 'die'
    | 'gpuModel'
    | 'diameter'
    | 'bladeDepth'
    | 'bearing'
    | 'orientation'
  >
> & {
  coBrands?: string[]
  evidence?: SourceCitation[]
  exterior?: string[]
  maker?: string
  memoryCode?: string
  bladeCount?: number
}
export type StationBoard = BoardProfile & { catalog?: CatalogFields }
export interface Gap {
  axis: string
  low: string
  high: string
  min?: number
  open?: number
}
export interface StationProduct {
  id: string
  category: string
  sku: string
  name: string
  brand: string
  model: string
  components: StationPart[]
  dimensions: Dimensions
  pcbId?: string
  scopeNote?: string
  url?: string
  revision?: string
  boardNo?: string
  variant?: string
  evidenceKind?: string
  catalog?: CatalogFields
  brandNameCN?: string
  brandWidth?: number
  coBrands?: string[]
  evidence?: SourceCitation[]
  views?: StationViews
  spin?: string[]
  shafts?: ModelData['shafts']
  modules?: NonNullable<HardwareProduct['assembly']>['inserts']
  centerShift?: Triple
  emitting?: boolean
  explodeSpace?: string
  lighting?: Omit<Partial<SkillLighting>, 'zones'> & {
    zones?: (string | { id: string })[]
    fixed?: boolean
    layout?: string
    note?: string
  }
  checks?: { label: string; note: string; ids: string[]; pass?: boolean; ok?: boolean }[]
  stock?: { license: string }[]
  clearances?: Gap[]
}
export type StationRig = NonNullable<HardwareProduct['rig']> & { surveyExamples?: BuildConfig[] }
export type BuildInput = BuildConfig & { configuration?: BuildConfig }
export type { StationSlot } from '../../engine/skill-slots.ts'
export interface RenderRecord {
  id: string
  inputTime: number
  inputBytes: number
  shots: { name: string; hdr: boolean; ibl: boolean }[]
  references?: { file: string }[]
}
export interface LensSource {
  id: string
  url?: string
  image?: string
  title: string
  owner: string
  origin?: string
  width: number
  height: number
  redistributable?: boolean
}
export interface LensMedia {
  image?: string
  localRef?: { sheet: string; index: number }
}
export type SaveMedia = (
  name: string,
  bytes: Buffer,
  source: LensSource,
) => string | LensMedia | undefined | Promise<string | LensMedia | undefined>
export type LensStudy = {
  microscopy: ReturnType<typeof import('../../engine/production/contract.ts').microType.parse>[]
  sources: (LensMedia & Partial<LensSource> & { id: string; width: number; height: number })[]
}
