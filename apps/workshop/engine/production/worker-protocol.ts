import { z } from 'zod'

// Each tool validates its operation-specific arguments before execution.
export const factoryAction = z.enum(['check', 'submit', 'rescan', 'lock', 'preview', 'checkin'])
export const actionPayload = z.object({
  base: z.string(),
  id: z.string(),
  op: factoryAction,
  p: z.looseObject({ rev: z.number().int().positive() }),
})
export const thumbnailPayload = z.object({
  path: z.string(),
  digest: z.string(),
  flip: z.boolean(),
  category: z.string(),
})
export const workerMessage = z.object({
  result: z.unknown().optional(),
  error: z
    .object({ message: z.string(), status: z.number().optional(), code: z.string().optional() })
    .optional(),
})
