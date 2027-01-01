import type { Project, NewProject, Revision } from '../engine/project-types.ts'

export type ProjectEntry = ReturnType<typeof import('../engine/project.ts').summary>
export type ProjectSnapshot = ReturnType<typeof import('../engine/project.ts').snapshot> & {
  display?: ReturnType<typeof import('../engine/production/display.ts').displayView>
  workshop?: { workflow: 4; key: string }
  message?: string
  target?: string
  version?: string
}
export type HistoryEntry = Omit<Revision, 'doc'>
export type AuditIssue = ProjectSnapshot['audit']['issues'][number]

export interface WorkshopBase {
  token: string
  version: string
  policy: typeof import('../rules/contract.ts').policy
  recipes: typeof import('../rules/contract.ts').recipes
  projects: ProjectEntry[]
  samples?: ReturnType<typeof import('../engine/samples/api.ts').listSamples>['items']
  requested?: string
  allowedHosts: string[]
}
export interface ActionOptions {
  label?: string
  factory?: boolean
  sample?: boolean
  quiet?: boolean
  propagate?: boolean
}
export interface Notification {
  text: string
  type: string
}
export interface DeskState {
  reload(): void
  base: WorkshopBase
  policy: typeof import('../rules/contract.ts').policy
  projects: ProjectEntry[]
  where: { id: string; tab: string; target: string }
  tab: string
  target: string
  go(tab: string, key?: string, projectId?: string): void
  run(
    op: string,
    params?: object,
    data?: Blob | null,
    options?: ActionOptions,
  ): Promise<ProjectSnapshot | null>
  create(params: NewProject): Promise<void>
  notify(text: string, type?: string): void
  setModal(name: string): void
  modal: string
  setDrawer(name: string): void
  drawer: string
  busy: string
  doc?: Project
  snap?: ProjectSnapshot
}
