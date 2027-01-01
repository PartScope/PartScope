import type {
  CardDrive,
  HardwareProduct,
  Pair,
  RackSpec,
  SurfaceFinish,
  TracePlan,
  TraceChoice,
  TraceGate,
  Triple,
} from '@partscope/fit/types'
import type { RecipeOptions } from './recipes/types.ts'
import type { StageLighting, StageRemote, TrayUnit } from './studio/types.ts'
import type { ChipSite } from './chip-sites.ts'
import type { PowerStep } from './power-path.ts'

export type ClassicTransform = [number, number, number, number, number, number]
export type ClassicProduct = HardwareProduct & {
  home?: Triple
  fit?: [number, number, number, number, number]
}
export interface ClassicState extends Omit<StageLighting, 'recipe' | 'lighting'> {
  selected: number
  explode: boolean
  transform?: ClassicTransform | null
  focal: number
  hdr?: boolean
  diagram?: boolean
  vramMode?: string
  site?: ChipSite | null
  screen?: string
  spinning?: boolean
  spinRatio?: number
  dieCut?: number
  deckCut?: number
  fanLimit?: number
  uncovered?: boolean
  hiddenParts?: number[]
  bearingLift?: number
  branch?: string
  bare?: boolean
  wifiView?: string
  lighting?: StageLighting['lighting']
  recipe?: string
}
export type ClassicPick = (index: number, slot?: string, n?: number) => void
export interface ClassicView {
  visibilityGroups?: number[][]
  action: (command: string) => void
  schedule: () => void
  photo: () => void
  destroy: () => void
  refreshOptics?: (optics: HardwareProduct['optics']) => void
}
export interface ClassicPoint {
  i: number
  visible: boolean
  x: number
  y: number
  side: number
  dy: number
}
export interface ClassicFrame {
  points: ClassicPoint[]
  directions: Pair[]
  w: number
  h: number
  targetZoom: number
  transform: ClassicTransform | null
  hdr?: boolean
}
export interface ClassicRemote extends Pick<StageRemote, 'canvas' | 'ratio' | 'reduce' | 'probe'> {
  tipHeight?: number
  options: RecipeOptions
  paint: (frame: ClassicFrame) => void
  save: (filename: string) => void
}

// The package renderer shares camera, selection, and lighting state with
// procedural models. Only its own mounting and board controls live here.
export interface RoutePlan extends TracePlan {
  choices?: TraceChoice[]
  branch?: TraceChoice
  chain?: string[]
  selectedLink?: string
  scoped?: boolean
  slimSata?: boolean
  frameKeys?: string[] | null
}
export type AtlasTray = (CardDrive | NonNullable<RackSpec['trays']>[number]) & { id: string; m2?: boolean }
export interface AtlasState extends ClassicState {
  productId?: string
  type?: number
  labels: boolean
  side: string
  groupMode: string
  hole: number
  length: number
  joint: number
  plate?: string
  cpuSpread?: number
  finish?: SurfaceFinish
  inserts?: string[]
  caseInsert?: { stock: string[]; chosen: string[] } | null
  insertId?: string
  insertHidden: string[]
  caseProfile?: string
  caseEdition?: string
  shellHidden?: Set<string>
  bayDrives?: TrayUnit[]
  bayAttempt: number
  cardBays?: boolean
  trayBank?: AtlasTray[]
  activeTray?: string
  displaced?: string[]
  rotors?: string[] | null
  selector?: Record<string, Triple>
  edgeFace?: 'front' | 'back' | null
  lightPoint?: string | null
  power?: PowerStep | null
  socketMode: string
  tracking: string
  screen: string
  plan?: RoutePlan | null
  mux?: TraceGate | null
}
