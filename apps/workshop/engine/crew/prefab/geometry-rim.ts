import type { BomPart, XY, Project, Source } from '../../project-types.ts'
import type { ProbeLine } from '../../production/types.ts'
import type { GeometryHole, GeometrySegment } from '../geometry/contract.ts'
import type { PrefabDraft } from './geometry.ts'
// Only the visible, continuous part of a carrier can be extended from
// EDGE_PCB. Its shape is measured in the same image as the mating datum.
// A face land has its own evidence, with no guessed barrel or reverse pad.
import type { Library } from '../../library.ts'
import { z } from 'zod'
import sharp from 'sharp'
import { Matrix4 } from 'three'
import { need, requireValue, hash, round } from '../../util.ts'
import { partSchema } from '../../assembly.ts'
import { project } from '../../../lib/spatial.ts'
import { readGLB } from '../../stock/shape.ts'
import { worldGeometry } from '../../production/assembly.ts'
import { execute, verifyProbe } from '../../production/gauges.ts'
import { inputs } from '../geometry/contract.ts'
import { checkGroup } from '../geometry/build.ts'
import { makeSolid } from '../geometry/solids.ts'
import { projection } from '../geometry/evidence.ts'

const px = z.number().nonnegative().max(60000),
  point = z.tuple([px, px])
