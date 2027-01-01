// Validate the fields shared by the operator's packet, CLI and stock tools.
// Keep additional output fields intact when the CLI forwards a tool response.
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { ident, sha256, bindingType } from './contract.ts'

export function readOrder(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
}

const text = z.string(),
  count = z.number().int().nonnegative()
export const reviewsSchema = z.record(
  text,
  z.looseObject({ expected: text.optional(), preview: text.optional(), review: text.optional() }),
)
export const recipeSchema = z.object({
  plan: z.looseObject({ id: ident }),
  upstream: z.record(text, text).optional(),
  requests: z.record(text, z.looseObject({ family: ident })).optional(),
  exclusions: z.record(text, text).optional(),
  reviews: reviewsSchema.optional(),
  bindings: z.array(bindingType).optional(),
})
export const inventorySchema = z.looseObject({
  rows: z.array(
    z.looseObject({
      family: ident,
      instances: count,
      matches: z.array(z.looseObject({ key: text, sha256 })),
      remote: z.array(z.looseObject({ candidate: text.optional() })),
    }),
  ),
  families: count,
  missing: count,
  suggested: z.array(bindingType),
})
export const activeStatus = z.looseObject({ plan: sha256, issues: z.array(text), inventory: inventorySchema })
export const proofSchema = z.looseObject({ sha256, preview: sha256 })
export const remoteDraft = z.looseObject({ key: text, ticket: text.optional(), sha256 })
export const generatedDraft = remoteDraft.extend({ ticket: text, family: ident })
export const candidatesSchema = z.object({
  id: text,
  rev: count,
  job: text,
  plan: sha256,
  drafts: z.array(generatedDraft.extend({ preview: sha256 })),
  reused: z.array(z.object({ family: ident, count, candidates: z.array(text) })),
  unresolved: z.array(
    z.object({
      family: ident,
      reason: text,
      candidates: z.array(z.looseObject({ candidate: text.optional() })),
    }),
  ),
})
export const stockInfo = z.looseObject({ sha256, viewed: z.boolean() })
export const buildResult = z.object({
  hash: sha256,
  rev: count,
  instances: count,
  unique: count,
  contacts: count,
  frames: count,
  deviations: z.array(z.looseObject({ id: text, overlap: z.number(), note: text })),
})
export const revision = z.object({ rev: count })
export const planReport = z.object({ report: z.object({ count, families: count }) })

const job = z.object({
  id: text,
  rev: count,
  recipe: text,
  lighting: text.optional(),
  lightingExpected: text.optional(),
  print: text.optional(),
  printExpected: text.optional(),
  origin: text.optional(),
  review: text.optional(),
  retained: z.looseObject({ library: text }).optional(),
  observations: text.optional(),
  digest: text.optional(),
  expected: text.optional(),
  online: z.boolean().optional(),
  replace: z.boolean().optional(),
})
export const jobsSchema = z.object({
  format: text,
  jobs: z.array(job),
  workers: z.union([count, text]).optional(),
})
export const runTask = job.extend({
  job: text,
  out: text,
  offline: z.boolean(),
  replace: z.boolean(),
  checkin: z.boolean(),
})
export type RunTask = z.output<typeof runTask>
export const runSummary = z.looseObject({
  id: text,
  job: text,
  at: text,
  state: text,
  stage: text,
  note: text,
})
export type RunSummary = z.output<typeof runSummary>
export interface KitFlags {
  rev?: string | number
  page?: string | number
  session?: string
  offline?: boolean
  out?: string
  expected?: string
}
