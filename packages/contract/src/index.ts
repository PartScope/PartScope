import { z } from 'zod'
import { assemblyInfoSchema, exampleSchema } from './registration.ts'
import { categories, variants, actions } from './client.ts'
export { caseProfileId, checkBoardRegistration } from './registration.ts'
export * from './client.ts'
const segment =
  /^(?!con(?:\.|$)|nul(?:\.|$)|prn(?:\.|$)|aux(?:\.|$)|(?:com|lpt)[0-9](?:\.|$))[a-z0-9_-][a-z0-9_.-]{0,110}(?<!\.)$/i
export const safePath = (s: string) =>
  s.length <= 190 &&
  s.split('/').every((v) => segment.test(v)) &&
  /\.(?:glb(?:\.gz)?|png|webp|jpe?g|json|txt|md|ktx2|hdr|bin)$/.test(s)
export const resource = z.string().refine(safePath, '资源路径无效')
export const idSchema = z
  .string()
  .min(1)
  .max(96)
  .regex(/^[a-z0-9][a-z0-9_-]*$/)
  .refine(
    (s) =>
      segment.test(s) &&
      ![
        'live',
        'workshop',
        'build',
        'packages',
        'progress',
        'api',
        'models',
        'catalog',
        'constructor',
        'prototype',
      ].includes(s),
    '保留的模型编号',
  )
export const versionSchema = z
  .string()
  .regex(/^(?:0|[1-9][0-9]{0,6})\.(?:0|[1-9][0-9]{0,6})\.(?:0|[1-9][0-9]{0,6})$/)
const short = z.string().trim().min(1).max(190)
export const MAX_FILES = 3000
export const MAX_FILE = 384 * 1024 * 1024
export const MAX_PACKAGE = 768 * 1024 * 1024
export const MAX_JSON = 32 * 1024 * 1024
export const manifestSchema = z.strictObject({
  schema: z.literal('partscope/model@1'),
  id: idSchema,
  version: versionSchema,
  name: short,
  brand: short,
  category: z.enum(categories),
  scope: z.enum(['public', 'local']),
  adapter: z.enum(variants),
  order: z.int().min(0).max(1000000),
  entries: z.strictObject({
    catalog: resource,
    geometry: resource,
    cover: resource,
    sources: resource,
    assembly: resource,
    viewer: resource.optional(),
    fit: resource.optional(),
    study: resource.optional(),
  }),
  files: z
    .array(z.strictObject({ path: resource, bytes: z.int().min(1).max(MAX_FILE) }))
    .min(5)
    .max(MAX_FILES),
})
export type Manifest = z.infer<typeof manifestSchema>
export const catalogSchema = z.looseObject({
  id: idSchema,
  type: z
    .int()
    .min(0)
    .max(categories.length - 1),
  name: short,
  brand: short,
  coBrands: z.array(short).optional(),
  tags: z.array(z.string()).min(1),
  parts: z.array(z.tuple([z.string(), z.string(), z.string()])).min(1),
  specs: z
    .array(
      z.tuple([
        z.string(),
        z.array(
          z.union([z.tuple([z.string(), z.string()]), z.tuple([z.string(), z.string(), z.int().nullable()])]),
        ),
      ]),
    )
    .min(1),
  url: z.string().optional(),
})
const finishKey = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/)
const color = z.string().regex(/^#[0-9a-f]{6}$/i)
const unit = z.number().min(0).max(1)
const finishPatch = z
  .strictObject({
    color: color.optional(),
    metalness: unit.optional(),
    roughness: unit.optional(),
  })
  .refine((v) => Object.keys(v).length > 0)
const finishSchema = z
  .strictObject({
    version: z.literal(1),
    default: finishKey,
    options: z
      .array(
        z.strictObject({
          id: finishKey,
          label: z.string().trim().min(1).max(40),
          swatch: color,
          materials: z.record(
            z
              .string()
              .min(1)
              .max(190)
              .refine((v) => !Object.hasOwn(Object.prototype, v)),
            finishPatch,
          ),
          preview: z.boolean().optional(),
          url: z.url({ protocol: /^https?$/ }).optional(),
        }),
      )
      .min(2)
      .max(24),
  })
  .refine(
    (v) =>
      v.options.some((o) => o.id === v.default) &&
      new Set(v.options.map((o) => o.id)).size === v.options.length &&
      v.options.every((o) => (o.id === v.default) === (Object.keys(o.materials).length === 0)),
    '配色标识或原色材质无效',
  )
export const assemblySchema = z.strictObject({
  finishes: finishSchema.optional(),
  name: short.optional(),
  info: assemblyInfoSchema,
  example: exampleSchema.optional(),
})
export const commandSchema = z
  .strictObject({
    action: z.enum(actions),
    version: versionSchema.optional(),
    revision: z.int().nonnegative().optional(),
  })
  .refine((v) => v.action !== 'switch' || !!v.version, '请指定版本')
export type Command = z.infer<typeof commandSchema>
export class PackageError extends Error {
  status: number
  constructor(message: string, status = 422) {
    super(message)
    this.status = status
    this.name = 'PackageError'
  }
}
export function requireValid(ok: unknown, message: string, status = 422): asserts ok {
  if (!ok) throw new PackageError(message, status)
}
export function parse<T>(schema: z.ZodType<T>, value: unknown, where: string): T {
  const result = schema.safeParse(value)
  if (!result.success) {
    const problem = result.error.issues[0]!
    throw new PackageError(where + ' · ' + problem.path.join('.') + ' ' + problem.message)
  }
  return result.data
}
export const jsonSchema = z.toJSONSchema(manifestSchema)
