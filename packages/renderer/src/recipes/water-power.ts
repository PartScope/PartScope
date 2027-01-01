import type { Triple } from '@partscope/fit/types'
import type { BufferGeometry, Group, Material } from 'three'
import type { RecipeKit } from './types.ts'
import * as T from 'three'
import { attachInk } from './transfer.ts'
import { waterLayout } from './water-metric.ts'

// Both the legacy rolled-can endcaps and the recess lathe meet at r = 0.
// Preserve the source vertices, normals and UVs. Each sector has just one
// face at the axis. Inputs are local single-material, indexed draw buffers.
export function waterPoleCaps(geometry: BufferGeometry) {
  const p = geometry.getAttribute('position')
  const indices = geometry.index!.array
  const same = (a: number, b: number) =>
    p.getX(a) === p.getX(b) && p.getY(a) === p.getY(b) && p.getZ(a) === p.getZ(b)
  let clean: typeof indices | undefined
  let end = 0
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]!,
      b = indices[i + 1]!,
      c = indices[i + 2]!
    if (same(a, b) || same(a, c) || same(b, c)) {
      clean ??= indices.slice()
      continue
    }
    if (clean) {
      clean[end] = a
      clean[end + 1] = b
      clean[end + 2] = c
    }
    end += 3
  }
  if (clean) geometry.setIndex(new T.BufferAttribute(clean.subarray(0, end), 1))
  return geometry
}

// v1.0.0 has a verified glyph atlas and the old optical locations.
// Only this specific signed layout may be migrated. Other products, layouts
// and indices still go through the renderer's normal registration gate.
export function registerWaterArtwork(k: RecipeKit) {
  const book = k.product.inkBook
  if (book?.layout !== '8fa2527c904a6b45b35f321f8fcd903856683758091923b3c0bdfa0f2fac4fda') return
  const placements = book.placements.map((site): typeof site => {
    const [index] = site
    if (typeof index !== 'number' || !Number.isInteger(index)) return site
    const [kind, x, y, w, h] = waterLayout.components[index]!
    if (kind !== site[8]) throw Error('WATERFORCE 铭印类型与焊位不匹配')
    return [index, x, y, w, h, site[5], site[6], site[7], site[8]]
  })
  attachInk(k, { ...book, placements })
}

