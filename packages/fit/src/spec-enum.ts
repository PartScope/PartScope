// Numeric quantities stay numeric. A string in a package is a wire label,
// never proof of interchangeability. Recognize only declared aliases.
type SpecLabels = Record<string, string | readonly string[]>
export function defineSpec<T extends SpecLabels>(entries: T) {
  const map = new Map<string, string>(),
    values: Record<string, string> = {}
  const norm = (x: unknown) =>
    typeof x === 'string' || typeof x === 'number'
      ? String(x)
          .normalize('NFKC')
          .trim()
          .toUpperCase()
          .replace(/[‐‑‒–—−]/g, '-')
          .replace(/\s+/g, ' ')
      : ''
  for (const [key, input] of Object.entries(entries)) {
    const items = typeof input === 'string' ? [input] : input
    const canonical = items[0]
    if (typeof canonical !== 'string' || !norm(canonical)) throw Error('Empty specification ' + key)
    values[key] = canonical
    for (const name of items) {
      const k = norm(name)
      if (!k || (map.has(k) && map.get(k) !== canonical)) throw Error('Ambiguous specification alias ' + name)
      map.set(k, canonical)
    }
  }
  const of = (value: unknown) => map.get(norm(value))
  const same = (a: unknown, b: unknown) => of(a) !== undefined && of(a) === of(b)
  const has = (items: unknown, value: unknown) =>
    Array.isArray(items) && items.some((x: unknown) => same(x, value))
  return Object.freeze({
    ...(values as { [K in keyof T]: string }),
    of,
    is: same,
    same,
    has,
    values: Object.freeze(Object.values(values)),
  })
}
