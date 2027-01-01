import type {
  Bounds,
  InventoryRow,
  MountChoice,
  RotorChoice,
  FanChoice,
  FanSite,
  FanInfo,
  GpuInfo,
  DiskSlot,
  CardDrive,
  ExpansionSlot,
  SlotSeat,
  BoardInfo,
  ChassisInfo,
  Rotor,
  RearOption,
  CardPose,
  HardwareMove,
  RiserSpec,
  Triple,
  Pair,
  FanMount,
  PsuPosition,
  ContactSample,
  CardBracket,
  GpuObstruction,
  BayReport,
  RadiatorMount,
  RadiatorFan,
  RadiatorSample,
  ClearanceSample,
  CardInfo,
} from './types.ts'

export interface FittedSlot extends ExpansionSlot {
  laneNote?: string
  disabled?: string
  bank?: string
  seat?: SlotSeat
  clearanceOccupied?: string[]
}
export interface FittedDisk {
  link: string
  manual: boolean
  slot: DrivePort
  split?: boolean
  width?: number
}
export interface GpuClearance {
  length?: number
  width?: number
  thickness?: number
  heightWithCable?: number
  removed: GpuObstruction[]
}
export interface GpuFeed {
  up?: Triple
  boundary?: string
  at?: Triple
  distance?: number
  end?: Triple
}

export interface FitState {
  rigidContacts?: ({ key: string; peer: string } & NonNullable<
    ReturnType<typeof import('./rigid-guard.ts').witness>
  >)[]
  rearConnectors?: import('./rear-connectors.ts').RearReport
  support?: { surface: string; base: Triple; box: Bounds; rise: number; delta: number }
  fixedContact?: (ContactSample & { key: string; mating: boolean })[]
  removeILM?: boolean
  pegWidth?: number | null
  removeSocketClips?: boolean
  coolerTurn?: number
  expansion: ExpansionFit
  storage: StorageFit
  drive?: FittedDisk
  extension?: {
    name?: string
    mode?: string
    uses?: string[]
    omitted?: boolean
    hits?: string[]
    coolerHits?: string[]
    intrusion?: number
    coolerCheck?: string
    coolerClear?: boolean
    otherHits?: string[]
    coolerGap?: number
    span?: number[][]
  }
  count: number
  bios?: string | null
  dimm?: string[]
  raise?: number
  air?: number
  boardMatch?: {
    covered?: string[]
    fits: boolean
    trial: boolean
    postError?: number
    rear?: number
    trayGap?: number
  }
  airMargin?: number
  gpuMargin?: number
  gpuCable?: { demand: number; supplied: number | null; ports?: number; shared: boolean; need8: number }
  base?: number
  budget?: number
  case?: CaseFit
  insert?: {
    id: string
    label: string
    ids: string[]
    height: number
    size?: Triple
    offset?: Triple
    zones?: { id: string; min: Triple; max: Triple }[]
  }
  rotors?: FittedRotor[]
  coolerAuto?: boolean
  ramMargin?: number
  dimmHeight?: number
  useBackplate?: boolean
  backplateGap?: number
  coolerMemory?: {
    id: string
    gap: number
    host?: string
    part?: string
    span: number[][]
    intersections?: { part: string; host: string; name: string; min: Triple; max: Triple }[]
  }[]
  intersections?: { host: string; name: string; part: string; min: Triple; max: Triple; key: string }[]
  inspectClash?: boolean
  second?: FittedDisk
  fanSet?: SelectedFan[]
  pairSlots?: string[][]
  memoryBridge?: MemoryBridge
  otherSlot?: boolean
  singleSlots?: string[]
  coolerAutoClearance?: boolean
  pumpAutoClearance?: boolean
  pumpTurn?: number
}

