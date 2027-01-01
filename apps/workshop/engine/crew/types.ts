import type { z } from 'zod'
import type { Library } from '../library.ts'
import type {
  Identity,
  ProjectChange,
  Revision,
  AutoMatch,
  InspectedModel,
  ModelSummary,
  BomPart,
  PhysicalIndex,
  FramePart,
} from '../project-types.ts'

export interface Usage {
  total: number
  cached: number
  output: number
}
export interface CrewFix {
  ticket?: string
  issue: string
  role: string
  detail?: string | import('./cert/contract.ts').CardIssue['detail']
  view?: string
  kind?: string
  note?: string
  source?: string
  part?: string
}
export interface CrewHandoff {
  key: string
  role: string
  source: string
  next: string
}
export interface CrewReport {
  sources: string[]
  summary: string
  findings: string[]
  fixes: CrewFix[]
  views: string[]
  compared: boolean
  checked: { key: string; view: string; source: string; observation: string }[]
  studio?: StudioView[]
}
export interface StudioView {
  source?: string
  focus?: string[]
  lights?: boolean
  hdr?: string | boolean
  ibl?: boolean
  ids?: string[]
  angle?: string | number
  picture?: string
  view?: string
  owner?: string
}
export interface CrewResult {
  ok: boolean
  issues?: string[]
  metrics?: CrewMetrics
  message?: string
}
export interface OperatorFrame {
  id: string
  hash?: string
  seq?: number
  rev?: number
  source?: string
  image?: string | { hash: string }
  point?: [number, number]
  part?: { id: string; label: string; side?: string; center?: number[]; size?: number[] }
  pose?: { eye: number[]; aim: number[]; up: number[]; view: string; target?: string }
}
export interface Feedback {
  note: string
  role: string
  view?: string
  kind?: string
  job?: string
  ok?: boolean
  message?: string
  asset?: string
  ticket?: string
  issues?: string[]
  at: string
  rev?: number
  by?: string
  id?: string
  model?: string
  priorAttempt?: number
  sentAt?: string
  context?: OperatorFrame
  attempt?: number
  reworkedAt?: string
  reworkedRev?: number
  chatId?: string
  issue?: string
  part?: string
  source?: string
  images?: number
  frame?: OperatorFrame
  legacyRole?: string
}
export interface CrewIssue {
  task?: string
  code?: string
  role?: string
  message: string
  part?: string
  source?: string
}
export interface CrewMetrics {
  preflight?: import('./preflight.ts').PreflightRecord
  unchangedEvidence?: boolean
  open?: number
  reusedAt?: number
  responses?: ReturnType<typeof import('./evidence/responses.ts').answerRequests>
  progress?: number
  advance?: boolean
  handoffs?: CrewHandoff[]
  retryable?: boolean
  code?: string
  timeout?: string
  proof?: string
  digest?: string
  hash?: string
  limitations?: string[]
  contacts?: number
  stage?: number | string
  warnings?: CrewIssue[]
  parts?: number
  accepted?: number
  category?: string
  choices?: number
  groups?: number
  identity?: Partial<Identity>
  missing?: CrewIssue[]
  originals?: number
  registrations?: { source: string; side: string }[]
  rev?: number
  sources?: number
  views?: string[] | number
  regions?: number
  limits?: string[]
  inherited?: boolean
  previous?: string[]
  zones?: number
  lastModel?: string
  asset?: string
  auto?: { owner: string; key: string }[]
  defined?: number
  estimated?: number
  level?: string
  library?: number
  locked?: number
  seq?: number
  standard?: Record<string, unknown>
  triangles?: number
  at?: string
  compared?: boolean
  rework?: CrewFix[]
  size?: number[]
  report?: CrewReport
}
export interface CrewTask {
  priorReceipt?: string
  recovered?: boolean
  cutoff?: boolean
  readingUsage?: Partial<Usage>
  coordinateRecheck?: boolean
  referenceRecheck?: boolean
  handoff?: string
  state: string
  attempts: number
  calls: number
  issues: string[]
  role: string
  tries: number
  finished?: string | null
  activity?: string
  after?: number
  returnBatch?: { at: string; by: string }
  lastError?: string
  lastPulse?: string
  reader?: string
  reading?: boolean
  session?: string
  started?: string
  thread?: string
  usage?: Usage
  tool?: string
  message?: string
  metrics?: CrewMetrics
  feedback?: string
}
export interface OrderInput {
  query: string
  id?: string
  source?: string
  prepare?: (order: Order) => void
}
export interface Order {
  currentRev?: number
  key: string
  feedback: Feedback[]
  id: string
  state: string
  tasks: Record<string, CrewTask>
  version?: number
  at: string
  created: string
  last: string
  model: string
  name: string
  query: string
  rev: number
  review: CrewMetrics | null
  round: number
  source: string
  usage: Usage
  workers: number
  workflow: number
  budget?: {
    savedChain?: string
    heldReason?: string
    heldEvidence?: CrewFix[]
    grouped?: boolean
    recoveries: number
    returns: number
    series: Record<string, Record<string, number>>
    starts: number
  }
  url?: string
  delivery?: import('./checkpoint.ts').StageHead
  pauseReason?: string
  renewal?: {
    priority: number
    form?: string
    revision?: number
    baseline?: string
    goal?: string
    tools?: string
    links?: string[]
    prepared?: number
  }
  plugin?: string
  prefab?: { proof: string; missing: string[]; limits: string[]; kind?: string }
  donor?: import('./donor/types.ts').DonorOrder
  description?: string
  halt?: { kind: string; role?: string; reason: string; repeat?: number; owner?: string; code?: string }
  born?: string
  busy?: number
  priority?: number
  project?: string
  reused?: boolean
}
export interface CrewEvent {
  item?: string
  delta?: string
  index?: number
  query?: string
  model?: string
  parts?: number
  level?: string
  partial?: boolean
  inputTokens?: number
  totalTokens?: number
  cachedInputTokens?: number
  outputTokens?: number
  seq?: number
  hash?: string
  type: string
  name?: string
  ok?: boolean
  summary?: string
  rev?: number
  label?: string
  message?: string
  thread?: string
  text?: string
  usage?: Usage
}
export interface ToolDescriptor {
  type?: string
  name: string
  description: string
  inputSchema: Record<string, unknown>
}
export interface ToolRequest {
  tool: string
  callId: string
  arguments?: unknown
}
export interface ToolItem {
  type: string
  text?: string
  imageUrl?: string
}
export interface ToolResult {
  success: boolean
  contentItems: ToolItem[]
}
export type ToolRun = (req: ToolRequest) => ToolResult | Promise<ToolResult>
export interface ToolHost {
  role?: string
  signal?: AbortSignal
  event?: (event: CrewEvent) => void
  callLimit?: number
}
export interface JobAssignment extends ToolHost {
  signal: AbortSignal
  role: string
  id: string

