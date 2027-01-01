interface DieSite {
  id: string
  name?: string
  area?: string
  part?: number
  kind?: string
  die?: string
}
interface LensIndex {
  dies?: DieSite[]
  areas?: { id: string }[]
}
interface OpticalProduct {
  optics?: LensIndex
  assembly?: LensIndex
  parts?: ReadonlyArray<ReadonlyArray<unknown> & { 0?: string }>
}
// A GLB release may own an assembly (e.g. for camera poses) and an independent
// optical study. An empty assembly must not hide a linked optical study.
export function microscope<P extends OpticalProduct>(p: P): P['optics'] | P['assembly'] {
  return p?.optics?.dies?.length ? p.optics : p?.assembly
}
export function microscopePart(p: OpticalProduct, die?: DieSite) {
  if (!die) return -1
  if (die.part != null && Number.isInteger(die.part)) return die.part
  return p.assembly?.areas?.findIndex((a) => a.id === die.area) ?? -1
}
export function chipName(p: OpticalProduct, die: DieSite & { name: string }) {
  const all = microscope(p)?.dies || []
  const index = microscopePart(
    p,
    all.find((d) => d.id === die.id),
  )
  return (all.some((d) => d.id !== die.id && d.name === die.name) && p.parts?.[index]?.[0]) || die.name
}
export const chipIndex = (p: OpticalProduct, id?: string) =>
  microscopePart(
    p,
    microscope(p)?.dies?.find((d) => d.id === id),
  )

// Keep both the compute and I/O paths one click away on multi-die packages.
// The expanded view always follows the physical order in the package.
export function lensSummary<T extends DieSite>(dies: T[]): T[] {
  if (dies.length <= 3) return dies
  if (!dies.every((d) => d.kind === 'architecture')) return dies.slice(0, 3)
  const first = new Map<string, T>()
  for (const d of dies) {
    const family = d.die || d.name || d.id
    if (!first.has(family)) first.set(family, d)
    if (first.size === 3) break
  }
  return [...first.values()]
}