export type GpuSeatFit = CardPose & {
  face?: string
  label?: string
  cardKey?: string
  capacity: number
  depth?: number
  hostError?: number
  hostAt?: Triple
}
export type RiserFit = GpuSeatFit & {
  url?: string
  note?: string
  id?: string
  owner: string
  face: string
  host: RiserSpec['host']
  gen: number
  lanes: number
  ribbon?: string
  moves?: HardwareMove[]
  firstSlot: number
  fold?: string
  label?: string
  hide?: string[]
  show?: string[]
}
export interface CaseFit {
  stockFanGaps?: (Omit<ClearanceSample, 'intersections'> & { role: string; seat: string; label: string })[]
  gpuRadiatorGap?: RadiatorSample
  radiatorGap?: RadiatorSample
  coolerInsert?: string
  outletSpace?: { axis: Triple; required: number; upperBound: number }
  accessories?: ExpansionFit['accessories']
  activeProfile?: ChassisInfo['activeProfile']
  accessoryMoves?: HardwareMove[]
  boardSlides?: ReturnType<typeof import('./case-adjustments.ts').boardSlideMoves>
  riser?: RiserFit
  rearDirect?: GpuSeatFit
  swapFan?: boolean
  gpuBracket?: string
  gpuRemovals?: GpuClearance['removed']
  origin: Triple
  fans: FanPlacement[]
  metrics: { label: string; key: string; used: number; limit: number; free: number; comment?: string }[]
  powerMount?: PsuPosition
  gpus: GpuPlacement[]
  psu?: SupplyPlacement
  posts?: NonNullable<ReturnType<typeof import('./board-posts.ts').registerStandoffs>>
  error?: number
  rearOffset?: number
  trayGap?: number
  psuGap?: number
  psuGapAxis?: string
  nearestPart?: string
  cooler?: Bounds
  airLimit?: number
  rearLocks?: Record<string, NonNullable<ReturnType<typeof import('./pcie.ts').plateRegistrationAt>>>
  firstSlot?: number
  gpu?: Bounds
  gpuFeed?: GpuFeed
  traySurface?: { frame: string; part: string; gap: number; trayPoint: Triple; partPoint: Triple }
  boardPsuAxis?: string
  boardPsuGap?: number
  boardPsuSpan?: number[][]
  cableGap?: number
  stack?: {
    single?: boolean
    sample: { id: string; span: number; size: Triple; name: string; url: string }
    owner: string
    box: Bounds
    bank: Bounds
    depth: number
    fan: number
    key: string
    surveyed?: boolean
    hits: {
      id?: string
      name: string
      clip?: { min: Triple; max: Triple; point?: Triple }
      flexible?: boolean
    }[]
    spacer?: boolean
    limit?: number
    summary?: string
    mismatch?: number
  }
  psuOverlap?: number
  coolerZones?: { id: string; label?: string; min: Triple; max: Triple }[]
  coldPlate?: Triple
  removeSideBracket?: boolean
  coolerPsuGap?: number
  rear?: RearOption
  gpuClearance?: GpuClearance
  removedFans?: string[]
  loopFit?: LoopFit
  loop?: MountedRadiator
  gpuPsuGap?: number
  gpuLoopFit?: LoopFit
  gpuLoop?: MountedRadiator
}

export interface ExpansionFit {
  oriented?: MountedGpu
  ribbon?: { owner: string; window: number; front: number; rear: number; bend: number; tight?: boolean }
  riser?: NonNullable<ChassisInfo['mounts']>['gpu']['riser']
  boardUrl?: string
  boardGen?: number
  gpuShare?: string[]
  boardKey: string
  boardSha256?: string
  slots: FittedSlot[]
  cards: MountedCard[]
  gpus: MountedGpu[]
  occupied: { side?: string; key: string; name: string; position: number }[]
  firstPosition: number
  capacity?: number
  lowProfile?: boolean
  bracketProfile?: string
  orientedProfile?: string
  maxLength?: number
  deep: boolean
  gpu?: MountedGpu
  accessories: (NonNullable<BoardInfo['extensions']>[number] & {
    requested: boolean
    omitted: boolean
    place: boolean
    reason?: string | false
    location?: string
    first?: number
    span: number
    uses?: MountedDrive[]
  })[]
  panelZ?: number
  direct?: RiserSpec['direct']
  hostSocket?: FittedSlot
}

export interface StorageFit {
  units: MountedDrive[]
  positions: StoragePosition[]
  adapters: MountedRack[]
  catalog: RackSpec[]
  budget: { label: string; used: number; max: number | null; level: string }[]
  banks: {
    key: string
    bank: string
    label: string
    drives: string[]
    lanes: number
    max: number
    shortage: boolean
  }[]
  drivePower: number
}

