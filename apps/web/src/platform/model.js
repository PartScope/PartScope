import { geometry as compose } from '@partscope/renderer/scene'
import * as parts from '@partscope/renderer/recipes'
import { readInstalled } from '@partscope/store'

// Node-only geometry for metrology. Assets come from the same installed
// recipe that powers the browser rather than an additional parts registry.
export function geometry(product, ready, options = {}) {
  const read = (url) => JSON.parse(readInstalled(url))
  const standard = Object.fromEntries(
    Object.entries(product.recipe?.stock || {}).map(([id, url]) => [id, read(url)]),
  )
  return compose(
    product,
    ready,
    { ...options, standard, casting: product.castingUrl ? read(product.castingUrl) : undefined },
    parts,
  )
}
