import type { AtlasProfile, BoardProfile, AtlasScene, AtlasAssembly } from './board-profile.ts'
import type { ModelData } from './layout.ts'
import type {
  CoolerSurvey,
  BoardInfo,
  CpuInfo,
  MemoryInfo,
  DriveInfo,
  GpuInfo,
  CoolerInfo,
  PsuInfo,
  FanInfo,
  BayInfo,
  CardInfo,
  SupportInfo,
} from './hardware.ts'
import type { RegisteredChassis } from '@partscope/contract/chassis'
import type { FitState, CaseFit } from './fit-state.ts'
export type * from './hardware.ts'
export type * from './board-profile.ts'
export type * from './layout.ts'
export type * from './routes.ts'
export type * from './leads.ts'
export type * from './fit-state.ts'

export type CaseProfile = NonNullable<RegisteredChassis['profiles']>['options'][number]
export type CaseEdition = NonNullable<RegisteredChassis['editions']>['options'][number]
type EnvelopeKeys =
  | 'gpuH'
  | 'gpuD'
  | 'size'
  | 'formats'
  | 'maxAir'
  | 'maxPsu'
  | 'maxGpu'
  | 'fanSizes'
  | 'fanPos'
  | 'topRad'
  | 'power'
export type ChassisInfo = Pick<RegisteredChassis, EnvelopeKeys> &
  Partial<Omit<RegisteredChassis, 'fanLeads' | 'frontIO'>> & {
    // Installed drawings can use earlier connector names. SignalPlug checks each alias at wiring time.
    frontIO?: (Omit<NonNullable<RegisteredChassis['frontIO']>[number], 'type'> & { type: string })[]
    fanLeads?: Record<
      string,
      (Partial<NonNullable<RegisteredChassis['fanLeads']>[string]> & { source: string }) & {
        slot?: string
        location?: string
        owner?: string
        ampBasis?: string
        exitGrade?: string
      }
    >
    mounts?: RegisteredChassis['mounts'] & {
      psu: RegisteredChassis['mounts']['psu'] & {
        sfxFace?: { delta: Record<string, Triple>; hide?: string[]; source?: string }
      }
    }
    activeProfile?: Omit<CaseProfile, 'spec'>
    activeEdition?: CaseEdition
    caseParts?: {
      removed: (NonNullable<RegisteredChassis['removable']>[number] & { forCable?: boolean })[]
      moves: import('./layout.ts').HardwareMove[]
    }
    fanHub?: RegisteredChassis['fanHub'] & { offset?: Triple }
    markerOrigins?: Record<string, Triple>
    desc?: string
  }

