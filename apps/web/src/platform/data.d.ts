import type { Catalog } from '@partscope/contract'
export function replaceCatalog(products: Catalog['products']): void
export function whenCatalogChanges(listener: () => void): () => void
declare const products: Catalog['products']
export default products
