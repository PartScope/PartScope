import type { Triple, Pair, FanRail } from './types.ts'
// Dimensional hardware data in the catalog. Optional fields represent measurements
// that are not available for every model. Coordinates and lengths use millimetres.
export interface Bounds {
  label?: string
  min: Triple
  max: Triple
  floor?: { normal: Triple; level: number }
}
export interface CompatibilityList {
  ids: string[]
  url: string
}
export interface PowerGuide {
  base: string
  corner: Triple
  exit: Triple
  grade: string
  source: string
}
export interface ContactProfile {
  windows: number[][]
  obstacles?: string[]
  interference?: { key?: string; id: string; ranges: number[][] }[]
  boardSha256?: string
  nominal?: number
  range?: Pair
}
export type BoardChecks = Record<string, Record<string, ContactProfile>>
export interface FanLead {
  exit?: Triple
  exitAxis?: Triple
  fixed?: Triple[]
  strainRadius?: number
  outletZones?: string[]
  id: string
  registeredFanSite?: string
  label?: string
  origin: Triple
  axis: Triple
  radius: number
  wireLength?: number
  startingCurrent?: number
  amps?: number
  volts?: number
  pitch?: number
  pins?: number
  ampBasis?: string
  exitGrade?: string
  source?: string
  note?: string
}

export interface MeasuredCardBracket {
  solids?: Bounds[]
  kind?: string
  id: string
  label: string
  detail: string
  profile: string
  grade: string
  evidenceKind: string
  geometry: {
    adjacentHeadRelief?: { radius: number; depth: number }
    sheet: number
    height: number
    width: number
    faceFromKey: number
    undersideFromFingers: number
    holdSlotWidth: number
    holdDown: Triple
    axis: Triple
    openDirection: Triple
    headTop: Triple
    slotLimits: number[][]
    mountHoles: number[][]
    holePitch: number
    bores: number
    shimThickness?: number
    stiffener: { outerDepth: number; start: Triple; end: Triple; length: number }
    tongue: { tip: number[]; width: number; angle: number; bendLength: number }
    openings: { ports: string[]; min: Triple; max: Triple; r: number }[]
    vents?: { count: number; length: number; width: number; angleToCardHeight: number }
    tolerances: string
  }
  min: Triple
  max: Triple
  hide: string[]
  replaces: string
  url: string
  mountChecks?: { stock: BoardChecks; bare: BoardChecks }
}

// Early packages listed interchangeable plates by profile without a measured drawing.
type CatalogBracket = Pick<MeasuredCardBracket, 'id' | 'profile' | 'label' | 'detail' | 'hide'>
type UnmeasuredBracket = CatalogBracket & {
  [K in Exclude<keyof MeasuredCardBracket, keyof CatalogBracket>]?: never
}
export type CardBracket = MeasuredCardBracket | UnmeasuredBracket

export interface LoopLeads {
  version: number
  fixed: FixedLead[]
  fanChain?: {
    usage: string
    location: string
    device: string
    offset: Triple
    axis: Triple
    limit: number
    ratedAmps?: number
    note: string
    source?: string
    wireLength?: number
    length?: number
    radius?: number
    exitGrade?: string
    exits?: { offset: Triple; axis: Triple }[]
    pins?: number
    volts?: number
    pitch?: number
    labelAmps?: number
    amps?: number
    ampBasis?: string
    lengthGrade?: string
    fromStraight?: number
  }
  radiator?: FixedLead[]
  splitter?: {
    id: string
    trunk: number
    branches: number[]
    tach: number
    grade: string
    source: string
    note: string
  }
  argb?: {
    pins: number
    cores: number
    volts: number
    radius: number
    fromStraight: number
    exitGrade: string
    lengthGrade: string
    chain: boolean
    connector: string
    outputLength: number
    source: string
    id: string
    base: string
    part: string
    at: Triple
    axis: Triple
    wireLength: number
    location: string
    device: string
    note: string
  }[]
  argbAdapter?: {
    id: string
    connector: string
    board: string
    wireLength: number
    grade: string
    source: string
    note: string
  }
}

