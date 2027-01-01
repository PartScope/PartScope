import { checked } from '../mesh.ts'
import { surveySchema } from './survey.ts'
import { z } from 'zod'
import type { SurfaceStyle } from '../../stock/shape.ts'
import type { GaugeReader, GaugeSpec, GaugePlan } from '../types.ts'
// Visible package faces surveyed on a specific sample, not generic land maps.
// Reading the film, silicon outline and contact frame are separate operations.
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { Shape } from 'three'
import { weld } from '@gltf-transform/functions'
import { io, readGLB } from '../../stock/shape.ts'
import { solids } from '../solids.ts'
import { need, sha } from '../../util.ts'
import { inspectStock } from './pcie-gauge.ts'
import survey from './face-survey.json' with { type: 'json' }

const variants: Record<
  string,
  { key: keyof typeof survey; mpn: string; count: number; ref: string; hash: string }
> = {
  'gb203-400-face': {
    key: 'gb203',
    mpn: 'GB203-400-A1',
    count: 144,
    ref: 'iXBT · ROG Astral RTX 5080 OC',
    hash: '97aad733c877c7fbba2dfbdaab6138bfb06de0395bd580d302f3a6dc4e1e35f9',
  },
  'gb202-300-face': {
    key: 'gb202',
    mpn: 'GB202-300-A1',
    count: 223,
    ref: 'AORUS RTX 5090 WATERFORCE · 原始拆解',
    hash: 'b64b5a1120e59402c8f99e4d911c2a4f695c24fa0c7c61be06e42c343f9b3c69',
  },
}
export const faceIds = Object.keys(variants)
const HEIGHT = 1.745
const base = 1.096
function input(id: string) {
  const v = checked(variants[id]),
    s = surveySchema.extend({ turn: z.number() }).parse(survey[v.key])
  need(
    s?.hits.length === v.count && s.digest === v.hash && sha(Buffer.from(JSON.stringify(s.hits))) === v.hash,
    '封装观测值与复核记录不同',
    422,
    'SURVEY',
  )
  return s
}
export const faces = faceIds.map((id) => {
  const v = checked(variants[id]),
    s = input(id),
    size = [...s.size, HEIGHT]
  return {
    id,
    version: '1.0.0',
    mechanical: true,
    group: 'semiconductor',
    mount: 'smd',
    mpn: [v.mpn],
    title: v.mpn + ' · 核心封装上表面 · ' + v.count + ' 处可辨贴片',
    footprint: v.mpn + '-VISIBLE-FACE-' + s.size.join('x'),
    size,
    pins: null,
    pitch: null,
    fit: {
      die: s.die,
      standOff: 0.278,
      passives: v.count,
      photo: s.photo,
      registration: v.hash,
      orientation: s.turn * 90,
    },
    sources: [{ title: v.ref + ' · 正面微距', url: s.source }],
    note: '按单一样品照片配准。板上方向、贴片分组和空位按可见证据，尺寸与层高为估计。仅核对可见外形，不含背面焊球图、网络或位号。模糊区留空。',
    make: () => body(id),
    validate: (bytes: Buffer) => inspectStock(bytes, size, { type: id, contacts: null, pitch: null }),
  }
})
const colors = {
  organic: [[0.012, 0.091, 0.107], 0.025, 0.464],
  blue: [[0.009, 0.085, 0.136], 0.025, 0.455],
  edge: [[0.021, 0.135, 0.148], 0.025, 0.432],
  Si: [[0.004, 0.007, 0.009], 0.39, 0.146],
  border: [[0.172, 0.193, 0.201], 0.69, 0.295],
  ceramic: [[0.471, 0.38, 0.253], 0.025, 0.486],
  end: [[0.63, 0.61, 0.565], 0.93, 0.289],
  fiducial: [[0.832, 0.536, 0.171], 0.97, 0.245],
} satisfies Record<string, SurfaceStyle>
async function body(id: string) {
  const f = solids(),
    s = input(id),
    [w, h] = s.size,
    [a, b] = s.die,
    night = id === 'gb203-400-face'
  f.rect('package edge', 0, 0, 0.465, w, h, 0.93, 0.167, colors.edge)
  f.rect(
    night ? 'fine carrier' : 'blue carrier',
    0,
    0,
    1.013,
    w - 0.106,
    h - 0.106,
    0.166,
    0.057,
    night ? colors.organic : colors.blue,
  )
  // A short fillet at the foot of the die. It never overlaps the tiny parts.
  f.rect('die shoulder', 0, 0, base + 0.0835, a + 1.34, b + 1.34, 0.167, 0.079, colors.border)
  f.rect('silicon', 0, 0, 1.504, a, b, 0.482, 0.078, colors.Si)
  const small = (
    name: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r: number,
    style: SurfaceStyle,
  ) => f.add(name, new RoundedBoxGeometry(w, h, d, 1, r).translate(x, -y, z + d / 2), style)
  for (const [, x, y, w, h] of s.hits) {
    const cross = w > h,
      depth = Math.min(w, h) > 0.48 ? 0.354 : 0.198
    const t = Math.min(w, h),
      l = Math.max(w, h),
      end = l * 0.219
    small(
      'micro ceramic',
      x,
      y,
      base + 0.016,
      cross ? l - 2 * end : t,
      cross ? t : l - 2 * end,
      depth - 0.023,
      0.022,
      colors.ceramic,
    )
    for (const sign of [-1, 1]) {
      const arm = (l - end) * 0.5 * sign
      small(
        'post-reflow alloy',
        x + (cross ? arm : 0),
        y + (cross ? 0 : arm),
        base,
        cross ? end : t + 0.014,
        cross ? t + 0.014 : end,
        depth,
        0.026,
        colors.end,
      )
    }
  }
  for (const [shape, x, y, d] of s.landmarks) {
    const key = 'package index',
      z = base + 0.006
    if (shape === 'round') f.circle(key, x, y, z, d, 0.012, colors.fiducial)
    if (shape === 'square') small(key, x, y, base, d, d, 0.012, 0.003, colors.fiducial)
    if (shape === 'cross') {
      small(key, x, y, base, d, 0.147, 0.012, 0.003, colors.fiducial)
      for (const t of [-1, 1])
        small(key, x, y + (t * (d + 0.147)) / 4, base, 0.147, (d - 0.147) / 2, 0.012, 0.003, colors.fiducial)
    }
    if (shape === 'corner') {
      const p = new Shape()
      p.moveTo(x + d / 2, -y + d / 2)
      p.lineTo(x - d / 2, -y + d / 2)
      p.lineTo(x + d / 2, -y - d / 2)
      p.closePath()
      f.solid(key, p, 0.012, z, colors.fiducial)
    }
  }
  const packed = await f.write(),
    { doc } = await readGLB(packed.bytes)
  await doc.transform(weld())
  return { ...packed, bytes: Buffer.from(await io().writeBinary(doc)) }
}
export function faceGauge(io: GaugeReader, g: GaugeSpec, plan: GaugePlan) {
  const target = plan.parts.find((p) => p.id === g.owner),
    s = input(g.type),
    rays = io.total()
  need(
    target && target.side === 'front' && g.contacts === null && g.pitch === null,
    '仅提供封装外形，不可作为焊盘或引脚模型',
    422,
    'GAUGE',
  )
  const angle = ((+target.angle || 0) * Math.PI) / 180,
    c = Math.cos(angle),
    sn = Math.sin(angle)
  const probe = (x: number, y: number, z: number, metal = false) => {
    const a = target.x + c * x - sn * y,
      b = target.y + sn * x + c * y,
      origin = (target.z ?? 0) - HEIGHT / 2
    const hit = io.segment([a, b, origin + HEIGHT + 0.1], [a, b, origin - 0.035])
    need(
      hit && hit.id === target.id && hit.metal === metal && Math.abs(hit.z - origin - z) < 0.014,
      g.type + ' · 顶面量规不符 ' + x + ', ' + y + ' mm',
      422,
      'GAUGE',
    )
  }
  const dx = s.die[0] / 2,
    dy = s.die[1] / 2
  probe(0, 0, HEIGHT)
  for (const d of [-1, 1]) {
    for (const [x, y] of [
      [dx - 0.25, 0],
      [0, dy - 0.25],
    ] as const)
      probe(x * d, y * d, HEIGHT)
    for (const [x, y] of [
      [dx + 0.31, 0],
      [0, dy + 0.31],
    ] as const)
      probe(x * d, y * d, 1.263, true)
    for (const [x, y] of [
      [dx + 0.91, 0],
      [0, dy + 0.91],
    ] as const)
      probe(x * d, y * d, base)
  }
  for (const [, x, y, w, h] of s.hits) {
    const t = Math.min(w, h) > 0.48 ? 0.354 : 0.198
    probe(x, y, base + t - 0.007)
    for (const d of [-1, 1])
      probe(x + (w > h ? d * 0.39 * w : 0), y + (w > h ? 0 : d * 0.39 * h), base + t, true)
  }
  for (const [type, x, y] of s.landmarks) if (type !== 'corner') probe(x, y, base + 0.012, true)
  // Check actual negative space in the package rows, including the wide
  // interrupted row under the GB203 die. Never fill an unobserved bank.
  let gaps = 0
  for (const [x, y] of g.type === 'gb203-400-face'
    ? ([
        [-10.6, -10.1],
        [-10.6, 4.3],
        [11.2, -10.25],
        [11.2, 8.88],
      ] as const)
    : ([
        [-8.42, 18.5],
        [-6.33, 18.5],
        [-4.9, -19.4],
      ] as const)) {
    probe(x, y, base)
    gaps++
  }
  return {
    id: g.id,
    type: g.type,
    owner: g.owner,
    mechanical: true,
    contacts: null,
    pitch: null,
    checks: {
      die: s.die,
      passives: s.hits.length,
      joins: s.hits.length * 2,
      gaps,
      bodyHeight: HEIGHT,
      registration: s.digest,
    },
    rays: io.total() - rays,
  }
}
