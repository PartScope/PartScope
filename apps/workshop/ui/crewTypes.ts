import type { StageHead } from '../engine/crew/checkpoint.ts'
import type { CrewTask, CrewMetrics, Feedback, Order } from '../engine/crew/types.ts'
import type { TimelineItem } from '../engine/crew/timeline.ts'
export type { TimelineItem }

export type ProjectLink = (id: string, stage: string) => string
export type CrewAction = (operation: string, values?: object) => Promise<boolean>
export type Reply = { role: string; note?: string }
export type StartFeedback = (role: string, note?: string) => void
export type Phase = { label: string; deps: string[]; work: string; donor?: boolean; partial?: boolean }
export type Phases = Record<string, Phase>
export type Step = CrewTask
export type StructureReport = ReturnType<typeof import('../engine/crew/four/standard.ts').assess> & {
  modelRev?: number
}
export type Validation = Omit<
  NonNullable<ReturnType<typeof import('../engine/crew/review/progress.ts').progress>>,
  'log'
> & { log: JobEvent[] }
type JobEvent = { seq: number; at: string; kind: string; role: string; note: string }

// Stage saves predate tiered deliveries. Newer responses can supply canonical
// links and a creation time in place of the older token and timestamp.
export type DeliveryInfo = Pick<StageHead, 'scope'> &
  Partial<
    Pick<
      StageHead,
      | 'level'
      | 'title'
      | 'hash'
      | 'reason'
      | 'token'
      | 'at'
      | 'modelRev'
      | 'rev'
      | 'reviewRequired'
      | 'facts'
      | 'parts'
      | 'triangles'
      | 'warnings'
    >
  > & {
    preview?: string
    download?: string
    created?: string
    revision?: number
  }
type JobBase = Pick<
  Order,
  | 'key'
  | 'id'
  | 'name'
  | 'query'
  | 'rev'
  | 'created'
  | 'model'
  | 'state'
  | 'last'
  | 'round'
  | 'workers'
  | 'usage'
  | 'halt'
  | 'pauseReason'
  | 'renewal'
> & {
  workflow?: number
  ready: string[]
  delivery?: DeliveryInfo | null
  seat?: { slot: number; since: string } | null
  reserved?: number
  pending?: boolean
  draining?: boolean
  atlas?: { revision: number }
}
export type QueueRow = JobBase & {
  count: number
  running: string[]
  nextTry?: number | null
  blockers: { role: string; issue?: string }[]
  donor?: { total: number }
  prefab?: { total: number; done: number }
  standard?: ReturnType<typeof import('../engine/crew/four/standard.ts').synopsis>
}
export type Ticket = JobBase &
  Pick<Order, 'review' | 'budget' | 'prefab' | 'donor'> & {
    tasks: Record<string, Step>
    events: JobEvent[]
    bounds?: typeof import('../engine/crew/history.ts').limits
    standard?: StructureReport
    validation?: Validation | CrewMetrics
    validationError?: string
    feedback: OperatorNote[]
    timeline?: MessagePage<TimelineItem>
    chat?: MessagePage<ChatItem>
    responses?: FeedbackResult[]
  }
export type Catalog = {
  orders: QueueRow[]
  phases: Phases
  capacity: number
  seatCapacity: number
  seats: number
  skillOnly: boolean
  team?: SkillTeam
}
export interface SkillSlot {
  slot: number
  job: string
  id: string
  name: string
  sku: string
  state: string
  active: boolean
  at: string | null
  rev: number
  frame: number
  references: number
  supplement: number
  plan: boolean
  asset: boolean
  proof: boolean
  comparison: boolean
  catalog?: boolean
  focus?: string
  parts?: number
  triangles?: number
  note?: string
  scope?: string
}
export type SkillTeam = {
  slots: SkillSlot[]
  capacity?: number
  concurrency: number
  sessionAgents: number
  active: number
  queued: number
}

export type MessagePage<T> = { items: T[]; before: number }
export type ChatItem = ReturnType<import('../engine/crew/dialogue.ts').Dialogue['list']>['items'][number]
type OperatorNote = Pick<
  Feedback,
  'id' | 'chatId' | 'by' | 'at' | 'role' | 'sentAt' | 'reworkedAt' | 'note' | 'context'
>
export type FeedbackResult = Omit<
  ReturnType<typeof import('../engine/crew/feedback-checks.ts').evaluateFeedback>[number],
  'note'
>
export type DifferenceRequest = FeedbackResult & {
  asset: string
  baseline: { asset: string; rev: number }
  links: Record<string, string | undefined>
}
