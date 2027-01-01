import type { StockPacket } from '@partscope/renderer/recipes/types'
import type { WorkshopProduct } from '../installed.ts'
import { z } from 'zod'
import { at } from '../coordinates.ts'
import { createCanvas, loadImage, type Canvas } from '@napi-rs/canvas'
import { readInstalled } from '@partscope/store'
import { geometry } from '@partscope/renderer/scene'
import { buildComponent, sizes } from '@partscope/renderer/recipes'
import { occupiedWindows } from '@partscope/renderer/recipes/occupancy'
import { requireValue } from '../util.ts'
import { installedCatalog } from '../installed.ts'

// The old samples tool is a read-only recipe inspector. Board-specific UI and
// completed GLBs are inspected directly in the gallery and the live viewer.
export type RecipeProduct = WorkshopProduct & { recipe: NonNullable<WorkshopProduct['recipe']> }
// Keep the data catalog and the renderer from the same installed kit.
export const recipeLibrary = { catalog: installedCatalog, components: { buildComponent, sizes } }
export const products: RecipeProduct[] = []
export let revision = ''
export function sync() {
  const c = recipeLibrary.catalog()
  const next = 'partscope/recipe@1.' + c.revision
  if (revision !== next) {
    products.splice(
      0,
      products.length,
      ...c.products.filter((p): p is RecipeProduct => p.type > 0 && !!p.recipe),
    )
    revision = next
  }
  return products
}
sync()
const stockData = (url: string): unknown => JSON.parse(readInstalled(url).toString('utf8'))
const packet = z.custom<StockPacket>(
  (value) =>
    z
      .object({
        format: z.string(),
        proof: z.object({ id: z.string() }),
        mesh: z.array(z.object({ v: z.string(), n: z.string(), i: z.string() })),
      })
      .safeParse(value).success,
)
async function assemble(p: RecipeProduct) {
  const casting = p.castingUrl ? z.record(z.string(), z.string()).parse(stockData(p.castingUrl)) : undefined
  const standard = Object.fromEntries(
    Object.entries(p.recipe.stock ?? {}).map(([key, url]) => [key, packet.parse(stockData(url))]),
  )
  const images: Record<string, Canvas> = Object.create(null)
  for (const [name, url] of Object.entries(p.recipe.textures ?? {})) {
    const image = await loadImage(readInstalled(url))
    const canvas = createCanvas(image.width, image.height)
    canvas.getContext('2d').drawImage(image, 0, 0)
    images[name] = canvas
  }
  const model = geometry(
    p,
    () => {},
    { workshop: true, casting, standard, images, createCanvas: () => createCanvas(1, 1) },
    recipeLibrary.components,
  )
  if ((p.drive && !p.drive.inferred) || p.module) {
    const points = model.settings.placements ?? []
    const conflict = occupiedWindows(points)
    if (conflict.length) {
      model.dispose()
      const item = (i: number) =>
        at(points, i).kind + ' @ ' + at(points, i).x.toFixed(2) + ' × ' + at(points, i).y.toFixed(2) + ' mm'
      throw Error(
        p.id +
          ' 有器件进入孔位或封装占位区，' +
          conflict
            .slice(0, 4)
            .map((a) => a.map(item).join(' / '))
            .join('，'),
      )
    }
  }
  return model
}
export const sku = (p: WorkshopProduct) => p.sku || p.module?.sku || p.drive?.sku || p.fan?.sku || ''
export const sampleInfo = (p: WorkshopProduct) => ({
  id: p.id,
  name: p.name,
  manufacturer: p.brand,
  category: p.kind || 'cpu',
  sku: sku(p),
  batch: p.sample || '',
  variant: p.variant || '',
  grade: p.grade || '',
  dimensions: p.size || [],
  controller: p.ctl || p.gpuModel || '',
  memory: p.flash || (p.module ? [p.memory, p.die, p.cell].join(' ') : p.memoryCode || ''),
  parts: p.parts.length,
  links: [...new Set([p.url, ...(p.evidence || []).map((v) => v[1])].filter(Boolean))],
})
export function lookup(id: string) {
  return requireValue(
    sync().find((p) => p.id === id),
    '未收录此型号的可重建配方',
    404,
  )
}
export function search(q: string, category?: string) {
  const norm = (s: string) =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[.\-_/×\s]+/g, '')
  const words = (q || '').split(/\s+/).filter(Boolean).map(norm)
  return sync()
    .filter((p) => !category || category === (p.kind || 'cpu'))
    .filter((p) => {
      const label = norm(
        [
          p.name,
          p.cn,
          p.brand,
          p.id,
          p.sample,
          p.variant,
          sku(p),
          p.form,
          p.ctl,
          p.memoryCode,
          p.memory,
          p.cell,
          p.flash,
          p.die,
          p.gpuModel,
          p.drive?.ctrlMark,
          p.drive?.aux,
          p.drive?.flashMark,
          p.drive?.cacheMark,
          p.module?.ic,
          p.module?.mark,
          p.module?.powerCode,
          p.module?.powerMark,
          p.module?.ledIC,
          ...p.tags,
          ...(p.keywords || []),
          ...p.specs.flat(3).filter((v) => typeof v === 'string'),
        ].join(' '),
      )
      return words.every((w) => label.includes(w))
    })
    .map(sampleInfo)
}
// The host supplies canvases and packed textures without patching globalThis.
export const construct = assemble