export type CaseBay = NonNullable<ChassisInfo['storage']>['bays'][number]
export type DrivePort = DiskSlot | (CardDrive & { card: string; name: string; gpu?: boolean })
export interface StoragePosition {
  alternatives?: string[]
  tailNote?: string
  donor?: NonNullable<CaseBay['donors']>[number]
  donors?: CaseBay['donors']
  allow?: string[]
  excludedBy?: string[]
  id: string
  label: string
  group: string
  formats: (number | string)[]
  m2?: DrivePort
  location?: string
  disabled?: string
  taken?: string
  by?: string
  blocked?: string
  conflicts?: string[]
  owner?: string
  note?: string
  side?: boolean
  maxHeight?: number
  maxDepth?: number
  placements?: CaseBay['placements']
  fanSlots?: string[]
  rails?: string[]
  card?: string
  external?: boolean
  stack?: string
  order?: number
  pitch?: number
  aperture?: number
  bridge?: string
  maxWidth?: number
  cooling?: { label: string; parts: (Bounds & { label?: string })[] }[]
  blockedBy?: string
  front?: { at: Triple; height: number }
  rack?: string
  parent?: string
  bus?: string[]
  tray?: CardDrive | NonNullable<RackSpec['trays']>[number]
  bank?: { id?: string; label?: string; lanes?: number }
  heights?: number[]
  bridgeParts?: string[]
  bridgeNote?: string
}

export interface DrivePlacement {
  m2?: boolean
  dock?: Triple
  travel?: number
  members?: string[]
  id?: string
  card?: string
  fastener?: { code: string; thread: string; length: number; stack: number }
  refDepth?: number
  overhang?: Record<string, number>
  owner?: string
  at?: Triple
  along?: Triple
  normal?: Triple
  hide?: string[]
  show?: string[]
  rack?: string
  tray?: CardDrive | NonNullable<RackSpec['trays']>[number]
  part?: string
}

export type SelectedDrive = MountedDrive & { row: InventoryRow<'drive'> }
export interface MountedDrive {
  key: string
  role: 'drive' | 'second'
  choice: MountChoice
  row: InventoryRow<'drive'> | null
  m2?: FittedDisk
  position?: string
  label?: string | null
  link?: string
  install?: string
  reason?: string
  place?: DrivePlacement
  dimensions?: Triple
}

export interface MountedRack {
  key: string
  id: string
  slot?: string
  spec?: RackSpec
  label: string
  parent?: string
  reason?: string
  slots?: string[]
  place?: { owner?: string; at?: Triple; along?: Triple; normal?: Triple; hide?: string[]; show?: string[] }
  install?: string
  frontGap?: number
}

export interface RackSpec {
  span?: number
  output: string
  depth?: number
  height?: number
  width?: number
  face?: { at: Triple; along?: Triple; normal?: Triple }
  trays?: {
    id?: string
    label?: string
    at: Triple
    along: Triple
    normal: Triple
    maxHeight: number
    maxDepth?: number
    bus: string[]
    bank?: string
    note?: string
    travel?: number
    members?: string[]
    hide?: string[]
    format?: string
    heights?: number[]
    dock?: Triple
    heightsByForm?: Record<string, number[]>
  }[]
  banks?: { id: string; label: string; lanes: number; at?: Triple; out?: Triple; up?: Triple }[]
  power?: { type: string; count: number; at?: Triple; out?: Triple; up?: Triple }[]
  note?: string
  fitHidden?: string[]
  rotors?: Rotor[]
  mount?: { sideHoles: number[][]; fanHoles: number[][]; inlet: Triple; notes: string }
  id: string
  name: string
  model: string
  url?: string
  input: string
  external?: boolean
  labels?: string[]
  heights: number[]
  row?: InventoryRow<'bay'>
  bus?: string[]
  side?: boolean
  molex?: number
}

export interface MountedCard {
  insertion?: MountedGpu['insertion']
  info?: CardInfo
  bracket?: CardBracket | null
  bare?: boolean
  key: string
  id: string
  slot?: string
  row?: InventoryRow<'aic'> | null
  reason?: string
  socket?: FittedSlot
  first?: number
  span?: number
  place?: boolean
  link?: string
  lanes?: number
  gen?: number
}

export interface MountedGpu {
  slot?: string
  insertion?: { depth?: number; lift?: number; blocked?: boolean }
  key: string
  id: string
  row?: InventoryRow<'gpu'>
  info?: GpuInfo
  assetKey: string
  place: boolean
  socket?: FittedSlot
  bank?: string
  position?: number
  first?: number
  span?: number
  bracket?: string
  lanes?: number
  gen?: number
  link?: string
  reason?: string
}

export interface GpuPlacement {
  info?: GpuInfo
  powerBay?: BayReport
  gpuBracket?: string
  backBoxes?: (Bounds & { label?: string; id: string })[]
  insertion?: number
  key: string
  assetKey: string
  bank: string
  position: number
  location?: string
  first: number
  firstSlot: number
  span: number
  gpuClearance?: GpuClearance
  gpuMargin?: number
  gpu?: Bounds
  gpuFeed?: GpuFeed
  cableGap?: number
  gpuPsuGap?: number
}

