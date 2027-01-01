import type { HardwareProduct, BuildConfig } from './types.ts'
// An installed part can ship an exact assembly example. Every model must be
// present, including the owner. Envelopes, ID aliases and undeclared extras
// cannot substitute for a missing dependency in a hands-on demonstration.
const slots = ['board', 'cpu', 'gpu', 'memory', 'drive', 'fan', 'psu', 'chassis', 'cooler'] as const
const required = slots.filter((k) => k !== 'fan')
export function installedDemos(products: HardwareProduct[]) {
  const catalog = new Map(
    products.filter((p) => !p.draft && !p.trial && !p.rig?.info?.unavailable && p.rig).map((p) => [p.id, p]),
  )
  const demos: { name: string; label: string; demo: string; config: BuildConfig }[] = []
  for (const row of catalog.values()) {
    const example = row.rig?.example
    if (
      !example ||
      row.type === 7 ||
      !slots[row.type] ||
      example[slots[row.type]!] !== row.id ||
      !required.every((k) => typeof example[k] === 'string' && example[k])
    )
      continue
    if (
      ([...slots, 'second'] as const).some((k) => {
        if (!example[k]) return false
        const product = catalog.get(example[k])
        return !product || slots[product.type] !== (k === 'second' ? 'drive' : k)
      })
    )
      continue
    const chassis = catalog.get(example.chassis!)
    if (!chassis?.chassis?.mounts) continue
    const nameOf = (k: (typeof required)[number]) => {
      const item = catalog.get(example[k]!)!
      return item.rig?.name || item.name
    }
    const title = nameOf('chassis')
    const label = nameOf('cooler') + ' · ' + nameOf('gpu')
    demos.push({ name: title, label, demo: row.id, config: example })
  }
  return demos
}

// A single verified assembly can be explored from each of its parts.
// Keep the owner's example first even when an earlier demo uses that GPU,
// cooler or PSU. Only match installed IDs in actual hardware fields.
export function demoForProduct(products: HardwareProduct[], id?: string) {
  if (!id) return
  const demos = installedDemos(products)
  return (
    demos.find((d) => d.demo === id) ??
    demos.find(({ config }) => slots.some((slot) => config[slot] === id) || config.second === id)
  )
}