export interface FixedLead {
  id: string
  part?: string
  at: Triple
  axis: Triple
  fromStraight?: number
  exitGrade?: string
  usage: string
  device?: string
  location: string
  radius: number
  wireLength?: number
  length?: number
  amps?: number
  ampBasis?: string
  note?: string
  bootEnd?: Triple
  bootSize?: Triple
  bootCenter?: Triple
  straight?: number
  ratedAmps?: number
  bootMesh?: { owner: string; primitive: number; triangles: number }
  only?: string
  ribbon?: { across: Triple; radius: number; pitch: number }
  pins?: number
  volts?: number
  pitch?: number
  source?: string
}

export interface BoardInfo {
  memoryForms?: string[]
  socket: string
  shape?: string
  w: number
  h: number
  spec?: string
  manual?: string
  qvl?: string
  cpu?: Record<string, string>
  eps?: number
  minimum?: null | number
  powerUrl?: string
  one?: string[]
  two?: string[]
  singleOptions?: string[][]
  pairOptions?: string[][]
  type?: string
  maxGB?: number | null
  positions?: number
  memUrl?: string
  buffered?: boolean
  peg?: string
  gen?: number
  slots?: DiskSlot[]
  diskUrl?: string
  hint?: string
  usbShare?: string
  gpuShare?: string[]
  rules?: BoardRules
  expansionSlots?: ExpansionSlot[]
  mount?: BoardMount
  headers?: BoardHeader[]
  sataPorts?: number
  sataCount?: number
  four?: string[]
  routingContours?: { version: number; shapes: Record<string, number[][]> }
  eight?: string[]
  rdimmTotalGB?: number
  rdimmGB?: number
  coolerQvl?: CompatibilityList
  extension?: {
    name?: string
    url?: string
    members?: string[]
    slots?: string[]
    removal?: string
    id?: string
  }
  coolerClips?: string[]
  pegMount?: { kind: string; along: Triple; up: Triple }
  channels?: number
  six?: string[]
  rotors?: Rotor[]
  onePreferred?: boolean
  extensions?: {
    id: string
    name: string
    url: string
    members: string[]
    slots: string[]
    removal: string
    socket?: string
    occupiedSlots?: number
    primaryWidth?: number
    defaultOff?: boolean
    length?: number
    mechanical?: number
  }[]
  moduleType?: string
  moduleTypes?: string[]
  memoryNote?: string
  primaryPosition?: number
}

export interface BoardHeader {
  id: string
  type: string
  pins: number
  at: Triple
  out: Triple
  up: Triple
  pitch?: number
  volts?: number
  pin1?: Pair
  source: string
  seat?: Triple
  usage?: string
  amps?: number
  watts?: number
  acceptsFan?: boolean
  powerCover?: string
  hide?: string[]
  defaultSpeed?: string
  sharedControl?: string | null
  note?: string
  dualPsuOnly?: boolean
  adapter?: string
  minGpus?: number
  amperes?: number
  pinOrderLeftToRight?: string[]
}

export interface BoardRules {
  uncertainWidthIfAlone?: string
  secondaryLaneCut?: string
  verifySingleShare?: boolean
  slotAllocation?: Record<string, [string, string, string?]>
  frame: {
    center?: Triple
    pixels?: Pair
    replaceableILM?: string[]
    integralTabs?: boolean
    seats?: Record<string, SlotSeat>
    turns?: number
    pciSpace?: string
    contactOffset?: number
    coolerHoles?: {
      pitch?: number | number[]
      maskOffset: number
      thickness?: number
      points?: number[][]
      shoulder?: number
      diameter?: number
    }
    rearConnectors?: {
      id: string
      at: Triple
      out: Triple
      box: Bounds
      straight: { grade: string; inferred: boolean; min: Triple; max: Triple }
      pins: number
      source: string
    }[]
    trayWindows?: { key: string; label: string; ids: string[]; min: Triple; max: Triple }[]
  }
  slotWarnings?: Record<string, [string, string, string?]>
  rotatePackage?: boolean
  usbFallback?: string
  sharedLinks?: { slots: string[]; caption: string; explanation: string; page: number }[]
  sataNote?: string
  extensionNote?: string
  packageTurnDeg?: number
}

