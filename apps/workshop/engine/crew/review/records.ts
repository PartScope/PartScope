import type { PixelBox } from '../view-types.ts'
import type { RenderQuery } from './camera.ts'
import type { Measurement, Inspection } from './measure.ts'
import type { CrewFix } from '../types.ts'
export type FrameRender = Awaited<ReturnType<typeof import('./render.ts').render>>
export interface FrameRecord {
  id: string
  binding: string
  admission: string
  photo: string
  source: string
  model: string
  image: string
  view: string
  query: RenderQuery
  at: string
  camera: FrameRender['metrics']
  issues: string[]
  imageTest: Awaited<ReturnType<typeof import('./evidence.ts').compareImage>>['imageTest']
}
export interface ZoomRecord {
  id: string
  binding: string
  frame: string
  photo: PixelBox
  model: PixelBox
  image: string
  issues: string[]
  metrics: Awaited<ReturnType<typeof import('./evidence.ts').compareCrop>>['metrics']
}
export interface Decision {
  view: string
  source: string
  by: string
  note: string
  digest: string
  admission: string
  model: string
  photo: string
  comparison: string
  binding: string
  frame: string
  zoom?: string
  observations: string
}
export interface InspectionRecord {
  binding: string
  admission: string
  rev: number
  model: string
  at: string
  ok: boolean
  issues: string[]
  metrics: Partial<Inspection['metrics']>
}
export interface Observation {
  part: string
  binding: string
  observation: string
  limit?: string
  source?: string
}
export interface LoggedObservation extends Observation {
  name: string
  admission: string
  model: string
  ticket: string
  probes: string
  rays: number
  rev: number
  at: string
  session: string
}
export interface Finding extends CrewFix {
  stage: string
  frame?: string
  zoom?: string
}
export interface Defect extends Finding {
  id: string
  rev?: number
  at: string
  attempts: number
  binding: string
  proof: string
  model: string | null
  coordinateRecheck?: NonNullable<ReturnType<typeof import('../coordinate.ts').frameCorrection>>
  referenceRecheck?: { sources: string[] }
}
export interface Rework extends CrewFix {
  code?: string
  target?: string
  ticket?: string
  attempts?: number
  coordinateRecheck?: Defect['coordinateRecheck']
  referenceRecheck?: Defect['referenceRecheck']
}
export interface ReviewRecords {
  queue: Defect[]
  rejected: Defect
  frame: FrameRecord
  zoom: ZoomRecord
  notes: LoggedObservation[]
  inspection: InspectionRecord
  decision: Decision
  rays: Measurement[]
}