const box = z.tuple([px, px, px, px]).describe('实拍原图 [左,上,宽,高] px')
const note = z.string().trim().min(8).max(240)
const ring = z.strictObject({ box, material: z.enum(['copper', 'gold', 'tin', 'nickel']), detail: note })
const bore = z.strictObject({ box, detail: note, ring: ring.optional() })
const cut = z.strictObject({
  box,
  detail: note,
  radius: z.number().min(0).max(300).optional().describe('内角半径 px，默认槽高的一半；0 为直角'),
})
export const rimInput = z.strictObject({
  expected: inputs.geometry_commit.shape.expected,
  action: z.enum(['measure', 'record', 'remove']).default('record'),
  side: z.enum(['left', 'right']),
  source: inputs.geometry_photo.shape.source,
  outline: z
    .array(point)
    .min(3)
    .max(112)
    .optional()
    .describe(
      '一侧外露板耳完整闭合路径，原片像素。省略重复末点。下端两个点必须落在 EDGE_PCB 上沿。槽由 notches 切出时此处画未经开槽的外直边。',
    ),
  notches: z.array(cut).max(5).default([]).describe('从外缘向内的开口槽，逐槽提供实拍框，不与轮廓重复'),
  holes: z
    .array(bore)
    .max(5)
    .default([])
    .describe('可见通孔的内圆实拍框。有环另给 ring 的外圆框、材料和证据，不应臆造镀层。'),
  detail: note,
})
export const rimId = (side: string) => (side === 'left' ? 'EDGE_LEFT' : 'EDGE_RIGHT')
type RimRequest = z.output<typeof rimInput>
interface Slot {
  depth: number
  top: number
  bottom: number
  r: number
}
const near = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1])
const within = (P: XY[], [u, v]: XY) => {
  let n = false
  for (let i = 0; i < P.length; i++) {
    const [x, y] = P[i]!,
      [a, b] = P[(i + 1) % P.length]!
    if (y > v !== b > v && u < ((a - x) * (v - y)) / (b - y) + x) n = !n
  }
  return n
}
const nearest = (P: XY[], [x, y]: XY) => {
  let r = 1e5
  for (let i = 0; i < P.length; i++) {
    const [a, b] = P[i]!,
      [u, v] = P[(i + 1) % P.length]!
    const m = u - a,
      n = v - b,
      t = Math.max(0, Math.min(1, ((x - a) * m + (y - b) * n) / (m * m + n * n || 1)))
    r = Math.min(r, Math.hypot(x - a - t * m, y - b - t * n))
  }
  return r
}
const norm = (P: XY[]) => P.map(([x, y]: [number, number]): [number, number] => [round(x, 6), round(y, 6)])
function bounds(P: XY[]): [number, number, number, number] {
  const x = P.map((p) => p[0]),
    y = P.map((p) => p[1])
  return [Math.min(...x), Math.min(...y), Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y)]
}
function notch(P: XY[], slot: Slot, outer: number, sign: number) {
  const { depth, top, bottom, r } = slot
  const y = (top + bottom) / 2
  let done = false
  const result: XY[] = []
  for (let i = 0; i < P.length; i++) {
    const a = P[i]!,
      b = P[(i + 1) % P.length]!
    result.push(a)
    if (Math.abs(a[0] - outer) > 0.001 || Math.abs(b[0] - outer) > 0.001) continue
    if (!(Math.min(a[1], b[1]) < top - 0.01 && Math.max(a[1], b[1]) > bottom + 0.01)) continue
    const way: XY[] = [[outer, top]],
      end = outer + sign * depth
    if (r < 0.001) way.push([end, top], [end, bottom])
    else {
      const mid = end - sign * r
      for (const [cy, start] of [
        [top + r, -Math.PI / 2],
        [bottom - r, 0],
      ] as const)
        for (let j = 0; j <= 14; j++) {
          const angle = start + (j * Math.PI) / 28
          const p: XY = [mid + sign * r * Math.cos(angle), cy + r * Math.sin(angle)]
          if (near(way.at(-1)!, p) > 1e-5) way.push(p)
        }
    }
    way.push([outer, bottom])
    if (a[1] > b[1]) way.reverse()
    result.push(...way)
    done = true
  }
  need(
    done,
    '槽框必须位于未经切槽的 PCB 外直边内，槽中心 y=' + round(y, 3) + ' mm。已经手描缺口时勿重复开槽。',
  )
  return result
}
// A drawn annulus is only permitted if ink/metal can also be separated
// from the surrounding board in its own aperture. Contrast by itself
// does not establish the plating material. The observation remains required.
async function faceReading(lib: Library, s: Source, holes: RimRequest['holes']) {
  const readings: { index: number; painted: number; mask: number; contrast: number; sampling: string }[] = []
  for (const [i, hole] of holes.entries()) {
    if (!hole.ring) continue
    need(s.width && s.height, 'Missing image dimensions')
    const [x, y, w, h] = hole.ring.box
    const pad = Math.ceil(Math.max(2, Math.min(w, h) * 0.12))
    const left = Math.max(0, Math.floor(x) - pad),
      top = Math.max(0, Math.floor(y) - pad)
    const width = Math.min(s.width, Math.ceil(x + w) + pad) - left,
      height = Math.min(s.height, Math.ceil(y + h) + pad) - top
    need(width * height <= 1500000, '面环取样区域过大')
    const { data, info } = await sharp(lib.get(s.hash), { pages: 1, limitInputPixels: 150000000 })
      .autoOrient()
      .extract({ left, top, width, height })
      .toColourspace('srgb')
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const radius = Math.min(w, h) / 2,
      inside = Math.max(hole.box[2], hole.box[3]) * 0.5
    const ring = [0, 0, 0, 0],
      surround = [0, 0, 0, 0]
    let painted = 0,
      mask = 0
    for (let j = 0; j < height; j++)
      for (let k = 0; k < width; k++) {
        const r = Math.hypot(left + k + 0.5 - x - w / 2, top + j + 0.5 - y - h / 2)
        const central = r >= inside && r <= radius
        if (!central && !(r >= radius + 0.25 && r <= radius + pad)) continue
        if (central) painted++
        else mask++
        const bucket = central ? ring : surround
        for (let m = 0; m < 4; m++) bucket[m] = bucket[m]! + data[(j * width + k) * info.channels + m]!
      }
    need(
      painted >= 7 && mask >= 7,
      '第 ' + (i + 1) + ' 个孔环不足以单独测量。请省略未核实的孔环并保留原始通孔。',
    )
    const contrast = Math.hypot(...ring.map((n, j) => n / painted - surround[j]! / mask))
    need(contrast >= 10, '第 ' + (i + 1) + ' 个孔环与外侧阻焊无法分离。请核对实拍框或省略孔环。')
    readings.push({
      index: i,
      painted,
      mask,
      contrast: round(contrast, 3),
      sampling: hash({ ring, surround, painted, mask }),
    })
  }
  return readings
}
export async function rim(
  doc: Project,
  v: Pick<PrefabDraft, 'parts' | 'edge'>,
  q: RimRequest,
  s: Source,
  lib: Library,
) {
  const base = requireValue(
    v.parts.find((p) => p.id === 'EDGE_PCB'),
    '先完成有图纸的外露板边',
  )
  const d = v.edge,
    alignment = doc.align[s.id]
  need(
    d?.datum && d.source === s.id && q.source === s.id && alignment?.side === 'front',
    '请使用原卡边的同一张已配准正面',
  )
  need(q.outline, '需提供实物可见轮廓')
  const raw = d.datum.projected,
    k = base.w / raw.w,
    join = base.y - base.h / 2
  const sign = q.side === 'left' ? 1 : -1,
    outer = base.x - (sign * base.w) / 2
  const map = ([x, y]: XY): XY => [base.x + (x - raw.x) * k, y + d.datum.offset[1]!]
  const projectPoint = (xy: number[]) => map(project(alignment.H, xy))
  const boxOf = (b: number[]) => {
    const t = projection(doc, s, b),
      [x, y] = map([t.x, t.y])
    return { x, y, w: t.w * k, h: t.h }
  }
  const original = bounds(q.outline)
  projection(doc, s, original)
  let pts = q.outline.map(projectPoint).map(([x, y]): XY => {
    const inside = sign * (x - outer)
    need(
      inside >= -0.28 && inside <= Math.min(base.w * 0.14, 10) && y >= -0.1 && y <= join + 0.24,
      '只限实拍外缘至遮挡分界的露出段，不可超出板体或进入下沿',
    )
    return [inside < 0.14 ? outer : x, Math.abs(y - join) < 0.22 ? join : y]
  })
  if (near(pts[0]!, pts.at(-1)!) < 1e-4) pts.pop()
  need(
    pts.some(([x]) => x === outer),
    '轮廓须对应实物外侧板边',
  )
  const seam: XY[] = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!,
      b = pts[(i + 1) % pts.length]!
    if (a[1] === join && b[1] === join && Math.abs(a[0] - b[0]) > 0.35)
      seam.push([Math.min(a[0], b[0]), Math.max(a[0], b[0])])
  }
  need(seam.length === 1, '必须有一段连续可见的对接边，两端位于下沿上界 y=' + round(join, 4) + ' mm')
  const slots: Slot[] = []
  for (const cut of q.notches) {
    const { x, y, w, h } = boxOf(cut.box)
    const depth = (x - outer) * sign + w / 2
    need(Math.abs(depth - w) < 0.3 && depth > 0.32 && h > 0.3 && h < 8, '卡槽须从实测外缘向内切开')
    const r = cut.radius == null ? Math.min(h / 2, depth) : (cut.radius * h) / cut.box[3]
    need(r <= Math.min(h / 2, depth) + 0.001, '卡槽内角半径大于可见槽口')
    const slot = { depth, r, top: y - h / 2, bottom: y + h / 2 }
    pts = notch(pts, slot, outer, sign)
    slots.push(slot)
  }
  const bores = q.holes.map((raw) => {
    const { x, y, w, h } = boxOf(raw.box),
      r = (w + h) / 4
    need(r >= 0.25 && r <= 2.6 && Math.abs(w - h) < Math.max(0.18, r * 0.3), '通孔内径或圆度与配准框不符')
    let R = r
    if (raw.ring) {
      const box = boxOf(raw.ring.box)
      R = (box.w + box.h) / 4
      need(
        Math.hypot(box.x - x, box.y - y) < 0.12 &&
          Math.abs(box.w - box.h) < Math.max(0.2, R * 0.25) &&
          R > r + 0.055 &&
          R < r + 1.6,
        '印刷铜环必须有同心且可测的外径',
      )
    }
    need(within(pts, [x, y]) && nearest(pts, [x, y]) > R + 0.035, '通孔或金属环侵入了侧槽、板外或对接线')
    return { x, y, r, R, material: raw.ring?.material }
  })
  for (let i = 0; i < bores.length; i++)
    for (const b of bores.slice(i + 1)) {
      const a = bores[i]!
      need(Math.hypot(a.x - b.x, a.y - b.y) > a.R + b.R + 0.08, '板耳孔位互相干涉')
    }
  const [left, top, w, h] = bounds(pts)
  need(w > 0.4 && h > 0.5, '板耳没有有效的可见宽高')
  const x = left + w / 2,
    y = top + h / 2,
    owner = rimId(q.side)
  const part = partSchema.parse({
    id: owner,
    name: (q.side === 'left' ? '左' : '右') + '侧外露板耳',
    kind: 'base',
    material: 'mask',
    side: 'front',
    x,
    y,
    z: base.z,
    w,
    h,
    d: base.d,
    physical: true,
    proof: s.id,
    sourceBox: original,
    level: 'inferred',
    detail: q.detail,
    description: '可见板耳实测轮廓，厚度由板边机械基准延续，仅含已明确记录的正面结构。',
  })
  const outline = norm(pts.map(([a, b]): [number, number] => [a - x, b - y]))
  const holes: GeometryHole[] = bores.map((b) => ({ kind: 'round', xy: [b.x - x, b.y - y], r: b.r }))
  const segments: GeometrySegment[] = [
    {
      type: 'plate',
      outline,
      holes,
      size: [w, h, base.d - 0.0002],
      finish: { color: d.mask, metalness: 0.12, roughness: 0.43 },
    },
  ]
  for (const b of bores)
    if (b.material)
      segments.push({
        type: 'cylinder',
        size: [2 * b.R, 2 * b.R, 0.012],
        at: [b.x - x, b.y - y, base.d / 2 + 0.0059],
        material: b.material,
        holes: [{ kind: 'round', r: b.r }],
      })
  const shape = { owner, note: q.detail, segments }
  checkGroup(doc, part, shape)
  for (const s of segments) makeSolid(doc, part, s).dispose()
  const { expected: _expected, action: _action, ...inputs } = q
  const readings = await faceReading(lib, s, q.holes)
  const data = {
    owner,
    inputs,
    sourceHash: s.hash,
    base: hash(base),
    shape,
    readings,
    geometry: { join, seam: seam[0]!, outer, sign, points: norm(pts), bores, slots },
  }
  return { part, data: { ...data, digest: hash(data) } }
}