export interface BoardMount {
  width?: number
  height?: number
  thickness?: number
  holes?: number[][]
  io?: { id: string; min: Triple; max: Triple }
  cpu?: { id?: string; min: Triple; max: Triple }
  peg?: { id: string; min: Triple; max: Triple }
  outliers: { id: string; label?: string; min: Triple; max: Triple }[]
  compactThickness?: number
}

export interface DiskSlot {
  at?: Triple
  along?: Triple
  normal?: Triple
  dock?: Triple
  members?: string[]
  hide?: string[]
  label?: string
  source?: string
  requiredHostLanes?: number
  bifurcation?: string[]
  note?: string
  accessory?: string
  sharedUnknown?: boolean
  card?: string
  gpu?: boolean
  id?: string
  sharesWith?: string[]
  sharedWidth?: number
  name: string
  origin: string
  gen: number
  width: number
  formats: number[]
  sata?: boolean
  back?: boolean
  singleOnly?: boolean
  noSink?: boolean
  widths?: number[]
  lengths?: number[]
}

export interface ExpansionSlot {
  side?: string
  id: string
  position: number
  mechanical: number
  primary?: boolean
  lanes?: number
  gen?: number
  url?: string
  detail?: string
  open?: boolean
  maxEdge?: number
  maxLength?: null | number
  removableParts?: string[]
  fixedBlockers?: string[]
  survey?: string
  sharesPrimary?: number
  disabledByM2?: string
  coverParts?: string[]
  alternate?: string
  limitedByM2?: string
  sharedLanes?: number
  removeAboveEdge?: number
  clearanceRequiresEmpty?: string[]
  linkModes?: number[][]
  source?: string
  fallback?: { source: string; gen: number; lanes: number }
  origin?: string
}

export interface SlotSeat {
  at: Triple
  axis: Triple
  engagement?: {
    range: Pair
    pcbZ: number
    floor: number[]
    peak: number[]
    finger: number[]
    count: number
    springPrimitive: number
    profiles?: Record<string, ContactProfile>
  }
}

export interface CpuInfo {
  pegLanes?: number
  pegGen?: number
  socket: string
  power?: number
  powerType?: string
  graphics?: boolean
  contactZ?: number
  ihsZ?: number
  ihsShoulder?: { z: number; slope: number }
  contactXY?: Pair
  coolerQvl?: CompatibilityList
}

export interface MemoryInfo {
  width?: number
  type: string
  kind?: string
  height: number
  gb: number
  rate?: number
  clocked?: boolean
  kit?: number
  edgeTurn?: number
  thickness?: number
  buffered?: boolean
  length?: number
  modules?: { ids: string[]; edge: Triple }[]
  bridge?: {
    ids: string[]
    fasteners: { module: number; ids: string[] }[]
    options?: { pitch: number[]; offset: number; slots?: number[] }[]
    pitch: number[]
    size: Triple
    top: number
    center: Triple
    holes: Triple[]
    slotSize: Pair
    shaft: number
    note?: string
  }
  rotors?: Rotor[]
  fitHidden?: string[]
  exit?: Triple
  spec?: string
  basis?: string[]
}

export interface DriveInfo {
  form: string
  bus?: string
  length?: number
  format?: number | null
  sata?: boolean
  gen?: number
  heatsink?: boolean
  dual?: boolean
  single?: boolean
  optaneHybrid?: boolean
  size?: Triple
  height?: number
  dock?: { type?: string; at: number[]; out: Triple; up: Triple }
  thickness?: number
  note?: string
  bottom?: { thread: string; maxInsert: number; url?: string }
  lanes?: number
  capacity?: string
  connector?: string
  pcbThickness?: number
  width?: number
  key?: string
  bay?: string
}

