import type { Triple, Pair, ChassisInfo, BuildConfig, FanWiring, ModelComponent } from './types.ts'
import type { Matrix4, Vector3 } from 'three'
import type { OBB } from 'three/addons/math/OBB.js'
import type { FlexPath, PathPiece } from './flex.ts'
import type { Bounds } from './hardware.ts'

export interface TrayChannel extends WireGate {
  depth: number
}
export interface RouteGuide extends Omit<RoutePattern, 'via'> {
  via: (WayPoint & { toLocal: Matrix4; toWorld: Matrix4 })[]
}
export interface RouteScene extends Omit<RoutingWorld, 'obstacles' | 'bounds'> {
  obstacles: Barrier[]
  bounds: Bounds | null
  separateWires: boolean
  bank?: boolean
}
export interface BendSkeleton {
  path: FlexPath
  control: Vector3[]
  radius: number
  turn: number
  joint?: Junction
}
export interface Capsule {
  a: Vector3
  b: Vector3
  arc: PathPiece | null
  u: Vector3
  flat: Vector3 | null
  r: number
  s: number
  t: number
}
export type Requests = (RouteSpec | null)[]
export type SelectedRoutes = Map<number, RouteCandidate>
export type CheckRoute = (s: RouteSpec, points: Vector3[]) => RouteCandidate | undefined
export type RouteProgress = (e: {
  phase: string
  done: number
  total: number
  unavailable: number
  missingPorts: number
  missingDrives: number
}) => void
export type UpdateProgress = (phase: string, done?: number) => void
export interface Strand {
  tag?: string | number
  stationary?: boolean
  id: number
  line: number
  j: number
  p: Triple[]
  r: number
  h: Wire
  arc: Float64Array
  L: number
  bundle: number
  fixed?: Uint8Array
  R?: number
  dx?: Float64Array
  mass?: Float64Array
}
export type Separation = (a: RouteCandidate, b: RouteCandidate) => number
export type GradeRoute = (curve: BendSkeleton | null) => void
export interface Conductor {
  p: Triple[]
  r: number
  lead?: Triple
  tail?: Triple
}
export interface SampledPath {
  isLineCurve3?: boolean
  getSpacedPoints: (count: number) => Vector3[]
  length: number
  pieces: Pick<PathPiece, 'start' | 'end' | 'radius' | 'roll'>[]
  getPoint: (t: number) => Vector3
  getTangent: (t: number) => Vector3
  getLength?: () => number
  getPointAt?: (t: number) => Vector3
  getTangentAt?: (t: number) => Vector3
}
export interface RoutedWire {
  sideReturn?: boolean
  frontRise?: { label: string; evidence?: string[] }
  exitIndex?: number
  report: RouteReport
  path?: SampledPath | null
  line?: Wire
  tracks?: Conductor[]
  pieces?: (Pick<PathPiece, 'start' | 'end' | 'radius'> & {
    at?: { x: number; y: number; z: number }
    dir?: { x: number; y: number; z: number }
  })[]
  center?: Triple[]
  guide?: Triple[]
  matched?: string[]
  source?: string
  clearance?: ExitClearance
  constrained?: boolean
}
export interface InstalledWire extends RoutedWire {
  line: Wire
  tracks: Conductor[]
}
export type CommitWire = (i: number, entry: InstalledWire) => void
export type ValidateWires = (d: Installation, target?: number, neighbors?: Set<number>) => Map<number, string>
export type CanRefine = (entry: InstalledWire, paired?: boolean) => boolean
export interface Installation {
  world: RoutingWorld
  sol: InstalledWire[]
}
export type Evaluator = (
  candidate: BendSkeleton,
  spec: RouteSpec,
  scene: RouteScene,
  blocked: (reason: string) => null,
) => RouteCandidate | null
export type BuildCurve = typeof import('./flex.ts').skeleton
export interface RouteTools {
  skeleton: BuildCurve
  inspect: Evaluator
  clearanceTest: (a: Capsule[], b: Capsule[], margin?: number) => boolean
  rearTravel: (segments: Capsule[], z: number) => number
  passesThrough: (segments: Capsule[], via: RouteGuide['via']) => boolean
  longestConductor: (path: SampledPath, h: Wire) => number | undefined
}

