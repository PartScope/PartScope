// SPDX-License-Identifier: AGPL-3.0-only
export function service(world) {
  if (!world.tray?.windows) return []
  const b = world.obstacles.filter((q) => q.owner === 'tray')
  const cuts = b
    .map((q) => {
      const above = b.find(
        (r) =>
          r.min[0] === q.min[0] &&
          r.max[0] === q.max[0] &&
          r.min[1] - q.max[1] > 86 &&
          !b.some((p) => p.min[0] === q.min[0] && p.min[1] > q.max[1] && p.min[1] < r.min[1]),
      )
      return above
        ? {
            min: [q.min[0], q.max[1], world.bounds.min[2]],
            max: [q.max[0], above.min[1], q.min[2]],
            owner: 'service',
            label: '散热背板检修口',
          }
        : undefined
    })
    .filter(Boolean)
  const out = []
  for (let r of cuts.sort((a, b) => a.min[0] - b.min[0])) {
    let last = out.at(-1)
    if (
      last &&
      Math.abs(last.max[0] - r.min[0]) < 0.01 &&
      last.min[1] === r.min[1] &&
      last.max[1] === r.max[1]
    )
      last.max[0] = r.max[0]
    else out.push(r)
  }
  return out.filter(
    (o) =>
      !world.tray.windows.some(
        (w) =>
          w.axis === 2 &&
          w.at[0] > o.min[0] &&
          w.at[0] < o.max[0] &&
          w.at[1] > o.min[1] &&
          w.at[1] < o.max[1],
      ),
  )
}