export interface GpuInfo {
  protocol?: string
  changedFans?: boolean
  removedForSwap?: string[]
  profile?: string
  recommendedDepth?: number
  recommendedCableSpace?: number
  size: Triple
  minimum?: number | null
  tgp?: number
  gen?: number
  rad?: number
  edge?: CardEdge
  bracketSlots?: number
  rearPlate?: { profile: string; sheet: number; points: { at: Triple; radius: number; travel: number }[] }
  removeSlots?: number
  powerSocket?: PowerSocket
  cableBounds?: {
    version: number
    geometry?: string
    frame: { base: string; unit: string; tip: number[]; axes: string[] }
    boxes: { owner: string; id: string; min: Triple; max: Triple }[]
  }
  gpu16?: number
  radiator?: Radiator
  slots?: number
  lanes?: number
  mechanical?: number
  gpu8?: number
  bodyBounds?: Bounds
  rotors?: Rotor[]
  drives?: CardDrive[]
  backKeepouts?: { id: string; label: string; min: Triple; max: Triple }[]
  boardChecks?: BoardChecks
  rearPlates?: {
    full: { profile: string; sheet: number; points: { at: Triple; radius: number; travel: number }[] }
    low: { profile: string; sheet: number; points: { at: Triple; radius: number; travel: number }[] }
  }
  modules?: { label: string; default: string; options: { id: string; label: string; ids: string[] }[] }
  installation?: Triple
  installationUrl?: string
  powerSockets?: PowerSocket[]
  notes?: string[]
  fitHidden?: string[]
  slotEnvelope?: boolean
}

export interface PowerSocket {
  id?: string
  owner?: string
  at?: Triple
  out: Triple
  up: Triple
  type?: string
  pins?: number
  grade?: string
  part?: string
  datum?: string
  reference?: string
  offset?: Triple
  guide?: PowerGuide
}

export interface CardEdge {
  length?: number
  id?: string
  center?: Triple
  tip?: Triple
  out?: Triple
  size?: Triple
  bodySpan?: Pair
  at?: Triple
  atBySlot?: Record<string, Triple>
  tipBySlot?: Record<string, Triple>
  referenceWidth?: number
  along?: Triple
  up?: Triple
  slotDatum?: {
    method: string
    firstPin: Triple
    key: Triple
    offsetFromFirstPin: Record<string, number>
    shellToContact?: Record<string, number>
  }
  owner?: string
}

export interface CardDrive {
  owner?: string
  back?: boolean
  accessory?: string
  maxWidth?: number
  needsTailSupport?: boolean
  id: string
  label?: string
  formats: (string | number)[]
  bus?: string[]
  dock?: Triple
  at: Triple
  normal?: Triple
  along?: Triple
  normalByForm?: Record<string, Triple>
  alongByForm?: Record<string, Triple>
  maxHeight?: number
  maxDepth?: number
  heightsByForm?: Record<string, number[]>
  gen?: number
  width?: number
  travel?: number
  hide?: string[]
  hideByForm?: Record<string, string[]>
  noteByForm?: Record<string, string>
  url?: string
  note?: string
  singleOnly?: boolean
  sharedWidth?: number
  sharesWith?: string[]
  shellOffTailSupport?: boolean
  noSink?: boolean
  sata?: boolean
  disabled?: string
  members?: string[]
  requiredHostLanes?: number
  bifurcation?: string[]
  source?: string
}

export interface CardInfo {
  headers?: BoardHeader[]
  unavailable?: boolean
  label?: string
  keepouts?: { id: string; label: string; kind?: string; min: Triple; max: Triple; solids?: Bounds[] }[]
  rearPlate?: { profile: string; sheet: number; points: { at: Triple; radius: number; travel: number }[] }
  mechanical?: number
  lanes?: number
  gen?: number
  protocol?: string
  hostNote?: string
  slots?: number
  profile?: string
  length?: number
  edge?: CardEdge
  drives: CardDrive[]
  rotors?: Rotor[]
  fitHidden?: string[]
  fanLead?: {
    at: Triple
    exitAxis: Triple
    radius: number
    pins: number
    pitch: number
    cores: number
    fromStraight: number
    toStraight: number
    hide: string[]
    hideWhenRouted: string[]
    exitGrade: string
    source: string
    note: string
  }
  boardChecks?: BoardChecks
  power?: {
    id: string
    owner?: string
    type: string
    pins: number
    at: number[]
    out: Triple
    up: Triple
    requiredFor: string[]
    note?: string
    source: string
  }[]
  storagePorts?: {
    id: string
    owner?: string
    type: string
    lanes: number
    protocol: string
    at: number[]
    out: Triple
    up: Triple
  }[]
  brackets?: Partial<Record<'full' | 'low', CardBracket>>
  lowProfileChecks?: BoardChecks
  shellOff?: {
    disabledDrives?: string[]
    ids: string[]
    length: number
    keepouts: NonNullable<CardInfo['keepouts']>
    note: string
    boardChecks?: BoardChecks
    lowProfileChecks?: BoardChecks
  }
  size?: Triple
  bifurcation?: number[]
}

