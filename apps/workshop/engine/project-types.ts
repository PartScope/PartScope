// The persisted workshop format is shared by project editing, revision storage,
// the four work stages and the inspection UI. Coordinates are in millimetres
// except for image control points and crops (pixels).
import type { defaults } from './project.ts'
import type { recipes } from '../rules/contract.ts'

export type Identity = typeof defaults
export type Category = keyof typeof recipes
export interface NewProject {
  category: string
  id?: string
  identity?: Partial<Identity>
}
export type Vector = [number, number, number]
export type XY = [number, number]
export interface SourceLink {
  id: string
  title: string
  page?: string
  filename?: string
  expected?: string
  url: string
  role: string
  view: string
  owner: string
  revision: string
  boardNo: string
  note: string
}
export interface BoardPin {
  x: number
  y: number
  w: number
  h: number
  num: string
  net: string
  kind?: string
  shape?: string
  native?: XY
  turn?: number
}
export interface BoardPart {
  ref: string
  side: string
  footprint: string
  value: string
  dnp?: boolean
  angle: number
  x: number
  y: number
  w: number
  h: number
  pins: BoardPin[]
}
export interface BoardInfo {
  format: string
  version: string
  unit: string
  level: string
  sourceNote: string
  bounds: {
    x: number
    y: number
    w: number
    h: number
    top: number
    left: number
    bottom: number
    right: number
  }
  counts: {
    references: number
    pads: number
    nets: number
    connectedPads: number
    front: number
    back: number
    unknown: number
    unlabelled: number
    conflicting: number
    segments: number
    vias: number
    rawEntries: number
  }
  warnings: string[]
}
export interface BoardMap extends BoardInfo {
  parts: BoardPart[]
  nets: { name: string; pins: number }[]
  routes: { layer: string; net: string; points: XY[]; width: number; arc?: boolean }[]
  outline: { points: XY[]; arc?: boolean }[]
  vias: { diameter?: number; layers?: string[]; net: string; x: number; y: number }[]
}
export interface Source extends Omit<SourceLink, 'title'> {
  label: string
  format: string
  hash: string
  bytes: number
  added: string
  batch: string
  origin: string
  terms: string
  display?: string
  quarantine?: string
  kind?: string
  fields?: Record<string, string>
  reportKind?: string
  productionLog?: boolean
  frame?: { hash: string; seconds: number }
  container?: { type: string; hash: string; size: number; member: string; matched: boolean }
  originalHash?: string
  parent?: { page: number; source: string }
  width?: number
  height?: number
  overview?: number[]
  originalWidth?: number
  originalHeight?: number
  pages?: number
  chars?: number
  extracted?: string
  data?: string
  board?: BoardInfo
  links?: { title: string; url: string; fetchable: boolean }[]
}
export interface SourceProof {
  proof: string
  reason: string
}
export interface Fact {
  id: string
  field: string
  value: string
  source: string
  status: string
  page: number
  quote: string
  level: string
  reason: string
  batch: string
  method: string
  created: string
  ref?: string
  box?: number[]
  agent?: {
    job?: string
    role?: string
    id?: string
    model?: string
    ver?: string
    session?: string
    at?: string
  }
}
export interface Alignment {
  hash: string
  H: number[]
  width: number
  height: number
  side: string
  inverse?: number[]
  corners?: number[][]
  mirrored?: boolean
  expected?: boolean
  coverage?: number
  maxCheck?: number | null
  rms?: number
  points?: { check: boolean; mm: number[]; px: number[] }[]
  errors?: { mm: number; px: number; check?: boolean }[]
}
export interface BomPart {
  source?: PartOrigin
  explodeWindow?: number[]
  evidenceKind?: string
  id: string
  name: string
  kind: string
  parent: string
  role: string
  ref: string
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  angle: number
  level: string
  proof: string
  material: string
  description: string
  detail: string
  side: string
  marking: string
  physical: boolean
  hotspot: boolean
  explode: number[]
  sourceBox?: number[]
  repeat?: { proof: string; seed: string; note: string; data: string }
  footprint?: string
  outline?: XY[]
}
export type Zone = import('zod').output<typeof import('./assembly.ts').zoneSchema>
export interface BillOfMaterials {
  parts: BomPart[]
  zones: Zone[]
  exemptions: (SourceProof & { a: string; b: string })[]
}
export interface MeshRecord {
  chain: { name: string; idx: number }[]
  index: number
  min: Vector
  max: Vector
}
export interface PhysicalBox {
  min: Vector
  max: Vector
}
export interface PhysicalGroup extends PhysicalBox {
  size: Vector
  meshes: number
  source?: string
  metal: PhysicalBox[]
  pads?: PhysicalBox[]
  known: boolean
  print: number
  coated: number
  art: number
  springSites: number
  emissive: number
  polished: number
  colors: Set<string>
  finish: Set<string>
  records: string[]
}
export type PhysicalIndex = Map<string, PhysicalGroup>
export type PartDescriptor = Pick<BomPart, 'id' | 'kind'> &
  Partial<
    Pick<
      BomPart,
      | 'physical'
      | 'name'
      | 'role'
      | 'marking'
      | 'detail'
      | 'description'
      | 'proof'
      | 'side'
      | 'level'
      | 'parent'
      | 'material'
    > &
      Pick<Component, 'label' | 'center' | 'size'>
  >
