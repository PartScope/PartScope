import type { Pair, Triple, ModelData, ModelComponent, HardwareProduct } from './types.ts'

/** Physical parts and viewpoints are shared by the atlas and the assembly preview. */
export interface ProfilePart {
  id: string
  label?: string
  title?: string
  description?: string
  kind?: string
  trace?: string
  group?: string
  view?: string
  anchor?: Triple
  grade?: string
  near?: string[]
  source?: string
  page?: number
  members?: string[]
  pins?: (string | null)[][]
  bank?: string
  read?: string
}
export interface AtlasTrack {
  pin: Triple
  yaw?: number
  keys: Triple[]
}
export interface AtlasLinkage {
  title: string
  states: [string, number][]
  tracks: Record<string, AtlasTrack>
}
export interface AtlasView {
  view: string
  fitY?: number
  fitX?: number
  clay?: boolean
  direction?: Triple
  up?: Triple
  hidden?: string[]
  target?: string
  frame?: string | string[]
  lit?: string[]
  center?: Triple
  width?: number
  fitHeight?: number
  amount?: number
  fit?: number
  tilt?: number
  offset?: Record<string, Triple>
  rotors?: string[]
  linkage?: AtlasLinkage
  instant?: boolean
}
export interface AtlasMarker {
  part: string
  label?: string
  rear?: boolean
  covered?: boolean
  cover?: boolean
  origin: Triple
  owner?: string
}
export interface ProfileDrive {
  name: string
  part: string
  n: number
  key: string
  origin: Triple
  axis: Pair | Triple
  across?: Triple
  normal?: Triple
  lengths: number[]
  widths?: number[]
  cover: string
  description?: string
  coverParts?: string[]
  hideByLength?: Record<number, string[]>
  moveByLength?: Record<number, string[]>
  postLength?: number
}
export interface BoardMemory {
  generation?: string
  channels: string[]
  topologies: string[]
  description: string
  slots: string[]
  parts: string[]
  axis?: Pair
}
export interface BoardSignal {
  speed?: string
  lanes?: number | null
  sub?: string
  info?: string
  inferred?: boolean
  off?: boolean
}
export interface BoardHub extends BoardSignal {
  part: string
  key: string
  parent: string
  label: string
  speed: string
  sub: string
  logicalSource?: string
  placementUnknown?: boolean
}
export interface BoardEdge extends BoardSignal {
  switch?: { key: string; on: string; off: string; label: string }
  parent: string
  part: string
  side?: number
  rank?: number
  title: string
  trace: string
  control?: boolean
  gate?: string
  port?: number
  dependsOn?: string[]
  channel?: string
  logicalVia?: string
  logicalSource?: string
  placementUnknown?: boolean
}
export interface BoardMode {
  when: Record<string, string>
  allocation: Record<string, BoardSignal>
  video?: boolean
  summary?: { cpu: string; line: string; caption: string; bars: [string, number][]; note: string }
}
export interface BoardMux {
  title: string
  part?: string | null
  inferred: boolean
  note: string
  source: string
  side: string
  root: string
  packages: { center: Triple; size: Pair; lanes: number; part?: string; read?: string }[]
  branches: Record<string, Record<number, (number | null)[]>>
  labelAt?: Triple
  width: number
  verifiedBank?: boolean
  allocationOnly?: boolean
  proof?: unknown
  signal?: string
}
export interface BoardHop {
  lane: number
  gate: string
  input: number
  package?: number
  pin?: number
  at?: number
  illustrative?: boolean
}
export interface BoardWire {
  id: string
  pcie?: boolean
  paths: Triple[][]
  width?: number
  tag?: [number, number, number, string]
  hops?: BoardHop[]
  port?: number
  signal?: string
  speed?: string
  channel?: string
  bus?: boolean
  topology?: string
  junction?: number
  tagFor?: string[]
  via?: string[]
  whenSignal?: string
  for?: string[]
}