export type PathRequest = {
  world: RoutingWorld
  chassis?: string
  config?: BuildConfig
  line: Wire
  lines?: Wire[]
  index?: number
}
export type Opening = WireGate & { id: string; gate: { at: Triple; size: Triple }; axis: 0 | 1 | 2 }
export interface HintPath {
  evidence?: string[]
  label: string
  points?: Triple[]
  via?: string[]
  anchors?: string[]
  rear?: boolean
  edgeReturn?: boolean
}
export interface SpareOutlet {
  at: Triple
  from: Triple
  fromAxis: Triple
  psuPort?: string
}
export interface CircuitRating {
  defaultSpeed?: string
  startingCurrent?: number | null
  headerSource?: string
  labelSource?: string
  ratingSource?: string
}
export interface WireEnd {
  at: Vector3
  axis: Vector3
  up?: Vector3
  depth: number
  plug?: Pair | null
  id?: string
  keyed?: boolean
  pitch?: number
  registered?: boolean
  pins?: number
}
export interface PowerEnd extends WireEnd {
  up: Vector3
  plug: Pair
}
export interface WireRule {
  radius: number
  fromStraight?: number
  toStraight?: number
  source?: string
  overallLength?: number | null
  length?: number
  maxBendDegPer10?: number
  minBendRadius?: number
  strandDiameter?: number
  boot?: boolean | Plug
  looseTail?: boolean
  bendGrade?: string
}
export type TerminalWire = Wire & { plugs: Plug[] }
export type MakeWire = (
  family: string,
  id: string,
  source: WireEnd,
  dest: WireEnd,
  rule: WireRule,
  angle?: number,
) => TerminalWire
export type OutletBuilder = (part: ModelComponent) => PowerEnd
export type CableRequest = Partial<Wire> & { id: string; family: string; kind: string }
export type PowerRequest = { row: CableRequest; dest: PowerEnd }
export interface SocketTools {
  dc?: ModelComponent[]
  outlet?: OutletBuilder
  occupied?: Set<string>
  gpu8?: PowerRequest[]
  wire: MakeWire
  signalPorts?: SignalPorts
}
export type PendingWire = Partial<Wire> & { kind: string; unavailable: string }
export interface LightChain {
  adapter?: boolean
  along?: Triple
  into?: Triple
  front?: Triple
  tail?: number
}
export type LightLead = Omit<Wire, 'to' | 'toAxis'> & {
  lightChain: LightChain
  to?: undefined
  toAxis?: undefined
}
export type MeasuredWire = Wire & { length: number }
export type FreeWire = Omit<Wire, 'length'> & { lengthMode: 'free'; length?: undefined }
export type ProposedWire = Wire | PendingWire | LightLead | FreeWire
export interface SignalHeader {
  id: string
  at: Vector3
  axis: Vector3
  up: Vector3
  adapter?: boolean
  type?: string
  volts?: number
  pins: number
}
export type SignalPorts = Record<string, SignalHeader[]>
export interface Wire extends CircuitRating {
  flexuralRigidityNm2?: number
  wetMassKgPerM?: number
  problem?: string
  hideWhenRouted?: string[]
  housingSource?: string
  bay?: string
  hubInput?: boolean
  angledReferences?: { sku: string; style: string; exit: string; length: number; source: string }[]
  partSource?: string
  swivelAngle?: number
  kind: string
  pseudoTerm?: boolean
  ribbon?: { across: Triple; radius: number; pitch: number }
  flatFan?: boolean
  guide?: Triple
  pitch0?: number
  family?: string
  id?: string
  radius: number
  from: Triple
  to: Triple
  fromAxis: Triple
  toAxis: Triple
  length?: number
  outletBank?: string
  spareOutlets?: SpareOutlet[]
  fromStraight?: number
  toStraight?: number
  cores?: number | null
  connectionKey?: string
  installed?: boolean
  lengthMode?: string
  plugs?: Plug[]
  fixed?: Triple[]
  owner?: string
  slot?: string
  slots?: string[]
  usage?: string
  amps?: number | null
  location?: string
  device?: string
  ratedAmps?: null | number
  ledAmps?: number
  ampBasis?: string
  source?: string
  datumGrade?: string
  plugBudget?: number | null
  referenceEndpoints?: number | null
  budget?: number | null
  nativeLength?: number | null
  hub?: string
  control?: boolean
  header?: string
  joint?: {
    optional?: boolean
    label: string
    atRoot?: boolean
    size: Triple
    before: number | null
    after: number | null
  }
  headerAmps?: number | null
  sharedControl?: string | null
  note?: string
  overall?: null | number
  minBendRadius?: number
  maxBendDegPer10?: number
  bendGrade?: string
  exit?: Triple
  looseTail?: boolean
  termination?: string
  feedback?: boolean
  fanWiring?: FanWiring
  bundle?: string
  fromOwner?: string
  toOwner?: string
  swivel?: { pivot: Triple; axis: Triple; parts: string[]; min: number; max: number; radius: number }
  inletCollar?: { offset: number; length: number; radius: number }[]
  module?: Barrier
  splitter?: ReturnType<typeof import('./fan-splitter.ts').splitterSeat>
  outlets?: { from: Triple; fromAxis: Triple }[]
  hints?: HintPath[]
  boot?: Plug
  chassisCircuit?: string
  commonPlug?: Plug
  requiredWindow?: string
  psuPort?: string
  unavailable?: string
  missingPowerPort?: boolean
  missingDriveCount?: number
  outletCores?: { length: number; radius: number; pitch: number; gather: number; lift: number } | null
  adapter?: string
  fanTurns?: ExitVariant[]
  fixedCores?: Conductor[]
  unassessed?: boolean
  deviceGuide?: { corner: Triple; exit: Triple }
  socketTilt?: number
  terminal?: { id: string; matrix: number[] }
  strandDiameter?: number
  leadNote?: string
  sampleSource?: string
  name?: string
  hubTach?: boolean
  hubPins?: number
  factoryHarness?: { slot: string; grade?: string; via?: number[][] }
  rim?: Triple
  port?: string
  cardSource?: string
  exitIndex?: number
  elbow?: Elbow
  sourceElbow?: Elbow
  trialTurn?: number
  factoryRoute?: boolean
  tail?: Pick<Plug, 'axis' | 'up' | 'tether' | 'pitch' | 'pins' | 'elbow' | 'sata'>
  lightChain?: LightChain
  filamentRadius?: number
  exitGuide?: { mm: number; source?: string }
  ports?: { id: string; pins?: number; amps: number; usage?: string }[]
  routes?: HintPath[]
  compactTail?: boolean
}

