// Optional controls for side-by-side compartments. All vectors are in the
// installed frame. The caller owns the fillets, collision tests and scoring.
import { Vector3 as V } from 'three'

const point = (a) => new V(...a)
const halfSpan = (size, dir) =>
  0.5 * (Math.abs(dir.x) * size[0] + Math.abs(dir.y) * size[1] + Math.abs(dir.z) * size[2])

// Corsair Type 5 uses 3 mm Micro-Fit. The Molex 43025 drawing gives 14 mm
// over the entire receptacle, mating noses included. Reserve this full
// length plus 0.35 mm from the port face, with no credit for engagement.
// https://www.molex.com/content/dam/molex/molex-dot-com/products/automated/en-us/salesdrawingpdf/430/43025/430251600_sd.pdf
// https://www.corsair.com/us/bp/explorer/diy-builder/power-supply-units/sf750sf850sf1000-platinum-atx-31-everything-you-need-to-know/
export function compactPlugDepth(part) {
  const name = part?.label || part?.name || ''
  if (!/\btype[ -]?5\b/i.test(name) || !Array.isArray(part.size)) return 19
  const [depth, width, height] = part.size
  const pins = /(?:八|\b8)\s*(?:针|pin)/i.test(name) ? 8 : Number(name.match(/\b(10|18)\s*(?:针|pin)/i)?.[1])
  if (!(depth > 0 && depth <= 16 && height > 6 && height < 10)) return 19
  // Compare the measured header including its end walls to the 3 mm grid.
  return Math.abs(width - ((3 * pins) / 2 + 3.65)) <= 0.65 ? 14.35 : 19
}

// A rear entry descends to a clear rail above a card, then crosses into the
// power compartment through an open gate. Do not cut diagonally through the
// central plate. The first tangent is just long enough to turn over the card.
function acrossDivider(s, tray, submit) {
  const { av, bv, ta, tb, minR, h } = s
  if (Math.abs(ta.dot(tb)) > 1e-5) return
  const along = tb.clone().negate()
  const cross = along.clone().cross(ta).normalize()
  const delta = bv.clone().sub(av)
  if (delta.dot(cross) < 0) cross.negate()
  const width = delta.dot(cross)
  const span = delta.dot(along)
  if (span < 4 * minR || width < 2 * minR) return
  for (const { axis, gate, open } of tray.windows || []) {
    if (!open || !gate || Math.abs(cross.getComponent(axis)) < 0.9999) continue
    const offset = point(gate.at).sub(av)
    const station = offset.dot(along)
    const reach = halfSpan(gate.size, along)
    if (station < 2 * minR || station >= span || reach < minR) continue
    if (offset.dot(cross) < h.radius || offset.dot(cross) > width - h.radius) continue
    if (Math.abs(offset.clone().sub(delta).dot(ta)) + h.radius > halfSpan(gate.size, ta)) continue
    for (const rail of tray.channels || []) {
      const q = point(rail.at).sub(av)
      if (q.dot(along) <= 0 || q.dot(along) >= station) continue
      if (Math.abs(q.clone().sub(delta).dot(ta)) > halfSpan(rail.size, ta)) continue
      const far = halfSpan(rail.size, cross)
      if (Math.abs(q.dot(cross)) > far + minR || far < h.radius) continue
      for (const edge of [far - 1.6 * h.radius, 0]) {
        for (const lead of [1.18, 1.12, 1.24]) {
          const aft = av.clone().addScaledVector(ta, lead * minR)
          for (const advance of [1.45, 0.9]) {
            const into = bv
              .clone()
              .addScaledVector(along, station - span - reach * advance)
              .addScaledVector(cross, q.dot(cross) + edge - width)
            for (const side of [0.58, 0.25]) {
              const tail = span - station - reach * side
              if (tail <= 0) continue
              const out = bv.clone().addScaledVector(tb, tail)
              submit([av, aft, into, out, bv])
            }
          }
        }
      }
    }
  }
}

// With a downward modular bank and an upright board receptacle, fold below
// the power supply. Rise beside the board with the final elbow clear of the
// outward-facing plug. The two perpendicular departure axes define the
// construction without assuming a particular case, socket or slot.
function belowSupply(s, submit) {
  const { av, bv, ta, tb, minR } = s
  if (Math.abs(ta.dot(tb)) > 1e-5) return
  const delta = bv.clone().sub(av)
  const lateral = ta.clone().cross(tb)
  if (delta.dot(ta) > -2 * minR || Math.abs(delta.dot(lateral)) < 2 * minR) return
  for (const a of [1.01, 1.05, 1.1, 1.16]) {
    const under = av.clone().addScaledVector(ta, minR * a)
    for (const b of [1.01, 1.06, 1.13]) {
      const end = bv.clone().addScaledVector(tb, minR * b)
      const lift = end.clone().addScaledVector(ta, under.clone().sub(end).dot(ta))
      submit([av, under, lift, end, bv])
    }
  }
}

export function compactRoutes(spec, scene, evaluate) {
  if (!spec.allowSlack || !scene.tray) return []
  const accepted = []
  const submit = (points) => {
    const route = evaluate(points)
    if (route) accepted.push(route)
  }
  if (spec.h.family === 'ac') acrossDivider(spec, scene.tray, submit)
  if (
    spec.h.family === 'eps' &&
    scene.tray.windows?.some((w) => w.open && w.gate && Math.abs(spec.tb.getComponent(w.axis)) > 0.9999)
  )
    belowSupply(spec, submit)
  return accepted
}
