import type { RecipeKit } from './types.ts'
import type { Group, Material } from 'three'
import { mountStock } from './stock-part.ts'

// No generic ring of capacitors or unverified ball grid. The inspected
// package is immutable. Colour, text and external shims belong to the card.
export function logicPackage(
  k: RecipeKit,
  p: Group,
  {
    index,
    x,
    y,
    z,
    w,
    h,
    dw,
    dh,
    shims = true,
    cornerX = w * 0.435,
    cornerY = h * 0.43,
  }: {
    index: number
    x: number
    y: number
    z: number
    w: number
    h: number
    dw: number
    dh: number
    code?: string
    shims?: boolean
    cornerX?: number
    cornerY?: number
  },
) {
  const key = k.id === 'waterforce' ? 'gb202-300-face' : 'gb203-400-face'
  const profile = k.standard[key]
  if (!profile?.fit) throw Error('Missing die registration: ' + key)
  const { die, standOff, passives, registration } = profile.fit
  const size = profile.proof.size
  if (
    !profile.proof.mechanical ||
    size.slice(0, 2).some((d, i) => Math.abs(d - [w, h][i]!) > 0.005) ||
    die[0] !== dw ||
    die[1] !== dh ||
    profile.proof.checks.passives !== passives ||
    profile.proof.checks.registration !== registration
  )
    throw Error('封装正面与装配位置不匹配 ' + key)
  const lock = mountStock(k, p, profile, key, x, y, z + standOff + size[2] / 2)
  const top = z + standOff + size[2]
  if (shims) {
    const shim = k.surface('polymer', '#dfded5', { roughness: 0.62 })
    for (const dx of [-1, 1])
      for (const dy of [-1, 1]) {
        k.box(p, shim, x + dx * cornerX, y + dy * (h / 2 + 0.88), z, 7.91, 1.52, 1.31, 0.34)
        k.box(p, shim, x + dx * (w / 2 + 0.91), y + dy * cornerY, z, 1.48, 6.32, 1.31, 0.31)
      }
  }
  k.imprint?.(p, index, x, y, top + 0.006, dw, dh)
  k.settings.processor = {
    passives,
    die,
    top,
    lock,
    turn: k.printAngle?.(index) ?? profile.fit.orientation ?? 0,
  }
  return top + 0.007
}

// The mould, substrate and the two banks of solder joints come through
// the workshop stock registry. Only the board lands and printing are local.
export function gddr7(
  k: RecipeKit,
  p: Group,
  {
    index,
    x,
    y,
    z,
    rotate = 0,
    position = '',
  }: { index: number; x: number; y: number; z: number; rotate?: number; position?: string },
) {
  const id = 'gddr7-fbga266',
    packet = k.standard?.[id]
  const angle = k.printAngle?.(index) ?? (((-rotate * 90) % 360) + 360) % 360
  const rot = (-angle * Math.PI) / 180
  const point = (a: number, b: number): [number, number] => [
    x + a * Math.cos(rot) + b * Math.sin(rot),
    y - a * Math.sin(rot) + b * Math.cos(rot),
  ]
  const w = angle % 180 ? 12 : 14,
    h = angle % 180 ? 14 : 12
  p.userData.fbga = { angle, origin: [x - k.W / 2, k.H / 2 - y, z + 0.58] }
  const land = 0.03
  if (!packet?.fit) throw Error('Missing memory footprint: ' + id)
  const info = mountStock(k, p, packet, id, x, y, z + land + 0.55, angle)
  const {
    pitchMm: [dx, dy],
    centralMm,
    columns,
    rowsPerHalf,
  } = packet.fit
  if (
    info.contacts !== 266 ||
    info.size.some((n, i) => Math.abs(n - [14, 12, 1.1][i]!) > 0.002) ||
    2 * columns * rowsPerHalf !== 266
  )
    throw Error('GDDR7 物理尺寸或阵列错误')
  for (const d of [-1, 1])
    for (let j = 0; j < columns; j++)
      for (let i = 0; i < rowsPerHalf; i++) {
        const [u, v] = point((j - (columns - 1) / 2) * dx, d * (centralMm / 2 + i * dy))
        k.row(p, k.tin, u, v, z, 0.314, 0.314, land, 'round')
      }
  k.imprint?.(p, index, x, y, z + 1.134, w - 0.07, h - 0.07)
  if (position) {
    const [sx, sy] = point(0.11, -6.59)
    k.mark(p, sx, sy, z + 0.042, 3.08, 1.09, position, 0.82, '#bfbdad').rotation.z = rot
  }
  return z + 1.13
}