export interface BayInfo {
  span: number
  output: string
  depth?: number
  height?: number
  width?: number
  face?: { at: Triple; along?: Triple; normal?: Triple }
  trays: {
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
    format?: string
    heights?: number[]
    dock?: Triple
  }[]
  banks?: { id: string; label: string; lanes: number; at?: Triple; out?: Triple; up?: Triple }[]
  power?: { type: string; count: number; at?: Triple; out?: Triple; up?: Triple }[]
  note?: string
  fitHidden?: string[]
  rotors?: Rotor[]
  mount?: { sideHoles: number[][]; fanHoles: number[][]; inlet: Triple; notes: string }
}

export interface SupportInfo {
  size: Triple
  footprint: Pair
  padSize: Pair
  bounds: Bounds
  column: Bounds
  minHeight: number
  maxHeight: number
  base: Triple
  pad: Triple
  moving: string[]
  fitHidden: string[]
  display: boolean
  magneticOnly: boolean
  lead: {
    kind: string
    at: Triple
    dir: Triple
    up: Triple
    length: number
    diameter: number
    straight: number
    minBend: number
    connector: Triple
    normal: Triple
    source: string
    note: string
  }
  spec: string
  manual: string
}

export interface PsuInfo {
  accessoryPlugs?: Record<string, number>
  size: Triple
  factor: string
  watts: number
  eps?: number
  gpu16?: number
  bodyCenter?: Triple
  screwChecks?: {
    sha256: string
    datum: string
    thread: string
    diameter: number
    radius: number
    testedReach: number
    maxAxisOffset: number
    method: string
    source: string
    holes: {
      u: number
      v: number
      at: Triple
      axis: Triple
      clearance: number
      part: string
      contact: Triple
    }[]
  }
  gpu16Ports?: number
  gpu16Sockets?: number
  boardLead?: SupplyLead
  cpuLead?: SupplyLead
  gpuLead?: SupplyLead
  sataPlugs?: number
  molex?: number
  gpu16Type?: string
  shared8?: number
  rotors?: Rotor[]
  envelopeBoxes?: { id: string; min: Triple; max: Triple; axis?: Triple; outletAxis?: Triple }[]
  acInlet?: { id: string; at: Triple; earth: Triple; axis: Triple; flange: Triple; cut: number[] }
  mounts?: number[][]
  outlets?: Record<string, SupplyOutlet>
  atxLead?: SupplyLead
  pcieLead?: SupplyLead
  sataLead?: SupplyLead
  cableInventory?: {
    role: string
    qty: number
    device: string
    segments?: number[]
    parts?: string[]
    source?: string
    sourcePlugs?: number[]
    awg?: string
    sample?: number[]
    note?: string
  }[]
  source?: string
  note?: string
  gpu16Minimum?: boolean
  gpuLeads?: SupplyLead[]
  gpuLeadShort?: SupplyLead
  atxLeadShort?: SupplyLead
  fanGuard?: { ids: string[] }
  sideClearance?: number
  sideClearanceSource?: string
  sideClearanceAxis?: Triple
  sideClearanceGrade?: string
  leadTolerance?: number
}

export interface SupplyOutlet {
  role: string
  at: Triple
  axis: Triple
  up: Triple
  depth: number
  plug: Pair
  pitch?: number
  grade: string
  depthGrade?: string
  electrical?: boolean
  source?: string
  sense?: Triple
}

