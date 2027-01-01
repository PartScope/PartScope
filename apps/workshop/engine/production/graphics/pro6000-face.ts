import type { SurfaceStyle } from '../../stock/shape.ts'
import type { GaugeReader, GaugeSpec, GaugePlan } from '../types.ts'
import { ExtrudeGeometry, Shape, Path } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { weld } from '@gltf-transform/functions'
import { need, requireValue, sha } from '../../util.ts'
import { solids } from '../solids.ts'
import { io, readGLB } from '../../stock/shape.ts'
import { centres } from './survey.ts'
const registration = '7f5c8c70fb0db6079e9b7a72c6f45017a6fb65d995fab7b67caeb60cbe6e9143'
const check = () =>
  requireValue(
    centres.length === 163 && sha(Buffer.from(JSON.stringify(centres))) === registration,
    'GB202-870-A1 样品的贴片坐标发生变化',
    422,
    'PHOTO',
  )
export const packageFit = {
  die: [24.44, 30.47],
  standOff: 0.278,
  passives: 163,
  registration,
  orientation: 0,
  photo: 'c7170a9e5f777ff5ba5dc3225bdbadd4694ffc7e3ff95a56fa32014d4b29b068',
}
export const packageSize: [number, number, number] = [63.6, 56.8, 1.745]
export async function packageBody() {
  check()
  const f = solids(),
    base = 1.096
  f.rect('package edge', 0, 0, 0.465, 63.6, 56.8, 0.93, 0.159, [[0.022, 0.128, 0.141], 0.026, 0.451])
  f.rect('blue carrier', 0, 0, 1.013, 63.51, 56.7, 0.166, 0.047, [[0.01, 0.074, 0.096], 0.024, 0.464])
  f.rect('die shoulder', 0, 0, 1.1795, 25.68, 31.71, 0.167, 0.064, [[0.168, 0.178, 0.188], 0.72, 0.296])
  f.rect('silicon', 0, 0, 1.504, 24.44, 30.47, 0.482, 0.077, [[0.004, 0.007, 0.009], 0.381, 0.148])
  const brace = new Shape()
  brace.moveTo(-31.5, 25.5)
  brace.lineTo(-29.15, 28.07)
  brace.lineTo(31.5, 28.07)
  brace.lineTo(31.5, -28.07)
  brace.lineTo(-31.5, -28.07)
  brace.closePath()
  const v = new Path(),
    w = 17.84,
    h = 20.44,
    r = 0.61
  v.moveTo(-w + r, h)
  v.lineTo(w - r, h)
  v.quadraticCurveTo(w, h, w, h - r)
  v.lineTo(w, -h + r)
  v.quadraticCurveTo(w, -h, w - r, -h)
  v.lineTo(-w + r, -h)
  v.quadraticCurveTo(-w, -h, -w, -h + r)
  v.lineTo(-w, h - r)
  v.quadraticCurveTo(-w, h, -w + r, h)
  v.closePath()
  brace.holes.push(v)
  f.add(
    'nickel',
    new ExtrudeGeometry(brace, {
      depth: 0.284,
      steps: 1,
      curveSegments: 12,
      bevelEnabled: true,
      bevelSize: 0.046,
      bevelThickness: 0.046,
      bevelSegments: 3,
    }).translate(0, 0, 1.142),
    [[0.543, 0.529, 0.506], 0.82, 0.42],
  )
  const element = (
    code: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    material: SurfaceStyle,
  ) => f.add(code, new RoundedBoxGeometry(w, h, d, 1, 0.024).translate(x, -y, z + d / 2), material)
  for (const [x, y, a, b] of centres) {
    const long = Math.max(a, b),
      short = Math.min(a, b),
      X = a > b,
      lead = long * 0.21,
      h = short > 0.45 ? 0.301 : 0.218
    element(
      'micro ceramic',
      x,
      y,
      base + 0.015,
      X ? long - 2 * lead : short,
      X ? short : long - 2 * lead,
      h - 0.025,
      [[0.46, 0.37, 0.259], 0.034, 0.514],
    )
    for (const sign of [-1, 1]) {
      const d = (sign * (long - lead)) / 2
      element(
        'post-reflow alloy',
        x + (X ? d : 0),
        y + (X ? 0 : d),
        base,
        X ? lead : short + 0.014,
        X ? short + 0.014 : lead,
        h,
        [[0.628, 0.587, 0.538], 0.93, 0.301],
      )
    }
  }
  f.circle('package index', 13.3, -18.44, 1.102, 0.362, 0.012, [[0.84, 0.523, 0.147], 0.94, 0.252])
  const out = await f.write(),
    { doc } = await readGLB(out.bytes)
  await doc.transform(weld())
  return { ...out, bytes: Buffer.from(await io().writeBinary(doc)) }
}
export function packageGauge(io: GaugeReader, g: GaugeSpec, plan: GaugePlan) {
  check()
  const p = plan.parts.find((p) => p.id === g.owner)
  need(p?.side === 'front' && g.contacts === null && g.pitch === null, '只验证工作站版封装正面', 422, 'GAUGE')
  const q = (Number(p.angle || 0) * Math.PI) / 180,
    C = Math.cos(q),
    S = Math.sin(q),
    Z = (p.z ?? 0) - 0.8725,
    start = io.total()
  const surface = (x: number, y: number, t: number, metal = false) => {
    const X = p.x + C * x - S * y,
      Y = p.y + S * x + C * y
    const hit = io.segment([X, Y, Z + 2.22], [X, Y, Z - 0.21])
    need(
      hit?.id === p.id && hit.metal === metal && Math.abs(hit.z - Z - t) < 0.01,
      'GB202-870 · 框架、硅片轮廓或贴片高度偏差 ' + [x, y, t, hit && hit.z - Z],
      422,
      'GAUGE',
    )
  }
  surface(0, 0, 1.745)
  for (const d of [-1, 1]) {
    surface(12.1 * d, 0, 1.745)
    surface(0, 15.11 * d, 1.745)
    surface(12.63 * d, 0, 1.263, true)
    surface(0, 15.54 * d, 1.263, true)
    surface(17.67 * d, 0, 1.096)
    surface(0, 20.26 * d, 1.096)
    surface(18.08 * d, 0, 1.472, true)
    surface(0, 20.7 * d, 1.472, true)
    surface(29.98 * d, 23.7 * d, 1.472, true)
  }
  for (const [x, y, w, h] of centres) {
    const z = Math.min(w, h) > 0.45 ? 1.397 : 1.314
    surface(x, y, z - 0.01)
    for (const d of [-1, 1]) surface(x + (w > h ? d * 0.39 * w : 0), y + (w > h ? 0 : d * 0.39 * h), z, true)
  }
  surface(13.3, -18.44, 1.108, true)
  // Negative evidence. Unseen areas behind thermal material stay clear.
  for (const [x, y] of [
    [-14.8, 1.9],
    [-10.4, 17.54],
    [15.45, 17.8],
    [-9.75, -17.18],
  ] as const)
    surface(x, y, 1.096)
  return {
    id: g.id,
    type: g.type,
    owner: p.id,
    mechanical: true,
    contacts: null,
    pitch: null,
    rays: io.total() - start,
    checks: {
      die: [24.44, 30.47],
      passives: centres.length,
      joins: 2 * centres.length,
      registration,
      gaps: 4,
      frame: true,
    },
  }
}
