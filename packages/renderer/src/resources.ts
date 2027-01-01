import type { HardwareProduct } from '@partscope/fit/types'
import type { StockPacket } from './recipes/types.ts'
import { modelJSON } from './remote.ts'
export interface Casting {
  stock?: Record<string, StockPacket>
  cuts?: Record<string, string>
}
export async function castingFor(
  p: HardwareProduct,
  signal?: AbortSignal,
  base?: string,
): Promise<Casting | undefined> {
  if (!p.recipe) return
  const load = (address: string) => modelJSON(base ? new URL(address, base) : address, signal)
  if (p.castingUrl) {
    const value = await load(p.castingUrl)
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid casting')
    const cuts: Record<string, string> = {}
    const entries: [string, unknown][] = Object.entries(value)
    for (const [id, code] of entries) {
      if (typeof code !== 'string') throw Error('Invalid casting code')
      cuts[id] = code
    }
    return { cuts }
  }
  const entries = await Promise.all(
    Object.entries(p.recipe.stock ?? {}).map(
      async ([id, url]) => [id, (await load(url)) as StockPacket] as const,
    ),
  )
  return entries.length ? { stock: Object.fromEntries(entries) } : undefined
}
