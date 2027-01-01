// The same declarative contract is used by the CLI, tool calls and import UI.
// No URLs, paths, JS or plug-ins supplied by the model are ever executed.
import { z } from 'zod'
import { gauges } from './extensions.ts'
import { policy } from '../../rules/contract.ts'
import { zoneSchema, explodeWindow } from '../assembly.ts'
import { groups, mounts } from '../stock/registry.ts'

export const protocol = 'PartScope/factory/2'
export const schemaVersion = 'PartScope/assembly/2'
export const object = <S extends z.ZodRawShape>(shape: S) => z.object(shape).strict()
export const ident = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,74}$/)
export const sha256 = z.string().regex(/^[a-f0-9]{64}$/)
const label = z.string().trim().min(1).max(140)
const why = z.string().trim().min(4).max(350)
const positive = z.number().positive().max(2400)
const mm = z.number().min(-2400).max(2400)
const triple = <T extends z.ZodType>(type: T) => z.tuple([type, type, type])
const side = z.enum(['front', 'back'])
const px = z.number().min(0).max(98000)
const pixel = z.tuple([px, px])
const norm = z.number().min(0).max(1)
const uv = z.tuple([norm, norm])
const box = z.tuple([px, px, px.positive(), px.positive()])
const attestation = object({
  source: ident,
  page: z.number().int().positive().optional(),
  detail: why,
  box: box.optional(),
})
const landmark = object({ px: pixel, mm: z.tuple([mm, mm]), check: z.boolean().default(false) })
export const sourceType = object({
  id: ident,
  hash: sha256,
  role: z.enum([
    'front',
    'back',
    'exterior',
    'detail',
    'drawing',
    'datasheet',
    'die',
    'identification',
    'boardview',
    'logo',
    'report',
  ]),
  note: why,
  page: z.number().int().positive().optional(),
  registration: object({ side, points: z.array(landmark).min(5).max(120) }).optional(),
})
export const familyType = object({
  id: ident,
  name: label,
  kind: z.enum(Object.keys(policy.parts)),
  material: z.enum(Object.keys(policy.surfaces)),
  scope: z.enum(['common', 'product']).default('common'),
  group: z.enum(groups),
  mount: z.enum(mounts),
  footprint: label,
  mpn: label.optional(),
  pitch: positive.optional(),
  pins: z.number().int().positive().max(10000).optional(),
  // A size envelope is measured independently of the selected model.
  size: triple(positive),
  tolerance: triple(z.number().nonnegative().max(0.5)).default([0.08, 0.08, 0.12]),
  evidence: z.array(attestation).min(1).max(12),
  limitations: why.optional(),
  // Explicit exclusions are scoped to a single plan. No historical entry is
  // modified, and another project can still reproduce its original geometry.
  exclude: z
    .array(object({ key: label, sha256, reason: z.string().min(12).max(300) }))
    .max(24)
    .optional(),
})
export const instanceType = object({
  id: ident,
  family: ident,
  side,
  x: mm,
  y: mm,
  z: mm.optional(),
  lift: z.number().min(0).max(1100).default(0),
  angle: z.enum(['0', '90', '180', '270']).default('0'),
  area: ident,
  proof: ident,
  box,
  detail: why.optional(),
  parent: ident.optional(),
  ref: label.optional(),
  phase: z.number().int().min(0).max(9),
  explode: triple(mm).optional(),
  explodeWindow,
  marking: label.optional(),
  // The distinction between readable markings and visible but unidentified
  // bodies is retained in the public summary and in the workshop.
  identity: z.enum(['marked', 'visible', 'measured']).default('visible'),
})
export const areaType = object({
  id: ident,
  name: label,
  subtitle: label,
  description: why,
  part: ident,
  explode: triple(mm).default([0, 0, 0]),
  explodeWindow,
  hide: z.array(ident).max(25).default([]),
  direction: z.enum(['front', 'back', 'edge']).default('front'),
  focus: z.tuple([positive, positive]).optional(),
  angles: triple(z.number().min(-6.284).max(6.284)).optional(),
})
const region = object({
  id: ident,
  label: label,
  description: why,
  grade: z.enum(['observed', 'documented', 'approximate']),
  source: ident,
  detail: why,
  points: z.array(uv).min(3).max(72),
  correspondence: ident.optional(),
})
const microLayer = object({
  id: ident,
  kind: z.enum(['die', 'package', 'architecture']).optional(),
  name: label,
  source: ident,
  crop: box,
  caption: why,
  regions: z.array(region).min(1).max(240),
})
export const microType = object({
  id: ident,
  family: ident,
  area: ident,
  name: label,
  subtitle: label,
  die: label,
  relationship: z.enum(['same-die', 'same-device', 'same-chip', 'comparison']),
  description: why,
  proof: attestation,
  orientation: why,
  layers: z.array(microLayer).min(1).max(12),
})
const gauge = object({
  id: ident,
  owner: ident,
  type: z.enum(['m2-m', 'm2-bm', 'probe', ...gauges.keys()]),
  basis: attestation,
  contacts: z.number().int().positive().max(12000).nullable(),
  pitch: positive.nullable(),
  // Generic gauges are expressed as independent lines in board coordinates.
  // Both open volumes (holes) and expected conductors can be checked.
  lines: z
    .array(
      object({
        at: triple(mm),
        to: triple(mm),
        expect: z.enum(['free', 'body', 'conductor']),
        number: label.optional(),
      }),
    )
    .max(12000)
    .default([]),
}).refine(
  (v) =>
    v.type === 'fan-mechanical'
      ? v.contacts === null && v.pitch === null
      : v.contacts != null && v.pitch != null,
  '纯机械量规应使用空针数和节距，接口量规必须标明触点与节距',
)
export const planType = object({
  format: z.literal(schemaVersion),
  id: ident,
  sku: label,
  variant: label,
  scope: why,
  thickness: positive,
  assemblyDatum: z.literal('envelope').optional(),
  coverage: z.literal('front-envelope').optional(),
  size: z.tuple([positive, positive]),
  basis: attestation,
  base: ident,
  frontPhoto: ident,
  backPhoto: ident.nullable(),
  sources: z.array(sourceType).min(3).max(400),
  families: z.array(familyType).min(1).max(1200),
  parts: z.array(instanceType).min(1).max(18000),
  areas: z.array(areaType).min(1).max(400),
  phases: z.array(label).min(1).max(10),
  gauges: z.array(gauge).min(1).max(60),
  zones: z.array(zoneSchema).max(300).default([]),
  // No automatic sign-off for hidden faces or absent optical imagery.
  missing: z
    .array(object({ name: label, reason: why, area: ident.optional() }))
    .max(400)
    .default([]),
  microscopy: z.array(microType).max(80).default([]),
})
export const bindingType = object({ family: ident, key: z.string().min(3).max(180), sha256, reason: why })
export const bindingList = z.array(bindingType).min(1).max(1200)
export const labels = [
  '资料与版次',
  '照片配准',
  '装配清单',
  '公共模型检索',
  '锁定版本',
  '实体装配',
  '接口与碰撞',
  '实物复核',
]
export const phases = [
  'evidence',
  'alignment',
  'inventory',
  'lookup',
  'locked',
  'assembly',
  'mechanical',
  'review',
]