export interface Plug {
  label?: string
  name?: string
  sata?: boolean
  tether?: boolean
  at: Triple
  axis: Triple
  up: Triple
  depth: number
  size: Pair
  pitch?: number
  pins?: number
  keyed?: boolean
  id?: string
  socketId?: string
  elbow?: Elbow
}

export interface Elbow {
  shared?: boolean
  at: Triple
  axis: Triple
  up: Triple
  size: Pair
  side: string
  reach: number
  rise: number
  top?: number
  rim?: { at: Triple; axis: Triple; up: Triple; size: Pair; depth: number }
}

export interface TurnSite {
  bank?: boolean
  pivot: Triple
  zones?: string[]
  part?: string
  slot: string
  standalone?: boolean
  axis: Triple
  quarters: number[]
  manual?: boolean
  dir: Triple
  source: Triple
  parts: string[]
  role: string
  label?: string
  base?: number
  overlap?: number
}
export interface ExitVariant extends TurnSite {
  joint?: { size: Triple; slot: string; axes: [Triple, Triple, Triple]; center: Triple }
  reason?: string
  quarter: number
  delta: number
  from: Triple
  fromAxis: Triple
  exit: Triple
}

export interface Junction {
  label: string
  at: Triple
  axis: Triple
  up: Triple
  depth: number
  size: Pair
  start: number
  end: number
  before: number | null
  after: number | null
}

export interface Barrier {
  fanSlot?: string
  outlet?: Wire
  min: Triple
  max: Triple
  label?: string
  obb?: OBB
  zoneId?: string
  center?: Triple
  size?: Triple
  rotation?: number[]
  latches?: { y: number; neck: number; head: number }[]
  contacts?: { count: number; pitch: number; y: number; width: number }
  source?: string | boolean
  index?: number
  port?: string
  host?: string
  fanSeam?: string
  bearing?: string
  owner?: string
  shared?: string
  local?: Bounds
  inverse?: import('three').Matrix3
  collarPlane?: { center: Triple; axis: Triple; half: number }
}