// Imported rim measurements can predate the capture metadata. The complete row,
// including all available evidence, remains covered by the digest checked below.
type RimMeasurement = Pick<NonNullable<PrefabDraft['rims']>[number], 'owner' | 'digest' | 'base' | 'geometry'>
export async function measureRims(
  bytes: Buffer,
  v: Pick<PrefabDraft, 'size'> & { rims?: RimMeasurement[] },
  parts: Pick<BomPart, 'id' | 'w' | 'h' | 'x' | 'y' | 'z' | 'd'>[],
) {
  const selected = (v.rims || []).filter((r) => parts.some((p) => p.id === r.owner))
  if (!selected.length) return []
  const base = requireValue(
    parts.find((p) => p.id === 'EDGE_PCB'),
    '板耳必须与原板边成组推送',
  )
  const { scene } = await readGLB(bytes)
  const places = scene.listChildren().map((node) => {
    const t = new Matrix4().fromArray(node.getWorldMatrix())
    return {
      id: node.getName(),
      primitives: requireValue(node.getMesh(), 'Missing mesh')
        .listPrimitives()
        .map((p) => worldGeometry(p, t)),
    }
  })
  const model = { size: v.size, places, bores: [] }
  return selected.map((row) => {
    const { digest, ...data } = row,
      p = requireValue(
        parts.find((p) => p.id === row.owner),
        'Missing rim part',
      )
    need(hash(data) === digest && hash(base) === row.base, '板耳或下沿依据已变化，请重新按原片核对')
    const lines: ProbeLine[] = [],
      under: ProbeLine[] = [],
      joint: ProbeLine[] = []
    const { join, seam, outer, sign, points, bores, slots } = row.geometry
    const high = v.size[2] / 2 + 1
    const vertical = (x: number, y: number, expect: ProbeLine['expect'] = 'surface'): ProbeLine => ({
      at: [x, y, high],
      to: [x, y, -high],
      expect,
    })
    const clear = (x: number, y: number) => lines.push(vertical(x, y, 'free'))
    const body = (x: number, y: number) => {
      lines.push(vertical(x, y))
      under.push({ at: [x, y, -high], to: [x, y, high], expect: 'surface' })
    }
    for (const f of [0.16, 0.5, 0.84]) {
      const x = seam[0] + f * (seam[1] - seam[0])
      body(x, join - 0.02)
      joint.push(vertical(x, join + 0.02))
    }
    for (const b of bores) {
      clear(b.x, b.y)
      for (let i = 0; i < 20; i++) {
        const a = (i * Math.PI) / 10,
          x = Math.cos(a),
          y = Math.sin(a)
        clear(b.x + b.r * 0.92 * x, b.y + b.r * 0.92 * y)
        if (b.material)
          lines.push(vertical(b.x + ((b.r + b.R) * x) / 2, b.y + ((b.r + b.R) * y) / 2, 'conductor'))
        lines.push(vertical(b.x + (b.R + 0.025) * x, b.y + (b.R + 0.025) * y))
      }
    }
    for (const n of slots) {
      const y = (n.top + n.bottom) * 0.5
      for (const f of [0.1, 0.5, 0.87, 0.98]) clear(outer + sign * f * n.depth, y)
      const z = Math.min(n.depth * 0.23, (n.depth - n.r) * 0.8)
      for (const f of [0.1, 0.45, 0.9])
        clear(outer + sign * Math.max(0.01, z), n.top + (n.bottom - n.top) * f)
      body(outer + sign * (n.depth + 0.025), y)
    }
    // Probe front visibility across the entire claimed silhouette. This
    // blocks a hidden strip even when a physical Z-gap avoids a collision.
    const nx = Math.min(25, Math.max(3, Math.ceil(p.w / 0.34))),
      ny = Math.min(84, Math.max(3, Math.ceil(p.h / 0.52)))
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const x = p.x - p.w / 2 + ((i + 0.5) * p.w) / nx,
          y = p.y - p.h / 2 + ((j + 0.5) * p.h) / ny
        if (
          !within(points, [x, y]) ||
          nearest(points, [x, y]) < 0.04 ||
          bores.some((b) => Math.hypot(x - b.x, y - b.y) < b.R + 0.08)
        )
          continue
        lines.push(vertical(x, y))
      }
    const gauges = [
      { id: p.id + ' 露出段、通孔或卡槽', type: 'probe', owner: p.id, lines },
      { id: p.id + ' 板厚反向复测', type: 'probe', owner: p.id, lines: under },
      { id: p.id + ' 与 EDGE_PCB 上沿对接', type: 'probe', owner: base.id, lines: joint },
    ]
    for (const g of gauges)
      g.lines.forEach((line, k) => {
        line.number = k + 1
      })
    let reports: ReturnType<typeof verifyProbe>[]
    try {
      const io = execute(model, 0)
      reports = gauges.map((g) => verifyProbe(io, { ...g, pitch: null, contacts: null }))
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

      const sample = Number(e.message.match(/ · (\d+) 位置/)?.[1]),
        section = gauges.find((g) => e.message.startsWith(g.id))
      const line = section?.lines[sample - 1]
      if (line)
        need(
          false,
          e.message +
            '。检测于板面 XY [' +
            line.at.slice(0, 2).map((n) => round(n, 4)) +
            '] mm，应为 ' +
            line.expect +
            '。核对边界、板耳和前方罩件，禁止延伸到被遮挡的区域。',
          422,
          'RIM_GAUGE',
        )
      throw e
    }
    const [front, back, seat] = reports
    need(front && back && seat, 'Incomplete probe report')
    const z = high - p.z - (p.d - 0.0002) / 2
    need(
      front.hits
        .filter((q) => q.expect === 'surface')
        .every((q) => q.depth !== undefined && Math.abs(q.depth - z) < 0.002) &&
        back.hits.every((q) => q.depth !== undefined && Math.abs(q.depth - z - 2 * p.z) < 0.002) &&
        seat.hits.every((q) => q.depth !== undefined && Math.abs(q.depth - z) < 0.002),
      p.id + ' 厚度或与板边对接的接触面不符',
    )
    return {
      owner: p.id,
      bores: bores.length,
      slots: slots.length,
      rings: bores.filter((q) => q.material).length,
      seam: round(seam[1] - seam[0], 5),
      nominal: p.d,
      rays: front.rays + back.rays + seat.rays,
      geometry: digest,
      measurement: hash([front, back, seat]),
    }
  })
}