// W-32GD. Exposed pads, solder and mould are independent instanced surfaces.
// Centres, mark directions and shoulders use the two stripped-board views.
// Hidden split-pad placement is an envelope estimate and carries no netlist.
export function waterSupply(k: RecipeKit, z: number) {
  const { row, pcb, tin, encap, mat } = k
  const solder = k.surface('solder')
  const copper = k.surface('copperRing')
  const mold = k.surface('mould', '#303039')
  const ceramic = k.surface('mould', '#37373e')
  const dimple = mat('#191a20', 0.04, 0.67)
  const band = mat('#79786f', 0.095, 0.72)
  const white = k.surface('ink', '#e5dfd2')
  const log: NonNullable<typeof k.settings.waterFootprints> = (k.settings.waterFootprints = {
    qfn: [],
    cans: [],
    polymers: [],
    lugs: [],
  })
  const labels: Triple[] = []
  function printCodes(p: Group) {
    // Visible product code only. The sample and lot lines are intentionally blank.
    const [x, y, turn] = labels[0]!,
      rest = labels.slice(1)
    const code = k.mark(p, x, y, z + 1.164, 3.26, 1.04, '87993', 0.85, '#77777c')
    code.rotation.z = turn
    code.userData.ink = { kind: 'power-stage', method: 'film' }
    code.name = 'stage-family-code'
    const copies = k.instances(
      p,
      code.material,
      code.geometry,
      rest.map(([u, v, a]: [number, number, number]) =>
        new T.Matrix4().makeRotationZ(a).setPosition(u - k.W / 2, k.H / 2 - v, z + 1.164),
      ),
      'stage-family-code',
    )
    copies.userData.ink = code.userData.ink
  }
  // The power-stage land pattern has 32 peripheral positions at 0.5 mm
  // plus three split contact areas. The controller has 56 at 0.4 mm.
  function qfn(p: Group, i: number, x: number, y: number, ctrl: boolean) {
    const n = ctrl ? 14 : 8,
      pitch = ctrl ? 0.4 : 0.5,
      b = ctrl ? 3.5 : 2.5,
      pin = ctrl ? 0.215 : 0.268,
      turn = ctrl || x < 116.6 ? 0 : Math.PI,
      d = turn ? -1 : 1
    const lands: [number, number, number, number][] = ctrl
      ? [[0, 0, 5.7, 5.7]]
      : [
          [0, -0.765, 3.6, 2],
          [-0.948, 1.011, 1.7, 1.1],
          [1.066, 1.011, 1.4, 1.1],
        ]
    for (const [u, v, w, h] of lands) row(p, solder, x + d * u, y + d * v, z, w, h, 0.136, 'box')
    for (const s of [-1, 1]) {
      for (let j = 0; j < n; j++) {
        const v = pitch * (j - (n - 1) / 2)
        for (const swap of [false, true]) {
          const tile = (
            metal: Material,
            offset: number,
            thickness: number,
            span: number,
            width: number,
            len: number,
          ) => {
            const a = (b + span) * s
            row(
              p,
              metal,
              x + (swap ? v : a),
              y + (swap ? a : v),
              z + offset,
              swap ? width : len,
              swap ? len : width,
              thickness,
              'box',
            )
          }
          tile(solder, 0, 0.056, -0.058, pin + 0.038, 0.586)
          tile(tin, 0.055, 0.141, -0.115, pin, 0.366)
          tile(solder, 0.052, 0.044, 0.12, pin, 0.154)
        }
      }
    }
    row(p, encap, x, y, z + 0.123, 2 * b - 0.034, 2 * b - 0.034, 0.963)
    row(p, mold, x, y, z + 1.072, 2 * b - 0.127, 2 * b - 0.127, 0.088)
    row(p, dimple, x - (b - 0.711) * d, y - (b - 0.686) * d, z + 1.16, 0.362, 0.362, 0.004, 'round')
    if (!ctrl) labels.push([x, y, turn])
    log.qfn.push({ index: i, x, y, pitch, edgePins: n * 4, thermal: lands.length, turn: turn ? 180 : 0 })
  }
  // Flattened can lugs and the exposed heel pads sit on the actual long axis.
  // The crescent on the cap and chamfer on the base already use this rotation.
  function can(p: Group, i: number, x: number, y: number, a: number) {
    const rad = (a * Math.PI) / 180
    const dx = Math.cos(rad),
      dy = Math.sin(rad)
    for (const s of [-1, 1]) {
      function lug(
        material: Material,
        position: number,
        height: number,
        w: number,
        h: number,
        depth: number,
      ) {
        row(p, material, x + dx * s * position, y + dy * s * position, z + height, w, h, depth, 'box', -rad)
      }
      lug(copper, 2.957, 0, 1.449, 1.427, 0.033)
      lug(solder, 3.232, 0.03, 0.814, 1.242, 0.073)
      lug(tin, 3.165, 0.077, 0.711, 1.025, 0.093)
      lug(tin, 3.149, 0.151, 0.138, 1.025, 0.222)
    }
    log.cans.push({ index: i, x, y, turn: a, terminals: 2 })
  }
  function polymer(
    p: Group,
    i: number,
    x: number,
    y: number,
    w: number,
    h: number,
    printed: boolean,
    ink: (z: number, w: number, h: number) => void,
  ) {
    const d = [85, 181, 182].includes(i) ? 1 : -1
    for (const s of [-1, 1]) {
      row(p, copper, x, y + s * (h / 2 - 0.507), z, w - 0.555, 1.416, 0.033, 'box')
      row(p, solder, x, y + s * (h / 2 - 0.555), z + 0.033, w - 0.763, 1.294, 0.105)
      row(p, tin, x, y + s * (h / 2 - 0.617), z + 0.127, w - 1.011, 1.148, 0.233)
      row(p, tin, x, y + s * (h / 2 - 0.312), z + 0.303, w - 1.131, 0.242, 0.428)
    }
    row(p, encap, x, y, z + 0.291, w, h - 0.913, 1.549)
    row(p, ceramic, x, y, z + 1.821, w - 0.069, h - 1.068, 0.204)
    if (printed) row(p, band, x, y + d * (h / 2 - 0.844), z + 2.025, w - 0.273, 0.466, 0.017)
    row(p, dimple, x - d * (w / 2 - 0.69), y - d * (h / 2 - 1.327), z + 2.025, 0.58, 0.58, 0.005, 'round')
    if (printed) ink(2.043, w - 0.116, h - 1.07)
    log.polymers.push({ index: i, x, y, terminal: d, printed })
  }
  function tab(p: Group, index: number, x: number, y: number, w: number, h: number) {
    const across = w < h
    row(p, copper, x, y, z, w + (across ? 0.19 : 0.23), h + (across ? 0.23 : 0.19), 0.033, 'box')
    row(p, solder, x, y, z + 0.033, w + 0.112, h + 0.112, 0.089)
    log.lugs.push({ index, x, y, w, h })
  }
  // The exposed dots and the bare sector are visible on both sides.
  // Entries use the screw array's H1–H17 order, clockwise from +X in XY.
  const all = [0, 45, 90, 135, 180, 225, 270, 315]
  const top = [180, 225, 270, 315, 0]
  const sides = [0, 45, 135, 180, 225, 315]
  const scores = [
    top,
    top,
    [0, 45, 135, 180, 225, 270, 315],
    sides,
    [0, 180],
    all,
    sides,
    all,
    [0, 180],
    [0, 315, 270, 225],
    [0, 45, 90, 135, 180, 225, 270],
    [21, 159, 201, 339],
    all,
    [],
    [0, 180],
    all,
    all,
  ]
  const rings = new Map<string, { first: T.Mesh; locations: T.Matrix4[] }>()
  function ring(
    p: Group,
    m: Material,
    x: number,
    y: number,
    bottom: number,
    a: number,
    b: number,
    h: number,
  ) {
    const key = [m.id, bottom, a, b, h].join('/')
    if (!rings.has(key)) {
      const first = k.ring(p, m, x, y, bottom, a, b, h, 0)
      rings.set(key, { first, locations: [] })
    } else {
      rings.get(key)!.locations.push(new T.Matrix4().makeTranslation(x - k.W / 2, k.H / 2 - y, bottom))
    }
  }
  function finishRings() {
    for (const { first, locations } of rings.values()) {
      if (locations.length) k.instances(pcb, first.material, first.geometry, locations, 'board-annular-seat')
    }
    log.holeDots = scores.map((v) => v.length)
  }
  function registration(x: number, y: number, r: number, bore: number, back: number, index: number) {
    ring(pcb, copper, x, y, back - 0.046, bore, bore + 0.207, 0.046)
    // The H17 land meets the routed lower edge. Its copper and both silk
    // arcs stop at the flat seen in the stripped-card photo. The plated
    // opening stays concentric with the original bracket attachment.
    const cropped = index === 16
    function witness(bottom: number, a: number, b: number) {
      if (!cropped) return ring(pcb, white, x, y, bottom, a, b, 0.017)
      const strip = new T.Shape()
      const outer = Math.asin(2.04 / b),
        inner = Math.asin(2.04 / a)
      strip.absarc(0, 0, b, -outer, Math.PI + outer, false)
      strip.absarc(0, 0, a, Math.PI + inner, -inner, true)
      strip.closePath()
      k.slab(pcb, white, strip, bottom, 0.017, 0, x, y)
    }
    witness(back - 0.017, r + 0.056, r + 0.175)
    ring(pcb, k.edge, x, y, back, bore - 0.046, bore + 0.004, z - back)
    witness(z + 0.002, r + 0.079, r + 0.197)
    const seat = new T.Shape()
    if (cropped) {
      const cut = Math.asin(2.246 / r)
      seat.absarc(0, 0, r, -cut, Math.PI + cut, false)
      seat.closePath()
    } else seat.absarc(0, 0, r, 0, 2 * Math.PI, false)
    k.bore(seat, 0, 0, bore)
    for (const degrees of scores[index]!) {
      const angle = (-degrees * Math.PI) / 180
      const radius = cropped && degrees === 90 ? 2.005 : 0.465 * bore + 0.535 * r
      const u = x + radius * Math.cos(angle),
        v = y - radius * Math.sin(angle)
      row(pcb, copper, u, v, back - 0.024, 0.488, 0.488, 0.024, 'round')
      row(pcb, dimple, u, v, back - 0.027, 0.216, 0.216, 0.003, 'round')
      const loop = new T.Path()
      for (let n = 0; n < 12; n++) {
        const phi = (n * Math.PI) / 6
        loop[n ? 'lineTo' : 'moveTo'](
          radius * Math.cos(angle) + 0.121 * Math.cos(phi),
          radius * Math.sin(angle) + 0.121 * Math.sin(phi),
        )
      }
      loop.closePath()
      seat.holes.push(loop)
    }
    k.slab(pcb, copper, seat, z, 0.051, 0, x, y).name = 'exposed-annulus'
  }
  return { registration, finishRings, can, polymer, tab, qfn, printCodes }
}