export type PsuPosition = NonNullable<RegisteredChassis['mounts']['psu']['positions']>[number] & {
  seatDelta?: Triple
  adapter?: boolean
  estimatedFace?: boolean
  adapterSpec?: { bores: Pair[]; sku?: string; manual?: string; source?: string }
}
export type MountedChassis = ChassisInfo & RegisteredChassis
export type Triple = [number, number, number]
export type Pair = [number, number]
export interface Parts {
  board: BoardInfo
  cpu: CpuInfo
  memory: MemoryInfo
  drive: DriveInfo
  second: DriveInfo
  gpu: GpuInfo
  cooler: CoolerInfo
  psu: PsuInfo
  chassis: ChassisInfo
  fan: FanInfo
  bay: BayInfo
  aic: CardInfo
  support: SupportInfo
}
export type HardwareRole = keyof Parts
export type PrimaryRole = Exclude<HardwareRole, 'aic' | 'bay'>
export type Selection = Partial<Parts>
export type NewMount = Omit<MountChoice, 'key'> & { key?: string }
export type EncodedMount = [key: string, id: string, slot?: string]
export interface MountChoice {
  id: string
  key: string
  slot?: string
  bare?: boolean
  bracket?: string
  finish?: string
}
export interface FanChoice {
  id: string
  slot: string
  finish?: string
  reverse?: boolean
  bare?: boolean
  quarter?: number
  detachKeys?: boolean
  insert?: string
  variant?: string
}
export interface RotorChoice extends FanChoice {
  owner: 'gpu' | 'cooler'
  host: string
}
export interface RoutingSettings {
  targets?: Record<string, string>
  headers?: Record<string, string>
  rpm?: Record<string, string>
  windows?: Record<string, string>
  turns?: Record<string, number>
}
// Normalized builder state. Compact tuples in share links are decoded before evaluation.
export interface BuildConfig extends Partial<Record<PrimaryRole, string>> {
  finishes?: Partial<Record<PrimaryRole, string>>
  count?: number
  dimmPair?: string[]
  dimmSlot?: string
  memoryBridge?: 'off' | number
  driveSlot?: string
  secondSlot?: string
  boardCards?: Record<string, boolean>
  omitCard?: boolean
  rearMount?: string
  psuMount?: string
  riserMount?: string
  caseProfile?: string
  caseEdition?: string
  removedTrays?: string[]
  removedFans?: string[]
  slideOffsets?: [string, number][]
  hubOffset?: number[]
  sideTest?: string
  freeRoute?: boolean
  wireBend?: number
  hoseBend?: number
  gpuCable?: string
  hideWires?: boolean
  reverseFan?: boolean
  insert?: string
  rail?: string
  railOffset?: number
  flipRail?: boolean
  gpuSlot?: string
  gpuRail?: string
  gpuRailOffset?: number
  flipGpuRail?: boolean
  bareFan?: boolean
  fanSlot?: string
  fanCount?: number
  pumpTurn?: number
  coolerTurn?: number
  singleFan?: boolean
  coolerPosition?: string
  towerLifts?: Record<string, number>
  rotors?: RotorChoice[]
  fullM2?: boolean
  fans?: FanChoice[]
  gpus?: MountChoice[]
  cards?: MountChoice[]
  disks?: MountChoice[]
  adapters?: MountChoice[]
  routing?: RoutingSettings
}

export type SpecGroup = [string, ([string, string] | [string, string, number | null])[]]
export interface SurfaceFinish {
  id: string
  label: string
  swatch: string
  url?: string
  preview?: boolean
  materials: Record<string, { color?: string; metalness?: number; roughness?: number }>
}
export interface FinishTable {
  version: number
  default: string
  options: SurfaceFinish[]
}

