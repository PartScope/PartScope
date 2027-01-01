import { indexable, isRecord } from '../../apps/web/src/platform/products.ts'

export function catalogProducts(value: unknown) {
  return indexable(isRecord(value) ? value.products : value)
}

export async function loadProducts(url = './models/catalog.json') {
  const response = await fetch(url)
  if (!response.ok) throw Error('Catalog request failed with HTTP ' + response.status)
  return catalogProducts(await response.json())
}