  lib: Library
  order: Order
  valid: () => void
  event: (event: CrewEvent) => void
  serialize: <T>(fn: () => T | Promise<T>) => Promise<T>
  session: string
  conversation: boolean
  feedback: Feedback[]
  handoffs: Feedback[]
  attach: (id: string, name: string, url: string, rev: number) => void
  confirmRemarks?: (remarks: Feedback[]) => void
  reading?: <T>(fn: () => Promise<T>) => Promise<T>
  inboxStart?: InboxMessage[]
}
export interface InboxMessage {
  seq: number
  job: string
  id: string
  nonce: string
  at: string
  rev: number
  note: string
  mode: string
  target: string
  media: string
  state: string
  owner: string
  lease: number
  answer: string
  error: string
  finished: string | null
  usage: string | null
  route: string
  delivery: string
  receipt: string | null
  session: string | null
  version: number
  legacyRole?: string
}
export interface MessageAttachment {
  hash: string
  width: number
  height: number
  context?: OperatorFrame
}
export interface JobContext extends JobAssignment {
  prefab?: ReturnType<typeof import('./prefab/gate.ts').scopeFor>
  startImages: Set<string>
  sawPhotos: Set<string>
  examined: Set<string>
  inspectedSources?: Map<string, string>
  sawModel?: boolean
  studioViews?: StudioView[]
  metrics?: CrewMetrics
  record?: CrewReport
  agentIssue?: CrewIssue
  reviewGaps?: typeof import('./four/render.ts').gaps
  nextSteps?: Map<string, CrewHandoff>
  catalog: ReturnType<typeof import('./host.ts').toolbox>['catalog']
  read: () => Revision
  change: (
    op: string,
    p?: ProjectChange,
    bytes?: Buffer,
  ) => Promise<import('../project-types.ts').ProjectEdit>
  tool: <Schema extends z.ZodType>(
    name: string,
    description: string,
    schema: Schema,
    handler: (input: z.output<Schema>) => unknown,
  ) => void
  add: (descriptor: ToolDescriptor, run: ToolRun) => void
  lastFrame?: {
    bytes: Buffer
    parts: BomPart[]
    meta: InspectedModel
    summary: ModelSummary
    rev: number
    standard: ReturnType<typeof import('./four/standard.ts').assess>
    warnings: CrewIssue[]
    auto: AutoMatch[]
    level: string
    library: number
    defined: number
    estimated: number
    seq: number
    asset: string
    triangles: number
  }
  frame?: (bytes: Buffer, parts: FramePart[], label?: string) => Promise<unknown>
  currentIndex?: () => PhysicalIndex
  lastIndex?: PhysicalIndex
  dirty?: boolean
}

export type ReadOnlyJob = Omit<JobContext, 'change' | 'attach'>
export interface CrewOptions {
  effort?: string
  publicSearch?: boolean
  webSearch?: boolean
  maxSearch?: number
  start?: import('../astra.ts').AstraChat
  timeout?: number
  maxCalls?: number
  evidenceRequest?: typeof import('./evidence/network.ts').fetchPublic
}
