import { sample } from '../mesh.ts'
import type { Solids, HousingProfile, Evidence, FactoryFamily, Pattern, SolidInput } from '../types.ts'
import type { SurfaceStyle } from '../../stock/shape.ts'
// Enclosure manufacturing operations for a 15 mm drive with a pin-fin
// field, slotted crossover ribs and a removable underside. mm, +X mates.
import type { Library } from '../../library.ts'
import { Shape } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { solids } from '../solids.ts'
import { need } from '../../util.ts'
import { rounded, extrusion, bore, ring } from './chassis.ts'
import { finishMask } from './finish.ts'
const anodized: SurfaceStyle = [[0.032, 0.031, 0.039], 0.71, 0.395]
const edge: SurfaceStyle = [[0.018, 0.018, 0.024], 0.64, 0.41]
const wall: SurfaceStyle = [[0.025, 0.025, 0.031], 0.72, 0.426]
const boardGreen: SurfaceStyle = [[0.044, 0.109, 0.086], 0.18, 0.395]
const core: SurfaceStyle = [[0.139, 0.086, 0.041], 0.16, 0.54]
const pin: SurfaceStyle = [[0.75, 0.724, 0.625], 0.84, 0.32]
const quick = (
  s: Solids,
  key: string,
  style: SurfaceStyle,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  r: number,
) =>
  s.add(
    key,
    new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w * 0.45, h * 0.45, d * 0.45)).translate(x, -y, z),
    style,
  )

