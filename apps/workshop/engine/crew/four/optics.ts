import type { GeometrySegment } from '../geometry/contract.ts'
import type { JobContext } from '../types.ts'
import type { Project, BomPart, Vector } from '../../project-types.ts'
import type { Document, Extension, Material } from '@gltf-transform/core'
import type { Library } from '../../library.ts'
import { z } from 'zod'
import sharp from 'sharp'
import { Color } from 'three'
import {
  KHRMaterialsClearcoat,
  KHRMaterialsIOR,
  KHRMaterialsTransmission,
  KHRMaterialsEmissiveStrength,
  KHRMaterialsAnisotropy,
} from '@gltf-transform/extensions'
import { need, sha } from '../../util.ts'
import { redraw, upsample } from '../../production/press.ts'
import { recipeOf, saveRecipe } from './render.ts'

// Compact studio defaults, not measurements. Agent overrides are restricted
// to the selected surfaces. Dimensions in mm, colours supplied in sRGB.
export const finishes = {
  epoxy: {
    metalness: 0.012,
    roughness: 0.68,
    texture: 'polymer',
    grain: 0.43,
    repeat: 3,
    ior: 1.54,
    color: '#303034',
  },
  mask: {
    metalness: 0.045,
    roughness: 0.52,
    texture: 'polymer',
    grain: 0.092,
    repeat: 4,
    coat: 0.27,
    coatRough: 0.29,
    ior: 1.51,
  },
  'brushed-aluminum': {
    metalness: 0.93,
    roughness: 0.355,
    texture: 'brushed',
    grain: 0.175,
    repeat: 5,
    anisotropy: 0.54,
  },
  'cnc-aluminum': {
    metalness: 0.89,
    roughness: 0.38,
    texture: 'milled',
    grain: 0.052,
    repeat: 1.56,
    anisotropy: 0.32,
  },
  'cast-aluminum': { metalness: 0.73, roughness: 0.57, texture: 'polymer', grain: 0.27, repeat: 4.25 },
  'bead-blast': { metalness: 0.65, roughness: 0.54, texture: 'grain', grain: 0.22, repeat: 3.5 },
  mirror: { metalness: 0.98, roughness: 0.084, coat: 0.12, coatRough: 0.07 },
  nickel: { metalness: 0.88, roughness: 0.265, texture: 'grain', grain: 0.06, repeat: 3.25 },
  solder: { metalness: 0.87, roughness: 0.355, texture: 'grain', grain: 0.091, repeat: 2.22 },
  gold: { metalness: 1, roughness: 0.226, color: '#efbd62', texture: 'grain', grain: 0.04, repeat: 2 },
  copper: { metalness: 0.96, roughness: 0.28, color: '#d88a61', texture: 'grain', grain: 0.05, repeat: 2 },
  'black-glass': {
    metalness: 0,
    roughness: 0.135,
    color: '#0a0b0d',
    coat: 0.83,
    coatRough: 0.082,
    ior: 1.52,
  },
  'clear-glass': {
    metalness: 0,
    roughness: 0.082,
    color: '#ecf3fb',
    coat: 0.38,
    coatRough: 0.078,
    ior: 1.52,
    transmission: 0.93,
  },
  acrylic: { metalness: 0, roughness: 0.21, coat: 0.5, coatRough: 0.11, ior: 1.49, transmission: 0.69 },
  diffuse: {
    metalness: 0,
    roughness: 0.5,
    texture: 'polymer',
    grain: 0.13,
    repeat: 2.3,
    ior: 1.48,
    transmission: 0.15,
  },
  plastic: { metalness: 0.015, roughness: 0.59, texture: 'polymer', grain: 0.17, repeat: 3.7, ior: 1.5 },
  'matte-ink': { metalness: 0, roughness: 0.65, texture: 'grain', grain: 0.035, repeat: 2.8 },
}
const ink = z.string().regex(/^#[a-fA-F0-9]{6}$/)
const unit = z.number().min(0).max(1)
const mm = z.number().min(-600).max(600),
  dim = z.number().min(0.04).max(560)
const v = z.tuple([mm, mm, mm])
const crop = z.tuple([
  z.number().int().nonnegative(),
  z.number().int().nonnegative(),
  z.number().int().positive(),
  z.number().int().positive(),
])
const part = z.string().min(1).max(140)
const shared = {
  owner: part,
  also: z.array(part).max(220).optional(),
  slot: z
    .string()
    .regex(/^[a-zA-Z0-9._-]{1,60}$/)
    .default('main'),
  source: part,
  reason: z.string().trim().min(4).max(550),
}
const glow = {
  emission: z.number().min(0).max(8).default(0),
  light: ink.optional(),
  zone: z.string().max(72).optional(),
}
const layer = {
  ...shared,
  crop,
  at: v.optional(),
  size: z.tuple([dim, dim]).optional(),
  rotate: v.optional(),
  span: z.number().int().min(768).max(4096).default(1536),
  roughness: unit.optional(),
  metalness: unit.optional(),
  ...glow,
}
export const finishInput = z.strictObject({
  ...shared,
  preset: z.enum(Object.keys(finishes)),
  segments: z.array(z.number().int().min(0).max(1500)).min(1).max(500).optional(),
  color: ink.optional(),
  metalness: unit.optional(),
  roughness: unit.optional(),
  grain: z.number().min(0).max(1.4).optional(),
  repeat: z.number().min(0.1).max(180).optional(),
  coat: unit.optional(),
  coatRough: unit.optional(),
  transmission: unit.optional(),
  ior: z.number().min(1).max(2.6).optional(),
  anisotropy: unit.optional(),
  ...glow,
})
const percent = z.number().min(0).max(100),
  width = z.number().positive().max(100)
export const printInput = z.strictObject({
  ...layer,
  lines: z
    .array(
      z.strictObject({
        text: z.string().trim().min(1).max(96),
        rect: z.tuple([percent, percent, width, width]),
        ink: ink.default('#bebab1'),
        family: z.enum(['engraved', 'sans', 'condensed', 'bold-italic', 'impact']).default('engraved'),
        weight: z.enum(['400', '500', '600', '700', '800', '900']).default('500'),
        turn: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default(0),
        tracking: z.number().min(-0.16).max(0.9).default(0),
      }),
    )
    .min(1)
    .max(30),
})
export const artInput = z.strictObject({
  ...layer,
  mode: z.enum(['alpha', 'luminance', 'negative', 'original-alpha']),
  low: z.number().int().min(0).max(254).default(33),
  high: z.number().int().min(1).max(255).default(193),
  tint: ink.optional(),
  purpose: z.enum(['emblem', 'pictogram', 'ornament', 'light-mask']),
})

export function opticalTools(ctx: JobContext) {
  const config = {
    finish: [
      finishInput,
      'geometry_finish',
      '按实体或指定 segments（geometry_define 的 0 起序号）设置 PBR 工艺，未选段保留原材料。遮光、镀层、透镜和印字分别处理。仅覆盖自制实体，公共库件原材质不改。',
    ],
    print: [
      printInput,
      'geometry_print',
      '按原片像素 crop 对已辨字符用 OpenType/TrueType 逐行重绘。lines.rect=[左,上,宽,高] 以目标字膜百分比 0..100 表示。字膜默认在实体局部顶面整面，at 相对中心 XYZ，size 宽高 mm，rotate 为度。背面按件局部正视排版。可 also 同版共用代码，不得复制个体批号。',
    ],
    artwork: [
      artInput,
      'geometry_artwork',
      '限用同版高清来源的复杂徽标、图案或透光区域。原图像素 crop=[左,上,宽,高]，指定 size、at 和 rotate。original-alpha 保留透明原色，alpha 仅取透明度，luminance/negative 从明暗分离遮罩。tint 设图案色，emission 0..8、light 设灯色、zone 分区。字必须另用 geometry_print，不得整板铺图。',
    ],
  } as const
  for (const [kind, [schema, name, tip]] of Object.entries(config)) {
    ctx.tool(
      name,
      tip +
        ' 每个 owner + slot 独立保存；多层指定不同 slot；remove 仅移除本工艺指定槽。先 ref_image 看原图，geometry_push 后查看实际 GLB。',
      z.strictObject({
        items: z.array(schema).max(60).default([]),
        remove: z
          .array(z.strictObject({ owner: part, slot: part }))
          .max(60)
          .default([]),
      }),
      async (p) => {
        const { doc } = ctx.read()
        const old = recipeOf(ctx.lib, ctx.id),
          map = new Map<string, Appearance>(),
          saved: { owner: string; slot: string }[] = [],
          skipped: { owner: string; reason: string }[] = []
        const key = (a: { owner: string; slot: string; kind: string }) =>
          JSON.stringify([a.owner, a.kind, a.slot])
        for (const a of old.appearance) map.set(key(a), a)
        for (const a of p.remove) map.delete(key({ ...a, kind }))
        const owners = new Map(doc.bom.parts.map((x) => [x.id, x]))
        const definitions = new Map(old.groups.map((g) => [g.owner, g.segments]))
        for (const entry of p.items) {
          const { also, ...input } = entry
          const s = doc.sources.find((q) => q.id === entry.source && !q.quarantine && q.format === 'image')
          const reject = (reason: string) => skipped.push({ owner: entry.owner, reason })
          if (!s || !ctx.sawPhotos?.has(s.id)) {
            reject('先打开当前工单中对应的清晰图源 ref_image')
            continue
          }
          if ('crop' in entry) {
            const [x, y, w, h] = entry.crop
            if (!s.width || !s.height || x + w > s.width || y + h > s.height) {
              reject('像素框超出原图')
              continue
            }
            if (
              'lines' in entry &&
              entry.lines.some(({ rect: [a, b, c, d] }) => a + c > 100.001 || b + d > 100.001)
            ) {
              reject('文字框超出目标膜')
              continue
            }
            if ('mode' in entry) {
              if (entry.high <= entry.low) {
                reject('high 必须大于 low')
                continue
              }
              if (entry.mode.includes('alpha') && !(await sharp(ctx.lib.get(s.hash)).metadata()).hasAlpha) {
                reject('没有透明通道，请按实拍分离明暗或换高清分层图')
                continue
              }
            }
          }
          for (const owner of new Set([input.owner, ...(also || [])])) {
            const subject = owners.get(owner)
            const skip = (reason: string) => skipped.push({ owner, reason })
            if (!subject || subject.physical === false) {
              skip('该标注不是已定位实体')
              continue
            }
            if ('preset' in entry) {
              const set = definitions.get(owner)
              if (
                !set?.some((x) => x.type !== 'text') ||
                entry.segments?.some((i) => !set[i] || set[i]!.type === 'text')
              ) {
                skip('要选择自制实体的有效非文字段，不能修改库件母版')
                continue
              }
            } else {
              const [w, h] = entry.size || [subject.w, subject.h]
              if (Math.max(w, h) > Math.max(subject.w, subject.h, subject.d) * 1.25) {
                skip('图层远超所属分件，请复核所在面')
                continue
              }
              if (
                kind === 'artwork' &&
                subject.kind === 'base' &&
                /pcb|主板|电路板/i.test(subject.name) &&
                w * h > subject.w * subject.h * 0.38
              ) {
                skip('请仅框取复杂图案，不能以照片覆盖整板')
                continue
              }
            }
            const item = appearanceSchema.parse({ ...input, owner, kind })
            map.set(key(item), item)
            saved.push({ owner, slot: entry.slot })
          }
        }
        if (saved.length || p.remove.length) saveRecipe(ctx, { ...old, appearance: [...map.values()] })
        return { saved, skipped }
      },
    )
  }
}
export function finishFor(s: Shape, overrides: Appearance[], idx: number): Shape {
  if (s.type === 'text') return s
  const a = overrides
    ?.filter(
      (t): t is Extract<Appearance, { kind: 'finish' }> =>
        t.kind === 'finish' && (!t.segments || t.segments.includes(idx)),
    )
    .at(-1)
  if (!a) return s
  const f: Finish = { ...(finishes as Record<string, Finish>)[a.preset] }
  for (const k of [
    'color',
    'metalness',
    'roughness',
    'grain',
    'repeat',
    'coat',
    'coatRough',
    'ior',
    'transmission',
    'anisotropy',
    'emission',
    'light',
    'zone',
  ] as const)
    if (a[k] != null) Object.assign(f, { [k]: a[k] })
  if (!f.color && s.finish?.color) f.color = s.finish.color
  return { ...s, finish: f, optical: true }
}
export function filmFor(p: BomPart, a: Film): Shape {
  const [w, h] = a.size || [p.w, p.h]
  return {
    type: 'text',
    size: [w, h, 0.001],
    at: a.at || [0, 0, p.d / 2 + 0.018],
    rotate: a.rotate || [0, 0, 0],
    film: a,
  }
}
const rgb = (c: string): Vector => {
  const { r, g, b } = new Color(c)
  return [r, g, b]
}
const extension = <T extends Extension>(d: Document, E: new (doc: Document) => T) =>
  d
    .getRoot()
    .listExtensionsUsed()
    .find((x): x is T => x instanceof E) || d.createExtension(E)
export function optics(d: Document, m: Material, f: Finish = {}) {
  if (f.coat && f.coat > 0)
    m.setExtension(
      'KHR_materials_clearcoat',
      extension(d, KHRMaterialsClearcoat)
        .createClearcoat()
        .setClearcoatFactor(f.coat)
        .setClearcoatRoughnessFactor(f.coatRough ?? 0.16),
    )
  if (f.ior) m.setExtension('KHR_materials_ior', extension(d, KHRMaterialsIOR).createIOR().setIOR(f.ior))
  if (f.transmission && f.transmission > 0)
    m.setExtension(
      'KHR_materials_transmission',
      extension(d, KHRMaterialsTransmission).createTransmission().setTransmissionFactor(f.transmission),
    )
  if (f.anisotropy && f.anisotropy > 0)
    m.setExtension(
      'KHR_materials_anisotropy',
      extension(d, KHRMaterialsAnisotropy).createAnisotropy().setAnisotropyStrength(f.anisotropy),
    )
  if (f.emission && f.emission > 0) {
    m.setEmissiveFactor(rgb(f.light || '#ffffff'))
    if (m.getBaseColorTexture()) m.setEmissiveTexture(m.getBaseColorTexture())
    m.setExtension(
      'KHR_materials_emissive_strength',
      extension(d, KHRMaterialsEmissiveStrength).createEmissiveStrength().setEmissiveStrength(f.emission),
    )
    if (f.zone) m.setExtras({ partscopeLight: f.zone })
  }
  return m
}
type FilmSource = {
  id: string
  format: string
  hash: string
  width?: number
  height?: number
  quarantine?: string | boolean
}
export type FilmLayer = Pick<Film, 'source' | 'crop' | 'span'> &
  (
    | { kind: 'print'; lines: z.input<typeof printInput>['lines'] }
    | ({ kind: 'art' | 'artwork' } & Pick<
        Extract<Film, { kind: 'artwork' }>,
        'mode' | 'low' | 'high' | 'tint'
      >)
  )
export async function filmPixels(
  lib: Pick<Library, 'get'>,
  doc: { sources: FilmSource[] },
  a: FilmLayer,
  size: [number, number] | Vector,
) {
  const src = doc.sources.find((s) => s.id === a.source && s.format === 'image' && !s.quarantine)
  need(src && src.width && src.height, '图层缺原始证据')
  const [left, top, width, height] = a.crop
  need(left >= 0 && top >= 0 && left + width <= src.width && top + height <= src.height, '图案像素框在原图外')
  if (a.kind === 'print') {
    const w = Math.max(4, Math.round((480 * size[0]) / Math.max(size[0], size[1])))
    const h = Math.max(4, Math.round((480 * size[1]) / Math.max(size[0], size[1])))
    const png = await sharp({ create: { width: w, height: h, channels: 4, background: '#00000000' } })
      .png()
      .toBuffer()
    const marks = a.lines.map(({ text, tracking, ...l }) => ({
      type: 'legend',
      label: text,
      space: tracking,
      ...l,
    }))
    const { bytes } = await redraw(
      png,
      { family: 'workshop', sha256: sha(png), span: a.span, reason: '已辨实物顶标，独立重绘印刷层', marks },
      { transparent: true },
    )
    return bytes
  }
  const image = sharp(lib.get(src.hash))
    .extract({ left, top, width, height })
    .toColourspace('srgb')
    .ensureAlpha()
  const { data } = await image.raw().toBuffer({ resolveWithObject: true })
  const tint = a.tint ? Buffer.from(a.tint.slice(1), 'hex') : null
  let count = 0
  for (let i = 0; i < data.length; i += 4) {
    const luma = 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!
    if (!a.mode.includes('alpha')) {
      const k = Math.min(
        1,
        Math.max(0, ((a.mode === 'negative' ? 255 - luma : luma) - a.low) / (a.high - a.low)),
      )
      data[i + 3] = Math.round(data[i + 3]! * (k * k * (3 - 2 * k)))
    }
    if (data[i + 3]! > 32) count++
    if (tint || a.mode !== 'original-alpha') for (let j = 0; j < 3; j++) data[i + j] = tint ? tint[j]! : 255
  }
  need(count > 0, '该阈值无可见图案，检查像素框与阈值')
  const png = await sharp(data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer()
  return upsample(png, { goal: Math.max(2, a.span / Math.max(width, height)), max: 4096 })
}
export function printer(d: Document, lib: Library, doc: Project) {
  const pool = new Map<string, Material>()
  return async (s: Shape) => {
    need(s.film && s.size, 'Missing film or dimensions')
    const { owner: _owner, slot: _slot, reason: _reason, at: _at, rotate: _rotate, ...spec } = s.film
    const key = JSON.stringify([s.size, spec])
    if (pool.has(key)) return pool.get(key)!
    const png = await filmPixels(lib, doc, s.film, s.size)
    const id = spec.kind === 'print' ? 'type-ink' : 'artwork'
    const tex = d.createTexture(id).setImage(new Uint8Array(png)).setMimeType('image/png')
    const m = d
      .createMaterial(id)
      .setBaseColorTexture(tex)
      .setAlphaMode('BLEND')
      .setRoughnessFactor(spec.roughness ?? (id === 'type-ink' ? 0.66 : 0.41))
      .setMetallicFactor(spec.metalness ?? 0)
    optics(d, m, spec)
    pool.set(key, m)
    return m
  }
}

export const appearanceSchema = z.discriminatedUnion('kind', [
  finishInput.extend({ kind: z.literal('finish') }),
  artInput.extend({ kind: z.literal('artwork') }),
  printInput.extend({ kind: z.literal('print') }),
])
export type Appearance = z.output<typeof appearanceSchema>

export type Film = Exclude<Appearance, { kind: 'finish' }>
export type Finish = Partial<
  Pick<
    Extract<Appearance, { kind: 'finish' }>,
    | 'color'
    | 'metalness'
    | 'roughness'
    | 'grain'
    | 'repeat'
    | 'coat'
    | 'coatRough'
    | 'ior'
    | 'transmission'
    | 'anisotropy'
    | 'emission'
    | 'light'
    | 'zone'
  >
> & { texture?: string }
export type Shape = Omit<GeometrySegment, 'finish'> & { film?: Film; optical?: boolean; finish?: Finish }
