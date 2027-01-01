import type { Box3, Group, Quaternion, Vector3 } from 'three'
import type {
  MountedChassis,
  HardwareProduct,
  HardwareRole,
  FittedRotor,
  Triple,
  Evaluation,
  FanInfo,
  GpuInfo,
  CaseFit,
  BuildConfig,
  CardInfo,
  ExpansionFit,
  CardBracket,
} from './types.ts'

export type PsuMount = MountedChassis['mounts']['psu']
export type FanMount = MountedChassis['mounts']['fans'][number] & {
  quarter?: number
  locked?: boolean
  holes?: Triple[]
  rail?: boolean
}
export type BoardSeat = MountedChassis['mounts']['board'] & { postProfile?: string }
export type GpuMount = MountedChassis['mounts']['gpu']
export type RadiatorMount = NonNullable<MountedChassis['mounts']['radiators']>[number] & {
  activeStep?: number
}
export type FrontLead = NonNullable<MountedChassis['frontIO']>[number]
export type RearOption = NonNullable<MountedChassis['rearOptions']>[number]
export type BodyMove = NonNullable<RearOption['moves']>[number]
export type RiserSpec = NonNullable<GpuMount['riser']>
export type ChassisPower = NonNullable<PsuMount['positions']>[number]
export type BoardSlide = NonNullable<MountedChassis['boardSlides']>[number]
export type HardwareMove = { ids: string[]; translation: Triple; rotation?: number[]; turns?: number }
export interface ModelComponent {
  role?: string
  hotspot?: boolean
  explodeWindow?: import('./types.ts').Pair
  detail?: string
  fitHidden?: boolean
  id: string
  label?: string
  name?: string
  center: Triple
  size: Triple
  angle?: number
  side?: string
  kind?: string
  level?: string
  description?: string
  parent?: string
  explode?: Triple
  tags?: string[]
  material?: string
}
export interface ModelData {
  inserts?: import('./types.ts').AtlasAssembly['inserts']
  spin?: string[]
  shafts?: Record<string, import('./types.ts').Pair>
  atlas?: boolean
  edition?: string
  print?: { url?: string; sheets?: { model?: string; stock?: string; width?: number; height?: number }[] }
  lighting?: import('./types.ts').AtlasAssembly['lighting']
  rotors?: { ids: string[]; center: Triple; axis: Triple; rpm?: number; sign?: number }[]
  brackets?: Record<string, { url: string; replaces: string; profile: string; hide: string[] }>
  ioLayer?: import('./types.ts').IoLayer
  finishes?: Record<string, readonly (string | null)[]>
  routingContours?: import('./types.ts').BoardInfo['routingContours']
  skill?: {
    hide?: string[]
    explodeSpace?: string
    emitting?: boolean
    category?: string
    lighting?: SkillLighting
    defaultHidden?: string[]
    boardPoses?: {
      sockets?: Record<string, { covered?: { hidden?: string[] }; detail?: { hidden?: string[] } }>
    }
  }
  components: ModelComponent[]
  dimensions?: {
    receipt?: NonNullable<import('./types.ts').AtlasAssembly['receipt']>
    unit?: string
    width?: number
    height?: number
    depth?: number
  }
  model?: string
  hash?: string
  id?: string
  version?: string
  category?: string
  assetId?: string
  sku?: string
  name?: string
}
export interface ModelProfile {
  drives?: {
    name: string
    origin?: Triple
    axis?: Triple | import('./types.ts').Pair
    normal?: Triple
    cover?: string
    coverParts?: string[]
    hideByLength?: Record<number, string[]>
    moveByLength?: Record<number, string[]>
    postLength?: number
  }[]
  targets?: Record<string, string>
  pcbId?: string
  parts?: { id: string; label?: string; members?: string[] }[]
  shots?: Record<string, { main?: { hidden?: string[] } }>
}
export interface AssemblyAsset {
  size?: Vector3
  fitLoop?: boolean | null | RadiatorDisplay
  anchors?: {
    center?: Vector3
    plug?: Vector3
    edgeTurn?: number
    pegTip?: Vector3 | Triple | boolean
    peg?: Vector3 | Triple | boolean
  }
  parts?: ReadonlyMap<string, unknown>
  data?: ModelData
  profile?: ModelProfile
  p?: HardwareProduct
  group?: Group
  bounds?: Box3
}
export type AssemblyAssets = Record<string, AssemblyAsset>
export type BoardFrame = ReturnType<typeof import('./placement.ts').boardFrame>
export interface Pose {
  memoryIds?: string[]
  module?: number
  memoryBridge?: boolean
  box?: import('./types.ts').Bounds
  owner?: string
  host?: string
  moving?: string[]
  lift?: number
  pressureTabs?: ReturnType<typeof import('./cpu-seat.ts').loadPlateSeat>
  center?: Vector3
  shift?: Vector3
  rot?: Quaternion
  scale?: Vector3
  ref?: boolean
  assetKey?: string
  slot?: string
  datum?: Vector3
  roof?: Vector3
  hide?: string[]
  size?: Triple
  bank?: string
  first?: number
  span?: number
  bracket?: string | CardBracket | null
  trays?: { members: string[]; key: string; shift: Vector3 }[]
  bare?: boolean
  face?: string
  loopDatum?: Triple
  location?: string
  mechanical?: number
}
export interface FanPose extends Pose {
  info?: FanInfo
  owner?: string
  host?: string
  finish?: string
  variant?: string
  exhaust?: boolean
  bare?: boolean
  insert?: string
  quarter?: number
  removedKeys?: string[]
  rpmOffset?: number
}
export interface GpuPose extends Pose {
  info?: GpuInfo
  bracket?: string
}
export type AssemblyPlan = Partial<Record<Exclude<HardwareRole, 'gpu' | 'aic' | 'fan'>, Pose[]>> & {
  hostSocket?: ExpansionFit['hostSocket']
  accessories?: ExpansionFit['accessories']
  gpu?: GpuPose[]
  fan?: FanPose[]
  aic?: (Pose & { info?: CardInfo; bracket?: CardBracket | null })[]
}
export interface AssemblyLayout {
  routedCaps?: string[]
  plan: AssemblyPlan
  hidden: Set<string>
  b?: BoardFrame | null
  center?: Vector3
  dims?: (Pose & { id: string; frame?: boolean })[]
  freeRoute?: boolean
  standby?: string[]
  boardMoves?: { ids: string[]; delta: Triple }[]
  memorySeats?: ReturnType<typeof import('./memory-bridge.ts').memoryMeasurements>
  expansionParts?: string[]
  psuHidden?: string[]
  riserParts?: string[]
  swaps?: FittedRotor[]
}
export interface CardPose {
  at: Triple
  corner: Triple
  axes: [Triple, Triple, Triple]
  size?: Triple
  depth?: number
}
export interface AssembledBuild extends Evaluation, AssemblyLayout {
  config: BuildConfig
}
export type CaseFanCheck = Pick<
  import('./types.ts').FitContext,
  'v' | 'rows' | 'fit' | 'config' | 'add' | 'unplaced'
