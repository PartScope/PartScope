import { z } from 'zod'
import { ad103 as original } from './noctua4080-survey.ts'
import { centres as points } from './pro6000-centres.ts'

const n = z.number()
const pair = z.tuple([n, n])
export const surveySchema = z.looseObject({
  size: pair,
  die: pair,
  hits: z.array(z.tuple([z.string(), n, n, n, n], n)),
  digest: z.string(),
  landmarks: z.array(z.tuple([z.string(), n, n, n])),
  photo: z.string(),
  source: z.string(),
})
export const ad103 = surveySchema.parse(original)
export const centres = z.array(z.tuple([n, n, n, n])).parse(points)