function cooler(L: number, W: number, D: number, spec: HousingProfile<'pin-fin-rail'>) {
  need(
    Math.abs(W - 70) < 0.3 && Math.abs(L - 99.7) < 0.5 && D === 15,
    '针柱散热上壳仅支持 15 mm 厚的 2.5 英寸批次',
  )
  const s = solids()
  // Base and side skirts in one casting. Drill axis is 3 mm above the
  // lower surface. The short ends retain a clear opening for the plug.
  s.rect('heat spreader', L / 2, W / 2, 0.28, L, W, 1.25, 0.49, anodized)
  for (const t of [0, W - 1.37]) {
    const bar = rounded(0.085, -0.55, L - 0.17, 7.97, 0.83)
    for (const x of [L - 14, L - 90.6]) bore(bar, x, 4.5, 1.385)
    const geo = extrusion(bar, 1.37, 0, 0.08, 16)
    s.add('cast rail', geo.rotateX(Math.PI / 2).translate(0, -t - 0.685, 0), anodized)
  }
  s.rect('rail return', 0.8, W / 2, -3.11, 1.6, W - 2.76, 6.91, 0.25, edge)
  const y0 = W / 2 + 4.8
  for (const [start, end] of [
    [1.38, y0 - 21.84],
    [y0 + 21.84, W - 1.38],
  ] as const) {
    s.rect('rail return', L - 0.76, (start + end) * 0.5, -3, 1.52, end - start, 7.1, 0.2, edge)
  }
  // The lettering is a separately registered piece of surface art.
  s.rect('outer rim', 10.83, W / 2, 3.88, 21.58, W - 0.09, 6.2, 1.08, edge)
  s.rect('front plaque', 10.16, W / 2, 7.132, 18.35, W - 2.2, 0.72, 0.33, anodized)
  // Fin field: staggered die-cast posts between the continuous axial ribs.
  // Counts and spacing come from the registered top view, not pad density.
  const { columns, rows, firstX, dx, dy } = spec
  need(firstX + (columns - 1) * dx < 68 && dy * rows < W, '针柱阵列超出实测范围')
  const finish = firstX + (columns - 1) * dx
  for (let col = 0; col < columns; col++) {
    const x = firstX + col * dx,
      n = rows + (col % 2)
    for (let j = 0; j < n; j++) {
      const y = W / 2 + (j - (n - 1) * 0.5) * dy
      quick(s, 'pin bases', edge, x, y, 2.66, 2.61, 2.82, 3.61, 0.38)
      quick(s, 'pin fins', anodized, x, y, 5.74, 1.41, 1.52, 3.51, 0.085)
    }
  }
  for (let j = 0; j <= rows; j++) {
    const y = W / 2 + (j - rows * 0.5) * dy
    quick(s, 'thermal webs', anodized, (21.54 + finish) * 0.5, y, 2.91, finish - 21.54, 0.565, 4.044, 0.08)
  }
  for (let col = 0; col < columns; col += 2) {
    const x = firstX + col * dx
    quick(s, 'thermal webs', anodized, x, W / 2, 2.19, 0.495, W - 1.87, 2.6, 0.095)
  }
  // Seven milled channels open into the pin field. Six rounded ribs plus
  // two end shoulders preserve the corner depressions from the photograph.
  const a = finish + 0.91,
    b = L - 0.71,
    mid = (a + b) / 2
  for (let j = 0; j < 6; j++) {
    const y = W / 2 + (j - 2.5) * dy
    s.rect('parallel fins', mid, y, 4.175, b - a, dy - 1.96, 6.65, 0.84, anodized)
  }
  for (const t of [0, 1]) {
    const height = W / 2 - 3 * dy - 1.07,
      y = t ? W - 0.135 - height : 0.135
    const q = rounded(a + 0.19, y + 0.19, b - a - 0.38, height - 0.38, 1.86)
    const well = rounded(b - 15.72, y + 1.04, 14.56, height - 2.08, 1.95)
    q.holes.push(well)
    s.add('recessed shoulders', extrusion(q, 6.65, 4.175, 0.19, 13), anodized)
    s.add('corner seat', extrusion(well, 2.24, 2.01, 0, 15), edge)
  }
  return s.write()
}
function backplate(L: number, W: number, D: number) {
  const s = solids()
  const center = W / 2 - 4.8
  const x1 = L - 13.7,
    x2 = L - 90.3,
    y1 = 4.07 - 1.47,
    y2 = W - y1
  const outer = new Shape()
  const t = center - 21.825,
    b = center + 21.825
  outer.moveTo(1.92, 0)
  outer.lineTo(L - 1.9, 0)
  outer.quadraticCurveTo(L, 0, L, -1.9)
  outer.lineTo(L, -t)
  outer.lineTo(L - 6.935, -t)
  outer.quadraticCurveTo(L - 7.44, -t, L - 7.44, -t - 0.505)
  outer.lineTo(L - 7.44, 0.505 - b)
  outer.quadraticCurveTo(L - 7.44, -b, L - 6.935, -b)
  outer.lineTo(L, -b)
  outer.lineTo(L, 1.9 - W)
  outer.quadraticCurveTo(L, -W, L - 1.9, -W)
  outer.lineTo(1.92, -W)
  outer.quadraticCurveTo(0, -W, 0, 1.92 - W)
  outer.lineTo(0, -1.92)
  outer.quadraticCurveTo(0, 0, 1.92, 0)
  outer.closePath()
  // Bare metal D-pads are individual machined lands, never hole decals.
  // This guard mounts on the back, so +Z points outward, and Y is mirrored.
  for (const x of [x1, x2])
    for (const upper of [true, false]) {
      const y = upper ? y1 : y2
      bore(outer, x, y, 1.42)
      const tab = new Shape(),
        r = 5.08,
        h = 4.29
      tab.moveTo(x - r, upper ? 0 : -W)
      if (upper) {
        tab.lineTo(x - r, -h)
        tab.absarc(x, -h, r, Math.PI, 2 * Math.PI, false)
        tab.lineTo(x + r, 0)
      } else {
        tab.lineTo(x - r, h - W)
        tab.absarc(x, h - W, r, Math.PI, 0, true)
        tab.lineTo(x + r, -W)
      }
      tab.closePath()
      bore(tab, x, y, 1.34)
      s.add('machined D-pad', extrusion(tab, 0.095, D / 2 - 0.0475, 0.017, 18), [
        [0.645, 0.579, 0.514],
        0.88,
        0.29,
      ])
      ring(s, 'metal insert', pin, x, y, 0, 2.36, 1.275, D - 0.16)
    }
  s.add('black backplate', extrusion(outer, 0.77, D / 2 - 0.48, 0, 15), wall)
  for (const x of [12.7, 47.6])
    for (const y of [13.5, W - 13.5]) {
      const sense = x < 24 ? 1 : -1
      s.rect('pressing', x + 2.33 * sense, y, D / 2 - 0.042, 4.87, 0.42, 0.084, 0.041, edge)
      s.rect('pressing', x, y + (y < W / 2 ? -1 : 1) * 3.6, D / 2 - 0.042, 0.42, 7.57, 0.084, 0.041, edge)
    }
  return s.write()
}
async function board(
  ctx: Evidence,
  f: FactoryFamily,
  p: HousingProfile<'u2-card'>,
  lib: Library,
  artwork: boolean,
) {
  const [L, W, D] = f.size,
    s = solids()
  const owner = ctx.plan.parts.find((v) => v.family === f.id)
  need(owner, 'Missing board owner')
  const left = owner.x - L / 2,
    top = owner.y - W / 2
  const center = ctx.plan.size[1] / 2 + 4.8 - top
  const step = ctx.plan.size[0] - 7.19 - left
  const q = new Shape()
  q.moveTo(0, -4.2)
  q.lineTo(2.48, -4.2)
  q.quadraticCurveTo(3.8, -4.2, 3.8, -2.87)
  q.lineTo(3.8, -0.56)
  q.quadraticCurveTo(3.8, 0, 4.36, 0)
  q.lineTo(L - 0.72, 0)
  q.quadraticCurveTo(L, 0, L, -0.72)
  q.lineTo(L, 21.57 - center)
  q.lineTo(step, 21.57 - center)
  q.lineTo(step, -21.57 - center)
  q.lineTo(L, -21.57 - center)
  q.lineTo(L, 0.72 - W)
  q.quadraticCurveTo(L, -W, L - 0.72, -W)
  q.lineTo(4.36, -W)
  q.quadraticCurveTo(3.8, -W, 3.8, 0.56 - W)
  q.lineTo(3.8, 2.87 - W)
  q.quadraticCurveTo(3.8, 4.2 - W, 2.48, 4.2 - W)
  q.lineTo(0, 4.2 - W)
  q.closePath()
  for (const [x, y] of p.bosses) {
    const r = x > 80 ? 1.98 : 1.91
    bore(q, x - left, y - top, r)
    for (const side of [1, -1])
      ring(
        s,
        x > 80 ? 'copper land' : 'registration',
        x > 80 ? [[0.7, 0.325, 0.11], 0.72, 0.28] : core,
        x - left,
        y - top,
        side * (D / 2 - 0.01),
        x > 80 ? 2.91 : 2.1,
        r + 0.005,
        0.02,
      )
  }
  const geo = extrusion(q, D - 0.04, 0, 0, 18)
  for (const [name, face] of [
    ['front', 1],
    ['back', -1],
  ] as const)
    s.add('mask-' + name, geo.clone(), boardGreen, ([j], a, n) => sample(n, 3 * j + 2) * face > 0.9)
  s.add('FR-4', geo, core, ([j], a, n) => Math.abs(sample(n, 3 * j + 2)) < 0.9)
  for (const [start, n, pitch] of [
    [-15.875, 15, 1.27],
    [3.08, 6, 0.8],
    [8.255, 7, 1.27],
  ] as const) {
    for (let j = 0; j < n; j++)
      s.rect(
        'solder fillets',
        step - 0.942,
        center - start - j * pitch,
        -D / 2 + 0.01,
        1.835,
        pitch * 0.46,
        0.02,
        0.008,
        pin,
      )
  }
  const body = await s.write()
  if (artwork) body.bytes = await finishMask(lib, ctx, owner, body, [p.face, p.reverse], 'green')
  return body
}
async function heatspreader(ctx: Evidence, f: FactoryFamily, p: Pattern, lib: Library) {
  const [L, W, D] = f.size,
    s = solids()
  need(
    f.scope === 'common' && f.kind === 'ic' && p.artwork && Math.abs(L - W) < 0.1 && D > 1.5,
    '均热盖封装或实物丝印缺失',
  )
  s.rect('organic substrate', 0, 0, -D / 2 + 0.183, L - 0.1, W - 0.1, 0.366, 0.09, boardGreen)
  s.rect('lid flange', 0, 0, -D / 2 + 0.561, L, W, 0.39, 0.129, [[0.644, 0.594, 0.512], 0.82, 0.31])
  const lid = rounded(-L * 0.414, -W * 0.414, L * 0.828, W * 0.828, L * 0.063)
  s.add('stamped lid', extrusion(lid, D - 0.75, 0.375, 0.365, 16), [[0.634, 0.59, 0.529], 0.69, 0.36])
  s.circle('orientation dot', -L * 0.46, -W * 0.46, -D / 2 + 0.758, L * 0.046, 0.004)
  need(p.enterprise?.profile === 'ihs-package', 'Missing heat spreader profile')
  const body = await s.write(),
    proof = f.evidence[p.enterprise.evidence]
  need(proof?.box, 'Missing photo crop')
  const { imprint } = await import('../patterns.ts')
  body.bytes = await imprint(lib, ctx.origin.get(proof.source), proof.box, '0', body, 'stamped lid')
  return body
}
export async function pinFin({ ctx, f, p, lib }: SolidInput) {
  const spec = p.enterprise
  need(spec, 'Missing housing profile')
  if (spec.profile === 'ihs-package') return heatspreader(ctx, f, p, lib)
  need(f.scope === 'product', '外壳和电路板须对应同一批次')
  if (spec.profile === 'u2-card' && f.kind === 'other') return board(ctx, f, spec, lib, p.artwork)
  need(!p.artwork, '整机照片不能作为散热件表面')
  if (spec.profile === 'pin-fin-rail' && f.kind === 'base') return cooler(...f.size, spec)
  if (spec.profile === 'drive-plate' && f.kind === 'guard') return backplate(...f.size)
  need(false, '针柱型硬盘的工艺和用途不匹配')
}