// Standard chip passives based on package dimensions. Packages of the same
// finish, side and geometry are drawn through the shared instancing kit.
export function smdBank(
  k: RecipeKit,
  p: Group,
  groups: [string, number, number, number, number[]][],
  front: number,
  back: number,
  log?: (p: Group, kind: string, x: number, y: number, w: number, h: number, back: boolean) => void,
) {
  const { row, mat, tin, rubber, steel } = k
  const ceramic = [mat('#886948', 0.15, 0.52), mat('#b29670', 0.12, 0.47), mat('#978677', 0.13, 0.49)]
  const body = mat('#33343b', 0.1, 0.52),
    cer = mat('#d8d5c9', 0.17, 0.49),
    shunt = mat('#989993', 0.73, 0.36)
  const pad = k.surface('solder')
  for (const [type, w, h, B, coords] of groups) {
    const yAxis = h > w,
      short = Math.min(w, h),
      long = Math.max(w, h),
      sign = B ? -1 : 1
    const z = B ? back : front
    const lead = ['fet', 'ts'].includes(type),
      res = ['r', 'ntc', 'shunt'].includes(type)
    const t = lead
      ? Math.min(1.14, short * 0.56)
      : res
        ? Math.min(0.53, 0.35 * short)
        : Math.min(1.21, short * 0.81)
    const code =
      type === 'shunt'
        ? shunt
        : res
          ? rubber
          : type === 'led'
            ? cer
            : type === 'ml'
              ? ceramic[long >= 2 ? 1 : long >= 1.5 ? 2 : 0]
              : body
    for (let i = 0; i < coords.length; i += 2) {
      const x = coords[i]!,
        y = coords[i + 1]!
      const item = (
        m: Material,
        u: number,
        v: number,
        d: number,
        a: number,
        b: number,
        H: number,
        g = 'bevel',
      ) =>
        row(
          p,
          m,
          x + (yAxis ? v : u),
          y + (yAxis ? u : v),
          z + sign * d - (B ? H : 0),
          yAxis ? b : a,
          yAxis ? a : b,
          H,
          g,
        )
      if (lead) {
        item(body, 0, 0, 0.05, long * 0.59, short * 0.96, t)
        for (const s of [-1, 1])
          for (let n = 0; n < (type === 'ts' ? 4 : 3); n++) {
            const v = (n / (type === 'ts' ? 3 : 2) - 0.5) * short * 0.78
            item(tin, s * long * 0.39, v, 0, long * 0.214, short * 0.135, 0.134, 'box')
            item(steel, s * long * 0.325, v, 0.055, long * 0.067, short * 0.135, t * 0.53, 'box')
          }
      } else {
        if (res) item(cer, 0, 0, 0.021, long * 0.81, short * 0.93, t * 0.74, 'box')
        item(code!, 0, 0, res ? t * 0.75 : 0.022, long * 0.76, short * 0.951, res ? t * 0.27 : t, 'box')
        for (const side of [-1, 1]) {
          item(steel, 0.411 * side * long, 0, 0, long * 0.178, short, t + 0.025)
          if (short > 0.58) item(pad, side * long * 0.391, 0, 0, long * 0.211, short, 0.063, 'box')
        }
      }
      log?.(p, type, x, y, w, h, !!B)
    }
  }
}

