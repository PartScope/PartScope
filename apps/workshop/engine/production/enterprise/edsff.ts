import type { Solids, HousingProfile, SolidInput } from '../types.ts'
import type { SurfaceStyle } from '../../stock/shape.ts'
import { Shape, Path } from 'three'
import { solids } from '../solids.ts'
import { need } from '../../util.ts'
import { rounded, bore, extrusion, ring } from './chassis.ts'

// Device-side sections, in millimetres. No package, controller, inner PCB
// or visible copper is inferred from a closed enterprise storage module.
const satin: SurfaceStyle = [[0.485, 0.506, 0.548], 0.86, 0.365]
const face: SurfaceStyle = [[0.587, 0.614, 0.646], 0.76, 0.405]
const milled: SurfaceStyle = [[0.661, 0.674, 0.703], 0.94, 0.284]
const seam: SurfaceStyle = [[0.029, 0.03, 0.033], 0.37, 0.58]
const black: SurfaceStyle = [[0.059, 0.049, 0.047], 0.76, 0.32]
const dark: SurfaceStyle = [[0.018, 0.013, 0.012], 0.53, 0.44]
function cap(l: number, w: number, d: number) {
  need(l === w && l >= 2.1 && l <= 4.5 && d >= 0.42 && d <= 1.25, '十字帽须按照片标定外径和深度')
  const s = solids(),
    r = l / 2
  s.circle('recess bottom', 0, 0, -d * 0.25, l * 0.965, d * 0.5, dark)
  const q = new Shape()
  q.absarc(0, 0, r - 0.045, 0, 2 * Math.PI, true)
  const slot = new Path(),
    a = r * 0.124,
    b = r * 0.53
  slot.moveTo(-a, -b)
  for (const [x, y] of [
    [a, -b],
    [a, -a],
    [b, -a],
    [b, a],
    [a, a],
    [a, b],
    [-a, b],
    [-a, a],
    [-b, a],
    [-b, -a],
    [-a, -a],
  ] as const)
    slot.lineTo(x, y)
  slot.closePath()
  q.holes.push(slot)
  s.add('black oxide cross head', extrusion(q, d * 0.5, d * 0.25, 0.045, 16), black)
  return s.write()
}
// SFF-TA-1006 rev 2.0, figs 5-3/5-4. The E11 through-holes and E12
// counterbores are stepped from the cooling side, never from the label.
function tabs(s: Solids, W: number, near: number, far: number, z: number) {
  for (const [thick, center, r] of [
    [1.2, z + 0.6, 2.35],
    [1, z + 1.7, 1.35],
  ] as const) {
    const q = rounded(0, 0, 6.25, W, 0.33)
    for (const y of [near, far]) bore(q, 3.25, y, r)
    // Keep the separate axial ranges for the production obstruction test.
    s.add(r > 2 ? 'counterbore flange' : 'latch shoulder', extrusion(q, thick, center, 0, 16), satin)
  }
}
function metricBox(
  s: Solids,
  label: string,
  x1: number,
  x2: number,
  y1: number,
  y2: number,
  z1: number,
  z2: number,
  r: number,
  m: SurfaceStyle,
) {
  s.rect(label, (x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2, x2 - x1, y2 - y1, z2 - z1, r, m)
}
// A fin cross-section with a small root fillet, 0.51 mm web and rounded
// tip. Extrusion along +X instead of instanced rectangular strips.
function fin(s: Solids, y: number, x0: number, x1: number, z: number, height: number) {
  const q = new Shape(),
    h = height - 0.145
  q.moveTo(0, -0.61)
  q.quadraticCurveTo(0.015, -0.332, 0.29, -0.332)
  q.lineTo(h, -0.26)
  q.quadraticCurveTo(height, -0.26, height, -0.111)
  q.lineTo(height, 0.111)
  q.quadraticCurveTo(height, 0.26, h, 0.26)
  q.lineTo(0.29, 0.332)
  q.quadraticCurveTo(0.015, 0.332, 0, 0.61)
  q.closePath()
  const g = extrusion(q, x1 - x0, (x1 + x0) / 2)
  s.add('extrusion web', g.rotateY(Math.PI / 2).translate(0, -y, z), satin)
}
function ruler(l: number, w: number, d: number, p: HousingProfile<'ruler-fins'>) {
  need(l === 111.25 && w === 33.75 && d === 15, '鳍片外壳仅接受 15 mm E1.S 工艺')
  const s = solids(),
    x = 6.25,
    low = -2,
    top = 7.5,
    span = (p.finCount - 1) * p.finPitch
  need(span <= 24.4 && p.finPitch >= 1.32, '鳍片间隙不足或超过散热区域')
  tabs(s, w, 3.55, 30.05, low)
  metricBox(s, 'heat spreader', x, l, 0, w, low, 1.41, 0.19, satin)
  for (let j = 0; j < p.finCount; j++) fin(s, w / 2 - span / 2 + j * p.finPitch, 12, l, low, 5.5)
  // Recess the edge of the cover about the mating card instead of passing
  // a false edge-to-edge seam through the FR4 tongue.
  metricBox(s, 'body', x + 0.04, l - 0.57, 0.11, w - 0.11, 1.41, 6.69, 0.21, satin)
  metricBox(s, 'inner return', l - 0.57, l, 0.18, w - 0.18, 3.69, 6.69, 0.1, face)
  metricBox(s, 'upper shoulder', l - 0.57, l, 0.12, 3.06, 1.41, 3.69, 0.1, satin)
  metricBox(s, 'lower shoulder', l - 0.57, l, 21.77, w - 0.12, 1.41, 3.69, 0.1, satin)
  metricBox(s, 'card root shadow', l - 0.57, l - 0.02, 3.06, 21.77, 1.41, 3.69, 0.04, seam)
  metricBox(s, 'perimeter gasket', x + 0.09, l - 0.09, 0.14, w - 0.14, 6.69, 6.85, 0.06, seam)
  const [first, last] = [...p.bosses].sort(([a], [b]) => a - b)
  need(first && last, 'Missing EDSFF mounting bosses')
  const [xa, ya] = first,
    [xb, yb] = last
  need(
    xa > x + 1.76 &&
      xa < x + 6 &&
      xb > l - 6 &&
      xb < l - 1.9 &&
      ya > 2.2 &&
      ya < 4 &&
      yb > w - 4 &&
      yb < w - 2.2,
    '盖板孔位超出边界',
  )
  const panel = new Shape(),
    r = 2.08
  panel.moveTo(x + 0.215, -ya - r)
  panel.lineTo(xa, -ya - r)
  panel.absarc(xa, -ya, r, -Math.PI / 2, 0, false)
  panel.lineTo(xa + r, -0.255)
  panel.lineTo(l - 5.7, -0.255)
  panel.lineTo(l - 5.7, -4.14)
  panel.quadraticCurveTo(l - 5.7, -4.83, l - 5.01, -4.83)
  panel.lineTo(l - 0.215, -4.83)
  panel.lineTo(l - 0.215, r - yb)
  panel.lineTo(xb, r - yb)
  panel.absarc(xb, -yb, r, Math.PI / 2, Math.PI, false)
  panel.lineTo(xb - r, 0.255 - w)
  panel.lineTo(x + 5.7, 0.255 - w)
  panel.lineTo(x + 5.7, 4.14 - w)
  panel.quadraticCurveTo(x + 5.7, 4.83 - w, x + 5.01, 4.83 - w)
  panel.lineTo(x + 0.215, 4.83 - w)
  panel.closePath()
  for (const [a, b] of [
    [x + 2.88, w - 2.5],
    [l - 2.88, 2.5],
  ] as const)
    s.rect('folded tab', a, b, 7.175, 5.14, 4.33, 0.65, 0.104, satin)
  for (const [a, b] of p.bosses) {
    ring(s, 'turned seat', milled, a, b, 6.945, 1.74, 1.52, 0.18)
    s.circle('seat floor', a, b, 6.88, 3, 0.06, dark)
  }
  s.add('brushed face', extrusion(panel, top - 6.85, (top + 6.85) * 0.5, 0.077, 20), face)
  return s.write()
}
export function edsff({ ctx, f, p, lib }: SolidInput) {
  const spec = p.enterprise,
    [l, w, d] = f.size
  need(spec, 'Missing EDSFF profile')
  if (spec.profile === 'compliance-foil') return import('./foil.ts').then((q) => q.foil({ ctx, f, p, lib }))
  need(!p.artwork, 'EDSFF 机械件不接受商品投影')
  if (spec.profile === 'cross-recess-head') {
    need(f.kind === 'fastener' && f.scope === 'common', '螺丝帽必须从公共库调用')
    return cap(l, w, d)
  }
  need(f.kind === 'base' && f.scope === 'product' && f.material === 'aluminium', '外壳须绑定对应型号')
  if (spec.profile === 'ruler-fins') return ruler(l, w, d, spec)
  if (spec.profile === 'ruler-flat') return longRuler(l, w, d, spec)
  if (spec.profile === 'flat-e3' || spec.profile === 'flat-e3l') return flat(l, w, d, spec)
  need(false, '缺少该型号的外壳断面')
}

const blue: SurfaceStyle = [[0.159, 0.223, 0.31], 0.71, 0.48]
const graphite: SurfaceStyle = [[0.015, 0.015, 0.018], 0.68, 0.5]
const slotMetal: SurfaceStyle = [[0.393, 0.301, 0.174], 0.85, 0.31]
const green: SurfaceStyle = [[0.008, 0.089, 0.051], 0.2, 0.41]
const padFinish: SurfaceStyle = [[0.812, 0.502, 0.213], 0.94, 0.277]
const leds: SurfaceStyle = [[0.105, 0.142, 0.153], 0.06, 0.175]
function windowSlot(q: Shape, x: number, y: number, w: number, h: number, r: number) {
  const cut = rounded(x - w / 2, y - h / 2, w, h, r)
  q.holes.push(cut)
}
// SFF-TA-1008, figs 5-1, 5-2, 5-3 and 5-5. Datum B is on the
// opposite side when the card edge points right. The holes have two
// different axial ranges and the lead-in is larger than the bore.
function frame(s: Solids, l: number, w: number, d: number, long: boolean, skin: SurfaceStyle) {
  const lo = -d / 2 + 0.66,
    hi = d / 2 - 0.66
  const side = 3.62,
    stop = 3.66,
    lead = 0.315
  const y0 = w - 27.7
  for (const [r, start, end] of [
    [1.625, 0, lead],
    [1.29, lead, side],
  ] as const) {
    const t = end - start
    for (const y of [(start + end) / 2, w - (start + end) / 2]) {
      const panel = rounded(stop + 0.038, lo + 0.038, l - stop - 0.076, hi - lo - 0.076, 0.23)
      bore(panel, l - 7.45, 0, r + 0.038)
      s.add(
        'side M3 bore ' + r,
        extrusion(panel, t, 0, 0.038, 15)
          .rotateX(Math.PI / 2)
          .translate(0, -y, 0),
        skin,
      )
    }
  }
  for (const [r, start, end] of [
    [1.625, 0, lead],
    [1.29, lead, stop],
  ] as const) {
    const q = rounded(0.042, lo + 0.04, w - 0.084, hi - lo - 0.08, 0.255),
      t = end - start
    // q.x = increasing device Y and q.y = -Z. Rotate the extrusion so that
    // q.x follows world -Y, q.y is world +Z and the opening faces -X.
    for (const y of [w - 5, w - 73]) bore(q, y, 0, r + 0.04)
    for (const y of [w - 27.07, w - 35.07]) bore(q, y, -1.18, 0.712)
    if (long)
      for (const y of [w - 16.5, w - 45.85, w - 53.78, w - 61.69]) windowSlot(q, y, 0.25, 6.29, 3.32, 0.56)
    const g = extrusion(q, t, 0, 0.04, 16)
      .rotateX(Math.PI / 2)
      .rotateZ(-Math.PI / 2)
    s.add('front M3 bore ' + r, g.translate((start + end) / 2, 0, 0), skin)
  }
  for (const y of [w - 27.07, w - 35.07]) {
    const q = new Shape()
    q.absarc(0, 0, 0.65, 0, 2 * Math.PI)
    s.add(
      'status lens',
      extrusion(q, 1.1, 0, 0.07, 16)
        .rotateY(Math.PI / 2)
        .translate(0.868, -y, 1.18),
      leds,
    )
  }
  metricBox(s, 'core shadow', stop, l - 0.71, side, w - side, lo, hi, 0.18, skin)
  for (const [a, b] of [
    [side, y0 - 9.82],
    [y0 + 9.82, w - side],
  ] as const)
    metricBox(s, 'end flange', l - 0.71, l, a, b, lo, hi, 0.13, skin)
  for (const [a, b] of [
    [lo, -1.03],
    [1.03, hi],
  ] as const)
    metricBox(s, 'port bezel', l - 0.71, l, y0 - 9.82, y0 + 9.82, a, b, 0.07, skin)
  if (long)
    for (const y of [w - 16.5, w - 45.85, w - 53.78, w - 61.69]) {
      metricBox(s, 'vent shadow', 2.52, stop, y - 3.02, y + 3.02, -1.78, 1.28, 0.17, dark)
      metricBox(s, 'vent lip', 0.92, 2.52, y - 2.98, y + 2.98, -1.45, -1.17, 0.069, skin)
    }
}
// Rectangular spring contact photographed in the E3.S underside cutout.
// Two cut windows and two raised cantilevers. No electrical identity implied.
function springPlate(s: Solids, x: number, y: number, z: number) {
  const q = rounded(x - 4.17, y - 3.19, 8.34, 6.38, 0.21)
  for (const yc of [y - 1.42, y + 1.42]) {
    windowSlot(q, x + 2.32, yc, 1.51, 1.73, 0.32)
    windowSlot(q, x - 1.65, yc, 3.85, 1.76, 0.38)
    s.rect('folded spring', x + 2.41, yc, z, 1.23, 1.24, 0.22, 0.06, slotMetal)
    for (const [dx, dz, len, slope] of [
      [-2.65, -0.055, 1.72, 0.115],
      [-0.835, -0.131, 1.96, -0.144],
    ] as const) {
      const g = extrusion(rounded(-len / 2, -0.633, len, 1.266, 0.12), 0.17, 0, 0.027)
      s.add('spring arm', g.rotateY(slope).translate(x + dx, -yc, z + dz), slotMetal)
    }
  }
  s.add('spring stamp', extrusion(q, 0.22, z + 0.05, 0.042), slotMetal)
}
// Visible auxiliary copper is independently counted from the sample. It
// is not the x4 device edge and has no claimed function or hidden pads.
function copperStrip(s: Solids, p: HousingProfile<'flat-e3l'>) {
  const [x, y] = p.fingers
  need(x > 2.4 && x < 4.55 && y > 56 && y < 63, '辅助露铜位置与端部观察窗偏离')
  s.rect('edge window resist', x + 1.11, y, 3.2875, 6.66, 12.05, 0.235, 0.035, green)
  for (let i = 0; i < p.pads; i++)
    s.rect(
      'exposed test lands',
      x,
      y + (i - (p.pads - 1) / 2) * p.pitch,
      3.4225,
      3.62,
      0.46,
      0.035,
      0.015,
      padFinish,
    )
}
function flat(l: number, w: number, d: number, p: HousingProfile<'flat-e3' | 'flat-e3l'>) {
  const long = p.profile === 'flat-e3l',
    skin = long ? graphite : blue
  need(w === 76 && d === 7.5 && Math.abs(l - (long ? 135.2 : 105.75)) < 0.005, '仅支持 E3 1T 实测外壳')
  const s = solids()
  frame(s, l, w, d, long, skin)
  const vent = long ? p.fingers : p.spring
  const [x, y] = vent
  need(x > 2 && x < 6.1 && y > 53 && y < 65, '端面窗口无法定位')
  for (const side of [1, -1]) {
    const hasCut = (side === 1) === long,
      winW = long ? 14.2 : 6.97,
      winL = long ? 9.39 : 9.18
    const q = new Shape(),
      t = 0.102,
      r = 0.45
    if (side === 1 && !long) {
      q.moveTo(0.986, -1.77)
      q.lineTo(0.986, -8.86)
      q.lineTo(0.1, -8.86)
      q.lineTo(0.1, 8.86 - w)
      q.lineTo(0.986, 8.86 - w)
      q.lineTo(0.986, 1.77 - w)
      q.quadraticCurveTo(0.986, 0.99 - w, 1.78, 0.99 - w)
      q.lineTo(15.32, 0.99 - w)
      q.lineTo(15.32, t - w)
      q.lineTo(l - 15.04, t - w)
      q.lineTo(l - 15.04, 0.99 - w)
      q.lineTo(l - 0.12, 0.99 - w)
      q.lineTo(l - 0.12, -0.99)
      q.lineTo(l - 15.04, -0.99)
      q.lineTo(l - 15.04, -t)
      q.lineTo(15.32, -t)
      q.lineTo(15.32, -0.99)
      q.lineTo(1.77, -0.99)
      q.quadraticCurveTo(0.986, -0.99, 0.986, -1.77)
      q.closePath()
      for (const f of [0, 1]) {
        const a = f ? w - 0.822 : 0.052,
          b = f ? w - 0.052 : 0.822
        metricBox(s, 'folded frame', 0.05, 15.14, a, b, 3.17, 3.716, 0.09, skin)
        metricBox(s, 'folded frame', l - 14.86, l - 0.05, a, b, 3.17, 3.716, 0.09, skin)
        metricBox(
          s,
          'end return',
          0.05,
          0.812,
          f ? w - 8.68 : 0.82,
          f ? w - 0.82 : 8.68,
          3.17,
          3.716,
          0.09,
          skin,
        )
      }
    } else if (side === 1 && long) {
      const a = p.bosses.filter(([x]) => x < l - 13),
        seat = 3.23
      need(a.length === 4 && a.filter(([, y]) => y < w / 2).length === 2, 'E3.L 前排及中排沉台位置错误')
      for (const v of [0, w - 2.08])
        metricBox(s, 'flanged rail', 0.065, l - 0.066, v, v + 2.08, 3.17, 3.74, 0.088, skin)
      const upper = a.filter(([, y]) => y < w / 2).sort(([a], [b]) => a - b)
      const lower = a.filter(([, y]) => y > w / 2).sort(([a], [b]) => b - a)
      q.moveTo(0.44, -2.32)
      for (const [x, y] of upper) {
        q.lineTo(x - seat, -2.32)
        q.lineTo(x - seat, -y)
        q.absarc(x, -y, seat, Math.PI, 2 * Math.PI, false)
        q.lineTo(x + seat, -2.32)
      }
      q.lineTo(l - 0.48, -2.32)
      q.lineTo(l - 0.48, 2.32 - w)
      for (const [x, y] of lower) {
        q.lineTo(x + seat, 2.32 - w)
        q.lineTo(x + seat, -y)
        q.absarc(x, -y, seat, 0, Math.PI, false)
        q.lineTo(x - seat, 2.32 - w)
      }
      q.lineTo(0.44, 2.32 - w)
      q.lineTo(0.44, -y - winW / 2)
      q.lineTo(winL - r, -y - winW / 2)
      q.quadraticCurveTo(winL, -y - winW / 2, winL, r - y - winW / 2)
      q.lineTo(winL, winW / 2 - y - r)
      q.quadraticCurveTo(winL, winW / 2 - y, winL - r, winW / 2 - y)
      q.lineTo(0.44, winW / 2 - y)
      q.closePath()
      for (const [x, y] of p.bosses) {
        const end = x > l - 13
        if (end) windowSlot(q, x + 1.27, y, 9.04, 6.5, 3.23)
        // Separate cast boss, black perimeter gasket and bright removable cap.
        const pad = end ? rounded(x - 2.999, y - 3, 8.49, 6, 2.95) : rounded(x - 3, y - 3, 6, 6, 2.985)
        bore(pad, x, y, 2.275)
        s.add('mounting saddle', extrusion(pad, 0.473, 3.4065, 0.053, 18), graphite)
      }
    } else {
      q.moveTo(t + r, -t)
      q.lineTo(l - t - r, -t)
      q.quadraticCurveTo(l - t, -t, l - t, -t - r)
      q.lineTo(l - t, t - w + r)
      q.quadraticCurveTo(l - t, t - w, l - t - r, t - w)
      q.lineTo(t + r, t - w)
      q.quadraticCurveTo(t, t - w, t, t - w + r)
      if (hasCut) {
        q.lineTo(t, -y - winW / 2)
        q.lineTo(winL - r, -y - winW / 2)
        q.quadraticCurveTo(winL, -y - winW / 2, winL, r - y - winW / 2)
        q.lineTo(winL, winW / 2 - y - r)
        q.quadraticCurveTo(winL, winW / 2 - y, winL - r, winW / 2 - y)
        q.lineTo(t, winW / 2 - y)
      }
      q.lineTo(t, -r - t)
      q.quadraticCurveTo(t, -t, t + r, -t)
      q.closePath()
    }
    if (side === 1)
      for (const [a, b] of p.bosses) {
        const radius = long ? 2.24 : 1.88
        need(
          a > radius + 0.2 && a < l - radius - 0.2 && b > radius + 0.2 && b < w - radius - 0.2,
          '螺帽落在面板之外',
        )
        if (hasCut) need(a > winL + radius || Math.abs(b - y) > winW / 2 + radius, '螺孔占用边沿开口')
        if (!long) bore(q, a, b, radius)
        ring(s, 'countersink', black, a, b, 3.28, radius - 0.08, long ? 2.028 : 1.545, 0.135)
        s.circle('countersink shadow', a, b, 3.213, long ? 4.02 : 3.1, 0.066, dark)
      }
    s.add(side === 1 ? 'top pan' : 'bottom pan', extrusion(q, 0.58, side * 3.46, 0.055, 18), skin)
    metricBox(
      s,
      'panel return',
      0.145,
      l - 0.145,
      0.148,
      w - 0.148,
      side > 0 ? 3.09 : -3.17,
      side > 0 ? 3.17 : -3.09,
      0.029,
      dark,
    )
  }
  if (long) copperStrip(s, p)
  else springPlate(s, x, y, -3.371)
  return s.write()
}

// 9.5 mm E1.L, primary face only. The external carrier is detachable
// and outside C1 (318.75 mm). Only the standardized two-step latch land
// belongs to this model. No label, openings or artwork on the blind side.
function longRuler(l: number, w: number, d: number, p: HousingProfile<'ruler-flat'>) {
  need(l === 311.25 && w === 38.4 && d === 9.5, '只接受 E1.L 对称 9.5 mm 机身')
  const s = solids()
  tabs(s, w, 4.1, 34.3, 2.55)
  const top = rounded(6.365, 1.035, l - 6.485, w - 2.07, 0.33)
  const [foot, deck] = [2.27, 3.57],
    sleeve = rounded(6.35, 0.86, l - 9.23, w - 1.72, 0.338)
  for (const [x, y] of p.bosses) {
    need(x > 9 && x < l - 4 && y > 2.75 && y < w - 2.75, '开孔不在上盖的实测范围')
    // The six features in the near-edge macro are open female recesses,
    // not bright Phillips heads. Model the two visible steps only.
    bore(top, x, y, 1.374)
    bore(sleeve, x, y, 1.046)
    ring(s, 'turned recess', milled, x, y, 3.893, 1.276, 0.985, 0.646)
    ring(s, 'exposed lip', satin, x, y, 4.284, 1.298, 1.133, 0.136)
    s.circle('blind bore', x, y, 2.475, 2.01, 0.361, seam)
  }
  s.add('plate seat', extrusion(sleeve, deck - foot, (foot + deck) / 2, 0.04, 19), satin)
  s.add('satin lid', extrusion(top, 4.75 - deck, (4.75 + deck) / 2, 0.072, 17), face)
  for (const c of [0, w - 0.833])
    metricBox(s, 'rolled rail', 6.25, l, c, c + 0.833, -4.68, 4.738, 0.109, satin)
  metricBox(s, 'unobserved base', 6.25, l, 0.825, w - 0.825, -4.75, -3.63, 0.083, satin)
  metricBox(s, 'reveal', 6.25, l - 2.88, 0.842, w - 0.842, -3.63, foot, 0.093, seam)
  // End-face macro: the exposed glass fibre edge and green mask are
  // visible within the 1C mouth. Stop at the edge of the library part.
  metricBox(s, 'exposed laminate', l - 2.88, l - 0.737, 1.03, w - 1.03, -0.785, 0.73, 0.037, [
    [0.176, 0.095, 0.052],
    0.13,
    0.525,
  ])
  metricBox(s, 'mask return', l - 2.88, l - 0.737, 1.03, w - 1.03, 0.73, 0.785, 0.018, green)
  metricBox(s, 'edge root', l - 0.737, l, 3.175, 21.655, -0.785, 0.785, 0.026, green)
  return s.write()
}
