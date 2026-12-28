import { moduleOptions } from '@partscope/fit/cooling'

// An atlas preview belongs to this model only. Never write the builder
// selection, or carry a removed accessory forward into the next revision.
export const coolerModuleKey = (id) => 'partscope.atlas.cooler.v1.' + id
export function storedCoolerModule(product, spec, storage) {
  const options = moduleOptions(spec)
  if (product?.type !== 8 || product.trial || !product.id || !options.length) return
  try {
    const choice = (storage ?? globalThis.localStorage).getItem(coolerModuleKey(product.id))
    return options.find((o) => o.id === choice)?.id
  } catch {
    return undefined
  }
}
export function saveCoolerModule(product, spec, choice, storage) {
  if (product?.type !== 8 || product.trial || !product.id) return
  if (!moduleOptions(spec).some((o) => o.id === choice)) return
  try {
    const area = storage ?? globalThis.localStorage
    const key = coolerModuleKey(product.id)
    if (choice === spec.default) area.removeItem(key)
    else area.setItem(key, choice)
  } catch {
    // Keep the current in-memory choice if site storage is disabled.
  }
}