export interface CaseInsert {
  stock: string[]
  chosen: string[]
}
export interface CaseMarker extends AtlasMarker {
  owner: string
  axis: 'x' | 'y' | 'z'
  sign: number
  modes: string[]
}
export interface CasePose {
  id: string
  moves: Map<string, { transform: number[]; center: Triple; size: Triple }>
  hidden: Set<string>
  alternatives: Set<string>
}
export interface AtlasAssembly {
  print?: { url?: string }
  finishes?: Record<string, readonly (string | null)[]>
  components?: ModelComponent[]
  hash: string
  width: number
  height: number
  depth: number
  category?: string
  id?: string
  sku?: string
  areas: {
    id: string
    part: string
    hide?: string[]
    direction?: string
    name?: string
    subtitle?: string
    description?: string
    explode?: Triple
    label?: string
    title?: string
    grade?: string
    side?: string
    kind?: string
    marker?: { origin?: Triple; covered?: boolean; cover?: boolean }
  }[]
  receipt?: { gauges?: { type: string; faces?: unknown }[] }
  lighting?: {
    profile?: string
    surfaces: {
      kind: string
      part: string
      primitive: number
      model?: string
      x: number
      side?: string
      index?: number
      group: string
    }[]
  }
  inserts?: { label: string; default: string; options: { id: string; label: string; ids: string[] }[] }
}
export interface AtlasShot {
  main?: AtlasView
  route?: AtlasView
  released?: AtlasView
  tall?: AtlasView
  contact?: Record<string, AtlasView>
  points?: Record<string, AtlasView>
  [name: string]: AtlasView | Record<string, AtlasView> | undefined
}
export type AtlasParts = ReadonlyMap<string, ModelComponent>
export type PackageProduct = HardwareProduct & { data: ModelData }
export type AssemblyProduct = PackageProduct & { assembly: AtlasAssembly }
export interface AtlasScene {
  assembly?: boolean
  parts: ProfilePart[]
  markers?: AtlasMarker[]
  views: Record<string, AtlasView>
  targets: Record<string, string>
  shots: Record<string, AtlasShot>
  pick: Record<string, string>
  drives?: ProfileDrive[]
  pcbId?: string
  edges?: Record<string, BoardEdge>
  routes?: Record<string, string[]>
  wires?: Record<string, BoardWire[]>
  memory?: BoardMemory
}
export interface AtlasProfile extends AtlasScene {
  id: string
  format?: string
  engine: string
  parts: ProfilePart[]
  shots: Record<string, Record<string, AtlasView>>
  pick: Record<string, string>
  targets: Record<string, string>
  views: Record<string, AtlasView>
  markers?: AtlasMarker[]
  mounts?: { n: number; origin: Triple }[]
  pcbId?: string
  drives?: ProfileDrive[]
  lighting?: { initial: string }
  references?: [string, string][]
}
export interface BoardProfile extends AtlasProfile {
  labels?: Record<string, string>
  format: string
  sku?: string
  platform: string
  hubs: BoardHub[]
  edges: Record<string, BoardEdge>
  drives: ProfileDrive[]
  routes: Record<string, string[]>
  wires: Record<string, BoardWire[]>
  memory: BoardMemory
  loads: string[]
  defaults: Record<string, string>
  variants: BoardMode[]
  controls: { key: string; label: string; options: [string, string][]; scopes: string[]; style: string }[]
  budgets?: { keys: string[]; width: number; exclusive?: boolean }[]
  evidence: [string, string][]
  storageRef?: [string, string]
  sata?: number
  sataNames: string[]
  sataParts?: string[]
  sataOrigins?: Triple[]
  sataAxis?: Triple
  sataAxes?: Triple[]
  sataAcross?: Triple[]
  usbController?: string
  usb?: string[]
  usbLabels?: { short: string; locate: string; independent?: boolean }[]
  notes?: Record<string, string>
  auto?: Record<string, Record<string, string>>
  muxes: Record<string, BoardMux>
  ports?: string[]
  ioProof?: IoLayer
  traceLayout?: string
  absent?: Record<string, string>
}
export interface BoardPhysical {
  id: string
  components: { id: string; center: Triple; size: Triple; side: string; kind: string; hotspot?: boolean }[]
}
export interface BoardOptions {
  values?: Record<string, string>
  channel?: string
  memoryMode?: string
  disabled?: Record<string, boolean>
  usb?: string[]
  loads?: number
}
export interface ActiveMux extends BoardMux {
  id: string
  sw: number
  direct: number
}
export interface ActiveEdge extends BoardEdge {
  key: string
  speed: string
  chain: string[]
  mux: ActiveMux | null
  color: string
}
export interface BoardSession extends Required<BoardOptions> {
  def: BoardProfile
  mode: BoardMode
  edges: Record<string, ActiveEdge>
  video: boolean
}
export interface TraceLink extends BoardWire {
  speed: string
  key: string
  muted: boolean
  inferred?: boolean
  spaced?: boolean
}
export interface TraceGate extends BoardMux {
  id: string
  slots: number[]
  lanes: number
  outputs: Record<string, number>
  speed: string
  muted: boolean
}
export interface TraceTag {
  label: string
  x: number
  y: number
  z: number
  speed: string
  leader?: boolean
  inferred?: boolean
  key?: string
  connector?: boolean
}
export interface TracePlan {
  links: TraceLink[]
  tags: TraceTag[]
  gates: TraceGate[]
  allocations?: TraceGate[]
}
export interface TraceChoice {
  value: string
  label: string
  group?: string
  keys: string[]
  aggregate?: boolean
}
export interface IoLayer {
  url: string
  baseline: string
  manual: string
  scan: { url: string }
  skins: Record<string, [string, string, string]>
  diagram?: {
    source?: string
    missing?: string
    verifiedLinks: Record<string, string>
    unresolvedPositions: string[]
    scope: string
    summary: string
  }
  parts: { id: string; read: string; part: string | null; number: number; size: Triple; center: Triple }[]
  groups: { key: string; ids: string[]; signal: string; width: number; macro: { url: string } }[]
}
