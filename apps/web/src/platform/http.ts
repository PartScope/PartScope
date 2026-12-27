import { loadRegistry, type Registry } from '@partscope/renderer/remote'
import type { Catalog, Inventory, Command, Manifest } from '@partscope/contract'
export const catalogKey = ['model-catalog']
export const inventoryKey = ['model-inventory']
export async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...options })
  if (!response.ok) {
    const detail = await response.json().catch(() => null)
    throw new Error(detail?.error || '加载失败 · HTTP ' + response.status)
  }
  return response.json()
}
export async function loadCatalog(signal?: AbortSignal): Promise<Registry> {
  const registry = import.meta.env.VITE_PARTSCOPE_CATALOG
  const studio = import.meta.env.MODE === 'studio'
  if (registry && !studio) return loadRegistry(registry, signal)
  const catalog = await request<Catalog>('./models/catalog.json', { signal })
  if (catalog.api !== 1 || !Array.isArray(catalog.products)) throw new Error('当前站点不支持该模型包协议')
  if (!registry) return catalog
  // Never send the private inventory, session token, or local model IDs to the registry.
  const available = await loadRegistry(registry, signal).catch((cause: unknown) => {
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
export const inventory = (signal?: AbortSignal) => request<Inventory>('./api/v1/packages', { signal })
export const metadata = (id: string, version: string, signal?: AbortSignal) =>
  request<Manifest>('./api/v1/packages/' + id + '/' + version + '/manifest', { signal })
async function mutate(url: string, body: BodyInit, type: string) {
  const { token } = await request<{ token: string }>('./api/v1/session')
  return request<{
    id: string
    version: string
    installed?: string
    revision: number
    state: 'removed' | 'enabled' | 'disabled'
  }>(url, { method: 'POST', headers: { 'x-partscope-session': token, 'content-type': type }, body })
}
export const act = (id: string, command: Command) =>
  mutate('./api/v1/packages/' + id + '/actions', JSON.stringify(command), 'application/json')
export const install = (file: File, revision: number, stage: boolean) =>
  mutate(
    './api/v1/packages?revision=' + revision + '&stage=' + (stage ? '1' : '0'),
    file,
    'application/octet-stream',
  )