export type LocatedPart = PartDescriptor & { center: Vector; size: Vector }
export interface InspectedModel extends Omit<ModelSummary, 'nodes' | 'center' | 'size'> {
  meshNodes: MeshRecord[]
  center: Vector
  size: Vector
}
export interface ModelSummary {
  version: string
  center: number[]
  size: number[]
  vertices: number
  triangles: number
  nodes: number
  materials: {
    name: string
    metal: number
    rough: number
    normal: boolean
    ao: boolean
    pbr: boolean
    base: boolean
    unlit: boolean
  }[]
  noPBR: number
  normalMissing: number
  images: number
  validator: string
  messages: string[]
}
export interface PanelProvenance {
  proof: string
  hostSurvey: string
  hostSupply: string
  witness: string
  parent: string
  rev: number
  input: string
  ledger: string
  inventory: string
  model: string
  source: string
  features: number
  zones: number
}
export interface ProjectModel {
  hash: string
  data: string
  name: string
  bytes: number
  summary: ModelSummary
  cell?: string
  geometry?: string
  stock?: { digest: string; instances: number; method: string; samples: number }
  proof?: string
  workflow?: number
  revision?: number
  assembly?: {
    auto?: AutoMatch[]
    asset: string
    at: string
    seq: number
    level: string
    triangles: number
    library: number
    estimated: number
    defined: number
  }
  panel?: ReturnType<typeof import('./crew/panel/receipt.ts').panelSeal>
  clearance?: { digest: string; report: FitReport }
  components?: Component[]
}
export interface Component extends Partial<
  Pick<
    BomPart,
    | 'description'
    | 'detail'
    | 'kind'
    | 'level'
    | 'marking'
    | 'material'
    | 'proof'
    | 'side'
    | 'hotspot'
    | 'parent'
    | 'role'
    | 'source'
    | 'explodeWindow'
    | 'evidenceKind'
    | 'physical'
  >
> {
  id: string
  kind: string
  center: Vector
  size: Vector
  label: string
  explode: number[]
  name?: string
}
export type Comparison = {
  at: string
  by: string
  digest: string
  image: string
  note: string
  source: string
}
export interface StockLock {
  aliases?: string[]
  group?: string
  key: string
  model: string
  original?: string
  source: string
  credit: string
  datum: number[]
  footprint: string
  license: string
  origin: string
  pins: number | null
  pitch: number | null
  revision: string
  size: number[]
  url: string
}
export interface StockPlacement {
  owner: string
  instance: string
  key: string
  x: number
  y: number
  z: number
  angle: number
  side: string
  flip?: boolean
  note: string
}
export interface ProjectStock {
  count: number
  digest: string
  placements: string
  format: string
  owners: { id: string; pose: string }[]
  locks: StockLock[]
}
export interface FactoryRecord {
  freeze?: ReturnType<typeof import('./production/resolve.ts').place>
  report: ReturnType<typeof import('./production/flow.ts').report>
  coverage?: 'front-envelope'
  presentation?: { turn: number }
  lighting?: import('./production/lighting.ts').FactoryLighting
  baseline: string
  created: string
  inventory: string
  plan: string
  protocol: string
  sourceStamp: string
  basis?: string
  selections?: string
  receipt?: ReturnType<typeof import('./production/flow.ts').makeReceipt>
  imprint?: { asset: string; geometry: string; model: string; order: string; recipe: string } & Pick<
    Awaited<ReturnType<typeof import('./production/lettering.ts').buildPrint>>,
    'textures' | 'coatings'
  >
}
export type ProjectOptics = import('./production/optics.ts').OpticalStudy & {
  transferSources?: string
  transfer?: {
    artworks: number
    image: string
    lines: number
    order: string
    placements: number
    stamp: string
    table: string
  }
}
export interface Project {
  recipe?: { key: string; revision: string; form: string }
  renewalBase?: { order: string; digest: string; rev: number }
  schema: number
  id: string
  category: Category
  identity: Identity
  sandbox: boolean
  entryPolicy?: number
  links: SourceLink[]
  sources: Source[]
  board: { mode: string; source: string; proof: string; note: string }
  facts: Fact[]
  align: Record<string, Alignment>
  bom: BillOfMaterials
  exceptions: Record<string, SourceProof>
  zoneNote: string
  model: ProjectModel | null
  comparisons: Record<string, Comparison>
  approval: {
    at: string
    by: string
    note: string
    digest: string
    checklist: string[]
    ruleDigest: string
  } | null
  stock?: ProjectStock
  factory?: FactoryRecord
  optics?: ProjectOptics
  profile?: {
    blob: string
    model: string
    format: string
    parts: number
    modes: number
    paths: number
    muxes: number
  }
  cover?: string
  dispositions?: Disposition[]
}
export interface Disposition {
  board: string
  refs: string[]
  kind: string
  note: string
  proof: string
  data?: string
  at: string
}
export type ProjectEdit = Revision & { target?: string; message?: string }
export interface Revision {
  doc: Project
  rev: number
  at: string
  digest: string
  note: string
}

