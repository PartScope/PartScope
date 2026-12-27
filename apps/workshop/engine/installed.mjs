// Read-through cache for workbench references. There is deliberately no generated
// copy of products, RGB positions or recipes in the workshop source tree.
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {libraryRoot, ModelStore} from '@partscope/store'

let current = {root: '', revision: -1, products: []}
export function installedCatalog() {
  const root = libraryRoot()
  if (!existsSync(join(root, 'index.sqlite'))) return {root, revision: 0, products: []}
  const store = new ModelStore(root)
  try {
    if (root !== current.root || current.revision !== store.revision) {
      const {revision, products} = store.catalog()
      current = {root, revision, products}
    }
    return current
  } finally {
    store.close()
  }
}
export function lightingProfiles() {
  return Object.fromEntries(installedCatalog().products.filter(p => p.lightDefinition).map(p => [p.id, p.lightDefinition]))
}
export const lightProfile = id => installedCatalog().products.find(p => p.id === id)?.lightDefinition || null
