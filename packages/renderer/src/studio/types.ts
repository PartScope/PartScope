import type { Photography } from './photography.ts'
import type {
  SkillLighting,
  AtlasView,
  CasePose,
  DriveInfo,
  DrivePlacement,
  HardwareProduct,
  ModelData,
  ModelComponent,
  Pair,
  SurfaceFinish,
  Triple,
} from '@partscope/fit/types'
import type * as T from 'three'

export interface LedGroup {
  id: string
  label?: string
  name?: string
  count: number | null
  layout?: string
  basis?: string
  parts?: string[]
  source?: string
  note?: string
}
export interface LedProfile {
  layoutRef?: SkillLighting
  lengths?: number[]
  location?: string
  packages?: number | null
  positions?: Triple[] | null
  controls?: string[] | null
  sources?: { title: string; url: string }[]
  basis?: string
  summary?: string
  notes?: string
  id?: string
  groups: LedGroup[]
  inks: string[]
  controller?: { modes: string[]; staticColors?: string[]; lengths?: number[] }
}
export interface LedSettings {
  mode: string
  palette?: number
  from: string
  to: string
  paint: Record<number, string>
  on: boolean
}
export interface LedPreset {
  id: string
  power: boolean
  brightness: number
  bloom: number
  speed: number
  reverse: boolean
  paused: boolean
  groups: Record<string, LedSettings>
}
export type LedPreference = Partial<Omit<LedPreset, 'groups'>> & {
  groups?: Record<string, Partial<LedSettings>>
}
export interface LedPick {
  group: string
  index?: number
}
export interface PixelDisplay {
  note?: string
  source?: string
  version: number
  rows: number
  columns: number
  materials: string[]
  panels: { columns: number; label: string; id: string; text?: string }[]
}
export interface PixelProgram {
  enabled: boolean
  brightness: number
  mode: string
  ink: string
  paused: boolean
  pausedAt?: number
  scroll: boolean
  labels: string[]
  drawing: string
}
export interface PixelSetting {
  spec: PixelDisplay
  program?: Partial<PixelProgram>
}
export interface StageLighting {
  photography?: Photography
  ao: boolean
  gi: boolean
  rgb: boolean
  ev: number
  paper: boolean
  clay: boolean
  yaw: number
  lighting: LedPreset | null
  recipe: string
  sample?: string | null
  pixelScreen?: PixelSetting | null
  identify?: LedPick | null
  suspended?: boolean
}
export type FinishMaterials = SurfaceFinish['materials']
export interface TrayUnit {
  key: string
  src: string
  product?: Pick<
    HardwareProduct,
    'id' | 'type' | 'viewerUrl' | 'modelUrl' | 'fitUrl' | 'assemblyUrl' | 'assembly' | 'rig'
  > | null
  info: DriveInfo & { fitHidden?: string[] }
  seat: DrivePlacement
}
export interface TrayInstance {
  holder: T.Group
  src: string
  displaced: string[]
  drive?: string
}
export interface TrayReport {
  ready: string[]
  drives: string[]
  displaced: string[]
  pending: number
  failed: string[]
  serial?: number
}
export interface TrayAsset {
  group: T.Object3D
  anchors: { center?: T.Vector3; plug?: T.Vector3 }
  data?: ModelData
  dispose: () => void
}
export interface TrayRequest {
  ctl: AbortController
  asset?: TrayAsset | null
}
export interface TrayContext {
  base: string
  items: Map<string, StageItem>
  draw: (interactive?: boolean) => void
  meshes: StageMesh[]
  owners: WeakMap<T.Object3D, string>
  changed: (status: TrayReport) => void
}
export interface StageMesh {
  mesh: T.Mesh
  owner: string
  original: T.Material | T.Material[]
  highlight: T.Material | T.Material[]
  trayInstance?: TrayInstance
  mark?: { partscopeMarkId?: string; partscopeMark?: string }
}
export interface StageItem {
  node: T.Object3D
  base: T.Vector3
  beforeTurn?: T.Vector3 | null
  beforeQuaternion?: T.Quaternion
  caseBounds?: { center: Triple; size: Triple }
  caseTurn?: T.Quaternion | null
  on?: boolean
  rotates?: boolean
  axis?: T.Vector3
  relativeRate?: number
  spinSign?: number
}
export type StageModel = ModelData & { dimensions: { width: number; height: number; depth: number } }
export interface StageDisplay extends Pick<ModelData, 'edition' | 'finishes' | 'lighting' | 'print'> {
  base: string
  receipt?: NonNullable<ModelData['dimensions']>['receipt']
}
export type Insets = [number, number, number, number]
export interface StagePlan extends Omit<Partial<AtlasView>, 'lit' | 'hidden'> {
  hidden?: ReadonlySet<string>
  lit?: ReadonlySet<string>
  insertOwners?: Set<string>
  joint?: number
  padding?: Insets
  resetMuted?: boolean
  casePose?: CasePose
  plate?: string
  yaw?: number
  duration?: number
  stay?: boolean
}
export interface StageActions {
  trayDrives: TrayUnit[]
  view: string
  select: string
  focus: string
  hiddenParts: Iterable<string>
  mute: string
  explode: number
  orbit: Pair
  finish: FinishMaterials | null
  impellers: null | string[] | { ids: string[]; scale?: number }
  lighting: Partial<StageLighting>
  yaw: number
  sample: string | null
  focal: number
  zoom: number
  clay: boolean
  ao: boolean
  gi: boolean
  paper: boolean
  rgb: boolean
  recipe: string
  ev: number
}
export type StageCommand =
  ['reset' | 'flip' | 'restore'] | { [K in keyof StageActions]: [K, StageActions[K]] }[keyof StageActions]
