import type { BuildRecipe, BuildChoice } from '../engine/crew/geometry/types.ts'
import type { GeometrySegment } from '../engine/crew/geometry/contract.ts'
import type { DonorOriginal, DonorStock } from '../engine/crew/donor/model-plan.ts'
import type { Vector, XY } from '../engine/project-types.ts'
// Synthetic layout disconnected from any personal library or order.
// The public 288-land primitive and production assembly compiler are real.
import { makeUDIMMInsert } from '../engine/production/dram/udimm-card.ts'
import { normalizeGLB } from '../engine/stock/shape.ts'
import { hash, sha } from '../engine/util.ts'
import { exposedShape } from '../engine/crew/prefab/geometry-edge.ts'
import { build, localKey } from '../engine/crew/geometry/build.ts'
import { keepouts } from '../engine/crew/donor/annotation-frame.ts'

const W = 135,
  H = 45,
  D = 8,
  m = W / 2,
  d = 1.23,
  w = 133.35,
  e = H - 4.7,
  t = H - 31.25,
  z = 0.023
const identity = { width: W, height: H, depth: D }
function row(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  d: number,
  kind = 'base',
  material = 'mask',
  Z = z,
) {
  return {
    id,
    physical: true,
    name: '合成样件 ' + id,
    material,
    kind,
    side: 'front',
    x,
    y,
    z: Z,
    w,
    h,
    d,
    angle: 0,
  }
}
type Row = ReturnType<typeof row>
type Recipe = BuildRecipe & { parts: Row[] }
function add(bp: Recipe, p: Row, segments: GeometrySegment[]) {
  bp.parts.push(p)
  const choice: BuildChoice = { item: { owner: p.id, mode: 'custom' }, pose: hash(p) }
  bp.choices.push(choice)
  bp.groups.push({ owner: p.id, note: '离线检具合成外形', segments, pose: localKey({}, p, choice, segments) })
}
type Rim = NonNullable<DonorOriginal['bp']['rims']>[number]
function ear(sign: number, bp: Recipe & { rims: Rim[] }, edge: Row) {
  const owner = sign > 0 ? 'EDGE_LEFT' : 'EDGE_RIGHT',
    outer = m - (sign * w) / 2,
    inner = outer + sign * 3.3
  const p = row(owner, (inner + outer) / 2, (e + t) / 2, 3.3, e - t, d)
  const slots = [H - 9.5, H - 16.1].map((y) => ({ depth: 2.1, r: 0, top: y - 1.5, bottom: y + 1.5 }))
  const points: XY[] = [[outer, e]]
  for (const slot of slots)
    points.push(
      [outer, slot.bottom],
      [outer + sign * slot.depth, slot.bottom],
      [outer + sign * slot.depth, slot.top],
      [outer, slot.top],
    )
  points.push([outer, t], [inner, t], [inner, e - 0.7], [inner + 0.13 * sign, e])
  p.w += 0.13
  p.x += sign * 0.065
  const data = {
    owner,
    base: hash(edge),
    geometry: {
      outer,
      sign,
      points,
      slots,
      bores: [],
      join: e,
      seam: [Math.min(outer, inner + 0.13 * sign), Math.max(outer, inner + 0.13 * sign)] as XY,
    },
  }
  bp.rims.push({ ...data, digest: hash(data) })
  add(bp, p, [
    {
      type: 'plate',
      outline: points.map(([x, y]: [number, number]): [number, number] => [x - p.x, y - p.y]),
      size: [p.w, p.h, d - 0.0002],
    },
  ])
}
async function housing() {
  const bp = {
    partial: true,
    changed: false,
    size: [W, H, D] as Vector,
    parts: [] as Row[],
    choices: [] as BuildChoice[],
    rims: [] as Rim[],
    groups: [] as BuildRecipe['groups'],
    edge: {
      profile: 'd5-udimm' as const,
      version: '1.1.0',
      bottom: H,
      mask: '#263535',
      key: m - 1.425,
      flip: true,
      pins: 288,
      banks: [69, 75],
      pitch: 0.85,
      axis: 'Y 180°',
    },
  }
  const contacts = await normalizeGLB((await makeUDIMMInsert()).bytes)
  const [a, b, c] = contacts.size
  const edge = { ...row('EDGE', m, H - 1.425, a, b, c, 'contact', 'gold'), side: 'back', angle: 180 }
  const base = row('EDGE_PCB', m, (H + e) / 2, w, H - e, d)
  const key = 'fixture.standard@1.1.0',
    model = sha(contacts.bytes)
  bp.parts.push(edge)
  bp.choices.push({ item: { owner: 'EDGE', mode: 'library', key }, model })
  const doc = { identity, stock: { placements: 'synthetic', locks: [{ key, model, size: contacts.size }] } }
  const lib = {
    data: () => [{ owner: 'EDGE', key, x: edge.x, y: edge.y, z: edge.z, side: edge.side, angle: edge.angle }],
    get: () => contacts.bytes,
  }
  add(bp, base, exposedShape(base, bp.edge).segments)
  ear(1, bp, base)
  ear(-1, bp, base)
  add(bp, row('sample-cover', m, 23, 125, 32, 1, 'spreader', 'gold', 2.4), [{ type: 'box', bevel: 0.2 }])
  add(bp, row('sample-prism', m, 4, 103, 4, 2, 'guard', 'glass', 1), [{ type: 'box', bevel: 0.4 }])
  const digest = hash(bp)
  const bytes = await build(lib, doc, bp, bp.parts)
  return { bp: { ...bp, digest }, bytes }
}
export async function donorFixture() {
  const original = await housing()
  const bp = original.bp
  const f = {
    prefab: bp.digest,
    size: bp.size,
    top: t,
    edgeX: m,
    z,
    thickness: d,
    seatZ: z - d / 2,
    face: 'back',
    keyX: bp.edge.key,
    pcbWidth: w,
    pcbHeight: 31.25,
    left: m - w / 2,
    right: m + w / 2,
    bottom: H,
    rimBottom: e,
  }
  const pkg: Recipe = { choices: [], groups: [], parts: [] },
    source = sha('original-coupon')
  const item = row('body', m, H / 2, 9, 7, 1, 'ic', 'resin', 0)
  add(pkg, item, [
    { type: 'box', size: [8.84, 6.9, 0.16], at: [0, 0, -0.42], bevel: 0.02 },
    { type: 'box', size: [9, 7, 0.84], at: [0, 0, 0.08], bevel: 0.063 },
  ])
  const asset = await build({}, { identity }, pkg, pkg.parts)
  const lock = { key: 'synthetic.exterior@1.0.0', model: sha(asset), size: [9, 7, 1] }
  const parts: DonorStock['parts'] = (
    [
      [21, 20, 0],
      [93, 29, 90],
      [51, 28, -11],
    ] as const
  ).map(([x, y, angle], i) => ({
    ...item,
    id: 'T' + (i + 1),
    name: '合成贴装体',
    category: 'ic',
    side: 'back',
    level: 'inferred',
    proof: 'coupon-1',
    sourceHash: source,
    sourceBox: [x * 10, y * 10, 90, 70],
    stockKey: lock.key,
    stockModel: lock.model,
    x,
    y,
    z: f.seatZ - 0.5,
    zBasis: 'center',
    seatZ: f.seatZ,
    angle,
  }))
  const points = ['upper', 'lower', 'hole'].flatMap((k) =>
    ['left', 'right'].map((s) => ({ name: k + '-' + s, px: [20, 42] })),
  )
  const zones = keepouts(f, {
    id: 'coupon-1',
    hash: source,
    transform: { points, mmToPX: [10, 0, 0, 0, -10, 500, 0, 0, 1] },
  })
  const stock: DonorStock & { registration: string; unresolved: string[] } = {
    frame: f,
    parts,
    level: 'inferred',
    zones,
    registration: sha('registration'),
    annotation: sha('annotation'),
    proof: sha('stock'),
    locks: [lock],
    bytes: new Map([[lock.key, asset]]),
    missing: [],
    unresolved: [],
  }
  return { stock, original }
}
