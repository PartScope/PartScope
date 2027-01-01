import type { Library } from '../library.ts'
import type { Source, XY } from '../project-types.ts'

export type ImageSource = Source & { width: number; height: number }
export type PixelBox = [number, number, number, number]
export interface SurveyIndex {
  gate: string
  digest: string
}
export interface SurveyPoint {
  id: string
  label: string
  side: string
  source: string
  px: XY
  mm: XY
  note: string
  kind?: string
}
export interface SurveyData {
  proof: string
  parts: SurveyPoint[]
  zones: SurveyPoint[]
  missing: string[]
}
export interface SurveyArchive extends SurveyIndex {
  rev: number
  job: string
}
export interface SurveyWitness {
  proof: string
  outcome: string
  rework: { role: string; issue: string }[]
  sources: string[]
  limitations: string[]
  session?: string
  at?: string
  observation?: string
}
export const surveyIndex = (lib: Library, id: string) =>
  lib.cache('crew/' + id + '/survey') as SurveyIndex | undefined
export const surveyWitness = (lib: Library, id: string) =>
  lib.cache('crew/verification/1/' + id) as SurveyWitness | undefined
export interface Anchor {
  id: string
  label: string
  side: string
  source: string
  kind?: string
  px?: number[]
  mm?: XY
  box?: PixelBox
}
export interface ViewBasis {
  parts: Anchor[]
  lookup: Map<string, Anchor>
  proof: string
  digest: string
  gate?: string
  zones?: Set<string>
}
export type PhotoMarks = ReturnType<typeof import('./multiview.ts').photoMarks>
export interface Recheck {
  prior: string
  basis: string
  survey: string
  rev: number
  job: string
  reader: string
  moved: string[]
  matched: string[]
  excluded: number
}
export interface PhotoDraft {
  at: string
  basis: string
  session: string
  view: PhotoMarks
  seal: string
  history?: Recheck
}
export interface ReviewedPhoto extends PhotoDraft {
  review: { session: string; at: string; reason: string; seal: string; history?: Recheck }
  stamp: string
}
export type PhotoRecord = PhotoDraft | ReviewedPhoto
export interface Followup {
  job: string
  photo: string
  hash: string
  basis: string
  stage: string
  draft: string | null
  tries: number
  at: string
  terminal: boolean
  retry: number
  why: string
  seal: string
}
export interface AnnotationPoint {
  id: string
  label: string
  category: string
  kind?: string
  side: string
  source: string
  sourceHash: string
  mode: string
  px: XY
  mm: XY
  box: number[] | null
  size: XY | null
  rotation: number | null
  radius: number | null
  z?: number
  depth?: number
  parent?: string | null
  level?: string
  note: string
}
export interface AnnotationObservation {
  id: string
  type: string
  label: string
  source: string
  sourceHash: string
  side: string
  px: XY
  box: PixelBox | null
  mode: string
  level: string
  verified: boolean
  rms?: number | null
  proof: string
  scope: string
  note: string
  from?: string
  fromHash?: string
  fromPx?: XY
}
export interface AnnotationSource {
  id: string
  label: string
  hash: string
  display?: string
  side: string
  width: number
  height: number
  view: string
  owner: string
  rms?: number | null
  maxCheck?: number | null
  mode?: string
  role?: string
  category?: string
  registered?: boolean
  canProject?: boolean
  scope?: string
  thumb?: string
  verified?: boolean
  rebasing?: boolean
  deferred?: boolean
  awaitReview?: boolean
  photoState?: string
  photoLabel?: string
  rechecked?: boolean
  recheckCount?: number
  viewNote?: string
  proof?: string
  projection?: {
    from: string
    fromHash: string
    count: number
    frameError: number
    proof: string
    scope: string
  }
}
export interface AnnotationResult {
  schema: string
  id: string
  rev: number
  order: NonNullable<ReturnType<typeof import('./annotations.ts').orderOf>>['order'] | null
  kind: string
  state: string
  proof: string | null
  digest: string | null
  issues: string[]
  missing: string[]
  sources: AnnotationSource[]
  parts: AnnotationPoint[]
  zones: AnnotationPoint[]
  observations: AnnotationObservation[]
  workflow?: number
  rebasing?: boolean
  donor?: ReturnType<typeof import('./donor/overlay.ts').donorOverlay>
  photoCounts?: Record<string, number>
  version?: string
}