export interface SupplyLead {
  boot?: boolean
  toStraight?: number
  minBendRadius?: number
  maxBendDegPer10?: number
  bendGrade?: string
  overallLength: number
  source: string
  exitGuide?: { mm: number; source: string }
  part?: string
  pitch?: number
  ports?: string[]
  strandDiameter?: number
  fromStraight?: number
  lengths?: number[]
  count?: number
  pins?: number
  parts?: string[]
  singles?: number
  twinLength?: number
}

export interface FanSlide {
  id: string
  label: string
  lift: Triple
  parts: string[]
  raise: number
  auto: number
  manual?: boolean
  step: number
  max: number
  base: number
  need: number
  source?: string
  slots?: string[]
  shift: Triple
}
export interface CoolerPose {
  position?: string
  local: Triple
  fixed: string[]
  positions: NonNullable<CoolerInfo['mountPositions']>
  offset: Triple
}
export interface CoolerInfo {
  airFit?: CoolerPose & { slides: FanSlide[] }
  frontFit?: CoolerPose & {
    site: string
    parts: string[]
    lift: Triple
    raise: number
    single: boolean
    need: number
    ramHeight?: number
  }
  changedFans?: boolean
  removedForSwap?: string[]
  turns?: number
  size: Triple
  contact?: Triple
  offset?: Triple
  spec?: string
  manual?: string
  sockets: string[]
  mountTurns?: number[]
  orientationUrl?: string
  mountKits?: {
    sockets: string[]
    ids: string[]
    zones?: string[]
    replaceILM?: boolean
    contact?: Triple
    retainClips?: boolean
    mountTurns?: number[]
    orientationUrl?: string
    source?: string
  }[]
  fixedParts?: string[]
  fanParts?: string[]
  fanCenter?: Triple
  clipParts?: string[]
  fitHidden?: string[]
  zones?: { id: string; label?: string; min: Triple; max: Triple; role?: string }[]
  rotors?: Rotor[]
  radiator?: Radiator
  loopLeads?: LoopLeads
  notes?: string[]
  stockFan?: { size: number; pitch: number; thickness?: number; padDepth?: number }
  fanSites?: FanSite[]
  fanLeads?: FanLead[]
  backplate?: {
    socket: string
    pitch: number
    board: number
    back: number
    bottom: number
    parts: string[]
    note: string
  }
  note?: string
  mountKit?: NonNullable<CoolerInfo['mountKits']>[number]
  modules?: {
    label?: string
    default: string
    options: {
      id: string
      label: string
      ids: string[]
      height: number
      zones?: { id: string; label?: string; min: Triple; max: Triple }[]
      size?: Triple
      offset?: Triple
    }[]
  }
  cableVolumes?: {
    version: number
    geometry?: string
    zone: string
    fixed: { id: string; label?: string; min: Triple; max: Triple }[]
    modules: Record<string, { id: string; label?: string; min: Triple; max: Triple }[]>
  }
  ramClearance?: number
  boardSupport?: Record<string, { url: string; note: string }>
  swapMount?: {
    diameter: number
    pitch: number
    thickness: number
    at: Triple
    into: Triple
    clip: string
    fans: string[]
    url: string
    wires: Triple[][]
    wireDiameter: number
    note: string
    source: string
  }
  dual?: boolean
  mountPositions?: {
    id: string
    offset: Triple
    fixed?: string[]
    fixedZones?: string[]
    movable?: string[]
    sockets?: string[]
  }[]
  cableStems?: {
    id: string
    part: string
    low: Triple
    high: Triple
    radius: number
    grade: string
    source: string
    fixed?: boolean
  }[]
  frontFan?: {
    site: string
    axis: Triple
    min: number
    max: number
    step: number
    ramBase: number
    ramLimit: number
    singleDepth: number
    singleHeight: number
    source: string
  }
  lightLead?: {
    type?: string
    fixed?: Triple[]
    id: string
    origin: Triple
    axis: Triple
    length: number
    radius: number
    hideWhenRouted: string[]
    source: string
    datumGrade: string
    volts: number
    pins: number
    amps: number
    ampBasis: string
    ledCount: number
  }
  fanSplitter?: {
    included: boolean
    installedInCoolerGLB: boolean
    inlet: string
    outlets: string[]
    control: string
    source: string
    note: string
  }
  modelId?: string
  rule?: string
}