export type FactDraft = Pick<Fact, 'field' | 'source' | 'quote'> &
  Partial<Omit<Fact, 'value'>> & { value: string | number }
export type SourceMeta = Partial<Source> & { filename?: string }
export interface ProjectChange {
  rev?: number
  from?: number
  previous?: string
  front?: string
  back?: string
  note?: string
  identity?: Partial<Identity>
  link?: Partial<SourceLink> | string
  id?: string
  meta?: SourceMeta
  source?: string
  page?: number
  mode?: string
  proof?: string
  status?: string
  level?: string
  reason?: string
  fact?: FactDraft
  side?: string
  points?: { check?: boolean; mm: number[]; px: number[] }[]
  bom?: BillOfMaterials
  zoneNote?: string
  exceptions?: Record<string, SourceProof>
  owner?: string
  expected?: string
  entries?: (Pick<StockPlacement, 'owner' | 'key'> & Partial<StockPlacement>)[]
  filename?: string
  cell?: string
  geometry?: string
  view?: string
  digest?: string
  checklist?: Record<string, boolean>
  by?: string
  key?: string
  seed?: string
  refs?: string[]
  kind?: string
  turn?: number
}

export interface AutoMatch {
  owner: string
  key: string
  flip?: boolean
  turn?: number
}

export interface FitReport {
  method: string
  tolerance: number
  candidates: number
  instances?: number
  separated: [string, string][]
  intersections: [string, string, number][]
  passages?: {
    zone: string
    failed: [string, string][]
    shaft?: { id: string; shape: string; radius: number }
    locator?: import('./crew/cert/locators.ts').Locator
  }[]
  cardFrame?: { schema: string; id: string; asset: string; proof: string; registration: string; xy: XY }
}

export interface PartOrigin {
  kind: string
  level?: string
  id: string
  hash: string
  detail?: string
  stockKey?: string
}
export interface LiveSkill {
  category?: string
  hide?: string[]
  defaultHidden?: string[]
  port?: string
  focus?: string[]
  emitting?: boolean
  explodeSpace?: string
  scopeNote?: string
}
export type FramePart =
  | (Pick<BomPart, 'id' | 'x' | 'y' | 'z' | 'w' | 'h' | 'd'> & Partial<BomPart>)
  | (Pick<Component, 'id' | 'center' | 'size'> & Partial<Component>)
export interface FrameModel {
  id: string
  hash: string
  bytes: number
  triangles?: number
  components: Component[]
  dimensions: Pick<Identity, 'width' | 'height' | 'depth'>
  skill?: LiveSkill
  standard?: ReturnType<typeof import('./crew/four/standard.ts').synopsis>
}
export interface LiveStep {
  rev: number
  seq: number
  label: string
  at: string
  model: FrameModel
}
export interface LiveState extends Omit<LiveStep, 'model'> {
  id: string
  job: string
  base: string
  phase: string
  proof?: string
  model?: FrameModel
  steps?: LiveStep[]
  history?: string[]
  workflow?: number | 'skill'
}
export interface EntryMarker {
  id: string
  at: string
  prior: string | null
}
export type EntryReport = ReturnType<typeof import('./production/entry.ts').inspection> & {
  rev: number
  digest: string
  prior: string | null
}
export type PrefabFrame = Omit<LiveStep, 'rev'>
export interface PrefabState extends LiveStep {
  proof: string
  job: string
  digest: string
  id: string
  limits: string[]
  missing: string[]
  steps: PrefabFrame[]
}
export interface FrameOptions {
  label?: string
  parts?: FramePart[]
  internal?: boolean
  summary?: Partial<ModelSummary> & { meshNodes?: MeshRecord[] }
  guard?: () => void
  standard?: FrameModel['standard']
  skill?: { dimensions: FrameModel['dimensions']; view: LiveSkill }
}

export interface PrefabReview {
  at: string
  proof: string
  session: string
  approved: boolean
  allowed: string[]
  observation: string
  limits: string[]
}
