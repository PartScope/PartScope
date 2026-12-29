import { plugCorner, fitWireGroup } from './wire-group.js'

// Build a short split feed using the shroud and the first lower tray eye.
// Work only with physical axes, the detected apertures and the installed card.
// Every vertex is a tangent intersection, never a point forced onto a wire.
function join(s, mid, head, end) {
  const { av, bv, ta, tb, minR } = s
  const p = plugCorner(av, ta, mid[0], minR * head)
  const q = plugCorner(bv, tb, mid.at(-1), minR * end)
  if (p && q) return [av, p, ...mid, q, bv]
}
export function lowerGeometry(scene, requests) {
  const { tray, bounds } = scene
  if (!tray?.windows?.length || !bounds?.min || !scene.obstacles) return
  const native = (s) =>
    s?.allowSlack &&
    s.h.budget > 0 &&
    s.h.kind === 'wire' &&
    s.h.cores &&
    !s.h.joint &&
    !s.h.module &&
    !s.fitting &&
    s.ta.x > 0.9999
  const pair = requests.filter(
    (s) => native(s) && s.h.family === 'atx' && s.tb.z > 0.9999 && s.h.bundle && s.h.commonPlug,
  )
  if (
    pair.length !== 2 ||
    pair[0].h.bundle !== pair[1].h.bundle ||
    pair[0].h.commonPlug.id !== pair[1].h.commonPlug.id
  )
    return
  const [wide, slim] = pair.sort((a, b) => b.h.radius - a.h.radius)
  const gpu = requests.find((s) => native(s) && s.h.family === 'gpu' && s.tb.z > 0 && !s.h.bundle)
  if (!gpu || wide.av.z >= slim.av.z || wide.bv.y <= slim.bv.y) return
  const box = scene.obstacles.filter((b) => b.host === 'gpu')
  if (!box.length) return
  const card = Math.max(...box.map((b) => b.max[0])),
    base = Math.min(...box.map((b) => b.min[1]))
  const near = (axis, p, x) =>
    tray.windows
      .filter((w) => w.axis === axis && w.gate && p(w))
      .sort((a, b) => Math.abs(a.at[0] - x) - Math.abs(b.at[0] - x))[0]
  const deck = near(
    1,
    (w) =>
      w.at[1] > wide.av.y &&
      w.at[1] < base &&
      w.size[0] > 2 * (gpu.h.radius + wide.h.radius) &&
      w.size[2] > 2 * Math.max(gpu.h.radius, wide.h.radius),
    wide.av.x,
  )
  if (!deck) return
  const [x, y, z] = deck.at,
    right = x + deck.size[0] / 2
  const lower = near(
    2,
    (w) =>
      w.at[1] > y &&
      w.at[1] < base &&
      w.size[0] > 2 * w.size[1] &&
      w.size[1] > 2 * slim.h.radius &&
      w.at[2] < z,
    slim.bv.x,
  )
  if (!lower) return
  const [u, v, w] = lower.at
  const out = u + lower.size[0] / 2
  // A card which reaches the last lower eye may require a second
  // shoulder on the far side of its nose. Retain the original lane too.
  const reaches = card + slim.h.radius > out ? [false, true] : [false]
  const leads = new Map([
    [wide, deck],
    [slim, lower],
    [gpu, deck],
  ])
  for (const s of requests)
    if (native(s) && s.h.family === 'sata' && s.tb.y < -0.9999 && s.bv.z < w) leads.set(s, null)
  function propose(s, accept) {
    const { av: a, bv: b, minR: R, h } = s
    const r = h.radius,
      V = a.constructor
    const p = (x, y, z) => new V(x, y, z)
    const add = (mid, head, end) => {
      const curve = join(s, mid, head, end)
      if (curve) accept(curve)
    }
    if (s === wide) {
      for (const around of reaches)
        for (const bias of [0, -0.25, 0.25, -0.5])
          for (const edge of around ? [1, 0.5, 0, 1.5] : [1, 0.5, 0])
            for (const head of [1.04, 1.02, 1.06])
              add(
                [
                  p(right + bias * r, y - (2 * R) / 3, z + r / 4),
                  p(right - (2 + edge) * r, y + (around ? 0.75 : 0.5) * R, z - r / 2),
                  p(card + (around ? r : 2 * r), base - (2 * R) / 3, b.z + (around ? 2.25 : 1.5) * R),
                  p(b.x + 0.75 * R, b.y - (5 * R) / 3, b.z + 1.5 * R),
                ],
                head,
                1.07,
              )
    } else if (s === slim) {
      for (const around of reaches)
        for (const n of [2, 2.5, 1.5, 3])
          for (const inset of [1.5, 1.75, 2])
            for (const spread of [0.75, 0.85, 0.95, 1])
              for (const roll of [0, 0.5, -0.5]) {
                const lane = out - r * n,
                  bed = bounds.min[2] + inset * r
                add(
                  [
                    p(lane, a.y - 1.25 * R, bed),
                    p(lane, v - spread * R, bed),
                    p(u + roll * r, v + (5 * R) / 3, b.z),
                    p(b.x + (around ? 2 * r : -r), b.y - 2.25 * R, b.z + (4 * R) / 3),
                  ],
                  1.025,
                  1.1,
                )
              }
    } else if (s === gpu) {
      for (const bias of [0.75, 0.65, 0.85])
        for (const drop of [0.75, 1, 0.5])
          for (const roll of [0.5, 0, 1])
            add(
              [
                p(x - bias * R, a.y - drop * R, z - 0.9 * R),
                p(x - roll * r, y + 0.875 * R, z + 2.5 * r),
                p(card, b.y - 1.2 * R, b.z + 0.7 * R),
              ],
              1.07,
              1.045,
            )
    } else {
      for (const scale of [1.5, 2, 1.25])
        for (const lane of [3.5, 3, 4])
          add(
            [
              p(a.x + lane * R, a.y - scale * R, a.z - R / 3),
              p(a.x + 1.5 * R, a.y - (scale + 0.1) * R, b.z - r),
              p((a.x + b.x) / 2, a.y - (scale + 0.25) * R, b.z),
            ],
            1.02,
            1.02,
          )
    }
  }
  return { leads, propose }
}

