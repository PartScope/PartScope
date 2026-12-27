import { modelJSON } from './remote.js'
export async function castingFor(p, signal, base) {
  if (!p.recipe) return
  const load = (address) => modelJSON(base ? new URL(address, base) : address, signal)
  if (p.castingUrl) return load(p.castingUrl)
  const entries = await Promise.all(
    Object.entries(p.recipe.stock).map(async ([id, url]) => [id, await load(url)]),
  )
  return entries.length ? { stock: Object.fromEntries(entries) } : undefined
}