// A through-plated can seat, a wound choke and a QFN must not read as
// the same primitive at close range. Terminators stay inside the body fit.
export function supplyKit(k: RecipeKit) {
  const { mat, box, row, black, encap, tin, chrome, steel, mask } = k
  const capAl = k.surface('capacitor'),
    dark = mat('#363741', 0.58, 0.42),
    mold = k.surface('ferrite', '#494949')
  const graphite = mat('#606165', 0.36, 0.53),
    cer = mat('#c3c0b4', 0.17, 0.45)

  function can(p: Group, x: number, y: number, z: number, label: string, size = 6.3, index: number) {
    const h = ((label === '820' ? 7.47 : 7.92) * size) / 6.3
    const n = size / 6.3
    row(p, black, x, y, z, size, size, 0.54)
    row(p, steel, x, y, z + 0.51, size, size, 0.57, 'round')
    row(p, dark, x, y, z + 1.08, size - 0.56, size - 0.56, 0.267, 'round')
    row(p, capAl, x, y, z + 1.34, size - 0.06, size - 0.06, h - 1.46, 'round')
    row(p, chrome, x, y, z + h - 0.128, size - 0.16, size - 0.16, 0.142, 'round')
    row(p, capAl, x, y, z + h + 0.013, size - 0.41, size - 0.41, 0.053, 'round')
    row(p, mold, x + 2.35 * n, y, z + h + 0.069, 0.43 * n, 2.8 * n, 0.031, 'box')
    k.imprint?.(p, index, x, y, z + h + 0.072, size - 0.41, size - 0.41)
  }
  function polymer(
    p: Group,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    back = true,
    index: number,
  ) {
    const a = w > h ? w : h,
      b = w > h ? h : w,
      s = back ? -1 : 1
    const piece = (m: Material, u: number, v: number, r: number, L: number, W: number, T: number) =>
      row(
        p,
        m,
        x + (w > h ? u : v),
        y + (w > h ? v : u),
        z + s * r - (back ? T : 0),
        w > h ? L : W,
        w > h ? W : L,
        T,
      )
    piece(encap, 0, 0, 0.09, a, b, 1.74)
    piece(mold, 0, 0, 1.815, a - 0.18, b - 0.12, 0.17)
    for (const d of [-1, 1]) piece(tin, d * (a / 2 - 0.72), 0, 0, 1.36, b - 0.16, 0.25)
    piece(cer, a * 0.383, 0, 1.987, 0.56, b - 0.23, 0.035)
    k.imprint?.(p, index, x, y, z + 2.002 * s, w - 0.18, h - 0.12)
  }
  function inductor(p: Group, x: number, y: number, z: number, w: number, h: number, index: number) {
    const t = w > 9 ? 4.47 : 4.09
    for (const side of [-1, 1]) row(p, tin, x + side * (w / 2 - 0.82), y, z, 1.59, h - 0.66, 0.68)
    row(p, dark, x, y, z + 0.12, w, h, t - 0.47)
    row(p, graphite, x, y, z + t - 0.41, w - 0.085, h - 0.085, 0.41)
    if (index != null && Number.isInteger(index))
      k.imprint?.(p, index, x, y, z + t + 0.008, w - 0.085, h - 0.085)
    return z + t
  }
  function qfn(
    p: Group,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    code: string,
    back = false,
    t = 1.06,
    pins = 0,
    index?: number,
  ) {
    const sign = back ? -1 : 1
    const at = (d: number, thick = 0) => z + sign * d - (back ? thick : 0)

    const foot = code?.startsWith('IS25') || code === 'NCT3949S' || code === 'ROM'
    const W = foot ? 3.77 : w
    box(p, mask, x, y, at(0.031, 0.08), W - 0.109, h - 0.11, 0.08, 0.029)
    row(p, encap, x, y, at(0.096, t - 0.096), W, h, t - 0.096)
    if (index == null || k.printAngle?.(index) == null)
      row(p, mold, x - W * 0.348, y - h * 0.324, at(t + 0.004, 0.018), W * 0.098, W * 0.098, 0.018, 'round')
    if (index != null && Number.isInteger(index)) k.imprint?.(p, index, x, y, at(t + 0.009), W, h)
    const n = pins ? Math.floor(pins / 4) : Math.max(3, Math.floor(Math.min(w, h) / 0.56))
    for (const side of [-1, 1]) {
      if (foot) {
        for (let i = 0; i < 4; i++) {
          const v = (i - 1.5) * h * 0.257
          row(p, chrome, x + side * (W * 0.5 + 0.44), y + v, at(0.011, 0.17), 0.96, 0.406, 0.17)
          row(p, tin, x + side * (W * 0.5 + 0.2), y + v, at(0.098, 0.604), 0.29, 0.406, 0.604)
          row(p, steel, x + side * (W * 0.5 + 0.108), y + v, at(0.53, 0.17), 0.34, 0.406, 0.17)
        }
      } else
        for (let i = 0; i < n; i++) {
          const pos = ((i + 0.5) / n - 0.5) * 0.89
          row(p, tin, x + W * pos, y + side * (h / 2 - 0.064), at(0.002, 0.157), 0.213, 0.22, 0.157, 'box')
          row(p, tin, x + side * (W / 2 - 0.064), y + h * pos, at(0.002, 0.157), 0.22, 0.213, 0.157, 'box')
        }
    }
  }
  return { can, inductor, qfn, polymer }
}
