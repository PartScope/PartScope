import type * as T from 'three'
import type { HardwareProduct, Pair, Triple } from '@partscope/fit/types'
import type { kit } from './kit.ts'
import type { surfaceLibrary } from '../studio/surface.ts'

export type FanModel = NonNullable<HardwareProduct['fan']>
export type FanPalette = Record<
  'frame' | 'hub' | 'leaf' | 'wall' | 'shade' | 'pad' | 'wallBrown',
  T.MeshStandardMaterial
>
export type RecipePaint = string | T.Material
export type PrintedLabel = (
  s: string,
  tx: number,
  ty: number,
  size: number,
  color?: string | CanvasGradient,
  limit?: number,
  weight?: string | number,
  align?: CanvasTextAlign,
) => void
export type PaintLine = (x: number, y: number, w: number, h: number, color: string) => void
// Both the browser worker and the offline renderer provide this subset of Canvas 2D.
export interface PrintContext extends Pick<
  CanvasRenderingContext2D,
  | 'arc'
  | 'beginPath'
  | 'bezierCurveTo'
  | 'closePath'
  | 'createLinearGradient'
  | 'fillRect'
  | 'fillStyle'
  | 'fillText'
  | 'font'
  | 'lineJoin'
  | 'lineTo'
  | 'lineWidth'
  | 'moveTo'
  | 'quadraticCurveTo'
  | 'rect'
  | 'restore'
  | 'rotate'
  | 'save'
  | 'scale'
  | 'strokeStyle'
  | 'textAlign'
  | 'textBaseline'
  | 'transform'
  | 'translate'
> {
  fill(): void
  stroke(): void
  clip(): void
}
export interface PrintCanvas {
  width: number
  height: number
  getContext(kind: '2d'): PrintContext | null
}
export type PrintDrawing = (label: PrintedLabel, line: PaintLine, ctx: PrintContext) => void
export interface RecipeDetail {
  width: number
  height: number
  angles: Triple
  hide: string[]
  center?: T.Vector3
  internal?: boolean
  rear?: boolean
  silent?: boolean
  isolate?: string | string[]
  overview?: boolean
}
export interface RecipePin {
  p: T.Group
  pos: T.Vector3
  side: number
  dy: number
  detail?: RecipeDetail
}
export interface LightRig {
  active: (group: string) => boolean
  sample: (color: T.Color, group: string, t: number, base?: T.Color | null, index?: number) => void
}
export type OpticsStudy = NonNullable<HardwareProduct['optics']>
export interface ReliefMaps {
  width?: number
  height?: number
  front?: T.Texture
  back?: T.Texture
}
export interface StockEntry {
  name: string
  v: string
  n: string
  i: string
  finish: string
  style: [Triple, number, number]
}
export interface StockProof {
  id: string
  key: string
  footprint: string
  sha256: string
  size: Triple
  contacts: number | null
  pins: number | null
  pitch: number | null
  validation: string
  original: string
  sources: { url: string }[]
  mechanical?: boolean
  rays: number
  checks: {
    registration?: string
    passives?: number
    tool?: string
    sha256: string
    notice: string
    license: string
    step: string
    lands: unknown[]
    contacts: number
    rays: number
    triangles: number
    size: Triple
  }
}
interface Drill {
  x: number
  y: number
  bore: number
  land: number
  pin: string
}
export interface StockPacket {
  format: string
  source?: string
  revision: string
  license?: string
  credit: string
  notices?: Record<string, string>
  proof: StockProof
  fit?: {
    pitchMm: Pair
    centralMm: number
    columns: number
    rowsPerHalf: number
    mount?: string
    id: string
    die: Pair
    standOff: number
    passives: number
    registration: string
    orientation?: number
    body: Triple
    bodyCenter: Triple
    tabWidth: number
    exposedX: Pair
    height: number
    center: Triple
    cut: { left: number; right: number; top: number; bottom: number; fillet: number }
    datum: Triple
    signals: Drill[]
    power: Drill[]
    tabs: { x: number; y: number; bore: Pair; land: Pair }[]
  }
  mesh: StockEntry[]
}
export interface StockLocation {
  x: number
  y: number
  z: number
  turn?: number
  back?: boolean
  ref?: string
}
export interface StandardPart extends Pick<
  StockProof,
  'id' | 'key' | 'sha256' | 'validation' | 'size' | 'contacts' | 'pitch'
