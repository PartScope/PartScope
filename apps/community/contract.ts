// SPDX-License-Identifier: AGPL-3.0-only
// The web app imports only this module. No database bindings or review secrets.
export const kinds = ['request', 'fix', 'fit', 'bug', 'feature'] as const
export type Kind = (typeof kinds)[number]
export const stages = ['wanted', 'working', 'review', 'live'] as const
export type Stage = (typeof stages)[number]
export type IntakeKind = Kind | 'evidence'
export type Details = {
  description: string
  outcome: string
  reference: string
  context: string
  link: string
  fullBuild: boolean
}
export type Intake = Details & {
  kind: IntakeKind
  hardware: string
  target: string
  photo: string
}
export type Topic = {
  id: string
  kind: Kind
  title: string
  summary: string
  stage: Stage
  model: string
  issue: number
  created: number
  updated: number
  support: number
  evidence: number
}
export type Decision = 'pending' | 'approved' | 'merged' | 'declined'
export type Receipt = {
  id: string
  subject: string
  kind: IntakeKind
  decision: Decision
  target: string | null
  created: number
  updated: number
}
export type Activity = { topic: string; supported: number; following: number }
export type Personal = { receipts: Receipt[]; activity: Activity[] }
export type Review = Receipt & { details: Details; photo: number; similar: number; match: string | null }
export type Managed = Topic & { sync: '' | 'sending' | 'check' }
export type Progress = { stage: Stage; changed: number }
export type ReviewList = { items: Review[]; topics: Managed[]; github: boolean }
export type Posted = { receipt: Receipt; repeat: boolean }
export type Reaction = 'supported' | 'following'
export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
export function isKind(value: unknown): value is Kind {
  return kinds.some((k) => k === value)
}
export function isStage(value: unknown): value is Stage {
  return stages.some((s) => s === value)
}
export function isSlug(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,95}$/.test(value)
}
export function normalized(name: string) {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+]/gu, '')
}
export function modelIssue(kind: Kind) {
  return kind === 'request' || kind === 'fix'
}
export function repository(kind: Kind) {
  return modelIssue(kind) ? 'PartScope/PartScope-Models' : 'PartScope/PartScope'
}
export function thread(topic: Pick<Topic, 'kind' | 'issue'>) {
  return 'https://github.com/' + repository(topic.kind) + '/issues/' + topic.issue
}
export const pageSize = 80
export const photoLimit = 360 * 1024
export function isTopic(x: unknown): x is Topic {
  return (
    isRecord(x) &&
    isSlug(x.id) &&
    isKind(x.kind) &&
    isStage(x.stage) &&
    typeof x.title === 'string' &&
    x.title.length <= 160 &&
    typeof x.summary === 'string' &&
    x.summary.length <= 650 &&
    (x.model === '' || isSlug(x.model)) &&
    [x.issue, x.created, x.updated, x.support, x.evidence].every(
      (n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0,
    )
  )
}
