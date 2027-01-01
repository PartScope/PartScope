import { sample } from '../mesh.ts'
import type { Solids, HousingProfile, Evidence, FactoryFamily, SolidInput } from '../types.ts'
import type { SurfaceStyle } from '../../stock/shape.ts'
import type { Library } from '../../library.ts'
import { Shape, Path, ExtrudeGeometry } from 'three'
import { z } from 'zod'
import { solids } from '../solids.ts'
import { need, requireValue } from '../../util.ts'

// Measured profiles. Recipes can supply dimensions, bore coordinates and
// registrations only. There is no evaluation of agent-provided JS or meshes.
const mm = z.number().min(0).max(400)
const xy = z.tuple([mm, mm])
const pixel = z.tuple([z.number().min(0).max(32768), z.number().min(0).max(32768)])
const bosses = z.array(xy).min(2).max(8)
const process = <K extends string, S extends z.ZodRawShape>(name: K, props: S) =>
  z.object({ profile: z.literal(name), ...props }).strict()
export const housingRequests = [
  process('pressed-tray', { bosses }),
  process('pascal-nickel', {}),
  process('masked-stock', { windows: z.array(z.number().int().min(1).max(11)).min(1).max(8) }),
  process('ten-end-square', {}),
  process('cap-16', {}),
  process('mini-three', {}),
  process('wrapped-bands', { length: z.number().min(0.21).max(0.62) }),
  process('ruler-fins', {
    bosses: z.array(xy).length(2),
    finCount: z.number().int().min(4).max(24),
    finPitch: z.number().min(1).max(4),
  }),
  process('cross-recess-head', {}),
  process('ruler-flat', { bosses: z.array(xy).length(6) }),
  process('flat-e3', { bosses: z.array(xy).length(2), spring: xy }),
  process('flat-e3l', {
    bosses: z.array(xy).length(6),
    fingers: xy,
    pads: z.literal(18),
    pitch: z.number().min(0.59).max(0.66),
  }),
  process('compliance-foil', {
    windows: z.array(z.number().int().min(1).max(11)).min(1).max(8),
    cut: z.number().min(0).max(3.5),
    stock: z.literal('silver').optional(),
  }),
  process('nickel-lobe-head', {}),
  process('pin-fin-rail', {
    columns: z.number().int().min(3).max(18),
    rows: z.number().int().min(4).max(18),
    firstX: mm,
    dx: z.number().min(3.7).max(7),
    dy: z.number().min(4.6).max(6),
  }),
  process('drive-plate', {}),
  process('marked-memory', {
    evidence: z.number().int().min(0).max(11),
    corners: z.tuple([pixel, pixel, pixel, pixel]),
  }),
  process('ihs-package', { evidence: z.number().int().min(0).max(11) }),
  process('u2-card', { bosses, face: z.string().min(1).max(64), reverse: z.string().min(1).max(64) }),
  process('pressed-lid', { bosses }),
  process('six-lobe-head', {}),
  process('circular-seal', {}),
  process('printed-relief', {
    evidence: z.number().int().min(0).max(11),
    levels: z.tuple([z.number().min(1).max(239), z.number().min(-128).max(128)]),
  }),
  process('sata-compact-card', {
    bosses,
    locators: z.array(xy).length(2),
    face: z.string().min(1).max(64),
    reverse: z.string().min(1).max(64),
  }),
] as const
const coat: SurfaceStyle = [[0.058, 0.051, 0.051], 0.61, 0.48]
const black: SurfaceStyle = [[0.024, 0.023, 0.024], 0.54, 0.47]
const core: SurfaceStyle = [[0.157, 0.092, 0.041], 0.23, 0.51]
const resist: SurfaceStyle = [[0.01, 0.111, 0.264], 0.21, 0.4]
const tau = 2 * Math.PI
export function rounded(x: number, y: number, w: number, h: number, r: number) {
  const q = new Shape()
  r = Math.min(r, w / 2, h / 2)
  q.moveTo(x + r, -y)
  q.lineTo(x + w - r, -y)
  q.absarc(x + w - r, -y - r, r, Math.PI / 2, 0, true)
  q.lineTo(x + w, r - y - h)
  q.absarc(x + w - r, r - y - h, r, 0, -Math.PI / 2, true)
  q.lineTo(x + r, -y - h)
  q.absarc(x + r, r - y - h, r, -Math.PI / 2, -Math.PI, true)
  q.lineTo(x, -y - r)
  q.absarc(x + r, -y - r, r, Math.PI, Math.PI / 2, true)
  q.closePath()
  return q
}
export function bore(q: Shape, x: number, y: number, r: number) {
  const p = new Path()
  p.absarc(x, -y, r, 0, tau, false)
  q.holes.push(p)
  return p
}
export function extrusion(q: Shape, depth: number, center: number, b = 0.0, segments = 8) {
  need(depth > 2 * b, '板材厚度小于双边倒角')
  return new ExtrudeGeometry(q, {
    depth: depth - b * 2,
    bevelEnabled: b > 0,
    bevelSegments: 2,
    bevelSize: b,
    bevelThickness: b,
    steps: 1,
    curveSegments: segments,
  }).translate(0, 0, center - depth / 2 + b)
}
export function ring(
  s: Solids,
  name: string,
  style: SurfaceStyle | undefined,
  x: number,
  y: number,
  mid: number,
  r: number,
  inside: number,
  d: number,
) {
  const q = new Shape()
  q.absarc(x, -y, r, 0, tau, true)
  bore(q, x, y, inside)
  s.add(name, extrusion(q, d, mid, 0, 16), style)
}
function guides(s: Solids, L: number, W: number, D: number, H: number, style: SurfaceStyle) {
  // SFF-8201 fig 3-1. Real side bores and full-depth blind bosses.
  const shoulder = D / 2 - H
  for (const t of [0, W - 1.27]) {
    const panel = rounded(0.29, -shoulder + 0.08, L - 0.58, D - H - 0.55, 0.5)
    for (const x of [L - 14, L - 90.6]) bore(panel, x, D / 2 - 3, 1.34)
    const g = extrusion(panel, 1.27, 0, 0.055, 16)
    g.rotateX(Math.PI / 2).translate(0, -t - 0.635, 0)
    s.add('powder coat · sides', g, style)
  }
}
// Base assembly. An inner stop at each long side seats the separate lid.
// Leave the socket, under-board cavity and four M3 inserts open.
function tray(L: number, W: number, D: number, p: HousingProfile<'pressed-tray'>) {
  const s = solids(),
    z = -D / 2
  need(Math.abs(W - 69.85) < 0.26 && Math.abs(D - 7) < 0.1 && Math.abs(L - 99.7) < 0.5, '7 mm 托盘规格错误')
  const q = new Shape(),
    y0 = W / 2 + 4.8
  q.moveTo(0.85, 0)
  q.lineTo(L - 0.85, 0)
  q.quadraticCurveTo(L, 0, L, -0.85)
  q.lineTo(L, -(y0 - 23.65))
  q.lineTo(L - 7.05, -(y0 - 23.65))
  q.quadraticCurveTo(L - 7.35, -(y0 - 23.65), L - 7.35, -(y0 - 23.95))
  q.lineTo(L - 7.35, -(y0 + 23.95))
  q.quadraticCurveTo(L - 7.35, -(y0 + 24.25), L - 7.05, -(y0 + 24.25))
  q.lineTo(L, -(y0 + 24.25))
  q.lineTo(L, 0.85 - W)
  q.quadraticCurveTo(L, -W, L - 0.85, -W)
  q.lineTo(0.85, -W)
  q.quadraticCurveTo(0, -W, 0, 0.85 - W)
  q.lineTo(0, -0.85)
  q.quadraticCurveTo(0, 0, 0.85, 0)
  q.closePath()
  for (const x of [L - 14, L - 90.6])
    for (const y of [4.07, W - 4.07]) {
      bore(q, x, y, 1.32)
      ring(s, 'M3 bosses', black, x, y, z + 1.27, 2.73, 1.28, 2.5)
    }
  for (const [x, y] of p.bosses) {
    bore(q, x, y, 1.17)
    ring(s, 'clinch collar', black, x, y, z + 1.64, 2.02, 1.07, 2.72)
    s.circle('phosphate', x, y, z + 0.29, 2.06, 0.55, [[0.012, 0.011, 0.014], 0.48, 0.43])
  }
  s.add('pressed floor', extrusion(q, 0.48, z + 0.24, 0, 14), coat)
  guides(s, L, W, D, 0.63, coat)
  s.rect('rolled end', 0.65, W / 2, -0.125, 1.3, W - 2.55, D - 0.98, 0.19, coat)
  for (const [a, b] of [
    [1.31, y0 - 23.68],
    [y0 + 24.28, W - 1.31],
  ] as const) {
    s.rect('socket flange', L - 0.36, (a + b) / 2, -0.19, 0.72, b - a, D - 1.47, 0.13, coat)
  }
  // The turned side ears are visible at the corners of the front pressing.
  for (const y of [0.63, W - 0.63])
    for (const x of [2.2, L - 2.2]) {
      s.rect('edge lip', x, y, D / 2 - 0.38, 2.9, 1.25, 0.76, 0.085, coat)
    }
  return s.write()
}
function lid(L: number, W: number, D: number, p: HousingProfile<'pressed-lid'>) {
  const s = solids()
  const q = rounded(0.045, 0.045, L - 0.09, W - 0.09, 0.8)
  // External drawn lip, an annular recess and a separate screw clearance.
  // The aperture is open throughout, never a dark disk painted over the lid.
  for (const [x, y] of p.bosses) {
    bore(q, x, y, 3.04)
    ring(s, 'drawn shoulder', coat, x, y, D / 2 - 0.44, 3.01, 2.31, 0.87)
    ring(s, 'screw seat', coat, x, y, -D / 2 + 0.15, 2.95, 1.21, 0.3)
  }
  s.add('pressed lid', extrusion(q, 0.54, D / 2 - 0.27, 0.045, 15), coat)
  // The rolled border is interrupted by the four countersinks.
  for (const [x, y, w, h] of [
    [1.62, 2.3, 0.22, W - 4.6],
    [L - 1.84, 2.3, 0.22, W - 4.6],
  ] as const) {
    s.rect('pressed line', x + w / 2, y + h / 2, D / 2 + 0.024, w, h, 0.05, 0.021, coat)
  }
  for (const y of [1.73, W - 1.73]) {
    s.rect('pressed line', L / 2, y, D / 2 + 0.024, L - 4.6, 0.22, 0.05, 0.021, coat)
  }
  return s.write()
}
function head(d: number, h: number, bright = false) {
  const s = solids(),
    q = new Shape()
  q.absarc(0, 0, d / 2 - 0.05, 0, tau, true)
  const hole = new Path()
  for (let i = 0; i <= 96; i++) {
    const t = (tau * i) / 96,
      r = d * (0.2 + 0.037 * Math.cos(t * 6))
    hole[i ? 'lineTo' : 'moveTo'](r * Math.cos(t), r * Math.sin(t))
  }
  q.holes.push(hole)
  s.add(
    bright ? 'nickel plating' : 'black oxide',
    extrusion(q, h * 0.75, h * 0.125, 0.05, 18),
    bright ? [[0.593, 0.606, 0.65], 0.9, 0.23] : [[0.016, 0.017, 0.02], 0.64, 0.29],
  )
  s.circle('drive bottom', 0, 0, -0.375 * h, d - 0.21, h * 0.25, [[0.008, 0.008, 0.009], 0.27, 0.45])
  return s.write()
}
async function card(
  ctx: Evidence,
  f: FactoryFamily,
  p: HousingProfile<'sata-compact-card'>,
  lib: Library,
  artwork: boolean,
) {
  const [L, W, D] = f.size
  need(W > 57 && W < 65 && L > 42 && L < 53 && D >= 0.65 && D <= 1.6, '紧凑 SATA 电路板外形超限')
  const s = solids(),
    q = new Shape(),
    owner = ctx.plan.parts.find((e) => e.family === f.id)
  need(owner, 'Missing chassis owner')
  const x0 = owner.x - L / 2,
    y0 = owner.y - W / 2
  const edgeX = ctx.plan.size[0] - x0,
    center = ctx.plan.size[1] / 2 + 4.8 - y0
  const shelf = edgeX - 7.22,
    left = center - 22.93,
    right = center + 22.93
  const notch = edgeX - 14.3
  q.moveTo(0, 0)
  q.lineTo(notch - 9.34, 0)
  q.absarc(notch - 8.33, 0, 1.01, Math.PI, 0, false)
  q.lineTo(notch - 4.02, 0)
  q.absarc(notch, 0, 4.02, Math.PI, 0, false)
  q.lineTo(L, 0)
  q.lineTo(L, -(left - 7.49))
  q.lineTo(L - 1.88, -(left - 7.49))
  q.lineTo(L - 1.88, -left)
  q.lineTo(shelf, -left)
  q.lineTo(shelf, -right)
  q.lineTo(L, -right)
  q.lineTo(L, -W)
  q.lineTo(notch + 4.02, -W)
  q.absarc(notch, -W, 4.02, 0, Math.PI, false)
  q.lineTo(notch - 7.32, -W)
  q.absarc(notch - 8.33, -W, 1.01, 0, Math.PI, false)
  q.lineTo(0, -W)
  q.closePath()
  for (const [x, y] of [...p.locators, ...p.bosses] as const) bore(q, x - x0, y - y0, 1.16)
  for (const [x, y] of p.bosses)
    for (const face of [1, -1])
      ring(s, 'gold', undefined, x - x0, y - y0, face * (D / 2 - 0.01), 1.87, 1.165, 0.02)
  const base = extrusion(q, D - 0.04, 0, 0, 22)
  for (const [key, face] of [
    ['front', 1],
    ['back', -1],
  ] as const)
    s.add('mask-' + key, base.clone(), resist, ([j], a, n) => sample(n, 3 * j + 2) * face > 0.9)
  s.add('laminate core', base, core, ([j], a, n) => Math.abs(sample(n, 3 * j + 2)) < 0.9)
  // Stamped lead ends visible behind the standard plug. The solder pattern
  // follows two banks on the teardown, never a fictitious 22-pin single row.
  for (const [first, count] of [
    [-15.875, 15],
    [8.255, 7],
  ] as const)
    for (let k = 0; k < count; k++) {
      const y = center - first - k * 1.27
      s.rect('soldered lead', shelf - 1.31, y, -D / 2 + 0.01, 2.58, 0.56, 0.02, 0.007, [
        [0.74, 0.71, 0.67],
        0.83,
        0.316,
      ])
    }
  const body = await s.write()
  if (artwork) {
    const { finishMask } = await import('./finish.ts')
    body.bytes = await finishMask(lib, ctx, owner, body, [p.face, p.reverse])
  }
  return body
}
export async function chassis({ ctx, f, p, lib }: SolidInput) {
  const spec = requireValue(p.enterprise, '缺少外壳尺寸工艺')
  const [l, w, d] = f.size
  if (
    ['ruler-fins', 'ruler-flat', 'cross-recess-head', 'flat-e3', 'flat-e3l', 'compliance-foil'].includes(
      spec.profile,
    )
  )
    return (await import('./edsff.ts')).edsff({ ctx, f, p, lib })
  if (['pascal-nickel', 'masked-stock', 'ten-end-square', 'cap-16', 'mini-three'].includes(spec.profile))
    return (await import('./pascal.ts')).m2Detail({ ctx, f, p, lib })
  if (spec.profile === 'wrapped-bands') return (await import('./end-band.ts')).bands({ f, p })
  if (spec.profile === 'marked-memory') return (await import('./finish.ts')).markedMemory({ ctx, f, p, lib })
  if (['pin-fin-rail', 'drive-plate', 'ihs-package', 'u2-card'].includes(spec.profile))
    return (await import('./pin-fin.ts')).pinFin({ ctx, f, p, lib })
  if (spec.profile === 'circular-seal') {
    need(
      f.scope === 'product' && f.kind === 'label' && p.artwork && Math.abs(l - w) < 0.01 && l < 28 && d < 0.2,
      '圆标尺寸或材料错误',
    )
    const s = solids()
    s.circle('seal', 0, 0, 0, l, d, [[0.36, 0.37, 0.38], 0.13, 0.57])
    const body = await s.write(),
      proof = f.evidence[0]
    const { imprint } = await import('../patterns.ts')
    need(proof?.box, 'Missing seal photo')
    body.bytes = await imprint(lib, ctx.origin.get(proof.source), proof.box, '0', body, 'seal')
    return body
  }
  if (spec.profile === 'printed-relief') return (await import('./finish.ts')).relief({ ctx, f, p, lib })
  if (['six-lobe-head', 'nickel-lobe-head'].includes(spec.profile)) {
    need(
      f.kind === 'fastener' &&
        f.scope === 'common' &&
        !p.artwork &&
        Math.abs(l - w) < 0.01 &&
        l >= 2.5 &&
        l < 9 &&
        d >= 0.45 &&
        d < 2,
      '只接受实测尺寸的公用六瓣槽螺钉帽',
    )
    return head(l, d, spec.profile === 'nickel-lobe-head')
  }
  need(f.scope === 'product', '机身、铭牌和电路板须独立绑定实物批次')
  if (spec.profile === 'sata-compact-card') {
    need(f.kind === 'other' && f.material === 'mask', '卡板必须按独立基板登记')
    return card(ctx, f, spec, lib, p.artwork)
  }
  need(!p.artwork, '该机加工表面不接受整机照片')
  if (spec.profile === 'pressed-tray' && f.kind === 'base') return tray(l, w, d, spec)
  if (spec.profile === 'pressed-lid' && f.kind === 'guard') return lid(l, w, d, spec)
  need(false, '未支持的外壳工艺', 422, 'UNVERIFIED_PROFILE')
}
