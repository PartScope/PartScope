import type {
  HardwareRole,
  FanPose,
  Triple,
  AssemblyAsset,
  AssemblyLayout,
  BuildConfig,
  Evaluation,
  HardwareProduct,
  RouteProgress,
  RouteReport,
} from '@partscope/fit/types'
import type { Group, InstancedMesh, Matrix4, Object3D, Quaternion, Vector3 } from 'three'
import type { planInstallation } from '@partscope/fit/installed-routing'
import type { lightDevice, StudioPreset, LightStorage } from './sync.ts'

export interface Motor {
  node: Object3D
  axis: Vector3
  rate: number
  base: Quaternion
}
export interface MatrixUndo {
  node: Object3D
  base: Matrix4
}
export interface LoomTrack {
  points: Vector3[]
  radius: number
}
export interface Anchors {
  center: Vector3
  contact?: Vector3
  bottom?: Vector3
  peg?: Vector3
  pegTip?: Vector3
  edge?: Vector3
  edgeTurn?: number
  plug?: Vector3
}
export interface RenderAsset extends AssemblyAsset {
  p: HardwareProduct
  rotating: boolean
  group: Group
  kit?: Group
  parts: Map<string, Object3D>
  size: Vector3
  anchors: Anchors
  fitLoop?: Exclude<AssemblyAsset['fitLoop'], boolean>
  light: ReturnType<typeof lightDevice>
  reduced: boolean
  dispose(): void
}
export type RenderAssets = Record<string, RenderAsset>
export interface LoomInput {
  result: Evaluation
  layout: AssemblyLayout
  assets: RenderAssets
  config: BuildConfig
  hide?: Set<string>
  world?: Object3D
  aux?: Object3D[]
  pump?: Group | boolean
  gpuPump?: Group | boolean
  clones?: InstancedMesh[]
  onProgress?: RouteProgress
}
export type LoomResult = Partial<ReturnType<typeof planInstallation>['meta']> & {
  pending?: Promise<boolean>
  error?: string
  hoses?: RouteReport[]
  wires?: RouteReport[]
  holder?: Group
}

export interface AssemblyDevice {
  role: string
  id: string
  name: string
  count: number
  reduced: boolean
  profile?: string
  summary?: string
  groups?: NonNullable<RenderAsset['light']>['groups']
  basis?: string
  notes?: string
}
export interface InstalledFan extends Pick<
  FanPose,
  'slot' | 'bare' | 'finish' | 'exhaust' | 'removedKeys' | 'quarter' | 'variant' | 'insert' | 'rpmOffset'
> {
  id: string
  at: Triple
  rot: number[]
  hidden: string[]
}
export interface MountedStorage {
  id: string
  role: string
  slot?: string
  position?: string
  bracket?: string
  bare?: boolean
  hidden?: string[]
  at: Triple
  trays?: string[]
}
type InstalledDetails = Required<
  Pick<LoomResult, 'fanLines' | 'fanTurns' | 'windows' | 'routingIssues' | 'wires' | 'hoses'>
>
export interface AssemblyStatus extends Omit<InstalledDetails, 'fanLines'> {
  hdr?: boolean
  fanLines: InstalledDetails['fanLines'] | []
  config: BuildConfig
  memorySeats?: AssemblyLayout['memorySeats']
  waiting: HardwareRole[]
  planned: number
  routing: boolean
  rendering?: boolean
  error?: string
  bad: HardwareRole[]
  display: HardwareRole[]
  devices: AssemblyDevice[]
  proxies: string[]
  limits: string[]
  panels: string
  hidden: string[]
  caseProfile?: string
  caseEdition?: string
  fans: InstalledFan[]
  motors: number
  drives: Partial<Record<HardwareRole, number>>
  storage: MountedStorage[]
  plates: { id: string; at: Triple; count: number; slide: number }[]
  loop?: string
  xpanderAdvice?: LoomResult['xpanderAdvice']
  screws?: ReturnType<typeof import('@partscope/fit/placement').powerScrewDepth>
  mm: (string | number)[][]
}
export interface ModelOptions {
  worker?: boolean
  compact?: boolean
  aniso?: number
  base?: string
  storage?: import('./sync.ts').LightStorage
}

import type { Input } from '../studio/input-worker.ts'
import type { InputOperations, Viewport } from '../studio/messages.ts'
import type { LedProfile, PixelProgram } from '../studio/types.ts'
import type { GaugeFrame, ScaleDisplay } from './gauge.ts'
export type AssemblyLights = StudioPreset & { screenProgram?: Partial<PixelProgram> }
export type AssemblyChoice =
  | HardwareRole
  | { role: 'gpu'; key: string }
  | { role: 'fan'; slot: string }
  | { role: 'second'; slot?: string; rack?: string; seat?: string }
export interface AssemblyActions {
  view: string
  zoom: number
  focal: number
  explode: boolean
  spin: boolean
  refs: boolean
  measure: string
  panels: string
  focus: string | undefined
  lighting: AssemblyLights
  retry: undefined
}
export type AssemblyController = {
  [K in keyof AssemblyActions]: (
    ...args: undefined extends AssemblyActions[K] ? [value?: AssemblyActions[K]] : [value: AssemblyActions[K]]
  ) => void
} & {
  sync(result: Evaluation, config: BuildConfig): void
  dispose(): void
}
export interface AssemblyInput extends AssemblyActions, InputOperations {
  init: Viewport & {
    canvas: OffscreenCanvas
    initial: AssemblyLights
    profiles: Record<string, LedProfile>
    reduce: boolean
    base: string
    probe: string
  }
  sync: { result: Evaluation; config: BuildConfig; storage: LightStorage }
}
export interface AssemblyOutput {
  ready: undefined
  error: string
  stat: { key: string; value: string }
  fail: string
  pick: AssemblyChoice
  status: Omit<AssemblyStatus, 'config'>
  routeProgress: Parameters<RouteProgress>[0]
  gauge: GaugeFrame
}
export interface AssemblyCallbacks {
  pick(choice: AssemblyChoice): void
  fail(error: string): void
  status(status: AssemblyStatus): void
  routeProgress?(config: BuildConfig, progress: AssemblyOutput['routeProgress']): void
  scale: { current: ScaleDisplay }
}
export interface AssemblyHost {
  input: Input
  storage: LightStorage
  stats: Record<string, string>
  ratio?: number
  base?: string
  probe?: string
  reduce?: boolean
}
