import type {
  CableTray,
  RouteScene,
  RouteSpec,
  Bounds,
  Triple,
  OfferPoints,
  Barrier,
  RouteCandidate,
  ModelComponent,
} from './types.ts'
// Optional controls for side-by-side compartments. All vectors are in the
// installed frame. The caller owns the fillets, collision tests and scoring.
import type { Vector3 } from 'three'
import { Vector3 as V } from 'three'

const point = (a: Triple) => new V(...a)
const halfSpan = (size: Triple, dir: Vector3) =>
  0.5 * (Math.abs(dir.x) * size[0] + Math.abs(dir.y) * size[1] + Math.abs(dir.z) * size[2])

// Corsair Type 5 uses 3 mm Micro-Fit. The Molex 43025 drawing gives 14 mm
// over the entire receptacle, mating noses included. Reserve this full
// length plus 0.35 mm from the port face, with no credit for engagement.
// https://www.molex.com/content/dam/molex/molex-dot-com/products/automated/en-us/salesdrawingpdf/430/43025/430251600_sd.pdf
// https://www.corsair.com/us/bp/explorer/diy-builder/power-supply-units/sf750sf850sf1000-platinum-atx-31-everything-you-need-to-know/
export function compactPlugDepth(part: Pick<ModelComponent, 'size' | 'name' | 'label'>) {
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
function acrossDivider(s: RouteSpec, tray: CableTray, submit: OfferPoints) {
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
    if (!open || axis == null || !gate || Math.abs(cross.getComponent(axis)) < 0.9999) continue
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
function belowSupply(s: RouteSpec, submit: OfferPoints) {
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

// A side-mounted PSU can face a row of header latches under the roof fan.
// Stay close to the plane of the far plug and crest the row, instead of
// sampling the full depth of the compartment. The extra station lets the
// run gain height before it reaches the latches. Both turns are still
// validated by the normal analytic fillet and whole-loom clearance tests.
function alongHeaderRow(s: RouteSpec, submit: OfferPoints) {
  const { av, bv, ta, tb, minR, h } = s
  if (Math.abs(ta.dot(tb)) > 1e-5) return
  const delta = bv.clone().sub(av)
  const along = ta.clone().cross(tb)
  if (Math.abs(delta.dot(along)) < minR * 4 || delta.dot(ta) < minR * 0.75) return
  const start = delta.dot(ta)
  for (const rise of [1.24, 1.62, 2.1, 2.5, 3]) {
    const end = bv.clone().addScaledVector(tb, rise * minR)
    for (const shift of [0, -0.7, -1.4, -2]) {
      const reach = start + h.radius * shift
      if (reach < minR * 0.75) continue
      const first = av.clone().addScaledVector(ta, reach)
      submit([av, first, end, bv])
      for (const t of [1 / 3, 0.48]) {
        const across = first.clone().lerp(end, t)
        for (const lift of [1.5, 3, 5]) {
          const crest = across.clone().addScaledVector(tb, lift * h.radius)
          submit([av, first, crest, end, bv])
        }
      }
    }
  }
  // An overhanging flange or screw can obstruct a level run. Dip below
  // it before passing the headers and rise over the DIMM latches nearer
  // the source. Sample bends relative to the connector axes, independent
  // of which side of a rotated board is up.
  if (delta.dot(along) < 0) along.negate()
  const span = delta.dot(along)
  if (span < 9 * minR) return
  for (let i = 1; i <= 72; i++) {
    const phase = (step: number) => (i * step) % 1
    const first = av.clone().addScaledVector(ta, start + h.radius * (phase(Math.sqrt(3)) * 1.1 - 0.9))
    const end = bv.clone().addScaledVector(tb, (1.07 + phase(0.618033989) * 0.2) * minR)
    const far = end
      .clone()
      .addScaledVector(along, -minR * (1.8 + phase(Math.SQRT2) * 1.8))
      .addScaledVector(ta, -minR * (0.68 + phase(Math.sqrt(5)) * 0.29))
      .addScaledVector(tb, -minR * phase(Math.PI) * 0.45)
    const crest = av
      .clone()
      .lerp(bv, 0.28 + phase(Math.sqrt(7)) * 0.1)
      .addScaledVector(tb, (phase(0.131596834) * 0.85 + 0.71) * minR)
    crest.addScaledVector(ta, bv.clone().sub(crest).dot(ta) + (phase(Math.sqrt(11)) - 0.5) * 0.95 * h.radius)
    const near = bv
      .clone()
      .addScaledVector(along, -span * (0.43 + phase(0.62453841) * 0.1))
      .addScaledVector(ta, -minR * (0.6 + phase(0.742116) * 0.36))
      .addScaledVector(tb, -minR * phase(0.4535678) * 0.64)
    submit([av, first, crest, near, far, end, bv])
    submit([av, first, crest, far, end, bv])
  }
}

// An outward-facing fan exit needs a U return around the end of its
// frame, with room to choose either side of the power loom on the way back.
function aroundFrame({ av, bv, ta, tb, minR: r }: RouteSpec, submit: OfferPoints, count: number) {
  const d = bv.clone().sub(av)
  if (Math.abs(ta.dot(tb)) > 1e-5 || d.dot(ta) > -3 * r) return
  const drop = ta.clone().cross(tb)
  if (d.dot(drop) < 0) drop.negate()
  const height = d.dot(drop)
  for (let i = 1; i <= count; i++) {
    const phase = (step: number) => (i * step) % 1
    const first = av.clone().addScaledVector(ta, (1.01 + 0.78 * phase(Math.sqrt(3))) * r)
    const end = bv.clone().addScaledVector(tb, (1.12 + phase(0.618033989) * 1.34) * r)
    const far = first
      .clone()
      .addScaledVector(drop, height + r * phase(Math.SQRT2) * 2.4)
      .addScaledVector(tb, r * (phase(Math.sqrt(5)) * 5.4 + 0.42))
    const near = end.clone().lerp(far, phase(Math.PI) * 0.45 + 0.42)
    near.addScaledVector(drop, bv.clone().sub(near).dot(drop) + r * (phase(Math.sqrt(7)) * 1.7 - 0.15))
    near.addScaledVector(tb, r * (phase(0.131596834) - 0.5) * 2)
    submit([av, first, far, end, bv])
    submit([av, first, far, near, end, bv])
  }
}

// A lead leaving a thin gap on the back of a radiator can turn down only
// AFTER its far end tank. Infer that edge in the two connector bases.
// This works with either port direction and any radiator mount.
function aroundTank(
  { av, bv, ta, tb, minR: r, h }: RouteSpec,
  scene: RouteScene,
  submit: (points: Vector3[], radius: number) => boolean,
) {
  if (Math.abs(ta.dot(tb)) > 1e-5) return
  const down = ta.clone().cross(tb),
    d = bv.clone().sub(av)
  if (down.dot(d) < 0) down.negate()
  const height = d.dot(down)
  if (height < r || d.dot(ta) >= 0) return
  const edge = (box: Barrier, axis: Vector3) =>
    axis.toArray().reduce((sum, v, i) => sum + v * (box[v > 0 ? 'max' : 'min'][i]! - av.getComponent(i)), 0)
  const back = ta.clone().negate(),
    up = down.clone().negate(),
    left = tb.clone().negate()
  let gap = 0,
    rise = Infinity
  for (const box of scene.obstacles) {
    const reach = edge(box, ta),
      offset = -edge(box, up)
    if (
      offset >= h.radius - 0.02 &&
      offset < Math.min(3 * r, rise) &&
      reach > 2 * r &&
      edge(box, back) > 0 &&
      edge(box, tb) >= 0 &&
      edge(box, left) >= 0
    ) {
      gap = reach
      rise = offset
    }
  }
  if (!gap) return
  let kept = 0
  for (let i = 1; i <= 320 && kept < 256; i++) {
    const t = (k: number) => (i * k) % 1
    const first = av.clone().addScaledVector(ta, gap * (0.3 + 0.42 * t(Math.SQRT2)))
    const end = bv.clone().addScaledVector(tb, r * (1.03 + t(Math.sqrt(11)) * 4.5))
    const heightOverEdge = h.radius * 1.73 + r * t(0.1142314) * 0.63
    const side = av
      .clone()
      .addScaledVector(down, rise - heightOverEdge)
      .addScaledVector(tb, r * (t(0.352917089) - 0.625) * 0.378)
    const low = av
      .clone()
      .addScaledVector(down, height + r * t(Math.sqrt(5)) * 3.2)
      .addScaledVector(tb, r * (t(Math.sqrt(7)) - 0.94) * 4)
    for (const radius of [r * 1.4, r * 1.17, r]) {
      // Sagitta leaves room for the jacket halfway round the tank lip.
      const dy = Math.max(0, radius - heightOverEdge)
      const reach = gap + h.radius * (1 + 1.14 * t(0.6937453)) + radius - Math.sqrt(radius * radius - dy * dy)
      const corner = side.clone().addScaledVector(ta, reach)
      const foot = low.clone().addScaledVector(ta, reach + (t(0.729192196) - 0.5) * 0.19 * height)
      const near = foot
        .clone()
        .lerp(end, 0.65 + 0.25 * t(0.828427))
        .addScaledVector(down, r * (t(0.80247) - 0.7) * 1.7)
        .addScaledVector(tb, r * (t(0.48713) - 0.5) * 1.9)
      if (submit([av, first, corner, foot, end, bv], radius)) kept++
      if (submit([av, first, corner, foot, near, end, bv], radius)) kept++
    }
  }
}

export function compactRoutes(
  spec: RouteSpec,
  scene: RouteScene,
  evaluate: (pts: Vector3[], radius?: number) => RouteCandidate | null | undefined,
  budget = 480,
) {
  if (!spec.allowSlack || !scene.tray) return []
  const accepted: RouteCandidate[] = []
  const submit = (points: Vector3[], radius?: number) => {
    const route = evaluate(points, radius)
    if (route) accepted.push(route)
    return !!route
  }
  if (spec.h.family === 'ac') acrossDivider(spec, scene.tray, submit)
  if (spec.h.family === 'eps' && scene.separateWires && !spec.fitting) alongHeaderRow(spec, submit)
  if (scene.separateWires && ['pwm', 'argb'].includes(spec.h.family ?? ''))
    aroundFrame(spec, submit, budget > 1000 ? 300 : 36)
  if (scene.separateWires && spec.h.usage === 'pump') aroundTank(spec, scene, submit)
  if (
    spec.h.family === 'eps' &&
    scene.tray.windows?.some(
      (w) => w.open && w.gate && w.axis != null && Math.abs(spec.tb.getComponent(w.axis)) > 0.9999,
    )
  )
    belowSupply(spec, submit)
  return accepted
}

// A straight plug can be reachable even when the shortest turn runs into
// the component carrying it. Travel along a free plane near a case wall,
// then turn back towards the socket. The return may be oblique: if the
// wall gap is narrower than a U turn, borrow the remaining width sideways.
export function perimeterRoutes(s: RouteSpec, bounds: Bounds | null, submit: OfferPoints) {
  const { av, bv, ta, tb, minR: r, h } = s
  if (!bounds || !s.allowSlack || !h.termination || Math.abs(ta.dot(tb)) > 0.0001) return
  const delta = bv.clone().sub(av)
  const along = delta.dot(tb),
    across = delta.dot(ta)
  if (along < 2 * r) return
  const normal = ta.clone().cross(tb).normalize()
  for (const sign of [1, -1]) {
    const out = normal.clone().multiplyScalar(sign)
    let room = Infinity
    for (let i = 0; i < 3; i++) {
      const d = out.getComponent(i)
      if (Math.abs(d) < 1e-7) continue
      const limit = d > 0 ? bounds.max[i]! - h.radius : bounds.min[i]! + h.radius
      room = Math.min(room, (limit - av.getComponent(i)) / d)
    }
    // An outward-facing outlet may be on the far side of a wall or tray.
    // Follow its rim, cross the rear plane and then return to the header.
    // Both ends keep their prescribed leads and the usual fillet checks.
    if (across < -r) {
      const steps = Math.max(12, Math.min(48, Math.ceil((5 * r) / h.radius)))
      for (let i = 0; i < 3 * steps; i++) {
        const pad = (i + 0.5) / steps
        const depth = room - pad * r
        const leg = depth - delta.dot(out)
        if (depth < 2 * r || leg < 2 * r) continue
        for (const span of [1.02, 1.4, 2]) {
          const first = av.clone().addScaledVector(ta, span * r)
          const rim = first.clone().addScaledVector(out, depth)
          const crossing = rim.clone().addScaledVector(ta, across - span * r)
          for (const extra of [1.02, 1.5, 2.4]) {
            const back = bv.clone().addScaledVector(tb, extra * r)
            const edge = back.clone().addScaledVector(out, leg)
            submit([av, first, rim, crossing, edge, back, bv])
          }
        }
      }
    }
    for (const pad of [0.012, 0.04, 0.12, 0.25, 0.35, 0.5, 0.625, 0.75, 1, 1.25, 1.5]) {
      const depth = room - pad * r
      if (depth < r) continue
      const leg = depth - delta.dot(out)
      const shift = Math.sqrt(Math.max(0, 4 * r * r - leg * leg))
      for (const offset of [shift + 0.03 * r, -shift - 0.03 * r, shift + 0.28 * r, -shift - 0.28 * r, 0]) {
        const span = across + offset
        if (span < r) continue
        const first = av.clone().addScaledVector(ta, span)
        const shoulder = first.clone().addScaledVector(out, depth)
        for (const extra of [1.02, 1.2, 1.55]) {
          const edge = shoulder.clone().addScaledVector(tb, along + extra * r)
          const back = bv.clone().addScaledVector(tb, extra * r)
          // A shallow entry can gain turning room by approaching the
          // wall diagonally. Both fillets still obey the same radius.
          for (const lean of depth < 2 * r ? [0.4, 0.75, 1.1] : [0, 0.6]) {
            const near = first.clone().addScaledVector(ta, -lean * r)
            if (span > lean * r) submit([av, near, shoulder, edge, back, bv])
          }
        }
      }
    }
  }
}