// Back-side observations for the W-32GD revision 1.0. The projected
// component centres stay in the same front-left XY datum as the through
// bores. Only the optical labels are reflected for the rear observer.
export function waterRear(k: RecipeKit, vrm: Group, pwm: Group, z: number) {
  const R = waterLayout.rear
  const { row, pcb, tin, mat } = k
  const solder = k.surface('solder')
  const copper = k.surface('copperRing')
  const mask = k.surface('mask', '#181920')
  const white = k.surface('ink', '#d5d4c4')
  const mold = k.surface('mould', '#303034')
  const neutral = mat('#897249', 0.078, 0.556)
  const ceramic = mat('#b69761', 0.034, 0.578)
  const ivory = k.surface('polymer', '#dfd7ac')
  const lip = k.surface('mould', '#aaa086')
  const dark = k.surface('mould', '#17181d')
  const counts: Record<string, number> = (k.settings.waterRear = {
    core: R.core.length,
    diagonal: R.fan.length,
    ceramics: R.ceramics.length,
    pads: R.pads.length,
    polymer: R.poly.length,
    vacant: R.empty.length,
    annular: R.annular.length,
    ic: R.ic.length,
  })
  // Local +V points down the drawing and angles are positive clockwise in XY.
  function site(p: Group, x: number, y: number, degrees: number) {
    const angle = (degrees * Math.PI) / 180
    const c = Math.cos(angle),
      s = Math.sin(angle)
    return (
      m: Material,
      u: number,
      v: number,
      t: number,
      w: number,
      h: number,
      height: number,
      shape = 'box',
    ) => {
      row(p, m, x + c * u - s * v, y + c * v + s * u, z - t - height, w, h, height, shape, -angle)
    }
  }
  function chip(x: number, y: number, w: number, h: number, tilt = 0, center = false) {
    const wide = w > h
    const piece = site(pcb, x, y, tilt + (wide ? 90 : 0))
    const a = Math.min(w, h),
      b = Math.max(w, h)
    const height = a * (center ? 0.864 : 0.693)
    piece(
      center ? ceramic : neutral,
      0,
      0,
      0.027,
      0.967 * a,
      0.675 * b,
      height - 0.027,
      center ? 'bevel' : 'box',
    )
    for (const d of [-1, 1]) piece(tin, 0, d * b * 0.41, 0, a, b * 0.18, height + 0.021)
  }
  for (const [x, y] of R.core) chip(x, y, 1.255, 2.425, 0, true)
  for (const [x, y, w, h, a] of R.fan) chip(x, y, w, h, a, true)
  for (const [x, y, w, h, a] of R.ceramics) chip(x, y, w, h, a)
  for (const [x, y, w, h] of R.pads) row(pcb, solder, x, y, z - 0.053, w, h, 0.053, 'box')
  for (const [x, y] of R.crosses) {
    row(pcb, white, x, y, z - 0.021, 0.831, 0.143, 0.018, 'box')
    row(pcb, white, x, y, z - 0.021, 0.143, 0.831, 0.018, 'box')
  }
  // The visible circles have a copper reveal with a dark centre. There is
  // no evidence of a second open hole through the board at these marks.
  for (const [x, y] of R.annular) {
    row(pcb, copper, x, y, z - 0.028, 0.919, 0.919, 0.028, 'round')
    row(pcb, mask, x, y, z - 0.033, 0.586, 0.586, 0.005, 'round')
  }
  const artwork = new Map<string, { x: number; y: number; angle: number }[]>()
  function boxLegend(draw: ReturnType<typeof site>, w: number, h: number) {
    for (const d of [-1, 1]) {
      draw(white, (w * d) / 2, 0, 0.003, 0.106, h, 0.013)
      draw(white, 0, (h * d) / 2, 0.003, w + 0.107, 0.106, 0.013)
    }
  }
  for (const [x, y, angle, code] of R.poly) {
    const piece = site(vrm, x, y, -angle)
    boxLegend(piece, 4.348, 7.431)
    for (const d of [-1, 1]) {
      piece(copper, 0, d * 2.88, 0, 3.567, 1.443, 0.033)
      piece(solder, 0, d * 2.903, 0.032, 3.281, 1.288, 0.197)
      piece(tin, 0, d * 3.195, 0.144, 2.971, 0.632, 0.524)
    }
    piece(mold, 0, 0, 0.222, 4.15, 6.55, 1.603, 'bevel')
    piece(mold, 0, 0, 1.81, 3.996, 6.276, 0.188, 'bevel')
    piece(lip, 0, -2.448, 1.998, 3.791, 0.766, 0.014)
    piece(dark, -1.248, -2.382, 2.012, 0.541, 0.541, 0.008, 'round')
    // Only the repeated family stamps 330 and 470 are legible. No lot,
    // manufacturer emblem or sample identifier is synthesized.
    if (!artwork.has(code)) artwork.set(code, [])
    artwork.get(code)!.push({ x, y, angle })
  }
  for (const [code, sites] of artwork) {
    const { x, y, angle } = sites[0]!,
      others = sites.slice(1)
    const letter = k.print(
      vrm,
      x,
      y,
      z - 2.021,
      3.72,
      5.89,
      (text) => text(code, 1.86, 2.12, 1.044, '#a6a28f', 3.13, '500'),
      true,
      70,
    )
    letter.rotation.set(0, Math.PI, (angle * Math.PI) / 180, 'ZYX')
    letter.name = 'back-code-' + code
    letter.userData.ink = { kind: 'poly', method: 'film', back: true }
    const batch = k.instances(
      vrm,
      letter.material,
      letter.geometry,
      others.map(({ x, y, angle }) =>
        new T.Matrix4()
          .makeRotationZ((angle * Math.PI) / 180)
          .multiply(new T.Matrix4().makeRotationY(Math.PI))
          .setPosition(x - k.W / 2, k.H / 2 - y, z - 2.021),
      ),
      letter.name,
    )
    batch.userData.ink = letter.userData.ink
  }
  for (const [x, y] of R.empty) {
    const draw = site(pcb, x, y, 0)
    boxLegend(draw, 7.32, 4.04)
    for (const d of [-1, 1]) {
      draw(copper, d * 2.382, 0, 0, 2.318, 3.409, 0.032)
      for (const side of [-1, 1]) draw(solder, d * 2.106, side * 1.059, 0.031, 1.414, 0.738, 0.077)
    }
  }
  for (const [x, y, w, h, kind] of R.ic) {
    const draw = site(pcb, x, y, 0)
    if (kind === 'rom') {
      draw(mold, 0, 0, 0.18, 3.765, h, 1.199, 'bevel')
      for (const d of [-1, 1])
        for (let j = 0; j < 4; j++) {
          const v = (j - 1.5) * 1.215
          draw(solder, 2.54 * d, v, 0, 0.83, 0.361, 0.127)
          draw(tin, 2.248 * d, v, 0.114, 0.145, 0.344, 0.621)
          draw(tin, 2.03 * d, v, 0.672, 0.544, 0.344, 0.121)
        }
    } else if (kind === 'qfn') {
      draw(mold, 0, 0, 0.093, w - 0.324, h - 0.324, 0.867, 'bevel')
      for (const d of [-1, 1])
        for (let j = 0; j < 5; j++) {
          const v = (j - 2) * 0.49
          draw(tin, v, 1.317 * d, 0, 0.218, 0.415, 0.149)
          draw(tin, 1.317 * d, v, 0, 0.415, 0.218, 0.149)
        }
    } else {
      draw(mold, 0, 0, 0.144, w, h - 0.681, 1.824, 'bevel')
      for (const d of [-1, 1]) draw(solder, 0, 2.469 * d, 0, 3.678, 0.704, 0.248)
    }
  }
  // Back-side three-position receptacle. The axis follows the angled white
  // connector in the reverse photograph; pin purpose is not assigned.
  const draw = site(pwm, ...R.header)
  draw(ivory, 0, 0, 0.124, 4.678, 7.055, 0.791, 'bevel')
  for (const d of [-1, 1]) {
    draw(ivory, d * 2.066, 0, 0.834, 0.501, 7.02, 1.734, 'bevel')
    draw(ivory, 0, d * 3.268, 0.834, 4.106, 0.484, 1.734, 'bevel')
    draw(tin, d * 1.98, 0, 0, 0.806, 5.464, 0.211)
  }
  for (const d of [-1, 0, 1]) {
    draw(k.gold, 0.138, 1.969 * d, 0.898, 0.318, 0.318, 1.418)
    draw(tin, 0.886, 1.969 * d, 0, 2.72, 0.442, 0.147)
  }
  counts.headerPoles = 3
  // SKU and revision only. Neither the seller's serial, barcode nor sample
  // inspection marks form part of the public geometry.
  const stock = k.surface('ink', '#e0bd51')
  row(pcb, stock, 92.51, 135.203, z - 0.071, 43.43, 5.486, 0.071, 'box')
  const tag = k.print(
    pcb,
    92.51,
    135.203,
    z - 0.074,
    42.856,
    5.34,
    (text) => {
      text('GV-N5090AORUSX W-32GD', 14.76, 2.686, 1.685, '#292725', 27.6, '650')
      text('REV. 1.0', 36.462, 2.686, 1.471, '#292725', 10.16, '600')
    },
    true,
    42,
  )
  tag.rotation.set(0, Math.PI, Math.PI, 'ZYX')
  tag.name = 'board-revision-label'
  tag.userData.ink = { kind: 'board', method: 'film', back: true }
  const location = k.mark(
    pcb,
    84.41,
    11.711,
    z - 0.021,
    29.16,
    1.623,
    'PCB MADE IN CHINA',
    1.263,
    '#c8c7b9',
    true,
  )
  location.name = 'board-origin-mark'
  location.userData.ink = tag.userData.ink
}
