import { loadRegistry, type Registry } from '@partscope/renderer/remote'
import { isRecord, indexable } from './products.ts'
export const catalogKey = ['model-catalog']
export const inventoryKey = ['model-inventory']
export async function request(url: string, options: RequestInit = {}): Promise<unknown> {
  const response = await fetch(url, { cache: 'no-store', ...options })
  if (!response.ok) {
    const detail: unknown = await response.json().catch(() => null)
    throw new Error(
      isRecord(detail) && typeof detail.error === 'string' && detail.error
        ? detail.error
        : 'HTTP ' + response.status,
    )
  }
  return response.json()
}
export async function loadRevision(signal?: AbortSignal) {
  const data = await request('./api/v1/revision', { signal })
  if (!isRecord(data) || typeof data.revision !== 'number' || !Number.isSafeInteger(data.revision))
    throw Error('Invalid model revision')
  return { revision: data.revision }
}
function validRegistry(registry: Registry) {
  indexable(registry.products)
  return registry
}
export async function loadCatalog(signal?: AbortSignal): Promise<Registry> {
  const address: unknown = import.meta.env.VITE_PARTSCOPE_CATALOG
  const registry = typeof address === 'string' ? address : undefined
  const studio = import.meta.env.MODE === 'studio'
  if (registry && !studio) return validRegistry(await loadRegistry(registry, signal))
  const data = await request('./models/catalog.json', { signal })
  if (
    !isRecord(data) ||
    data.api !== 1 ||
    typeof data.revision !== 'number' ||
    !Number.isSafeInteger(data.revision) ||
    (data.mode !== 'studio' && data.mode !== 'static')
  )
    throw Error('Invalid model catalog')
  const catalog: Registry = {
    api: 1,
    revision: data.revision,
    mode: data.mode,
    products: indexable(data.products).map((product) => ({ ...product })),
  }
  if (!registry) return catalog
  // Never send the private inventory, session token, or local model IDs to the registry.
  const available = await loadRegistry(registry, signal)
    .then(validRegistry)
    .catch((cause: unknown) => {
      if (signal?.aborted || !catalog.products.length) throw cause
      return null
    })
  if (!available) return catalog
  const local = new Set(catalog.products.map((p) => p.id))
  return {
    ...catalog,
    englishText: available.englishText,
    products: [...catalog.products, ...available.products.filter((p) => !local.has(p.id))],
  }
}
