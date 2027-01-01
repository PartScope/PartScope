import type { JobContext } from '../types.ts'
import { z } from 'zod'
import type { donorState } from './state.ts'

const text = z.string(),
  num = z.number(),
  time = { session: text, at: text }
export const grantSchema = z.strictObject({
  schema: z.literal('PartScope/donor-grant/1'),
  id: text,
  job: text,
  rev: num,
  digest: text,
  operator: text,
  sku: text,
  contract: text,
  nonce: text,
  at: text,
  proof: text,
})
export type Grant = z.output<typeof grantSchema>
export type GrantRef = Pick<Grant, 'id' | 'job' | 'proof'>
export interface DonorOrder {
  grant: Grant
  scope: string
  evidence?: ReturnType<typeof donorState>
}

const identity = { id: text, sku: text, role: text, face: text, width: num, height: num, url: text }
const record = z.strictObject({
  ...identity,
  level: z.literal('inferred'),
  hash: text,
  mime: text,
  bytes: num,
  page: z.strictObject({ url: text, title: text, hash: text, bytes: num }),
})
export type SourceRecord = z.output<typeof record>
export type Reference = Pick<SourceRecord, keyof typeof identity> & {
  title: string
  page: string
  files: Record<string, string>
}
const pair = z.tuple([num, num]),
  sides = z.tuple([pair, pair])
export const marksSchema = z.strictObject({
  id: text,
  upper: sides,
  lower: sides,
  holes: sides,
  key: pair,
  note: text,
})
export type Marks = z.output<typeof marksSchema>

// Retain every field of the optical fit for the digest. Replay independently
// rebuilds the full transform from the original bytes and the pinned stock.
const transform = z.looseObject({
  stock: z.looseObject({ key: text }),
  usage: text,
  face: text,
  banks: z.array(num),
  mechanics: text,
  pxToMM: z.array(num),
  mmToPX: z.array(num),
  maxCheck: num,
  rms: num,
  points: z.array(z.looseObject({ name: text, px: pair })),
})
export const progressSchema = z.strictObject({
  key: text,
  proof: text,
  records: z.record(text, record),
  seen: z.record(text, z.strictObject({ ...time, hash: text })),
  registrations: z.record(text, z.strictObject({ ...time, input: marksSchema, transform })),
  verified: z.strictObject({ ...time, digest: text }).nullable(),
})
export type Progress = z.output<typeof progressSchema>

export type DonorContext = Omit<JobContext, 'change' | 'attach'>
export type StockMetrics = Extract<
  Awaited<ReturnType<typeof import('./stock.ts').donorStockResult>>,
  { ok: true }
>['metrics']
export type DonorReport = Extract<Awaited<ReturnType<typeof import('./index.ts').donorResult>>, { ok: true }>
export interface ModelContext extends Omit<DonorContext, 'frame'> {
  donor: DonorReport['metrics']
  annotation: import('./annotation.ts').LayoutMetrics
  stock: StockMetrics
  seenDonor: Map<string, string>
  frame: (
    bytes: Buffer,
    parts: import('../../project-types.ts').FramePart[],
    label?: string,
  ) => ReturnType<typeof import('../prefab/stream.ts').pushPrefab>
}