export interface TowerSpace {
  stems: { id: string; low: Triple; high: Triple; radius: number }[]
  plates: Bounds[]
  barriers: Barrier[]
}
export type RoutingSpace = Omit<RoutingWorld, 'bounds' | 'obstacles'> & {
  bounds: Bounds | null
  obstacles: Barrier[]
}
export interface RoutingWorld {
  installed?: boolean
  bounds?: Bounds | null
  obstacles?: Barrier[]
  tray?: CableTray
  freeRoute?: boolean
  chassis?: string
  separateWires?: boolean
  gpuCable?: string
  patterns?: RoutePattern[]
  gravity?: Triple
  hoseBounds?: Bounds
  tower?: TowerSpace
  gpuOnRiser?: boolean
}

export interface CableTray {
  plane: number
  channels: TrayChannel[]
  anchors: WireGate[]
  passages: WireGate[]
  windows: WireGate[]
  channel?: TrayChannel
  ties?: WireGate[]
}

export interface WireGate {
  role?: string
  guideOnly?: boolean
  hidden?: boolean
  open?: boolean
  branch?: boolean
  style?: string
  thickness?: number
  tieSlot?: { at: Triple; size: Triple; axis: number; maxWidth: number; maxThickness: number }
  id?: string
  label?: string
  axis?: number
  gate?: { at: Triple; size: Triple }
  at: Triple
  size: Triple
  owner?: string
}

export type ReferenceRoutes = NonNullable<ChassisInfo['routing']>
export type RouteEvidence = ReferenceRoutes['sources'][number]
export interface RoutePattern {
  id: string
  family: string
  via: WayPoint[]
  when?: ReferenceRoutes['patterns'][number]['when']
  label?: string
  grade?: string
  inactive?: string
  steps?: string[]
  evidence?: RouteEvidence[]
}

export interface WayPoint {
  half: Triple
  frame: number[]
  inverse: number[]
  id?: string
  label?: string
  hidden?: boolean
}

export interface RouteReport
  extends CircuitRating, Pick<Wire, 'device' | 'port' | 'sampleSource' | 'cardSource'> {
  leadSource?: Wire['source']
  ties?: Pick<
    import('./retainers.ts').Retainer,
    'id' | 'owner' | 'at' | 'label' | 'names' | 'style' | 'channel'
  >[]
  housingSource?: string
  angledReferences?: Wire['angledReferences']
  partSource?: string
  lightLoom?: {
    plugs: { at: Triple; axis: Triple; up: Triple; depth: number; size: number[]; label: string }[]
    forks: { radius: number; arms: Triple[][] }[]
  }
  outlet?: SpareOutlet
  compactTail?: { minBendRadius?: number; toStraight?: number }
  chainEnd?: Pick<Wire, 'to' | 'toAxis'>
  ok: boolean
  name?: string
  family?: string
  advice?: {
    id?: string
    label?: string
    grade?: string
    used?: boolean
    via?: string[]
    steps?: string[]
    evidence?: RouteEvidence[]
    reason?: string
  }
  kind?: string
  lengthLimit?: null | number
  distance?: number
  maxBendDegPer10?: number
  minBendRadius?: number
  estimated?: boolean
  length?: number
  slack?: null | number
  side?: number | null
  clearance?: null | number
  separation?: null | number
  bendDegPer10?: number
  tightestRadius?: number | null
  through?: GateVisit[]
  available?: null | number
  nativeLength?: number | null
  overall?: number | null
  lengthMode?: string
  connectionKey?: string
  requiredWindow?: string
  backRun?: number
  longest?: number
  reason?: string
  routeLabel?: string
  routeEvidence?: string[]
  openingMatch?: boolean
  strandBend?: boolean
  joint?: Junction
  hub?: string
  control?: boolean
  slot?: string
  slots?: string[]
  usage?: string
  location?: string
  header?: string
  headerAmps?: number | null
  sharedControl?: string | null
  amps?: number | null
  ratedAmps?: null | number
  ampBasis?: string
  ledAmps?: number
  note?: string
  datumGrade?: string
  cores?: number | null
  elbow?: Elbow
  sourceElbow?: Elbow
  straightIssue?: string
  matingAxis?: Triple
  swivel?: {
    pivot: Triple
    axis: Triple
    parts: string[]
    min: number
    max: number
    radius: number
    angle: number
    from: Triple
    fromAxis: Triple
  }
  gravity?: { direction: Triple; acceleration: number; estimated: boolean; below: number; meanDrop: number }
  blockedConnector?: boolean
  exitIndex?: number
  moduleSource?: string
  exit?: Triple
  exitAxis?: Triple
  exitWall?: boolean
  chassisCircuit?: string
  psuPort?: string
  exitSpace?: ExitClearance
  flatReturn?: boolean
  cableFit?: {
    mode: string
    from: number
    to: number
    guideEnds: string
    belowGuide: boolean
    shared?: string
    customLengths?: number[]
  }
  noVerifiedElbow?: boolean
  exitGuide?: { mm: number; source: string }
  sharedReturn?: boolean
  sharedExit?: { depth: number; straight: number }
  frontRise?: boolean
  sideReturn?: boolean
  axisToWall?: number
  straightDepth?: number
  unassessed?: boolean
  deviceGuide?: { corner: Triple; exit: Triple }
  strandDiameter?: number
  prewired?: boolean
  factoryRoute?: boolean
  factoryGrade?: string
  socketTilt?: number
  strandCheck?: string | null
  trialTurn?: number
  leadNote?: string
}