// A late retry only for a failed ATX pair. Keep all unrelated lines fixed.
// A fallback must fit both branches, the other supplies and every crossing.
export function routeLowerBank(selected, requests, scene, blocked, tools) {
  if (
    !scene.separateWires ||
    blocked.size ||
    requests.some((s) => !s) ||
    !requests.some((s, i) => s.h.family === 'atx' && !selected.has(i))
  )
    return
  const search = lowerGeometry(scene, requests)
  if (!search) return
  const { leads, propose } = search
  if (requests.some((s, i) => !selected.has(i) && !leads.has(s))) return
  const indices = requests.flatMap((s, i) => (leads.has(s) ? [i] : []))
  const { check, longestConductor, crossedSections } = tools
  const groups = new Map()
  for (const i of indices) {
    const s = requests[i],
      gate = leads.get(s),
      choices = []
    propose(s, (points) => {
      const c = check(s, points)
      if (!c || c.spec !== s) return
      const longest = longestConductor(c.path, s.h)
      if (!Number.isFinite(longest) || Math.max(longest, c.path.length) > s.h.length + 1e-6) return
      if (gate && !crossedSections(c, scene.tray).some((x) => x.id === gate.id && x.count === s.h.cores))
        return
      c.longest = longest
      choices.push(c)
    })
    choices.sort(
      (a, b) => Math.min(b.clearance, b.wall) - Math.min(a.clearance, a.wall) || a.longest - b.longest,
    )
    if (selected.has(i)) choices.unshift(selected.get(i))
    if (!choices.length) return
    groups.set(i, choices)
  }
  fitWireGroup(selected, groups, requests, scene, tools)
}
