import type { RoutingWorld, Bounds } from '../types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
// Infer a service cut only between coplanar sections of the tray sheet.
// Stamped ribs, tie tabs and markings also belong to the tray. Their gaps
// are not openings and must not seal off the entire cable compartment.
export function service(world: RoutingWorld, sheetOnly = false) {
  const planes = world.tray?.windows?.filter((w) => w.axis === 2 && w.at).map((w) => w.at[2])
  const windows = world.tray?.windows
  if (!windows || !world.bounds || !planes?.length) return []
  const sheets = (world.obstacles ?? []).filter(
    (q) => q.owner === 'tray' && planes.some((z) => z >= q.min[2] - 0.01 && z <= q.max[2] + 0.01),
  )
  const same = (a: number, b: number) => Math.abs(a - b) < 0.01
  const cuts: (Bounds & { owner: string; label: string })[] = []
  for (const lo of sheets) {
    const hi = sheets
      .filter(
        (q) =>
          q.min[1] > lo.max[1] &&
          same(q.min[0], lo.min[0]) &&
          same(q.max[0], lo.max[0]) &&
          same(q.min[2], lo.min[2]) &&
          same(q.max[2], lo.max[2]),
      )
      .sort((a, b) => a.min[1] - b.min[1])[0]
    if (!hi || hi.min[1] - lo.max[1] <= 86) continue
    if (
      sheets.some(
        (q) =>
          q.max[0] > lo.min[0] + 0.01 &&
          q.min[0] < lo.max[0] - 0.01 &&
          q.max[1] > lo.max[1] + 0.01 &&
          q.min[1] < hi.min[1] - 0.01 &&
          q.min[2] < lo.max[2] &&
          q.max[2] > lo.min[2],
      )
    )
      continue
    cuts.push({
      min: [lo.min[0], lo.max[1], sheetOnly ? lo.min[2] : world.bounds.min[2]],
      max: [lo.max[0], hi.min[1], lo.max[2]],
      owner: 'service',
      label: '散热背板检修口',
    })
  }
  const out: typeof cuts = []
  for (const cut of cuts.sort((a, b) => a.min[1] - b.min[1] || a.max[1] - b.max[1] || a.min[0] - b.min[0])) {
    const last = out.at(-1)
    if (
      last &&
      same(last.max[0], cut.min[0]) &&
      same(last.min[1], cut.min[1]) &&
      same(last.max[1], cut.max[1]) &&
      same(last.max[2], cut.max[2])
    )
      last.max[0] = cut.max[0]
    else out.push(cut)
  }
  return out.filter(
    (o) =>
      o.max[0] - o.min[0] > 40 &&
      !windows.some(
        (w) =>
          w.axis === 2 &&
          w.at &&
          w.size &&
          ([0, 1] as const).every(
            (k) => w.at[k] + w.size[k] / 2 > o.min[k] && w.at[k] - w.size[k] / 2 < o.max[k],
          ),
      ),
  )
}
