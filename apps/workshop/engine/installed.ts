// Read-through cache for workbench references. There is deliberately no generated
// copy of products, RGB positions or recipes in the workshop source tree.
import type { HardwareProduct } from '@partscope/fit/types'
import type { LedProfile } from '@partscope/renderer/studio/types'
import { z } from 'zod'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { libraryRoot, ModelStore } from '@partscope/store'

export interface WorkshopProduct extends HardwareProduct {
  sample?: string
  sourceLabel?: string
  memoryCode?: string
  evidence?: [string, string, string?][]
  lightDefinition?: LedProfile & { sdk?: string; sku?: string }
  module?: NonNullable<HardwareProduct['module']> & {
    sku?: string
    powerMark?: string
    powerCode?: string
    ledIC?: string
  }
  drive?: NonNullable<HardwareProduct['drive']> & {
    vacancies?: number
    otherSites?: number
    empty?: number
    hybrid?: boolean
    aux?: string
    heatsink?: boolean
    finish?: string
  }
}
const links = z.record(z.string(), z.string())
// ModelStore validates the package. Check its catalog projection before
// exposing search fields, recipe assets or light groups to workshop tools.
const catalogRow = z.object({
  id: z.string(),
  name: z.string(),
  brand: z.string(),
  type: z.number().int(),
  _bundle: z.object({ source: z.string(), version: z.string() }),
  tags: z.array(z.string()),
  parts: z.array(z.array(z.string())),
  specs: z.array(z.array(z.unknown())),
  recipe: z.object({ engine: z.string(), stock: links.optional(), textures: links.optional() }).optional(),
  lightDefinition: z
    .object({
      inks: z.array(z.string()),
      groups: z.array(z.object({ id: z.string(), count: z.number().nullable() })),
    })
    .optional(),
})
function validProduct(p: unknown): p is WorkshopProduct {
  return catalogRow.safeParse(p).success
}
interface Catalog {
  root: string
  revision: number
  products: WorkshopProduct[]
}
let current: Catalog = { root: '', revision: -1, products: [] }
export function installedCatalog(): Catalog {
  const root = libraryRoot()
  if (!existsSync(join(root, 'index.sqlite'))) return { root, revision: 0, products: [] }
  const store = new ModelStore(root)
  try {
    if (root !== current.root || current.revision !== store.revision) {
      const { revision, products } = store.catalog()
      const rows: unknown[] = products
      if (!rows.every(validProduct)) throw Error('Invalid workshop catalog entry')
      current = { root, revision, products: rows }
    }
    return current
  } finally {
    store.close()
  }
}
export function lightingProfiles() {
  return Object.fromEntries(
    installedCatalog().products.flatMap((p) =>
      p.lightDefinition ? [[p.id, p.lightDefinition] as const] : [],
    ),
  )
}
export const lightProfile = (id: string) =>
  installedCatalog().products.find((p) => p.id === id)?.lightDefinition || null
