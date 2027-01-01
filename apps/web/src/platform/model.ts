import type { RecipeOptions, StockPacket } from '@partscope/renderer/recipes/types'
import type { HardwareProduct } from '@partscope/fit/types'
import { geometry as compose } from '@partscope/renderer/scene'
import * as parts from '@partscope/renderer/recipes'
import { readInstalled } from '@partscope/store'

// Node-only geometry for metrology. Assets come from the same installed
// recipe that powers the browser rather than an additional parts registry.
export function geometry(
  product: HardwareProduct | undefined,
  ready: () => void = () => {},
  options: RecipeOptions = {},
) {
  if (!product) throw Error('No product selected')
  const read = (url: string): unknown => JSON.parse(readInstalled(url).toString('utf8'))
  const stock = (url: string): StockPacket => {
    const entry = read(url)
    if (
      !entry ||
      typeof entry !== 'object' ||
      !('mesh' in entry) ||
      !Array.isArray(entry.mesh) ||
      !('proof' in entry) ||
      !entry.proof ||
      typeof entry.proof !== 'object' ||
      !entry.mesh.every(
        (mesh: unknown) =>
          mesh !== null &&
          typeof mesh === 'object' &&
          'v' in mesh &&
          typeof mesh.v === 'string' &&
          'n' in mesh &&
          typeof mesh.n === 'string' &&
          'i' in mesh &&
          typeof mesh.i === 'string',
      )
    )
      throw Error('Invalid stock part')
    return entry as StockPacket
  }
  const casting = (url: string) => {
    const entry = read(url)
    if (
      !entry ||
      typeof entry !== 'object' ||
      Array.isArray(entry) ||
      !Object.values(entry).every((v: unknown) => typeof v === 'string')
    )
      throw Error('Invalid casting')
    return entry as Record<string, string>
  }
  const standard = Object.fromEntries(
    Object.entries(product.recipe?.stock || {}).map(([id, url]) => [id, stock(url)]),
  )
  return compose(
    product,
    ready,
    { ...options, standard, casting: product.castingUrl ? casting(product.castingUrl) : undefined },
    parts,
  )
}
