import { z } from 'zod'
import { shellReport } from './fit-shape.ts'
import type { GrantRef } from './types.ts'
import fs from 'node:fs'
import { join, relative } from 'node:path'
import { need } from '../../util.ts'
export const address = (g: Pick<GrantRef, 'proof'>, kind: string) => 'crew/fit/1/' + g.proof + '/' + kind
export function loadStatic(site: string, filename: string, max = 3 * 1024 ** 2) {
  const path = join(site, filename)
  need(
    !relative(site, path).startsWith('..') &&
      fs.existsSync(path) &&
      fs.realpathSync(path) === path &&
      fs.lstatSync(path).isFile() &&
      fs.statSync(path).size <= max,
    '缺少合规的静态交付件 ' + filename,
  )
  return fs.readFileSync(path)
}
export const loadJSON = (site: string, key: string): unknown =>
  JSON.parse(
    loadStatic(site, key)
      .toString()
      .replace(/^\uFEFF/, ''),
  )

export const survey = z.strictObject({
  basis: z.string().length(64),
  readings: z
    .array(
      z.strictObject({
        source: z.string(),
        region: z.tuple([z.number(), z.number(), z.number(), z.number()]),
        feature: z.string().min(2).max(64),
        finding: z.string().min(12).max(460),
        use: z.enum(['measured', 'inferred', 'unknown']),
      }),
    )
    .min(6)
    .max(100),
  references: z.array(z.string().max(600)).max(50),
  fit: z.string().min(25).max(2200),
  limits: z.array(z.string().min(4).max(320)).min(2).max(90),
})

const text = z.string(),
  number = z.number(),
  strings = z.array(text)
const signed = { at: text, session: text, proof: text }
export const surveyRecord = z.strictObject({
  ...signed,
  script: text,
  artifact: survey,
  sources: z.array(z.strictObject({ id: text, hash: text })),
})
export const assemblyRecord = z.strictObject({
  ...signed,
  survey: text,
  basis: text,
  script: text,
  shell: text,
  report: shellReport,
  step: z.strictObject({ hash: text, seq: number, parts: number }),
  receipt: z.strictObject({
    base: text,
    asset: text,
    shell: text,
    parts: number,
    kept: number,
    fitted: number,
    contacts: number,
    locks: number,
    triangles: number,
    conflicts: strings,
    limits: strings,
    manifest: text,
  }),
})
const notes = z.record(text, text)
export const checkRecord = z.strictObject({
  ...signed,
  grant: text,
  assembly: text,
  checked: strings,
  renders: notes,
  review: z.strictObject({
    model: text,
    outcome: z.enum(['sample', 'return']),
    views: notes,
    limits: strings,
    issues: strings,
  }),
})
export const archived = z.strictObject({ assembly: assemblyRecord, check: checkRecord })
export type AssemblyRecord = z.output<typeof assemblyRecord>
export type CheckRecord = z.output<typeof checkRecord>