export interface FanAttachment {
  holes?: Triple[]
  size: number
  pitch: number
  stockThickness: number
  maxThickness?: number
  at?: Triple
  into?: Triple
  clip?: string
  wires?: Triple[][]
  wireDiameter?: number
  pattern?: string
  source?: string
  note?: string
}
export interface FanSite extends FanAttachment {
  locked?: boolean
  index?: number
  radiator?: boolean
  carrier?: string[]
  fixedRails?: string[]
  id: string
  label?: string
  mount: string
  at: Triple
  into: Triple
  flow: Triple
  up: Triple
  fanParts: string[]
  fanZones?: string[]
  clipParts: string[]
  clipZones?: string[]
  mounts?: FanAttachment[]
  replaceable?: boolean | string
  center?: Triple
  holes?: Triple[]
  rollTurns?: number[]
  screws?: string[]
  padDepth?: number
  owner?: string
  frame?: string
  rotor?: string
  heightAdjust?: { min: number; max: number; step: number; ramBase: number; source: string }
  cover?: string[]
  samples?: { id: string; version: string; depth: number; turns: number[] }[]
  trialProof?:
    { pose?: string; fans?: { id: string; version: string; geometrySha256: string; pose: string }[] } | false
}

export type FanContactKind = 'rigid' | 'key' | 'pad' | 'wire'
export interface FanPairTable {
  version: number
  models: Record<string, { geometrySha256: string; pose: string }>
  pairs: Record<string, (0 | [string, number][])[]>
  evidence: [string, string, FanContactKind, number][][]
}
export interface FanInfo {
  rpm?: number
  rail?: FanRail
  envelopeDepth?: number
  fanPairs?: FanPairTable

  diameter: number
  nominal?: number
  pitch?: number
  thickness: number
  center?: Triple
  exit?: Triple
  exitAxis?: Triple
  exitGrade?: string
  wireLength?: number
  extensionLength?: number
  source?: string
  amps?: number
  ampBasis?: string
  radius?: number
  wireLengthNote?: string
  ratedAmps?: number
  safetyCurrent?: number
  reverse?: boolean
  inlet?: Triple
  slide?: boolean
  linkPitch?: number
  limit?: number
  ledRated?: number
  removableKeys?: string[]
  lead?: {
    rail?: {
      family: string
      pitch: number
      limit: number
      ledAmps: number
      adapter: {
        center: Triple
        size: Triple
        outlets: { at: Triple; axis: Triple }[]
        source: string
        grade: string
        contacts: { count: number; pitch: number; y: number; width: number }
        latches: { y: number; neck: number; head: number }[]
      }
    }
    length?: number
    exit?: Triple
  }
  frameWidth?: number
  padDepth?: number
  mountingHoleDiameter?: number
  caseFastenerDiameter?: number
  caseFastenerGrade?: string
  caseFastenerNote?: string
  mountSource?: string
  mountPatterns?: { pitch: number[]; holes: number[][] }[]
  mountNote?: string
  rotors?: Rotor[]
  padIds?: string[]
  fitHidden?: string[]
  ratingSource?: string
  pins?: number
  volts?: number
  fromStraight?: number
  toStraight?: number
  minBendRadius?: number
  bendGrade?: string
  pst?: { length: number; pins: Triple; pitch: number; volts: number; source: string; grade: string }
  plug?: { pitch: number; size: number[]; opening: Triple }
  stackDepth?: number
  mountGrade?: string
  labelAmps?: number
  outletCores?: { length: number; radius: number; pitch: number; gather: number; lift: number }
  guard?: { ids: string[]; depth: number }
  holes?: number[][]
  power?: string
  spec?: string
  note?: string
  pattern?: string
  extensionJoint?: { size: Triple; tolerance: number }
  modules?: { label: string; default: string; options: { id: string; label: string; ids: string[] }[] }
  pairedLabels?: { default: string[]; PPA: string[]; PPB: string[] }
  pairedAmps?: { PPA: number; PPB: number }
  pairedAmpsSource?: string
  bare?: boolean
}