> & { c: CaseFit; details: ReturnType<typeof import('./case-fit.ts').coolerParts> | null; quarter?: number }

export type RearReceiver = NonNullable<GpuMount['receiver']>
export type RearPlate = NonNullable<GpuInfo['rearPlate']>
export interface GpuWindows {
  slots: number
  covers?: string[][]
  firstPosition?: number
  lowProfile?: boolean
  receiver?: RearReceiver
  maxGpu?: number
  maxLength?: number
  at?: Triple
  gpuD?: number
  gpuH?: number
}
export type GpuBasis = Pick<CardPose, 'at' | 'axes'>

export type GpuObstruction = NonNullable<GpuMount['obstructions']>[number]

export interface BayDistance {
  gpu: string
  other?: string
  gap: number
}
export interface BayReport {
  axis: Triple
  nominalGap: number
  bayLeft: number
  toWall: number
  tolerance: number
  divider?: BayDistance & { edge: number }
  shell?: BayDistance & { edge: number }
  port?: BayDistance
}
export interface SkillLighting {
  zones: { id: string }[]
  location?: string
  groupName?: string
  shape?: string
  inks?: string[]
  sources?: { title: string; url: string }[]
  basis?: string
  summary?: string
  notes?: string
  controller?: { modes: string[] }
  strips?: { count: number; owners: string[]; path: Triple[] }[]
}

export interface RadiatorDisplay {
  (
    place: { center: Vector3; rot: import('three').Quaternion; roof: Vector3 },
    space?: import('./types.ts').RoutingWorld,
    maxBendDegPer10?: number,
  ): import('./routes.ts').RouteReport[]
  reset(): void
}
