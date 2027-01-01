import { sample, checked } from '../mesh.ts'
import type { XY, Vector } from '../../project-types.ts'
import type { SolidInput } from '../types.ts'
import type { SurfaceStyle } from '../../stock/shape.ts'
import { Shape, BoxGeometry, ExtrudeGeometry, LatheGeometry, Vector2 } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { solids } from '../solids.ts'
import { need } from '../../util.ts'

// Mounted package envelopes include the visible solder fillets, not just
// the mould. Solder toes are counted from the source macro. They are not
// pin numbers. In particular the exposed wetting on MP5431 has more lobes
// than the number of electrical terminals in the MPS package description.
// Never extend it into an assumed pad map or a fictional central slug.
const mounts: Record<
  string,
  { body: Vector; exposed: XY; pitch: number; pins: number; group: 'power' | 'ic' }
> = {
  'd5-spd8': { body: [2, 3, 0.75], exposed: [4, 0], pitch: 0.5, pins: 8, group: 'ic' },
  'd5-p8911': { body: [3, 4, 0.75], exposed: [7, 9], pitch: 0.4, pins: 28, group: 'power' },
  'd5-rtq5132': { body: [3, 4, 0.75], exposed: [7, 9], pitch: 0.4, pins: 28, group: 'power' },
  'd5-pmic28': { body: [4, 3, 0.75], exposed: [10, 7], pitch: 0.4, pins: 28, group: 'power' },
}
const solder: SurfaceStyle = [[0.532, 0.522, 0.492], 0.825, 0.286]
export function fillet({ f, p }: Pick<SolidInput, 'f' | 'p'>) {
  need(f.kind === 'other' && f.material === 'tin' && !f.pins, '外露焊锡不可声明为电气端子')
  need(
    !p.dram && !p.print && !p.artwork && !p.mask && !p.substrate && !p.dot && !p.band,
    '外露焊锡不使用印刷参数',
  )
  const [a, b, h] = f.size
  need(a === b && a >= 0.25 && a <= 0.53 && h > 0.05 && h < a / 2, '外露焊锡形状超出此工艺可接受的范围')
  const { add, write } = solids()
  const section: [number, number][] = [
    [0, 0],
    [0.9, 0],
    [0.98, 0.04],
    [1, 0.11],
    [0.98, 0.22],
    [0.84, 0.55],
    [0.68, 0.74],
    [0.45, 0.9],
    [0.23, 0.98],
    [0, 1],
  ]
  add(
    'wetting',
    new LatheGeometry(
      section.map(([u, v]: [number, number]) => new Vector2((u * a) / 2, h * v)),
      20,
    ).rotateX(Math.PI / 2),
    solder,
  )
  return write()
}
export function choke({ f, p }: Pick<SolidInput, 'f' | 'p'>) {
  need(
    f.kind === 'power' && f.group === 'inductor' && f.mount === 'smd' && f.pins === 2,
    '电感应为二端低矮型贴片器件',
  )
  need(
    !p.dram &&
      !p.print &&
      !p.artwork &&
      !p.mask &&
      !p.substrate &&
      !p.band &&
      (!p.dot || p.design === 'd5-flat-coil'),
    '电感不使用图片或阻焊层',
  )
  const [w, h, d] = f.size
  need(
    w >= 2.2 && w <= 3.4 && h >= 1.9 && h <= 3.2 && d >= 0.76 && d <= 1.2,
    '此工艺限定为 DDR5 低矮包边电感',
  )
  const { rect, add, circle, write } = solids()
  if (p.design === 'd5-flat-coil') {
    // Molded, no top wrap. Two package styles are visible in the P8911
    // macro, one with broad end electrodes and one with twin undercuts.
    const iron: SurfaceStyle = [[0.181, 0.174, 0.181], 0.22, 0.565]
    if (p.dot && p.dot !== 'none') {
      const x = (p.dot.endsWith('r') ? 1 : -1) * w * 0.274,
        y = (p.dot.startsWith('t') ? -1 : 1) * h * 0.206
      circle('orientation', x, y, d / 2 + 0.001, 0.204, 0.003, [[0.028, 0.024, 0.029], 0.06, 0.54])
    }
    if (w > 3) {
      rect('iron powder', 0, 0, 0.06, w - 0.07, h - 0.57, d - 0.12, 0.113, iron)
      for (const s of [-1, 1])
        for (const t of [-1, 1]) {
          rect('nickel', s * (w / 2 - 0.52), t * (h / 2 - 0.62), (0.12 - d) / 2, 1.04, 1.24, 0.12, 0.045)
        }
    } else {
      rect('iron powder', 0, 0, 0.053, w - 0.09, h, d - 0.106, 0.104, iron)
      for (const s of [-1, 1])
        rect('nickel', s * (w / 2 - 0.22), 0, (0.106 - d) / 2, 0.44, h - 0.1, 0.106, 0.035)
    }
    return write()
  }
  const t = 0.072,
    r = 0.153,
    H = d / 2,
    W = w / 2
  rect('ferrite', 0, 0, 0, w - 2 * t, h, d - 2 * t, r - t)
  // Continuous formed termination, with a short visible top wrap, two
  // radiused corners and a longer foot. The winding is not observable.
  for (const s of [1, -1]) {
    const offset = s * (W - r),
      a = r - t
    const profile = new Shape()
    profile.moveTo(s * (W - 0.49), -H)
    profile.lineTo(offset, -H)
    profile.absarc(offset, -H + r, r, -Math.PI / 2, s === 1 ? 0 : -Math.PI, s === -1)
    profile.lineTo(s * W, H - r)
    profile.absarc(offset, H - r, r, s === 1 ? 0 : Math.PI, Math.PI / 2, s === -1)
    profile.lineTo(s * (W - 0.26), H)
    profile.lineTo(s * (W - 0.26), H - t)
    profile.lineTo(offset, H - t)
    profile.absarc(offset, H - r, a, Math.PI / 2, s === 1 ? 0 : Math.PI, s === 1)
    profile.lineTo(s * (W - t), -H + r)
    profile.absarc(offset, -H + r, a, s === 1 ? 0 : -Math.PI, -Math.PI / 2, s === 1)
    profile.lineTo(s * (W - 0.49), -H + t)
    profile.closePath()
    const b = h - 0.19
    const metal = new ExtrudeGeometry(profile, { depth: b, curveSegments: 14, bevelEnabled: false })
    add('nickel', metal.translate(0, 0, -b / 2).rotateX(Math.PI / 2))
  }
  return write()
}
// Renesas PSC-4818-01 FNG28D1, Rev.05, 13 Jun 2025. The four L-shaped
// corner terminals wet two edges each. A broad terminal interrupts each
// long row. The two metal banks are NOT a central thermal pad.
export function p8911() {
  return splitRail28(false)
}
// Richtek DSQ5132-07, p.119. The 28-terminal outline has the same
// split centre rails, but pin 1 has a clipped heel. Coordinates here
// are viewed from the top, hence left-right reversed against the
// bottom view on the mechanical drawing.
export function rtq5132() {
  return splitRail28(true)
}
function splitRail28(richtek: boolean) {
  const { rect: body, add, solid, write } = solids()
  function rect(
    name: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r: number,
    style?: SurfaceStyle,
  ) {
    const shape = r >= 0.01 ? new RoundedBoxGeometry(w, h, d, 1, r) : new BoxGeometry(w, h, d)
    add(name, shape.translate(x, -y, z), style)
  }
  const bottom = -0.375,
    joint = 0.025,
    metal = bottom + joint / 2
  body('charcoal', 0, 0, 0.0125, 2.986, 3.986, 0.725, 0.031)
  for (const s of [-1, 1]) {
    const endX = (y: number, h: number) =>
      rect('solder', s * 1.575, y, bottom + 0.064, 0.15, h, 0.128, 0.032, solder)
    const endY = (x: number) => rect('solder', x, s * 2.075, bottom + 0.064, 0.2, 0.15, 0.128, 0.032, solder)
    const flank = (y: number, h: number) => rect('nickel', s * 1.493, y, bottom + 0.11, 0.014, h, 0.17, 0.004)
    const tip = (x: number) => rect('nickel', x, s * 1.993, bottom + 0.11, 0.2, 0.014, 0.17, 0.004)
    for (const v of [-1, 1]) {
      // The elbow comprises a single prism with six corners.
      const path = new Shape()
      const heel: XY[] =
        richtek && s === -1 && v === -1
          ? [
              [1.5, 1.65],
              [1.225, 1.65],
              [1.1, 1.775],
            ]
          : richtek
            ? [
                [1.5, 1.65],
                [1.1, 1.65],
              ]
            : [
                [1.5, 1.6],
                [1.1, 1.6],
              ]
      const outline: XY[] = [[1.1, 2], [1.3, 2], [1.3, 1.8], [1.5, 1.8], ...heel]
      for (const [i, [x, y]] of outline.entries()) {
        if (!i) path.moveTo(s * x, -v * y)
        else path.lineTo(s * x, -v * y)
      }
      path.closePath()
      solid('nickel', path, joint, metal)
      flank(v * (richtek ? 1.725 : 1.7), richtek ? 0.15 : 0.2)
      tip(v * 1.2)
      endX(v * 1.72, 0.2)
      endY(v * 1.2)
    }
    for (const x of [-0.8, -0.4, 0, 0.4, 0.8]) {
      rect('nickel', x, s * 1.8, metal, 0.2, 0.4, joint, 0.005)
      tip(x)
      endY(x)
    }
    for (const y of [-1.35, -0.95, -0.55, 0, 0.55, 0.95, 1.35]) {
      const w = y === 0 ? 1.2 : Math.abs(y) > 1 ? 0.4 : 0.9,
        h = y === 0 ? 0.5 : 0.2
      rect('nickel', s * (1.5 - w / 2), y, metal, w, h, joint, 0.005)
      flank(y, h)
      endX(y, h)
    }
  }
  return write()
}
export async function device({ ctx, f, p, lib }: SolidInput) {
  const rec = checked(mounts[p.design])
  const [w, h, d] = rec.body
  const [rows, columns] = rec.exposed
  const { rect, write } = solids()
  need(
    !p.dram?.lands && !p.dram?.corner && !p.dot && !p.substrate && !p.band && !p.mask && !p.print,
    '电源与 SPD 封装不接受基板或通用印刷参数',
  )
  need(
    f.kind === rec.group && f.pins === rec.pins && f.mount === 'smd' && f.group === 'semiconductor',
    '内存辅助芯片类型、引脚或贴装方式错误',
  )
  need(f.pitch != null && Math.abs(f.pitch - rec.pitch) < 1e-4, '可见焊脚节距不匹配')
  const toe = 0.2,
    heel = 0.018
  // Exposed menisci. Centre line spacing comes from calibrated front view.
  // The toes meet the lower corner of the case, without coplanar faces.
  const renesas = p.design === 'd5-p8911'
  const richtek = p.design === 'd5-rtq5132'
  if (renesas) need(f.mpn === 'P8911', 'P8911 封装不能用于其他型号')
  else if (richtek)
    need(
      f.mpn === 'RTQ5132GQWF-210' &&
        f.evidence.some((v) => v.page === 119 && ctx.origin.get(v.source)?.format === 'pdf'),
      'RTQ5132 必须核对具体型号和封装图',
    )
  else rect('charcoal', 0, 0, heel * 0.5, w, h, d - heel, 0.053)
  if (!renesas && !richtek)
    for (const s of [-1, 1]) {
      for (let j = 0; j < rows; j++) {
        const x = (j - (rows - 1) * 0.5) * rec.pitch
        rect('solder', x, s * (h / 2 + toe / 2), (0.116 - d) / 2, rec.pitch * 0.54, toe, 0.116, 0.047, solder)
      }
      for (let j = 0; j < columns; j++) {
        const y = (j - (columns - 1) * 0.5) * rec.pitch
        rect('solder', s * (w / 2 + toe / 2), y, (0.116 - d) / 2, toe, rec.pitch * 0.54, 0.116, 0.047, solder)
      }
    }
  const result = await (renesas ? p8911() : richtek ? rtq5132() : write())
  need(
    result.size.every((v, i) => Math.abs(v - sample(f.size, i)) <= 0.04),
    '器件外廓须含外露焊脚',
  )
  if (!p.artwork) {
    need(!p.dram?.face, '原照丝印必须显式登记为专用工艺')
    return result
  }
  const { face } = p.dram || {}
  const proof = face && f.evidence[face.evidence],
    src = proof && ctx.origin.get(proof.source)
  need(
    face && src?.hash === face.hash && proof?.box && proof.box.every((v, j) => face.box[j] === v),
    '丝印局部与已登记的原片或裁剪坐标不符',
  )
  const { imprint } = await import('../patterns.ts')
  // The M88SPD5118A0-T in this lot was photographed at 90° on its own
  // board, with the index dot at bottom left after counter-rotation.
  const turn = f.mpn === 'M88SPD5118A0-T' && proof.box[2] > proof.box[3] ? '270' : '0'
  result.bytes = await imprint(lib, src, proof.box, turn, { ...result, size: [w, h, d] }, 'charcoal')
  return result
}
