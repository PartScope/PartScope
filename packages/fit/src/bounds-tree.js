// SPDX-License-Identifier: AGPL-3.0-only
// The installed obstacles stay fixed for all candidates in a solve.
// Sort a copy into a stackless hierarchy. A skipped branch cannot affect
// intersection or the current minimum clearance; leaves keep their exact
// boxes, owners and mating faces. No sampling of the obstacles is involved.
const obstacleTrees = new WeakMap()
export function obstacleTree(boxes) {
  let tree = obstacleTrees.get(boxes)
  if (tree && tree.count === boxes.length) return tree.nodes
  const nodes = []
  function fill(group) {
    if (group.length <= 5) {
      for (const box of group) nodes.push({ min: box.min, max: box.max, box, after: nodes.length + 1 })
      return
    }
    const min = [Infinity, Infinity, Infinity],
      max = [-Infinity, -Infinity, -Infinity]
    for (const a of group)
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], a.min[i])
        max[i] = Math.max(max[i], a.max[i])
      }
    const node = { min, max, box: null, after: 0 }
    nodes.push(node)
    let k = 0
    for (let i = 1; i < 3; i++) if (max[i] - min[i] > max[k] - min[k]) k = i
    group.sort((a, b) => a.max[k] + a.min[k] - (b.max[k] + b.min[k]))
    const m = group.length >> 1
    fill(group.slice(0, m))
    fill(group.slice(m))
    node.after = nodes.length
  }
  fill([...boxes])
  obstacleTrees.set(boxes, { count: boxes.length, nodes })
  return nodes
}

// Build once for the fixed part of a relaxation run. Each query uses the
// current moving bounds, never the bounds from a previous iteration.
// Restore input order so the sequence of contact impulses stays unchanged.
export function nearby(items, radius) {
  if (items.length < 32) return () => items
  const tree = obstacleTree(
    items.map((item, order) => {
      const r = radius ? radius(item) : 0
      return {
        order,
        min: r ? item.min.map((x) => x - r) : item.min,
        max: r ? item.max.map((x) => x + r) : item.max,
      }
    }),
  )
  const indices = [],
    hits = []
  return (block, pad) => {
    indices.length = 0
    // Outward rounding only in the broad phase. Exact clearances are
    // evaluated by the caller using the original objects and radii.
    const p = pad + 1e-8
    const x0 = block.min[0] - p,
      x1 = block.max[0] + p,
      y0 = block.min[1] - p,
      y1 = block.max[1] + p,
      z0 = block.min[2] - p,
      z1 = block.max[2] + p
    for (let i = 0; i < tree.length;) {
      const { min, max, box, after } = tree[i++]
      if (x1 < min[0] || x0 > max[0] || y1 < min[1] || y0 > max[1] || z1 < min[2] || z0 > max[2]) i = after
      else if (box) indices.push(box.order)
    }
    indices.sort((a, b) => a - b)
    hits.length = indices.length
    for (let i = 0; i < indices.length; i++) hits[i] = items[indices[i]]
    return hits
  }
}
