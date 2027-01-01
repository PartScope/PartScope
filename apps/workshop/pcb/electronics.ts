import type { Palette } from './surfaces.ts'
import type { Drawing, Body } from './solids.ts'
// One factory instance per board. No project shares geometry, material atlases or stock placements.

export function components(solids: Drawing, surfaces: Palette) {
  const { rect, plane, rot2, PI } = solids
  const { letter } = surfaces
  const sides = [-1, 1]
  function ceramic(
    p: Body,
    x: number,
    y: number,
    w = 1.6,
    h = 0.8,
    angle = 0,
    style = 'ceramic',
    base = 0.09,
  ) {
    p.at(plane(x, y, base, angle), () => {
      const z = style === 'resin' ? 0.23 : Math.min(h * 0.74, 1.32),
        end = w * 0.205
      const b = w / 2 - end / 2
      p.box(style, 0, 0, 0.072, w * 0.88, h * 0.957, z, 0.058)
      for (const s of sides) {
        p.box('tin', s * b, 0, 0.036, end, h, z + 0.055, 0.05)
        p.box('nickel', s * (b + 0.05), 0, 0, end + 0.26, h + 0.15, 0.15, 0.045)
      }
    })
  }
  function row(
    p: Body,
    x: number,
    y: number,
    count: number,
    pitch: number,
    direction = 0,
    w = 1.44,
    h = 0.72,
    angle = 0,
    style = 'ceramic',
    base = 0.09,
  ) {
    for (let j = 0; j < count; j++) {
      const [u, v] = rot2([pitch * j, 0], direction, x, y)
      ceramic(p, u, v, w, h, angle, style, base)
    }
  }
  function qfn(
    p: Body,
    x: number,
    y: number,
    w: number,
    h = w,
    z = 1.07,
    leads = 0,
    code = '',
    base = 0.104,
    body = 'resin',
  ) {
    p.plate(body, rect(x, y, w, h, Math.min(0.28, w * 0.06), 2), base + 0.066, z, 0.076)
    if (w > 2.18)
      p.cyl('carbon', x - w * 0.37, y - h * 0.35, base + z + 0.067, Math.min(w * 0.048, 0.32), 0.023, 14)
    if (leads) {
      for (const s of sides) {
        for (let j = 0; j < leads; j++) {
          const u = ((j - (leads - 1) * 0.5) * 0.87) / leads
          p.box('tin', x + w * u, y + (s * h) / 2, base, (0.43 * w) / leads, 0.46, 0.235)
          p.box('tin', x + (s * w) / 2, y + h * u, base, 0.46, (0.43 * h) / leads, 0.235)
        }
      }
    }
    if (code)
      for (const [i, line] of code.split('|').entries()) {
        const lines = code.split('|').length,
          fh = Math.min((w * 1.16) / Math.max(3, line.length), h * 0.24)
        if (surfaces.swatch?.etch) {
          const q = Math.min(h * 0.144, w / (Math.max(6, line.length) * 1.041)),
            width = Math.min(0.736 * w, q * line.length * 0.69)
          p.print(
            line,
            x - 0.27 * w + width / 2,
            y + h * 0.165 * (i - (lines - 1) * 0.5),
            base + z + 0.09,
            width,
            q,
            { ink: 'etch', bold: 400, spread: 0.04 },
          )
        } else
          p.print(line, x, y + h * 0.23 * (i - (lines - 1) * 0.5), base + z + 0.09, w * 0.72, fh, {
            ink: 'legendGrey',
            bold: i ? 600 : 700,
          })
      }
  }
  function sop(p: Body, x: number, y: number, w: number, h: number, leads: number, code: string, z = 1.36) {
    p.box('resin', x, y, 0.185, w, h, z, 0.175)
    p.cyl('carbon', x - w * 0.33, y - h * 0.32, 0.195 + z, 0.245, 0.027, 13)
    const pitch = h / (leads + 0.35)
    for (const s of sides)
      for (let i = 0; i < leads; i++) {
        const Y = y + (i - (leads - 1) * 0.5) * pitch
        p.box('tin', x + s * (w / 2 + 0.29), Y, 0.09, 1.2, pitch * 0.59, 0.13, 0.04)
        p.box('nickel', x + s * (w / 2 + 0.11), Y, 0.65, 0.56, pitch * 0.48, 0.18, 0.056)
        p.box('steel', x + s * (w / 2 + 0.33), Y, 0.17, 0.19, pitch * 0.48, 0.6, 0.055)
        p.box('silver', x + s * (w / 2 + 0.63), Y, 0.18, 0.65, pitch * 0.48, 0.196, 0.054)
      }
    if (code) {
      const [a = '', b] = code.split('|')
      p.print(a, x, y - 0.55, z + 0.202, w * 0.8, 0.84, { ink: 'legendGrey', italic: true })
      if (b) p.print(b, x, y + 0.54, z + 0.202, w * 0.84, 0.64, { ink: 'legendGrey' })
    }
  }
  function choke(p: Body, x: number, y: number, w = 6.8, h = 7.8, d = 6.22, mark = '') {
    p.box('ferrite', x, y, 0.126, w - 0.13, h - 0.12, d - 0.34, 0.33)
    p.box('choke', x, y, 0.38, w, h, d - 0.3, 0.28)
    for (const s of sides) p.box('tin', x + s * w * 0.42, y, 0.11, w * 0.216, h * 0.9, 0.98, 0.102)
    if (mark) p.print(mark, x, y, d + 0.105, w * 0.62, h * 0.25, { ink: 'legendDark', bold: 500 })
  }
  function can(p: Body, x: number, y: number, d = 6.35, h = 7.85, type = 'black', rating = '561') {
    const r = d * 0.5
    if (type === 'audio') p.cyl('mill', x, y, 0.136, r + 0.071, 0.36, 40, 0.074)
    else p.plate('hard', rect(x, y, d + 0.12, d + 0.12, 0.96, 3), 0.1, 0.45, 0.12)
    p.turn(
      type === 'black' ? 'gunmetal' : 'amberWrap',
      x,
      y,
      [
        [0, 0.46],
        [r * 0.89, 0.46],
        [r - 0.08, 0.62],
        [r, 0.81],
        [r, 1.26],
        [r - 0.17, 1.43],
        [r - 0.14, 1.54],
        [r, 1.78],
        [r, h - 0.28],
        [r - 0.13, h - 0.1],
        [r - 0.41, h - 0.04],
        [r - 0.49, h - 0.16],
        [0, h - 0.16],
      ],
      type === 'audio' ? 44 : 22,
    )
    p.cyl(type === 'black' ? 'carbon' : 'gold2', x, y, h - 0.18, r - 0.38, 0.155, 22, 0.024)
    if (type === 'black' && rating) {
      const w = d * 0.57
      for (const [i, line] of [rating, '6.3 FP'].entries())
        p.print(line, x, y + (i ? 1 : -1) * r * 0.199, h + 0.003, w, i ? d * 0.14 : d * 0.22, {
          ink: 'legendGrey',
          bold: 700,
        })
    }
    if (type === 'audio') {
      const { m, uv } = letter('85°C', { ink: 'legendDark' })
      const span = 1.267,
        center = PI + 0.89 * Math.sin(y * 0.74),
        n = 18
      const pt = (u: number, v: number): [number, number, number] => [
        x + (r + 0.014) * Math.cos(center + (u - 0.5) * span),
        y + (r + 0.014) * Math.sin(center + (u - 0.5) * span),
        h * 0.536 + (0.5 - v) * 1.09,
      ]
      const st = (u: number, v: number) => [
        uv[0][0] + (uv[1][0] - uv[0][0]) * (1 - u),
        uv[0][1] + (uv[2][1] - uv[0][1]) * v,
      ]
      for (let i = 0; i < n; i++) {
        const l = i / n,
          b = (i + 1) / n
        p.graphic(m, [pt(b, 0), pt(l, 0), pt(l, 1), pt(b, 1)], [st(b, 0), st(l, 0), st(l, 1), st(b, 1)])
      }
      p.cyl('mill', x, y, h - 0.09, r - 0.51, 0.1, 16, 0.024)
      for (let j = 0; j < 3; j++) {
        const [x1, y1] = rot2([r * 0.57, 0], (j * 2 * PI) / 3, x, y)
        p.strip('titan', x, y, x1, y1, h + 0.016, 0.089)
      }
    }
  }
  function pair(p: Body, x: number, y: number, pitch = 2.54, r = 0.66, top = 0.64) {
    for (const s of sides) {
      p.cyl('tin', x + (s * pitch) / 2, y, 0, r, top, 12, 0.149)
      p.box('nickel', x + (s * pitch) / 2, y, top - 0.06, 0.48, 0.48, 0.323, 0.059)
    }
  }
  function solder(p: Body, x: number, y: number, diameter = 1.62, z = 0.072, sq = 0.62) {
    const r = diameter * 0.5
    p.turn(
      'tin',
      x,
      y,
      [
        [0, z],
        [r, z],
        [r * 0.98, z + 0.1],
        [r * 0.87, z + 0.234],
        [r * 0.55, z + 0.392],
        [r * 0.31, z + 0.45],
        [0, z + 0.45],
      ],
      10,
    )
    p.box('nickel', x, y, z + 0.29, sq, sq, 0.52, 0.068)
  }
  function hull(p: Body, x: number, y: number, w: number, h: number, z = 0.067, l = 0.7) {
    for (const s of sides)
      for (const t of sides) {
        p.box('ink', x + (w / 2) * s, y + t * (h / 2 - l * 0.5), z, 0.122, l, 0.014)
        p.box('ink', x + s * (w / 2 - l * 0.5), y + (t * h) / 2, z, l, 0.122, 0.014)
      }
  }
  return { ceramic, row, qfn, sop, choke, can, pair, solder, hull }
}
