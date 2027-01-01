import type { AtlasView, FinishTable, ModelComponent } from '@partscope/fit/types'
import type { StageDisplay, StageModel } from '@partscope/renderer/studio/types'
import type { PackagePlate } from '../atlas/PackageCompare.tsx'

export interface PartSource {
  kind: string
  id?: string
  hash?: string
  detail?: string
  stockKey?: string
  origin?: string | { target?: string; targetLabel?: string; label?: string; sourceLabel?: string }
}

// A link may point to a partial snapshot before the complete mesh is available.
export interface Part extends Omit<ModelComponent, 'center' | 'size' | 'explode'> {
  center?: number[]
  size?: number[]
  explode?: number[]
  source?: PartSource
  marking?: string
  evidenceKind?: string
  proof?: string
}
type Pose = Partial<AtlasView> & { yaw?: number; duration?: number }
interface FrameSkill {
  hide?: string[]
  explodeSpace?: string
  boardPoses?: { sockets?: Record<string, Record<string, Pose>>; explode?: Pose }
  finishes?: FinishTable
  packages?: PackagePlate[]
  scopeNote?: string
  evidenceKind?: string
}
export interface PartModel {
  components: Part[]
  dimensions?: { width: number; height: number }
  skill?: FrameSkill
}
export interface LiveModel extends StageModel {
  hash: string
  triangles?: number
  components: (ModelComponent & Part)[]
  skill?: StageModel['skill'] & FrameSkill
  print?: NonNullable<StageModel['print']> & { url?: string; model?: string }
}
export type LiveStage = ReturnType<typeof import('@partscope/renderer/studio/stage').mountStage>
export type PartRequest = ReturnType<typeof import('./LivePartView.ts').readPartLink>
export type Interaction = { select: (id: string) => void; reset: () => void }
export interface FrameStep {
  seq: number
  hash: string
  label: string
  at: string
}
export interface Coverage {
  done: number
  total: number
  next?: string
  steps: { label: string; count: number; total: number; missing: string[] }[]
}
export interface Standard {
  open: number
  uncertain: number
  missingReferences: number
  release: string
  priority: string[]
}
export interface Gate {
  blocked: boolean
  align: { maxCheck?: number }[]
  pointMode: string
  alignmentWarning?: { code: string; message: string }
  photos: number
  images: number
  accepted: number
  pending: number
  cover?: { id: string; url: string; label: string }
  issues: { message: string }[]
  steps: { id: 'identity' | 'sources' | 'board' | 'facts' | 'align'; count: number }[]
}
interface Preview {
  job: string
  model?: LiveModel | null
  steps?: FrameStep[]
  seq: number
  label: string
  at: string
}
export interface Stream extends Preview {
  id: string
  name: string
  rev: number
  phase: string
  source: string
  draft: boolean
  saved?: LiveModel | null
  partFrames?: Record<string, number>
  prefab?: Preview & { limits: string[]; missing: string[] }
  gate?: Gate
  display?: StageDisplay | null
  historical?: number
  standard?: Standard
  coverage?: Coverage
  workflow?: number | 'skill'
  pose?: string
  request?: string
}

export interface Job {
  id: string
  key: string
  state: string
  name: string
  last: string
  running?: string[]
  workflow?: number | 'skill'
  slot?: number
  note?: string
  parts?: number
  frame?: number
  count?: number
  total?: number
  active?: boolean
  reserved?: number
  seat?: { slot: number }
  draining?: boolean
  skill?: boolean
  donor?: { total: number; fit?: { regions: number } }
  prefab?: { ready: boolean }
}
export type Phases = Record<string, { label?: string; partial?: boolean }>
export interface Crew {
  phases: Phases
  skillOnly?: boolean
  team?: {
    slots: (Pick<Job, 'id' | 'name' | 'state' | 'active' | 'parts' | 'frame'> & {
      slot: number
      job: string
      note: string
    })[]
  }
  orders?: Job[]
}
export type Catalog = { id: string; name: string }[]
export interface Station {
  id: string
  title: string
  label: string
  phase: string
  slot?: number
  summary?: string
  blocked?: boolean
  photos?: number
  facts?: number
  parts?: number
}
export interface Pipeline {
  id: string
  state: string
  note: string
  started: string
  rev: number
  events: { stage: string; at: string; note: string }[]
  total: number
  versions: number
  contacts: number
  printed: number
  coated: number
  leds: number
}
export interface CameraPose {
  view: string
  eye: number[]
  aim: number[]
  up: number[]
}
export interface Capture {
  part?: Part
  pose: CameraPose
  blob: Blob
}
export interface Lens {
  part?: string
  shoot: () => Promise<Capture>
}
export interface TicketTask {
  state: string
  role?: string
  attempts?: number
}
export type Task = TicketTask & { role: string }
export interface Ticket {
  id: string
  state: string
  tasks?: Record<string, TicketTask>
}
export interface IssueContext {
  id: string
  rev: number
  seq: number
  source: string
  hash?: string
  pose?: CameraPose
  part?: string
  point?: number[]
}
export interface IssueBody {
  target: string
  note: string
  context?: IssueContext
}
export interface IssueDraft<B extends Blob | null = Blob | null> {
  key: string
  blob: B
  data: IssueBody & { mode: string; restart: boolean; lengths: number[]; nonce: string }
}
export interface Receipt {
  id: string
  route?: string
  target?: string
  delivery: string
  state?: string
  note: string
  answer?: string
  image?: string
  context?: { image?: string; point?: number[] }
  media?: { id: string }[]
}
export interface ReportState {
  id: string
  rev: number
  seq: number
  source: string
  name: string
  hash?: string
  roles: string[]
  tasks: Task[]
  status: string
  warning?: string
  pose?: CameraPose
  blob?: Blob
  part?: Part
}