export interface FanPlacement extends FanMount {
  variant?: string
  rpmOffset?: number
  removedKeys?: string[]
  insert?: string
  exclusiveSize?: boolean
  extent: Triple
  center: Triple
  hub: Triple
  exhaust: boolean
  box: Bounds
  installed?: string[]
  installedThickness?: number
  reducesGpuThickness?: boolean
  quarter?: number
  device?: string
  bare?: boolean
  info?: FanInfo
  proxy?: boolean
  assetKey?: string
  hide?: string[]
}

export interface SupplyPlacement {
  center: Triple
  axes: [Triple, Triple, Triple]
  size: Triple
  box: Bounds
}

export interface FittedRotor {
  off?: boolean
  hide?: string[]
  owner: RotorChoice['owner']
  site: FanSite | undefined
  choice: RotorChoice
  row?: InventoryRow<'fan'>
  assetKey: string
  info?: FanInfo
  depth?: number
  guard?: number
  mount?: FanSite
  removedKeys?: string[]
  hub?: Triple
  center?: Triple
  inlet?: Triple
  up?: Triple
  outward?: boolean
  zone?: { id: string; label: string; role: string; min: Triple; max: Triple }
  verified?: boolean
  note?: string
  reason?: string
}

export interface SelectedFan {
  choice: FanChoice
  row?: InventoryRow<'fan'>
  info?: FanInfo
  notice?: string
  blocked?: boolean
  reason?: string
}

export type FanSupport = { grip: number; core: number; selected: number[]; hideScrews: string[] }
export interface LoopFit {
  ok: boolean
  at?: Triple
  slide?: number
  ranges: Pair[]
  screws?: { id: number; owner: string; slot: number; clearance: number; at: Triple; grip?: number }[]
  into?: Triple
  sheet?: number
  depth?: number
  fastener?: {
    major: number
    shaft: number
    head: number
    height: number
    insert: number
    length?: number
    grade?: string
  }
  grade?: string
  tipGap?: number
  headGap?: number
  clearance?: number
  reason?: string
  suggested?: number
  fanSupport?: FanSupport
  clamp?: { min: number; max: number; total: number }
  washer?: NonNullable<RadiatorMount['carrier']>['washer']
  fanSets?: {
    fastener: NonNullable<RadiatorFan['fastener']>
    depth: number
    sheet: number
    screws: { at: Triple }[]
    into: Triple
  }[]
  sandwich?: RadiatorMount['sandwich']
  blockedBy?: string
}
export type MountResult = LoopFit &
  (
    | { ok: false; reason: string }
    | { ok: true; at: Triple; slide: number; screws: NonNullable<LoopFit['screws']>; into: Triple }
  )

export interface MountedRadiator {
  id: string
  conversion?: { removed: string[]; slots: string[] }
  fixture: MountResult
  step?: { seated: boolean; thin: boolean; minFan: number; gap: number }
  fanAxes?: [Triple, Triple, Triple]
  fanAt?: Triple
  fanGap?: number
  moves?: RadiatorMount['moves']
  railGroup?: string
  railFace?: string
  inspect?: NonNullable<RadiatorMount['carrier']>['inspect']
  steps?: NonNullable<RadiatorMount['carrier']>['steps']
  hide?: string[]
  retain?: string[]
  label: string
  at: Triple
  into: Triple
  along: Triple
  owner: string
  axes: [Triple, Triple, Triple]
  center: Triple
  size: Triple
  box: Bounds
  solids: { label: string; min: Triple; max: Triple }[]
  fanIds: string[]
  flip: boolean
  ports: { to: Triple; toAxis: Triple; collar: Bounds[] }[]
}

export interface MemoryBridge {
  active: boolean
  options: {
    index: number
    offset: number
    slots?: number[]
    margin?: number
    box: { label: string; min: Triple; max: Triple }
    hits: string[]
    gap: number
    distance: number
  }[]
  height: number
  order?: number[]
  pitch?: number
  selected?: {
    index: number
    offset: number
    slots?: number[]
    margin?: number
    box: { label: string; min: Triple; max: Triple }
    hits: string[]
    gap: number
    distance: number
  }
  estimated?: boolean
  boxes?: { label: string; min: Triple; max: Triple }[]
  reason?: string
  removed?: string[]
  pending?: boolean
}
