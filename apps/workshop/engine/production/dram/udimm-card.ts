import type { UDIMMTable } from './udimm-table.ts'
import type { Vector, XY } from '../../project-types.ts'
import { Shape } from 'three'
import { solids } from '../solids.ts'
import { need } from '../../util.ts'
import { checkedUDIMMTable } from './udimm-table.ts'

// HANA DS029-01 p.61 A/B/E and Innodisk M5UZ p.10 A/C/D.
// The 10.20 mm dimension spans 12 contact intervals. The actual
// transition starts and ends half a pitch inside these endpoints.
function profile(mechanics: UDIMMTable | undefined, version: string) {
  const m = checkedUDIMMTable(mechanics)
  need(version === '1.0.0' || version === '1.1.0', '未登记的 DDR5 UDIMM 机械版本')
  const first = 3.35,
    leftSpan = 62.9,
    rightSpan = 57.8
  const left = Math.round(leftSpan / m.pitch) + 1,
    right = Math.round(rightSpan / m.pitch) + 1
  const x = (i: number) => first + (i - 1) * m.pitch + (i > left ? m.cross - m.pitch : 0)
  const key = x(left) + m.key.left
  need(
    left + right === 144 &&
      Math.abs(x(left + 1) - key - m.key.right) < 1e-6 &&
      Math.abs(x(144) + first - m.width) < 1e-6,
    '图纸的板长、触点和键槽未闭合',
  )
  const half = version === '1.0.0' ? 0 : m.pitch * 0.5
  const ramps: [number, number, number, number] = [x(39) + half, x(51) - half, x(110) + half, x(122) - half]
  const [a, b, c, d] = ramps
  const lead = (x: number) => 0.5 * Math.min(1, Math.max(0, (b - x) / (b - a), (x - c) / (d - c)))
  return { m, key, x, lead, ramps }
}

// This candidate is a separate metal insert, never a PCB or an assembly.
// The 0.02 mm contact stack on each side is an interface modelling datum,
// not a measurement of gold plating thickness or wear on a particular SKU.
export async function makeUDIMMInsert(mechanics?: UDIMMTable) {
  const { m, x, lead } = profile(mechanics, '1.1.0')
  const stock = solids(),
    half = 0.6 / 2,
    top = 2.6,
    bevel = 0.15,
    recess = 0.25,
    skin = 0.02
  for (let i = 1; i <= 144; i++) {
    const a = x(i) - half,
      b = x(i) + half
    const s = new Shape()
    s.moveTo(a, top - bevel)
    s.lineTo(a + bevel, top)
    s.lineTo(b - bevel, top)
    s.lineTo(b, top - bevel)
    s.lineTo(b, recess + lead(b))
    s.lineTo(a, recess + lead(a))
    s.closePath()
    for (const side of [-1, 1]) stock.solid('gold', s, skin, (side * (m.thickness - skin)) / 2)
  }
  const { bytes, size } = await stock.write()
  return { bytes, size, datum: [0, 0, 0] satisfies Vector }
}

// Open calibration scope only. The caller supplies the measured height of
// the visible board edge. No inference of a hidden PCB outline, mounting
// holes, chips, solder joints or product graphics is made here.
export function exposedUDIMMOutline({
  mechanics,
  face = 'pin1',
  height,
  version = '1.1.0',
}: { mechanics?: UDIMMTable; face?: string; height?: number; version?: string } = {}) {
  need(face === 'pin1' || face === 'reverse', '请选择一脚面或反向面')
  need(
    height != null && Number.isFinite(height) && height >= 3.9 && height <= 7.95,
    '需要已标定的露边高度 3.9 至 7.95 mm',
  )
  const { m, key, ramps } = profile(mechanics, version)
  const w = m.width,
    r = m.key.width / 2,
    h = height,
    d = m.key.depth,
    foot = 0.2
  const k = key,
    [a, b, c, e] = ramps
  const points: XY[] = [],
    line = (x: number, y: number) => points.push([x, y])
  function arc(u: number, v: number, r: number, a: number, b: number, steps: number) {
    for (let i = 1; i <= steps; i++) {
      const t = ((a + ((b - a) * i) / steps) * Math.PI) / 180
      line(u + r * Math.cos(t), v + r * Math.sin(t))
    }
  }
  line(0, 0)
  line(w, 0)
  line(w, h - 0.5 - 0.75)
  arc(w - 0.75, h - 0.5 - 0.75, 0.75, 0, 90, 14)
  line(e, h - 0.5)
  line(c, h)
  line(k + r + foot, h)
  line(k + r, h - foot)
  line(k + r, h - d + r)
  arc(k, h - d + r, r, 0, -180, 48)
  line(k - r, h - foot)
  line(k - r - foot, h)
  line(b, h)
  line(a, h - 0.5)
  line(0.75, h - 0.5)
  arc(0.75, h - 0.5 - 0.75, 0.75, 90, 180, 14)
  return {
    points: face === 'reverse' ? points.reverse().map(([x, y]): XY => [w - x, y]) : points,
    width: w,
    height: h,
    thickness: m.thickness - 0.04,
    keyX: face === 'reverse' ? w - k : k,
    contactInset: 1.425,
  }
}
