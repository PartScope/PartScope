import { categories } from '@partscope/contract/client'

type Fields = Record<string, unknown>
export const isRecord = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const strings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x: unknown) => typeof x === 'string')
const optionalText = (v: unknown): v is string | undefined => v === undefined || typeof v === 'string'
type Specification = [string, ([string, string] | [string, string, number | null])[]]
function specification(group: unknown): group is Specification {
  if (!Array.isArray(group) || group.length !== 2 || typeof group[0] !== 'string' || !Array.isArray(group[1]))
    return false
  return group[1].every(
    (row: unknown) =>
      Array.isArray(row) &&
      typeof row[0] === 'string' &&
      typeof row[1] === 'string' &&
      (row.length === 2 || (row.length === 3 && (row[2] === null || Number.isInteger(row[2])))),
  )
}

// Narrow only the fields the index consumes. Keep optional model-specific data intact.
export type IndexedProduct = Fields & {
  id: string
  name: string
  type: number
  brand: string
  cn?: string
  tags: string[]
  keywords?: string[]
  parts: string[][]
  specs: Specification[]
  _bundle: { version: string; source: string }
  optics?: { dies?: { name: string; id: string }[] }
  lightDefinition?: Fields
}
function isProduct(p: unknown): p is IndexedProduct {
  if (!isRecord(p) || !isRecord(p._bundle)) return false
  const optics = p.optics
  if (
    optics !== undefined &&
    (!isRecord(optics) ||
      (optics.dies !== undefined &&
        !(
          Array.isArray(optics.dies) &&
          optics.dies.every(
            (die: unknown) => isRecord(die) && typeof die.name === 'string' && typeof die.id === 'string',
          )
        )))
  )
    return false
  return (
    typeof p.id === 'string' &&
    typeof p.name === 'string' &&
    typeof p.brand === 'string' &&
    typeof p.type === 'number' &&
    Number.isInteger(p.type) &&
    p.type >= 0 &&
    p.type < categories.length &&
    optionalText(p.cn) &&
    strings(p.tags) &&
    (p.keywords === undefined || strings(p.keywords)) &&
    typeof p._bundle.version === 'string' &&
    typeof p._bundle.source === 'string' &&
    (p.lightDefinition === undefined || isRecord(p.lightDefinition)) &&
    Array.isArray(p.parts) &&
    p.parts.every(strings) &&
    Array.isArray(p.specs) &&
    p.specs.every(specification)
  )
}
export function indexable(rows: unknown): IndexedProduct[] {
  if (!Array.isArray(rows) || !rows.every(isProduct)) throw Error('Invalid model catalog entry')
  return rows
}