export interface StageStatus extends Pick<
  StageLighting,
  'ao' | 'gi' | 'ev' | 'rgb' | 'paper' | 'clay' | 'recipe'
> {
  modelHash?: string
  trayStatus?: TrayReport | null
  edition?: string
  loaded: boolean
  progress: string
  ibl: boolean | null
  view: string
  target: string
  amount: number
  muted: string[]
  error: string
  hdr: boolean
  rendered: boolean
}
export interface StageHit {
  id: string
  point?: T.Vector3
  clientX: number
  clientY: number
  buttons: number
}
export type StageProject = (point: Triple, id?: string, blockers?: ReadonlySet<string> | null) => Pair | null
export type Overlay = (project: StageProject, w: number, h: number, eye: T.Vector3, world: number[]) => void
export interface StageFrame {
  shifts: Record<string, Triple>
  hidden: string[]
  width: number
  height: number
  w: number
  h: number
  clip: T.Matrix4Tuple
  world: T.Matrix4Tuple
  eye: Triple
}
export interface StageRemote {
  canvas: OffscreenCanvas
  base: string
  ratio: number
  reduce: boolean
  clip: T.Matrix4
  probe?: string
  casePose?: CasePose
  covered: { id: string; origin: Triple }[]
  blockers: Set<string>
}
export interface StageOptions {
  remote?: StageRemote
  casePose?: CasePose
  pick?: (hit: StageHit) => void
  hover?: (hit: StageHit | null) => void
  frameInset?: (host: HTMLElement, target: string, staged: boolean) => Insets
  frame?: (data: StageFrame) => void
}
export type StudioRig = ReturnType<typeof import('./rgb.ts').lightRig>
export interface PrintSheet {
  model?: string
  stock?: string
  width?: number
  height?: number
}
export type StudyComponent = Pick<ModelComponent, 'id' | 'parent' | 'explode' | 'explodeWindow'>
export interface ExplodeModel {
  components: StudyComponent[]
  skill?: { explodeSpace?: string }
}
export interface StudioState {
  photography?: Photography
  ao?: boolean
  gi?: boolean
  rgb?: boolean
  ev?: number
  paper?: boolean
  clay?: boolean
  yaw?: number
  lighting?: Pick<LedPreset, 'bloom'> | null
  wifiView?: string
}
export interface StudioSettings {
  technicalView?: () => boolean
  probe?: string
  exhibit?: boolean
  mm?: boolean
  rig?: StudioRig
  m2Edge?: boolean
  cemEdge?: boolean
  shadowRadius?: number
  shadowResolution?: number
  lightScale?: number
  keyAngle?: number
  samples?: number
  msaa?: number
  exposure?: number
  accumulateShadows?: boolean
  diffuser?: T.Object3D
  finished?: () => void
  save?: (filename: string) => void
  syncLights?: () => void
  light?: (enabled: boolean, scale: number, rig?: StudioRig) => void
  motion?: {
    needsResolvedColor: boolean
    draw: (
      scene: T.Scene,
      camera: T.PerspectiveCamera | T.OrthographicCamera,
      target: T.WebGLRenderTarget,
    ) => void
  }
}
export interface FrameTrace {
  scene?: T.Scene
  renderer?: T.WebGLRenderer
  camera?: T.Camera
  capture: (
    start: number,
    index: number,
    interactive: boolean,
    render: T.WebGLRenderer['info']['render'],
    w: number,
    h: number,
  ) => void
  finish: () => void
}