// A legacy rig may lack fields derived from component positions and spec sheets.
// Restrict the unnormalised record to known keys and their per-category values.
type RawPart = Parts[Exclude<HardwareRole, 'chassis'>]
type KeysOf<T> = T extends unknown ? keyof T : never
type ValueOf<T, K> = T extends unknown ? (K extends keyof T ? T[K] : never) : never
export type RigFields = { [K in KeysOf<RawPart>]?: ValueOf<RawPart, K> } & { unavailable?: boolean }
export interface HardwareProduct {
  installOrder?: number
  removeILM?: boolean
  trial?: boolean
  diameter?: number | string
  bladeDepth?: number | string
  sideChecks?: Record<string, NonNullable<CaseFit['stack']>['hits']>
  specId?: string
  id: string
  brand: string
  name: string
  type: number
  cn?: string
  sku?: string
  gpuModel?: string
  bus?: string
  cooling?: string
  rank?: string
  pmic?: string
  capacity?: string
  form?: string
  cell?: string
  ctl?: string
  flash?: string
  bearing?: string
  orientation?: string
  chip?: string
  socket?: string
  cover?: string
  url?: string
  note?: string
  tags: string[]
  parts: string[][]
  specs: SpecGroup[]
  keywords?: string[]
  draft?: boolean
  _bundle: { version: string; source: string; hash?: string; geometrySha256?: string }
  rig?: { name: string; info?: RigFields; finishes?: FinishTable; example?: BuildConfig }
  chassis?: ChassisInfo
  kind?: 'cpu' | 'gpu' | 'fan' | 'ssd' | 'ram'
  family?: string
  variant?: string
  generation?: string
  grade?: string
  die?: string
  memory?: string
  drive?: {
    form: string
    key: string
    sku: string
    inferred?: boolean
    unknownControl?: boolean
    controller: string
    maker: string
    ctrlMark: string
    flashMark: string
    memory: string
    nand: string
    cell: string
    cacheMark: string
    hmb?: boolean
    dramless?: boolean
    packages: number
    mediumGb?: number
    layers?: number
    cache?: string
    visiblePackages?: number
    faces?: Pair
    channels?: number
    dies?: number
    bits?: number
    decks?: number
  }
  module?: {
    gen: number
    mark: string
    ic: string
    memory: string
    die: string
    pmic: string
    count: number
    bits: number
    ckd?: boolean
    ckdCode?: string
    spd?: string
  }
  size?: Pair | Triple
  optics?: {
    id?: string
    rev?: string
    dies?: { name: string; id: string }[]
    surfaces?: { side: string; url: string; domainMm: [number, number, number, number] }[]
  }
  assemblyUrl?: string
  kitUrl?: string
  castingUrl?: string
  inkBook?: {
    format: string
    layout: string
    product: string
    sku: string
    image: string
    width: number
    height: number
    placements: [number | string, number, number, number, number, number, number, string, string][]
    table: {
      key: string
      w: number
      h: number
      x: number
      y: number
      area: string
      letters: string[]
      count: number
    }[]
  }
  fan?: {
    id: string
    sku: string
    shape: 'sterrox' | 'vapo' | 'arctic' | 'wings' | 'infinity'
    count: number
    hub: number
    tip: number
    wall: number
    modes?: FanMode[]
    curve?: FanMode[]
    selector?: string | boolean
    radial: number
    installedDepth?: number
    operating: number
    flow: number
    pressure: number
    cable: number
    width: number
    height: number
    depth: number
    pitch: number
    reverse?: boolean
    band?: number
    pads?: number
    slideVersion?: number
    rgb?: boolean
    bearing: string
    plug: string
    motor: string
    blade: string
    family?: string
    variant?: string
  }
  recipe?: { engine: string; stock?: Record<string, string>; textures?: Record<string, string> }
  assembly?: AtlasAssembly
  checking?: boolean
  scopeNote?: string
  scene?: AtlasScene
  selector?: { selector: string; modes?: FanMode[]; operating: number; travel: number[] }
  coolerSurvey?: CoolerSurvey
  trayChecks?: Record<
    string,
    { source: string; near: NonNullable<NonNullable<FitState['case']>['traySurface']>[] }
  >
  modelUrl?: string
  fitUrl?: string
  viewerUrl?: string
  profile?: AtlasProfile | BoardProfile
  data?: ModelData
}

export type InventoryRow<R extends HardwareRole = HardwareRole> = {
  [K in R]: {
    role: K
    id: string
    name: string
    brand: string
    info: Parts[K]
    url?: string
    product?: HardwareProduct
    sub?: string
  }
}[R]
export type SelectedRows = { [K in HardwareRole]?: InventoryRow<K extends 'second' ? 'drive' : K> }
export interface Inventory {
  groups: { [K in HardwareRole]: InventoryRow<K extends 'second' ? 'drive' : K>[] }
  lookup: Map<string, InventoryRow>
  demos: ReturnType<typeof import('./demos.ts').installedDemos>
}
export type IssueLevel = 'bad' | 'check' | 'warn' | 'ok' | 'note'
export interface InstallIssue {
  level: IssueLevel
  keys: string[]
  label: string
  text: string
  url?: string
  jump?: string
  source?: string
}
export type ReportIssue = (
  level: IssueLevel,
  keys: string[],
  label: string,
  text: string,
  url?: string,
  jump?: string,
  source?: string,
) => void
export interface FitContext {
  v: Selection
  rows: SelectedRows
  fit: FitState
  unplaced: Set<string>
  config: BuildConfig
  rejectedSteps?: RejectedSteps
  add: ReportIssue
  index: Inventory
}
export interface Evaluation extends Pick<FitContext, 'v' | 'rows' | 'fit' | 'unplaced'> {
  issues: InstallIssue[]
  counts: Record<IssueLevel, number>
  missing: string[]
}

export type MemorySeats = Record<string, { center: number[]; rot: number[] }>
export type RejectedSteps = Map<string, InstallIssue[]>

export type { Retainer } from './retainers.ts'
export type { PathPiece } from './flex.ts'

export type FanMode = [string, number, number?, number?]