export interface Radiator {
  changedFans?: boolean
  padDepth?: number
  mount?: {
    owner?: string
    version: number
    bore: number
    depth: number
    holes: Pair[]
    fastener: {
      shaft: number
      major: number
      head: number
      height: number
      insert: number
      grade?: string
      length?: number
    }
  }
  size?: Triple
  center?: Triple
  at?: Triple
  into?: Triple
  along?: Triple
  span?: number
  fanThickness?: number
  stackDepth?: number
  parts?: string[]
  fans?: RadiatorFan[]
  hoses?: Hose[]
  note?: string
  envelopeDepth?: number
}

export interface RadiatorFan {
  id?: string
  maxThickness?: number
  changed?: boolean
  freeDepth?: number
  label?: string
  axis: Triple
  frame: string
  rotor: string
  extra?: string[]
  screws?: string
  fastenerParts?: string[]
  fastenerDepth?: number
  fastener?: {
    shaft: number
    major: number
    head: number
    height: number
    insert: number
    grade: string
    length?: number
  }
  size?: number
  thickness?: number
  frameDepth?: number
  padDepth?: number
  pitch?: number
  flow?: Triple
  center: Triple
  holes?: Triple[]
  exit?: Triple
  guard?: string
  envelopeDepth?: number
  mountDepth?: number
  bareFrameDepth?: number
  padOverhang?: number
  padParts?: string[]
}

export interface Hose {
  maxBendDegPer10?: number
  id: string
  fromOwner?: string
  fromAxis: Triple
  toAxis: Triple
  toOwner?: string
  collar?: { offset: number; length: number; radius: number }[]
  nominal?: number
  length: number
  radius: number
  innerDiameter?: number
  minBendRadius?: number
  bendGrade?: string
  fromStraight?: number
  toStraight?: number
  inletCollar?: { offset: number; length: number; radius: number }[]
  from: Triple
  to: Triple
  swivel?: {
    pivot: Triple
    axis: Triple
    parts: string[]
    min: number
    max: number
    radius: number
    grade: string
  }
  lengthGrade?: string
  lengthSource?: string
  lengthNote?: string
  mesh?: string
}

export interface Rotor {
  ids: string[]
  center: Triple
  axis: Triple
  sign?: number
  rpm?: number
  module?: string
}

export interface ContactSample extends Bounds {
  host: string
  name: string
  part: string
  face?: string
  sections?: Bounds[]
}
export interface ClearanceSample {
  intersections?: ContactSample[]
  gap: number
  host: string
  part: string
  span: [Triple, Triple]
}
export interface RadiatorSample extends ClearanceSample {
  mount?: string
  seat?: string
  rail: string
  flip: boolean
  slide: number
  bracket?: string
}
export interface MemorySurvey {
  model: string
  slots: Record<string, ClearanceSample>
}
export interface CoolingRun {
  offset: Triple
  bracketRemoved: boolean
  board: ContactSample[]
  extension: ContactSample[]
  chassis: ContactSample[]
  extensionGap?: number
  extensionWitness?: ClearanceSample
  rear?: Record<string, ContactSample[]>
  mating?: ContactSample[]
  dimms?: MemorySurvey
  dimmSets?: MemorySurvey[]
  fanLifts?: Record<string, number>
}
interface RotorProof {
  id: string
  pose: string
  geometrySha256: string
}
export interface CoolerSurvey {
  board: string
  chassis: string
  caseProfile?: string
  runs: Record<number, CoolingRun>
  variants?: CoolerSurvey[]
  mounts?: { psu: string; samples: RadiatorSample[] }
  stockFans?: { model?: string; samples: RadiatorSample[] }
  defaultInsert?: string
  byInsert?: Record<string, Record<number, CoolingRun>>
  rotorTrials?: {
    version: number
    reportSha256: string
    trials: number
    host: RotorProof
    fans: (RotorProof & { version: string })[]
    sites: { id: string; pose: string }[]
  }
}
