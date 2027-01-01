import { hash } from '../../../engine/util.ts'
import { z } from 'zod'
import { zoneSchema } from '../../../engine/assembly.ts'
import type { BomPart, XY } from '../../../engine/project-types.ts'
import { sampleSource, sampleProject, samplePart } from '../../project-fixtures.ts'
import { FixtureTools } from '../../crew-fixtures.ts'
import { required } from '../../assertions.ts'
import type { TestContext } from 'node:test'
// Synthetic mechanical coupons only. Each pair uses the real public edge,
// the production carrier author and the normal stock approval path in one
// disposable workshop. Measurements here are independent of CAD metadata.
import type { Library } from '../../../engine/library.ts'
import assert from 'node:assert/strict'
import { calibrate } from '../../../lib/spatial.ts'
import { carrierAsset } from '../../../engine/production/dram/card.ts'
import { standardTools, guardStandard } from '../../../engine/production/standards.ts'
import { preview, register, importShape } from '../../../engine/stock/registry.ts'
import { bindEntries } from '../../../engine/stock/bindings.ts'
import { lock, checkLocks } from '../../../engine/crew/geometry/stock.ts'
import { projection } from '../../../engine/crew/geometry/evidence.ts'
import { build } from '../../../engine/crew/geometry/build.ts'
import { inspectAssembly } from '../../../engine/crew/geometry/metrology.ts'

const drawings = {
  'd5-udimm': {
    W: 133.35,
    H: 31.25,
    pitch: 0.85,
    key: 68.1,
    reverse: 65.25,
    keyDepth: 3.85,
    left: 75,
    right: 69,
    pin1: 3.35,
    pin2: 72.2,
    holeX: 1.75,
    holeY: 27.75,
    carrier: 1.246,
    thickness: 1.27,
    edgeY: 29.825,
  },
  'd4-udimm': {
    W: 133.35,
    H: 31.25,
    pitch: 0.85,
    key: 72.25,
    reverse: 61.1,
    keyDepth: 3.8,
    left: 77,
    right: 67,
    pin1: 3.35,
    pin2: 73.9,
    holeX: 1.9,
    holeY: 29.05,
    carrier: 1.376,
    thickness: 1.4,
    edgeY: 29.84,
  },
  'd5-sodimm': {
    W: 69.6,
    H: 30,
    pitch: 0.5,
    key: 33.55,
    reverse: 36.05,
    keyDepth: 4,
    left: 63,
    right: 68,
    pin1: 1.425,
    pin2: 34.425,
    holeX: 1.1,
    holeY: 24,
    carrier: 1.176,
    thickness: 1.2,
    edgeY: 28.475,
    so: true,
  },
}
type Profile = keyof typeof drawings
type Drawing = (typeof drawings)[Profile]
type Assets = Awaited<ReturnType<typeof acquire>>
const close = (a: number | null | undefined, b: number, t = 0.001) =>
  assert.ok(Math.abs(required(a) - b) < t, a + ' should be within ' + t + ' of ' + b)
