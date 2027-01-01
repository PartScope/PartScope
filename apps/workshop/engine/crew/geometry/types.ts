import type { Project, BomPart, StockLock } from '../../project-types.ts'
export type AssemblyPart = Pick<
  BomPart,
  'id' | 'kind' | 'x' | 'y' | 'z' | 'w' | 'h' | 'd' | 'angle' | 'side' | 'material' | 'physical'
> & { marking?: string }
export type AssemblyProject =
  | Project
  | {
      identity: Pick<Project['identity'], 'width' | 'height' | 'depth'>
      bom?: Pick<Project['bom'], 'zones'>
      stock?: { placements: string; locks: Pick<StockLock, 'key' | 'size' | 'model'>[] }
    }
import type { GeometryGroup, GeometryInputs } from './contract.ts'
import type { GeometryRecipe } from '../four/render.ts'

export type GeometryJob<K extends keyof GeometryInputs = keyof GeometryInputs> = {
  [P in K]: [name: P, input: GeometryInputs[P]]
}[K]
export type ModelJob = GeometryJob<
  'geometry_define' | 'geometry_profile' | 'geometry_push' | 'geometry_commit'
>
export type GeometryChoice = ReturnType<typeof import('./stock.ts').decision>
export type GeometryRecord = GeometryRecipe['zones'][number] & { digest?: string }
export type LockedGroup = GeometryGroup & { pose: string }
// A partial exterior has no zone plan or board-derived pin counts.
export interface AssemblyChoice {
  item: Pick<GeometryChoice['item'], 'owner' | 'mode' | 'key'> & Partial<GeometryChoice['item']>
  pose: string
  model?: string
  stock?: string
  contacts?: number | null
  pitch?: number | null
  footprint?: string
}
export type BuildChoice = Omit<AssemblyChoice, 'pose'> & { pose?: string }
export interface BuildRecipe {
  choices: BuildChoice[]
  groups: LockedGroup[]
}
export interface AssemblyRecipe {
  choices: AssemblyChoice[]
  groups: LockedGroup[]
}
export interface LockedRecipe {
  choices: GeometryChoice[]
  groups: LockedGroup[]
  zones: GeometryRecord[]
}
export type Measurements = Awaited<ReturnType<typeof import('./metrology.ts').inspectAssembly>>
export interface PreviewTicket {
  key: string
  asset: string
  count: number
  full: boolean
  metrics: Measurements['metrics']
  digest: string
}
export interface GeometryDraft extends LockedRecipe {
  schema: string
  preview?: PreviewTicket
  detail?: PreviewTicket
  profilePlan?: { key: string; blob: string; stages: number; channels: number; nodes: number; wired: number }
}
export interface GeometryFault {
  key: string
  code: string
  issue: string
}
export type GeometryState = ReturnType<typeof import('./state.ts').checkpoint>
