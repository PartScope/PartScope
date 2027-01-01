import type { IndexedProduct } from '../../src/platform/products.ts'
import { setModelText } from '@partscope/i18n'
export function present<T>(value: T | null | undefined): T {
  if (value == null) throw Error('Missing browser fixture value')
  return value
}
export async function catalog(dictionary: string) {
  const labels: Record<string, string> = await (await fetch(dictionary)).json()
  setModelText(new Map(Object.entries(labels)))
  const rows: IndexedProduct[] = await (await fetch('/catalog.json')).json()
  return rows
}
