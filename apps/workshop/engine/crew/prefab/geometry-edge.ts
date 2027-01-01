import type { BomPart, StockLock, XY, Project, Source } from '../../project-types.ts'
import type { GeometryGroup } from '../geometry/contract.ts'
import type { ProbeLine } from '../../production/types.ts'
import type { PrefabDraft } from './geometry.ts'
import type { Library } from '../../library.ts'
import { z } from 'zod'
import { Matrix4 } from 'three'
import { need, requireValue, hash, sha, round } from '../../util.ts'
import { project } from '../../../lib/spatial.ts'
import { partSchema } from '../../assembly.ts'
import { toolingUDIMMTable, measureUDIMM, exposedUDIMMOutline } from '../../production/dram/mechanical.ts'
import { carrierDrawing } from '../../production/dram/card.ts'
import { standards } from '../../production/dram/standards.ts'
import { execute, verifyProbe } from '../../production/gauges.ts'
import { worldGeometry } from '../../production/assembly.ts'
import { readGLB } from '../../stock/shape.ts'
import { projection } from '../geometry/evidence.ts'
import { inputs } from '../geometry/contract.ts'

const photo = inputs.geometry_photo.shape
export const edgeInputs = z.strictObject({
  expected: inputs.geometry_commit.shape.expected,
  source: photo.source,
  box: photo.box.unwrap().describe('仅露出的整条 PCB 板边，从一端到另一端，含金手指。请勿用产品外壳宽度。'),
  keyPixel: z
    .tuple([z.number().nonnegative(), z.number().nonnegative()])
    .describe('可见防呆缺口的中心像素 [x,y]'),
  profile: z.enum(['d5-udimm', 'd4-udimm', 'd5-sodimm']),
  version: z
    .enum(['1.0.0', '1.1.0'])
    .default('1.0.0')
    .describe('公件锁按版本固定。DDR5 的 1.1.0 对应核准图纸 9.35 mm 斜坡，旧版不能自动升级。'),
  drawings: z
    .array(z.string().min(1).max(120))
    .min(1)
    .max(40)
    .describe('已采纳机械图纸字段、已登记的原件或页图 ID。DDR5 UDIMM 须核对两张图纸 14 项机械基准。'),
  detail: z.string().trim().min(8).max(260),
  z: z.number().min(-40).max(40).default(0),
  mask: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .default('#20282b'),
})
// Cut only the visible band of the original mechanical drawing. The
// invisible carrier, locator bores, chips and under-cover pads are absent.
type EdgeRequest = z.output<typeof edgeInputs>
type Mechanics = ReturnType<typeof toolingUDIMMTable> | null
function contour(d: ReturnType<typeof carrierDrawing>, height: number, flip: boolean) {
  const start = d.H - height,
    pts: XY[] = []
  const points = d.perimeterMM
  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i]!,
      [u, v] = points[(i + 1) % points.length]!
    if (y >= start) pts.push([x, y])
    if (y < start !== v < start && y !== start && v !== start)
      pts.push([x + ((u - x) * (start - y)) / (v - y), start])
  }
  return pts.map(([x, y]): [number, number] => [
    round((flip ? -1 : 1) * (x - d.W / 2), 6),
    round(y - start - height / 2, 6),
  ])
}
export function edge(doc: Project, q: EdgeRequest, source: Source, lib: Library) {
  need(doc.category === 'ram', '该卡边仅适用于内存工单')
  const d = carrierDrawing(q.profile),
    spec = requireValue(
      standards.find((s) => s.id === q.profile && s.version === (q.version || '1.0.0')),
      '尚未登记该卡边版本',
    )
  const interfaceFact = doc.facts.find((f) => f.status === 'accepted' && f.field === '接口')
  if (interfaceFact && /DDR[45]/i.test(interfaceFact.value)) {
    const version = /DDR5/i.test(interfaceFact.value) ? 'd5' : 'd4',
      so = /262|SO-?DIMM/i.test(interfaceFact.value)
    need(q.profile === version + (so ? '-sodimm' : '-udimm'), '所选标准件与本工单采纳的接口规格不一致')
  }
  const mechanics = q.profile === 'd5-udimm' ? toolingUDIMMTable(lib, doc) : null
  if (mechanics) {
    const ids = new Set<string>()
    for (const s of mechanics.sources) {
      const orig = doc.sources.find((d) => d.id === s.source)
      need(
        orig ? orig.role === 'drawing' && orig.hash === s.file : lib.present(s.file) && lib.present(s.hash),
        '内存机械基准必须关联原始工程图纸',
      )
      ids.add(s.id)
      ids.add(s.source)
      for (const f of s.rows) ids.add(f.id)
    }
    for (const id of q.drawings) need(ids.has(id), '该编号未列入已核机械基准 ' + id)
  }
  const refs = mechanics
    ? mechanics.sources.flatMap((s) => s.rows.map((f) => f.id))
    : q.drawings.map((id) => {
        const facts = doc.facts.filter((f) => f.status === 'accepted' && (f.id === id || f.source === id))
        const found = facts.find((f) => {
          const src = doc.sources.find(
            (s) => s.id === f.source && !s.quarantine && !s.productionLog && s.owner === 'maker',
          )
          return (
            src &&
            (src.role === 'drawing' || src.format === 'pdf' || src.role === 'manual') &&
            new RegExp(
              String(spec.pins) +
                '|' +
                d.W.toString().replace('.', '\\.') +
                '|' +
                d.pitch.toString().replace('.', '\\.'),
            ).test([f.field, f.value, f.quote, src.label].join(' '))
          )
        })
        return requireValue(found, '请先提供同规格器件端机械图的已采纳字段或原件编号 ' + id).id
      })
  const a = requireValue(doc.align[q.source], 'Missing edge alignment'),
    measured = projection(doc, source, q.box)
  const [u, v] = project(a.H, q.keyPixel),
    [px, py, w, h] = q.box
  need(
    q.keyPixel[0] > px && q.keyPixel[0] < px + w && q.keyPixel[1] > py && q.keyPixel[1] < py + h,
    '缺口不在板边实拍框内',
  )
  const rawBottom = measured.y + measured.h / 2
  // The mating datum is the product's lower edge. The transverse centre
  // is an estimated datum only when the board fills the housing width.
  const centre = doc.identity.width / 2,
    narrow = doc.identity.width - d.W < 1.5
  const x = narrow ? centre : measured.x,
    bottom = doc.identity.height,
    height = measured.h
  need(
    Math.abs(x - measured.x) <= 0.6 && Math.abs(rawBottom - bottom) <= 0.65,
    '露边与包络基准偏差过大，请检查配准及原片框',
  )
  need(
    x - d.W / 2 >= -0.001 &&
      x + d.W / 2 <= doc.identity.width + 0.001 &&
      Math.abs(q.z) + d.thickness / 2 <= doc.identity.depth / 2 + 0.001,
    '板边超出产品包络',
  )
  need(
    Math.abs(measured.w - d.W) < 1.5 && Math.abs(x - doc.identity.width / 2) < 1.8,
    '露边宽度与该机械图不匹配',
  )
  need(
    height > d.keyDepth + 0.015 && height < 7.95,
    '请只框包含真实完整防呆口的裸露 PCB 下沿，高度需大于键深且小于首个卡扣位',
  )
  need(
    Math.abs(measured.angle) < 1 && v <= rawBottom && v >= rawBottom - d.keyDepth - 0.25,
    '键槽位置、板边水平或下缘不匹配',
  )
  const front = x + d.key - d.W / 2,
    back = x - d.key + d.W / 2,
    flip = Math.abs(back - u) < Math.abs(front - u)
  const key = flip ? back : front
  need(Math.abs(key - u) < 0.51, '防呆口实测不符，禁止强行调整触点方向')
  const datum = {
    projected: measured,
    registered: [x, bottom],
    estimated: narrow,
    offset: [round(x - measured.x, 4), round(bottom - rawBottom, 4)],
  }
  const id = 'EDGE',
    common = {
      x,
      z: q.z,
      proof: q.source,
      sourceBox: q.box,
      level: 'inferred',
      detail: q.detail,
      physical: true,
      description: '仅外露机械接口与板边，方向按配准照片核实，无电气网络或内部装配结论。',
    }
  const body = partSchema.parse({
    ...common,
    id: 'EDGE_PCB',
    name: '板边露出段与防呆圆槽',
    kind: 'base',
    material: 'mask',
    side: 'front',
    y: bottom - height / 2,
    w: d.W,
    h: height,
    d: d.thickness - 0.04,
  })
  const land = partSchema.parse({
    ...common,
    id,
    name: spec.title,
    kind: 'contact',
    material: 'gold',
    side: flip ? 'back' : 'front',
    angle: flip ? 180 : 0,
    y: bottom - d.inset,
    w: spec.size[0],
    h: spec.size[1],
    d: d.thickness,
  })
  const shape = exposedShape(
    body,
    { profile: q.profile, version: spec.version, flip, key, mask: q.mask },
    mechanics,
  )
  const { expected: _expected, ...params } = q
  return {
    info: {
      ...params,
      refs,
      datum,
      mechanics: mechanics?.digest,
      version: spec.version,
      sourceHash: source.hash,
      footprint: spec.footprint,
      key,
      observed: [u, v],
      bottom,
      flip,
      axis: flip ? 'Y 180°' : 'Y 0°',
      banks: flip ? [...d.banks].reverse() : d.banks,
      pins: spec.pins,
      pitch: spec.pitch,
      stock: 'local.standard-' + spec.id + '@' + spec.version,
    },
    parts: [body, land],
    shape,
  }
}
export function exposedShape(
  body: Pick<BomPart, 'id' | 'x' | 'w' | 'h' | 'd'>,
  {
    profile,
    version,
    flip,
    key,
    mask,
  }: { profile: string; version: string; flip: boolean; key: number; mask: string },
  mechanics?: Mechanics,
): GeometryGroup {
  const { x, h: height } = body,
    d = carrierDrawing(profile)
  const card =
    profile === 'd5-udimm'
      ? exposedUDIMMOutline({
          mechanics: mechanics ?? undefined,
          face: flip ? 'reverse' : 'pin1',
          height,
          version,
        })
      : null
  const outline = card
    ? card.points.map(([x, y]): [number, number] => [
        round(x! - card.width / 2, 6),
        round(y! - height / 2, 6),
      ])
    : contour(d, height, flip)
  if (card)
    need(
      Math.abs(x - card.width / 2 + card.keyX - key) < 0.001 && Math.abs(card.thickness - body.d) < 0.001,
      '板边与原始机械图不匹配',
    )
  // Three's two disconnected face islands are one stock primitive. Keep
  // a 0.1 µm numerical seam per face for SAT classification of coincident
  // planes. The envelope and the original insert remain at nominal size.
  return {
    owner: body.id,
    note: '按已登记触点机械图裁取露边，未建不可见基板',
    segments: [
      {
        type: 'plate',
        outline,
        size: [body.w, body.h, body.d - 0.0002],
        finish: { color: mask, metalness: 0.12, roughness: 0.43 },
      },
    ],
  }
}
export function stock(lib: Library, key: string) {
  const row = requireValue(
    lib.db.prepare('SELECT record,digest FROM stock WHERE key=?').get(key),
    '请先通过 model_standard_generate、model_preview、model_add 加库，或复用已核件 ' + key,
  )
  need(typeof row.record === 'string', 'Missing stock record')
  const el: StockLock = JSON.parse(row.record)
  need(
    hash(el) === row.digest &&
      el.key === key &&
      el.license === 'author' &&
      el.revision?.startsWith('PartScope/standard/1 ') &&
      sha(lib.get(el.model)) === el.model,
    '公共件授权或版本不符',
  )
  return el
}
export async function installedEdge(
  bytes: Buffer,
  v: Pick<PrefabDraft, 'size'> & {
    parts: Pick<BomPart, 'id' | 'h'>[]
    edge?: Pick<
      NonNullable<PrefabDraft['edge']>,
      'profile' | 'version' | 'flip' | 'pins' | 'key' | 'bottom' | 'banks' | 'axis' | 'pitch'
    >
  },
  edgePart: Pick<BomPart, 'x' | 'y' | 'z'>,
  mechanics?: Mechanics,
) {
  const item = requireValue(v.edge, 'Missing edge datum'),
    d = carrierDrawing(item.profile)
  const { scene } = await readGLB(bytes)
  const places = scene.listChildren().map((node) => {
    const t = new Matrix4().fromArray(node.getWorldMatrix())
    need(t.determinant() > 0.9999, '标准件翻面必须纯旋转')
    return {
      id: node.getName(),
      primitives: requireValue(node.getMesh(), 'Missing mesh')
        .listPrimitives()
        .map((p) => worldGeometry(p, t)),
    }
  })
  const lines: ProbeLine[] = [],
    report: { x: number; face: number; number: number }[] = []
  for (const face of [1, -1])
    for (let i = 0; i < item.pins / 2; i++) {
      const original = face * (item.flip ? -1 : 1)
      const x0 =
        (i < d.banks[0] ? d.first + i * d.pitch : d.resume + (i - d.banks[0]) * d.pitch) +
        (original < 0 ? d.stagger || 0 : 0)
      const x = edgePart.x + (item.flip ? -1 : 1) * (x0 - d.W / 2)
      const number = d.stagger
        ? 2 * i + (original === 1 ? 1 : 2)
        : i + 1 + (original === 1 ? 0 : item.pins / 2)
      const fromZ = edgePart.z + face * (d.thickness / 2 + 0.08),
        toZ = edgePart.z + face * (d.thickness / 2 - 0.07)
      for (const dx of [0, -0.34 * d.width, 0.34 * d.width])
        lines.push({
          at: [x + dx, edgePart.y, fromZ],
          to: [x + dx, edgePart.y, toZ],
          expect: 'conductor',
          number,
        })
      report.push({ x, face, number })
    }
  for (const dy of [0.63, 1.72, d.keyDepth - 0.22]) {
    const x = item.key,
      y = item.bottom - dy
    lines.push({ at: [x, y, 20], to: [x, y, -20], expect: 'free' })
  }
  const model = { size: v.size, places, bores: [] }
  const test = verifyProbe(execute(model, 0), {
    type: 'probe',
    id: 'edge-mounted',
    owner: 'EDGE',
    lines,
    contacts: null,
    pitch: null,
  })
  const banks = [1, -1].map((face) =>
    [true, false].map((left) => report.filter((p) => p.face === face && p.x < item.key === left).length),
  )
  need(
    banks.every((b) => b.join() === item.banks.join()) &&
      new Set(report.map((p) => p.number)).size === item.pins,
    '触点编号或间距不符合正反方向',
  )
  // The two measured banks use the same board X axis. An observer
  // facing the back reads that axis in reverse.
  const observer = { front: banks[0], back: [...banks[1]!].reverse() }
  const result = {
    rays: test.rays,
    contacts: report.length,
    banks,
    observer,
    key: item.key,
    depth: d.keyDepth,
    width: d.keyRadius * 2,
    axis: item.axis,
    measurement: hash([report, test]),
  }
  if (item.profile === 'd5-udimm') {
    const base = requireValue(
      v.parts.find((p) => p.id === 'EDGE_PCB'),
      'Missing PCB',
    )
    const actual = await measureUDIMM(bytes, {
      version: item.version,
      mode: 'exposed',
      face: item.flip ? 'reverse' : 'pin1',
      envelope: v.size.slice(0, 2),
      stockAt: [edgePart.x, item.bottom],
      offsetZ: edgePart.z,
      height: base.h,
      mechanics: mechanics ?? undefined,
    })
    need(
      actual.key.measured &&
        actual.banks.join() === item.banks.join() &&
        actual.contacts === result.contacts &&
        Math.abs(actual.key.x - result.key) < 0.001 &&
        actual.pitch === item.pitch,
      '现场接触件与图纸或原始缺口不符',
    )
    result.rays += actual.rays
    const { pins, keys: _keys, pcb, ...compact } = actual
    need(pcb && 'height' in pcb && typeof pcb.height === 'number', 'Missing measured board height')
    return {
      ...result,
      physical: { ...compact, pinsDigest: hash(pins), boardDigest: hash(pcb), height: pcb.height },
    }
  }
  return result
}
