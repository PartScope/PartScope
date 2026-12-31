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
const modelState = z.enum(['enabled', 'disabled', 'removed'])
export const inventorySchema = z.object({
  revision: z.int().nonnegative(),
  items: z.array(
    z.object({
      id: idSchema,
      name: short,
      brand: short,
      category: z.enum(categories),
      cover: z.string(),
      scope: z.enum(['public', 'local']),
      version: versionSchema,
      state: modelState,
      releases: z.array(
        z.object({
          version: versionSchema,
          adapter: z.enum(variants),
          size: z.int().nonnegative(),
          installed: z.string(),
          files: z.int().nonnegative(),
        }),
      ),
    }),
  ),
})
export const mutationSchema = z.object({
  id: idSchema,
  version: versionSchema,
  installed: versionSchema.optional(),
  revision: z.int().nonnegative(),
  state: modelState,
})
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
// A housing option has its own measured installation envelope. Versioned
// insertion trials refer to that envelope and to a particular board revision.
const partId = z
  .string()
  .regex(/^[a-z0-9_.-]{1,60}$/i)
  .refine((id) => !['.', '..', '__proto__', 'prototype', 'constructor'].includes(id.toLowerCase()))
const boardRevision = z.string().refine((key) => {
  const [id, version, ...extra] = key.split('@')
  return !extra.length && idSchema.safeParse(id).success && versionSchema.safeParse(version).success
}, '必须注明主板型号和版本')
const millimetres = z.number().min(-5000).max(5000)
const corner = z.tuple([millimetres, millimetres, millimetres])
const interval = z.tuple([millimetres, millimetres]).refine(([a, b]) => a < b, '无效的插入区间')
const trial = z.strictObject({
  windows: z.array(interval),
  obstacles: z.array(partId),
  interference: z
    .array(z.strictObject({ key: partId, id: partId, ranges: z.array(interval).min(1) }))
    .optional(),
})
const insertionChecks = z.record(boardRevision, z.record(partId, trial))
const replacementPlate = z
  .looseObject({
    id: partId,
    profile: z.enum(['low', 'full']),
    hide: z.tuple([partId]),
    replaces: partId,
    url: z.string().trim().min(1),
    mountChecks: z.strictObject({ stock: insertionChecks, bare: insertionChecks.optional() }),
  })
  .refine((p) => p.hide[0] === p.replaces && p.id !== p.replaces, '替件须且仅能替换原挡片')
const solid = z
  .strictObject({ min: corner, max: corner })
  .refine((s) => s.min.every((v, i) => v < s.max[i]!), '子包围盒无效')
const shellOffSchema = z
  .strictObject({
    ids: z.array(partId).min(1),
    length: millimetres.positive(),
    disabledDrives: z.array(partId).max(32).optional(),
    note: z
      .string()
      .max(2048)
      .refine((s) => s.trim().length > 0),
    keepouts: z
      .array(
        z
          .strictObject({
            id: partId,
            min: corner,
            max: corner,
            kind: short.optional(),
            label: short.optional(),
            solids: z.array(solid).min(1).max(256).optional(),
          })
          .refine((k) => k.min.every((v, i) => v < k.max[i]!), '保留分件包围盒无效')
          .refine(
            (k) =>
              !k.solids ||
              k.solids.every((s) =>
                s.min.every((v, i) => v >= k.min[i]! - 0.001 && s.max[i]! <= k.max[i]! + 0.001),
              ),
            '子包围盒超出保留分件',
          ),
      )
      .min(1),
    boardChecks: insertionChecks.optional(),
    lowProfileChecks: insertionChecks.optional(),
  })
  .superRefine((off, ctx) => {
    const seen = new Set<string>()
    const check = (id: string, path: PropertyKey[]) => {
      const key = id.toLowerCase()
      if (seen.has(key)) ctx.addIssue({ code: 'custom', path, message: '拆除和保留的分件不得重复 · ' + id })
      seen.add(key)
    }
    off.ids.forEach((id, i) => check(id, ['ids', i]))
    off.keepouts.forEach(({ id }, i) => check(id, ['keepouts', i, 'id']))
  })
export type ShellOff = z.infer<typeof shellOffSchema>

const isRow = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const isList = (v: unknown): v is unknown[] => Array.isArray(v)
export const assemblySchema = z.strictObject({
  finishes: finishSchema.optional(),
  name: short.optional(),
  info: assemblyInfoSchema.superRefine((info, ctx) => {
    if (isRow(info.brackets)) {
      for (const [profile, plate] of Object.entries(info.brackets)) {
        if (!plate || typeof plate !== 'object' || !('mountChecks' in plate)) continue
        const checks = replacementPlate.safeParse(plate)
        if (!checks.success)
          for (const issue of checks.error.issues)
            ctx.addIssue({
              code: 'custom',
              path: ['brackets', profile, ...issue.path],
              message: issue.message,
            })
        else if (checks.data.profile !== profile)
          ctx.addIssue({
            code: 'custom',
            path: ['brackets', profile, 'profile'],
            message: '替换挡片高度与登记项不一致',
          })
      }
    }
    if (info.lowProfileChecks !== undefined) {
      const low = insertionChecks.safeParse(info.lowProfileChecks)
      if (!low.success)
        for (const issue of low.error.issues)
          ctx.addIssue({ code: 'custom', path: ['lowProfileChecks', ...issue.path], message: issue.message })
    }
    if (isList(info.drives))
      for (const [i, drive] of info.drives.entries()) {
        if (!isRow(drive) || drive.shellOffTailSupport === undefined) continue
        if (typeof drive.shellOffTailSupport !== 'boolean' || info.shellOff === undefined)
          ctx.addIssue({
            code: 'custom',
            path: ['drives', i, 'shellOffTailSupport'],
            message: '盘尾支撑状态须为布尔值且需登记拆壳方案',
          })
      }
    if (info.shellOff === undefined) return
    const checked = shellOffSchema.safeParse(info.shellOff)
    if (!checked.success) {
      for (const issue of checked.error.issues)
        ctx.addIssue({ code: 'custom', path: ['shellOff', ...issue.path], message: issue.message })
    } else if (
      info.unavailable === true ||
      typeof info.length !== 'number' ||
      !Number.isFinite(info.length) ||
      checked.data.length > info.length
    ) {
      ctx.addIssue({ code: 'custom', path: ['shellOff', 'length'], message: '拆壳长度须在原装长度范围内' })
    } else if (checked.data.disabledDrives) {
      const drives = new Set(
        isList(info.drives)
          ? info.drives.flatMap((d) => (isRow(d) && typeof d.id === 'string' ? [d.id] : []))
          : [],
      )
      for (const [i, id] of checked.data.disabledDrives.entries())
        if (!drives.delete(id))
          ctx.addIssue({
            code: 'custom',
            path: ['shellOff', 'disabledDrives', i],
            message: '原盘位不存在或重复 · ' + id,
          })
    }
  }),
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
