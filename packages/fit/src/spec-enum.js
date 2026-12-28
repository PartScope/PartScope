// Numeric quantities stay numeric. A string in a package is a wire label,
// never proof of interchangeability. Recognize only declared aliases.
export function defineSpec(entries) {
  const map = new Map(),
    values = {}
  const norm = (x) =>
    typeof x === 'string' || typeof x === 'number'
      ? String(x)
          .normalize('NFKC')
          .trim()
          .toUpperCase()
          .replace(/[‐‑‒–—−]/g, '-')
          .replace(/\s+/g, ' ')
      : ''
  for (const [key, input] of Object.entries(entries)) {
    const items = Array.isArray(input) ? input : [input]
    const canonical = items[0]
    if (!norm(canonical)) throw Error('Empty specification ' + key)
    values[key] = canonical
    for (const name of items) {
      const k = norm(name)
      if (!k || (map.has(k) && map.get(k) !== canonical)) throw Error('Ambiguous specification alias ' + name)
      map.set(k, canonical)
    }
  }
  const of = (value) => map.get(norm(value))
  const same = (a, b) => of(a) !== undefined && of(a) === of(b)
  const has = (items, value) => Array.isArray(items) && items.some((x) => same(x, value))
  return Object.freeze({ ...values, of, is: same, same, has, values: Object.freeze(Object.values(values)) })
}
