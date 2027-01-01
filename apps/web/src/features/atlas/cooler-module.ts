import type { ModelInsert } from '../../platform/products.ts'
import type { HardwareProduct } from '@partscope/fit/types'
import { moduleOptions } from '@partscope/fit/cooling'

// An atlas preview belongs to this model only. Never write the builder
// selection, or carry a removed accessory forward into the next revision.
export const coolerModuleKey = (id: string) => 'partscope.atlas.cooler.v1.' + id
type CoolerProduct = Pick<HardwareProduct, 'id' | 'type' | 'trial'>
export function storedCoolerModule(
  product: CoolerProduct,
  spec?: ModelInsert,
  storage?: { getItem?: (key: string) => string | null | undefined },
) {
  const options = moduleOptions(spec)
  if (product?.type !== 8 || product.trial || !product.id || !options.length) return
  try {
    const choice = (storage ?? globalThis.localStorage).getItem?.(coolerModuleKey(product.id))
    return options.find((o) => o.id === choice)?.id
  } catch {
    return undefined
  }
}
export function saveCoolerModule(
  product: CoolerProduct,
  spec: ModelInsert | undefined,
  choice: string,
  storage?: Partial<Pick<Storage, 'setItem' | 'removeItem'>>,
) {
  if (product?.type !== 8 || product.trial || !product.id) return
  if (!spec || !moduleOptions(spec).some((o) => o.id === choice)) return
  try {
    const area = storage ?? globalThis.localStorage
    const key = coolerModuleKey(product.id)
    if (choice === spec.default) area.removeItem?.(key)
    else area.setItem?.(key, choice)
  } catch {
    // Keep the current in-memory choice if site storage is disabled.
  }
}