> {
  owner: string
  at: Triple
  turn: number
  back?: boolean
  source?: string
  license?: string
  ref?: string
}
export interface RecipeSettings {
  mm?: boolean
  light?: (on: boolean, seconds: number, rig?: LightRig) => void
  articulate?: (e: number) => void
  speedSwitch?: (n: number) => void
  homePivot?: Triple
  explodedPivot?: Triple
  insidePivot?: Triple
  insideFit?: Pair
  reverseX?: boolean
  openPitch?: number
  sceneRadius?: number
  uncover?: string[]
  formed?: { count: number; total: number }
  printed?: {
    x: number
    y: number
    z: number
    index: number | string
    key: string
    kind: string
    back: number
    angle: number
    method: string
    w: number
    h: number
    part: string
  }[]
  supplyStack?: number
  cemEdge?: boolean
  axial?: { bottom: number; cap: number; lo: number; hi: number; R: number }
  pcie?: Omit<StandardPart, 'key'> & {
    key: number
    stockVersion: string
    fingers: number
    edge: number
    standard: string
    pad: Pair
    sides: string[]
  }
  fingerKey?: Pair
  pinBores?: { x: number; y: number; drill: number; tag: string }[]
  supply?: StockPacket['fit']
  rails?: number[]
  memoryGrid?: [string, number, number][]
  finPitches?: number[]
  finCounts?: number[]
  heatPipes?: number
  placements?: {
    part: string
    kind: string
    x: number
    y: number
    w: number
    h: number
    back: boolean
    name: string
  }[]
  contactCount?: { vram: number; power: number }
  processor?: { passives: number; die: Pair; top: number; lock: StandardPart; turn: number }
  p6?: [number, number, number, number][]
  waterFootprints?: {
    qfn: {
      index: number
      x: number
      y: number
      pitch: number
      edgePins: number
      thermal: number
      turn: number
    }[]
    cans: { index: number; x: number; y: number; turn: number; terminals: number }[]
    polymers: { index: number; x: number; y: number; terminal: number; printed: boolean }[]
    lugs: ({ index: number } & Site)[]
    holeDots?: number[]
  }
  waterRear?: Record<string, number>
  waterDisplay?: {
    kind: string
    x: number
    y: number
    z: number
    length: number
    contacts: { y: number; bend: number; toe: number; level: number; seat: number }[]
  }[]
  waterThermal?: { x: number; y: number; width: number; height: number; start: number; end: number }[]
  waterBank?: WaterBank
  cable?: { length: number; nominal: number; clearance: number[]; points: Triple[] }
  bores?: {
    x: number
    y: number
    r: number
    hole?: number
    name?: string
    lo?: number
    hi?: number
    mate?: string[] | null
  }[]
  fan?: {
    impeller: T.Group
    motor: T.Group
    hub: number
    frame: T.Group
    rotatingRadius: number
    bore: number
  }
  standardParts?: StandardPart[]
  stockNotices?: Record<
    string,
    { key: string; credit: string; license: string; url: string; notices: Record<string, string> }
  >
  tubes?: { length: number; outer: number; centre: T.Vector3[]; deployed?: number; path?: T.Vector3[] }[]
}
export interface RecipeOptions {
  asCast?: boolean
  base?: string
  casting?: Record<string, string>
  images?: Record<string, PrintCanvas | ImageBitmap>
  createCanvas?: () => PrintCanvas
  standard?: Record<string, StockPacket>
  workshop?: boolean
}
export interface RecipeContext {
  finish: ReturnType<typeof surfaceLibrary>['finish']
  id: string
  product: HardwareProduct
  W: number
  H: number
  add<G extends T.BufferGeometry, M extends T.Material>(
    p: T.Group,
    g: G,
    m: M,
    x: number,
    y: number,
    z: number,
  ): T.Mesh<G, M>
  add(
    p: T.Group,
    g: T.BufferGeometry,
    m: RecipePaint | RecipePaint[],
    x: number,
    y: number,
    z: number,
  ): T.Mesh
  block: (
    p: T.Group,
    x: number,
    y: number,
    w: number,
    h: number,
    z: number,
    d: number,
    c: RecipePaint | RecipePaint[],
    r?: number,
  ) => T.Mesh
  part: (name: string, lift: number, dx?: number, dy?: number) => T.Group
  pcb: T.Group
  pin: (p: T.Group, x: number, y: number, z: number, side: number, dy: number) => void
  pins: RecipePin[]
  meshes: T.Mesh[]
  textures: T.Texture[]
  settings: RecipeSettings
  load: (src: string) => T.Texture
  options: RecipeOptions
}
export type RecipeKit = ReturnType<typeof kit> & {
  printAngle?: (index: number | string) => number | undefined
  imprint?: (
    parent: T.Group,
    index: number | string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
  ) => boolean
}

interface Site {
  x: number
  y: number
  w: number
  h: number
}
export interface WaterBank {
  outlineCount?: number
  can: { index: number; x: number; y: number; top: number; turn: number; label: string }[]
  holes: { x: number; y: number; r: number; R: number; tag: string; square?: boolean }[]
  slots: Site[]
  pads: (Site & { index: number })[]
  headers: { index: number; x: number; y: number; rot: number; poles: number | null; guide: string }[]
  marks: (Site & { id: string })[]
  inductorSites: (Site & { index: number; code: string })[][]
  terminals: (Site & { index: number; turn: number; long: boolean })[]
}