async function acquire(lib: Library, type: string) {
  const job = 'test-journey-' + type,
    calls = new FixtureTools()
  standardTools(lib, { allowWrite: true }, calls.tool, job)
  const generate = calls.method(
    'model_standard_generate',
    z.discriminatedUnion('existing', [
      z.object({ existing: z.literal(false), ticket: z.string(), sha256: z.string() }),
      z.object({ existing: z.literal(true), key: z.string(), sha256: z.string() }),
    ]),
  )
  const created = await generate({ id: type })
  assert.equal(created.existing, false)
  const args = {
    ticket: created.ticket,
    expected: created.sha256,
    review: '逐针核验两侧接触区、左右分组和节距',
  }
  await preview(lib, job, created.ticket)
  await guardStandard(lib, job, args)
  const edge = register(lib, job, args)
  const subsequent = await generate({ id: type })
  assert.equal(subsequent.existing, true)
  assert.equal(subsequent.key, edge.key)
  assert.equal(subsequent.sha256, edge.model)
  const { bytes } = await carrierAsset(type)
  const temp = await importShape(
    lib,
    job,
    {
      format: 'glb',
      id: 'synthetic-' + type,
      title: 'Reference coupon ' + type,
      group: 'other',
      mount: 'other',
      footprint: 'coupon-' + type,
      credit: 'PartScope synthetic test',
      license: 'author',
    },
    Buffer.from(bytes),
  )
  await preview(lib, job, temp.ticket)
  const base = register(lib, job, {
    ticket: temp.ticket,
    expected: temp.model,
    review: '六边开口及两端机械孔，独立夹具仅供回归',
  })
  return { base, edge }
}
function drawing(side: string, d: Drawing) {
  const { W, H } = d
  const mirror = side === 'back',
    px = (x: number) => 100 + 20 * (mirror ? W - x : x)
  const points = (
    [
      [0.7, 2],
      [W - 0.7, 2],
      [d.holeX, d.holeY],
      [W - d.holeX, d.holeY],
      [d.key, H - d.keyDepth],
      [d.pin1, H - 1.8],
    ] satisfies XY[]
  ).map(([x, y], i) => ({ px: [px(x), 100 + y * 20], mm: [x, y], check: i >= 4 }))
  const reg = calibrate(points, side, W, H)
  assert.equal(reg.mirrored, mirror)
  close(reg.maxCheck, 0)
  const src = sampleSource('coupon-' + side, { id: side, width: 3000, height: 900 })
  const doc = sampleProject('coupon-' + side, 'coupon-' + side)
  doc.align[side] = { ...reg, hash: src.hash, width: W, height: H, side }
  return (x: number, y: number, w: number, h: number) =>
    projection(doc, src, [100 + (x - w / 2) * 20, 100 + (y - h / 2) * 20, w * 20, h * 20])
}
async function assemble(
  lib: Library,
  type: Profile,
  { base, edge }: Assets,
  overrides: Partial<BomPart> = {},
) {
  const ref = drawings[type],
    { W, H, pitch, left, right } = ref
  const part = { side: 'front', angle: 0, physical: true, level: 'observed', x: W / 2, z: 0 }
  const pcb = samplePart('PCB', {
    ...part,
    name: 'Reference coupon',
    y: H / 2,
    w: W,
    h: H,
    d: ref.carrier,
    kind: 'base',
    material: 'mask',
  })
  const fingers = samplePart('EDGE', {
    ...part,
    name: 'Two-sided fingers',
    y: ref.edgeY,
    w: 'so' in ref && ref.so ? 67.1 : 127.25,
    h: edge.size[1],
    d: edge.size[2],
    kind: 'contact',
    material: 'gold',
    ...overrides,
  })
  const parts = [pcb, fingers]
  const zones = [ref.holeX, W - ref.holeX].map((x, i) =>
    zoneSchema.parse({
      name: 'Fixture bore ' + i,
      id: 'hole' + i,
      kind: 'bore',
      x,
      y: ref.holeY,
      z: 0,
      d: 4,
      r: 0.75,
      w: 1.5,
      h: 1.5,
      allowed: ['PCB'],
    }),
  )
  const doc = sampleProject('coupon-' + type, type)
  Object.assign(doc.identity, { width: W, height: H, depth: ref.thickness })
  doc.board.mode = 'absent'
  doc.bom = { ...doc.bom, parts, zones, exemptions: [] }
  const recipe = { choices: [], groups: [], zones: [] }
  const { entries } = lock(lib, doc, recipe, {
    expected: hash(recipe),
    items: [
      { owner: pcb.id, mode: 'library', key: base.key, note: '同版基板轮廓及两孔校验' },
      {
        owner: fingers.id,
        mode: 'library',
        key: edge.key,
        footprint: edge.footprint,
        pins: 2 * (left + right),
        pitch,
        note: '同代触点与缺口一脚方向',
      },
    ],
  })
  bindEntries(lib, doc, entries)
  checkLocks(lib, doc, recipe.choices)
  const bytes = await build(lib, doc, recipe, parts)
  return inspectAssembly(lib, doc, recipe, bytes, parts, true)
}
export async function verifyDIMM(lib: Library, t: TestContext) {
  const profiles = new Map<Profile, Assets>()
  for (const type of ['d5-udimm', 'd4-udimm', 'd5-sodimm'] as const) {
    const d = drawings[type],
      so = 'so' in d && d.so
    const { W, H, pitch } = d,
      perFace = d.left + d.right
    const assets = await acquire(lib, type)
    profiles.set(type, assets)
    const result = await assemble(lib, type, assets)
    const { metrics } = result
    assert.equal(metrics.contacts, 2 * perFace)
    assert.equal(metrics.library, 2)
    assert.equal(metrics.bores, 2)
    assert.equal(metrics.collisions, 0)
    const mounted = required(result.tests.find((q) => q.id === 'EDGE')).mounted
    assert.ok(mounted != null)
    assert.equal(mounted.type, type)
    assert.equal(mounted.pitch, pitch)
    assert.equal(mounted.pins.length, 2 * perFace)
    assert.ok(mounted.rays > 2 * perFace * 9)
    assert.ok(mounted.keys[0] != null)
    close(mounted.keys[0].x, d.key)
    close(mounted.keys[0].depth, d.keyDepth, 0.03)
    for (const w of required(required(mounted).keys[0]).widths) close(w, so ? 1 : 1.5, 0.025)
    for (const face of [1, -1]) {
      const mirrored = face < 0
      const project = drawing(mirrored ? 'back' : 'front', d)
      const key = project(mirrored ? d.reverse : d.key, H - 1.8, 1.5, 1.5)
      close(key.x, d.key)
      const pins: typeof mounted.pins = mounted.pins.filter((pin) => pin.face === face)
      assert.equal(pins.length, perFace)
      assert.equal(pins.filter((pin) => pin.center < d.key).length, d.left)
      assert.equal(pins.filter((pin) => pin.center > d.key).length, d.right)
      for (const [i, pin] of pins.entries()) {
        const x =
          (i < d.left ? d.pin1 + i * pitch : d.pin2 + (i - d.left) * pitch) + (so && mirrored ? 0.25 : 0)
        const image = project(mirrored ? W - x : x, H - 1.6, so ? 0.35 : 0.6, 1.25)
        close(image.x, pin.center)
        close(image.w, pin.width)
        assert.equal(pin.number, so ? 2 * i + (mirrored ? 2 : 1) : i + 1 + (mirrored ? 144 : 0))
      }
    }
    t.diagnostic(
      type +
        ' · ' +
        mounted.rays +
        ' assembled rays · ' +
        d.left +
        ' + ' +
        d.right +
        ' pins per side · key ' +
        d.key +
        ' / ' +
        d.reverse +
        ' mm',
    )
    await assert.rejects(assemble(lib, type, assets, { angle: 180 }), /一脚侧/)
    await assert.rejects(assemble(lib, type, assets, { side: 'back' }), /一脚侧/)
    await assert.rejects(assemble(lib, type, assets, { x: W / 2 + 0.14 }), /触点|跨指|净距|镀层/)
  }
  await assert.rejects(
    assemble(lib, 'd5-udimm', {
      base: required(profiles.get('d5-udimm')).base,
      edge: required(profiles.get('d4-udimm')).edge,
    }),
    /板厚|实体穿插|尺寸/,
  )
}