export interface GateVisit {
  id?: string
  kind: string
  label?: string
  count: number
  clearance: number
  order?: number
}

export interface ExitClearance {
  obstacle?: string
  end: 'from' | 'to'
  axis: 0 | 1 | 2
  sign: number
  travel: number
  straight: number
  available: number
  round: number
  need: number
  short: number
  housing: number
  projection: number
  shared: boolean
}

export type HosePose = (request: RouteSpec, angle: number) => RouteSpec | null
export type HoseTools = Pick<RouteTools, 'skeleton' | 'inspect' | 'clearanceTest'>
export type SwingArm = { a: Vector3; b: Vector3; u: Vector3; r: number; flat: Vector3 }
export interface RouteSpec {
  arm?: Omit<Capsule, 's' | 't' | 'arc'>
  a: Vector3
  b: Vector3
  ta: Vector3
  tb: Vector3
  start: number
  end: number
  av: Vector3
  bv: Vector3
  h: MeasuredWire
  limits: { radius: number; angle: number; estimated: boolean }
  minR: number
  distance: number
  free: number
  allowSlack: boolean
  guides: RouteGuide[]
  guideReason?: string
  fitting?: WireFitting
  straightIssue?: string
  exits?: RouteSpec[]
  boardShell?: Barrier | null
  targetRadius?: number
}

export interface WireFitting {
  h: MeasuredWire
  sourceElbow?: Elbow
  elbow?: Elbow
  bodies: Barrier[]
  wall: number
}

export interface RouteCandidate {
  bankVerified?: boolean
  gravity?: RouteReport['gravity']
  path: FlexPath
  control: Vector3[]
  radius: number
  turn: number
  spec: RouteSpec
  segments: Capsule[]
  score: number
  clearance: number
  wall: number
  guide?: RouteGuide
  joint?: Junction
  route?: HintPath
  backRun?: number
  channel?: { corner: Triple; exit: Triple }
  factory?: boolean
  longest?: number
  frontRise?: boolean
  bank?: boolean
}

export interface RouteBank {
  edgeOnly?: boolean
  choices: RouteCandidate[]
  reason?: string
  freeChoices?: RouteCandidate[]
  terminal?: boolean
  exitWall?: boolean
  prewired?: boolean
}

export type StopAtPath = (points: Vector3[]) => boolean | undefined
export type OfferPoints = (points: Vector3[]) => void
export type TrayCheck = (points: Vector3[]) => RouteCandidate | null | undefined | boolean | void
export type CandidateTest = (a: RouteCandidate, b: RouteCandidate) => boolean
export type CandidateBank = Map<number, RouteCandidate[]>
export type TraySpine = CableTray & { channel: TrayChannel }
export interface DressTools extends RouteTools {
  check: CheckRoute
}
export interface SectionTools {
  crossedSections: typeof import('./threading.ts').crossedSections
}
export interface BankTools extends DressTools, SectionTools {
  completeBundle: (
    choices: RouteBank[],
    requests: Requests,
    clear: CandidateTest,
  ) => SelectedRoutes | null | undefined
}
export type ChainTools = import('./flex.ts').ChainTools
export type SwivelTools = import('./flex.ts').SwivelTools
