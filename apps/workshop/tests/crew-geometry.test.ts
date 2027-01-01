import { samplePart, sampleProject } from './project-fixtures.ts'
import { FixtureTools } from './crew-fixtures.ts'
import type { FramePart, Vector } from '../engine/project-types.ts'
import type { GeometryItem } from '../engine/crew/geometry/contract.ts'
import type { LockedRecipe } from '../engine/crew/geometry/types.ts'
import type { Shape } from '../engine/crew/four/optics.ts'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { demo } from './support.ts'
import {
  harness,
  sites,
  pixelBox,
  common,
  baseGroup,
  mockDesign,
  custom,
} from './fixtures/crew-geometry/bench.ts'
import { z } from 'zod'
import { geometryResult as checkGeometry } from '../engine/crew/geometry/index.ts'
import { geometryDistributionIssues, verifyGeometryReceipt } from '../engine/crew/geometry/receipt.ts'
import { inspectModel } from '../engine/glb.ts'

function geometryResult(...args: Parameters<typeof checkGeometry>) {
  const { metrics, ...rest } = checkGeometry(...args)
  assert.ok('sourceBoxes' in metrics, JSON.stringify(rest.issues))
  return { ...rest, metrics }
}

test('strict role boundaries and front/back image coordinates', async (t) => {
  const lab = await demo()
  t.after(() => lab.dispose())
  const { doc, lib, id } = lab,
    a = harness(lab, 'annotate')
  const front = required(doc.sources.find((s) => s.view === 'bare')).id,
    back = required(doc.sources.find((s) => s.view === 'back')).id
  const sample = { x: 25, y: 17, w: 2.6, h: 1.4 }
  assert.equal(a.has('geometry_push'), false)
  assert.equal(harness(lab, 'stock').has('geometry_annotate'), false)
  assert.equal(harness(lab, 'model').has('geometry_lock'), false)
  for (const source of [front, back]) {
    const box = pixelBox({ ...sample, side: source === back ? 'back' : 'front' })
    const result = await a.geometry_project({ source, boxes: [box] })
    for (const k of ['x', 'y', 'w', 'h'] as const) assert.equal(required(result.boxes[0])[k], sample[k])
  }
  const photo = await a.geometry_photo({ source: front, box: [100, 100, 800, 440], pixels: 400 })
  assert.ok(Buffer.isBuffer(photo.image) && photo.image.length > 450)
  const scan = await a.geometry_scan({ source: front, threshold: 237, polarity: 'light', minArea: 50 })
  assert.ok(scan.candidates.length >= 4)
  const { stamp } = await a.geometry_state()
  const request = sites(doc)
  await assert.rejects(a.geometry_project({ source: back, boxes: [[1800, 200, 22, 88]] }), /范围/)
  await assert.rejects(
    a.geometry_annotate({ expected: stamp, parts: [{ ...request.parts[0], level: 'unknown' }] }),
    /缺乏|待查|不明/,
  )
  await assert.rejects(
    a.geometry_annotate({ expected: stamp, parts: [{ ...request.parts[2], side: 'back' }] }),
    /面/,
  )
  assert.equal((await a.geometry_state()).stamp, stamp)
  const saved = await a.geometry_annotate({ expected: stamp, ...request })
  assert.notEqual(saved.stamp, stamp)
  await assert.rejects(a.geometry_annotate({ expected: stamp, ...request }), /变化|更新|过期/)
  const state = geometryResult(lib, id, 'annotate')
  assert.ok(state.ok, JSON.stringify(state.issues))
  assert.equal(state.metrics.sourceBoxes, 18)
  assert.equal(state.metrics.zones, 4)
  assert.equal(geometryResult(lib, id, 'stock').ok, false)
})

test('incremental assembly, public model lock, holes, print and independently replayed certificate', async (t) => {
  const lab = await demo()
  t.after(() => lab.dispose())
  const { doc, lib, id } = lab,
    a = harness(lab, 'annotate'),
    record = await common(lib)
  const order = await a.geometry_annotate({ expected: (await a.geometry_state()).stamp, ...sites(doc) })
  const s = harness(lab, 'stock')
  assert.ok(
    required((await s.geometry_candidates({ ids: ['C1'] })).items[0]).matches.some(
      (p) => p.key === record.key,
    ),
  )
  const items = doc.bom.parts.map((p) => ({
    owner: p.id,
    note: '已比对夹具坐标、端部与实物尺寸',
    ...(p.kind === 'passive' ? { mode: 'library', key: record.key, pins: 2 } : { mode: 'custom' }),
  }))
  await assert.rejects(
    s.geometry_lock({ expected: order.stamp, items: [{ ...items.at(-1), pins: 3 }] }),
    /针数|引脚/,
  )
  const lock = await s.geometry_lock({ expected: order.stamp, items })
  assert.equal(geometryResult(lib, id, 'stock').metrics.library, 12)
  const frames: { meta: Awaited<ReturnType<typeof inspectModel>>; parts: FramePart[] }[] = []
  const frame = async (bytes: Buffer, parts: FramePart[], label?: string) => {
    assert.ok(label && parts.every((p) => p.physical))
    frames.push({ meta: await inspectModel(bytes), parts })
  }
  let m = harness(lab, 'model', frame)
  await assert.rejects(m.geometry_commit({ expected: lock.stamp }), /缺|预览|补齐/)
  assert.throws(() =>
    m.geometry_define({ expected: lock.stamp, groups: [custom('PCB', [{ type: 'box', run: 'untrusted' }])] }),
  )
  await assert.rejects(
    m.geometry_define({ expected: lock.stamp, groups: [custom('C1', [{ type: 'box' }])] }),
    /公共|锁/,
  )
  const b = await m.geometry_define({ expected: lock.stamp, groups: [custom('PCB', [{ type: 'plate' }])] })
  await assert.rejects(m.geometry_push({ expected: b.stamp, ids: ['PCB'], label: '孔位阻塞' }), /孔|受阻/)
  assert.equal(frames.length, 0)
  const repaired = await m.geometry_define({ expected: b.stamp, groups: [baseGroup(doc)] })
  const partial = await m.geometry_push({
    expected: repaired.stamp,
    ids: ['PCB', 'C1'],
    label: '部分装配检查',
  })
  assert.equal(required(frames[0]).parts.length, 2)
  assert.ok(Buffer.isBuffer(partial.image) && partial.image.length > 1024)
  await assert.rejects(m.geometry_commit({ expected: partial.stamp }), /缺|预览|补齐/)
  m = harness(lab, 'model', frame)
  const next = await m.geometry_define({ expected: partial.stamp, groups: mockDesign(doc) })
  assert.equal(frames.length, 1)
  assert.equal(geometryResult(lib, id, 'model').metrics.defined, 6)
  const all = await m.geometry_push({ expected: next.stamp, label: '校验夹具全装配' })
  assert.equal(required(frames[1]).parts.length, 18)
  assert.deepEqual(all.warnings, [])
  assert.ok(Buffer.isBuffer(all.image) && all.image.length > 4096)
  const checked = await m.geometry_commit({ expected: all.stamp })
  assert.ok(checked.asset)
  const current = lib.read(id).doc,
    review = geometryResult(lib, id, 'model')
  assert.ok(review.ok, JSON.stringify(review.issues))
  assert.equal(review.metrics.printed, 1)
  assert.equal(review.metrics.library, 12)
  assert.equal(current.approval, null)
  assert.deepEqual(geometryDistributionIssues(lib, current), [])
  assert.ok((await verifyGeometryReceipt(lib, current)).ok)
  const forged = structuredClone(current)
  assert.ok(forged.bom.parts[0] != null)
  const sourceBox = required(forged.bom.parts[0].sourceBox)
  sourceBox[0] = required(sourceBox[0]) + 1
  assert.ok(geometryDistributionIssues(lib, forged).length)
  assert.equal((await verifyGeometryReceipt(lib, forged)).ok, false)
  assert.ok(current.model?.geometry != null)
  const witness = z
    .looseObject({ metrics: z.looseObject({ library: z.number() }) })
    .parse(lib.data(current.model.geometry))
  witness.metrics.library++
  const tampered = lib.putJSON(witness)
  await assert.rejects(lab.edit('model', { geometry: tampered }, lib.get(current.model.hash)))
  assert.equal(required(lib.read(id).doc.model).geometry, current.model.geometry)
  const { measure } = await import('../engine/crew/review/measure.ts')
  const observed = await measure(lib, current, undefined)
  assert.deepEqual(observed.issues, [])
  const geometry = required(observed.metrics.geometry)
  assert.ok('contacts' in geometry)
  assert.equal(geometry.contacts, 128)
  assert.equal(observed.metrics.zones.blocked, 0)
  assert.ok(observed.metrics.materials.bump >= 2)
  await m.geometry_push({ expected: checked.stamp, ids: ['C1'], label: '已检入后的局部复核' })
  assert.ok(geometryResult(lib, id, 'model').ok)
  lib.cache('crew/geometry/1/' + id, null)
  const cold = geometryResult(lib, id, 'model')
  assert.ok(cold.ok, JSON.stringify(cold.issues))
  assert.equal(cold.metrics.defined, 6)
  assert.equal(cold.metrics.asset, checked.asset)
})

test('CEM 5.0 card edge survives library approval, pose lock and glTF round trip', async (t) => {
  const lab = await demo()
  t.after(() => lab.dispose())
  const { lib } = lab
  const { standardTools, guardStandard } = await import('../engine/production/standards.ts')
  const { preview, register } = await import('../engine/stock/registry.ts')
  const { bindEntries } = await import('../engine/stock/bindings.ts')
  const { lock, checkLocks } = await import('../engine/crew/geometry/stock.ts')
  const { build } = await import('../engine/crew/geometry/build.ts')
  const { inspectAssembly } = await import('../engine/crew/geometry/metrology.ts')
  const { readGLB, io } = await import('../engine/stock/shape.ts')
  const job = 'crew-cem',
    calls = new FixtureTools()
  standardTools(lib, { allowWrite: true }, calls.tool, job)
  const created = await calls.method(
    'model_standard_generate',
    z.object({ ticket: z.string(), sha256: z.string() }),
  )({ id: 'pcie-x16' })
  await preview(lib, job, created.ticket)
  const args = {
    ticket: created.ticket,
    expected: created.sha256,
    review: 'CEM 5.0 · 164 个触点、同长触片、对齐与板厚',
  }
  await guardStandard(lib, job, args)
  const el = register(lib, job, args)
  const p = samplePart('EDGE', {
    name: 'CEM · A/B',
    x: 42.15,
    y: 3.5,
    z: 0,
    w: 84.3,
    h: 7,
    d: 1.57,
    side: 'front',
    angle: 0,
    kind: 'contact',
    material: 'gold',
    physical: true,
    level: 'observed',
  })
  const doc = {
    ...lab.doc,
    identity: { ...lab.doc.identity, width: 84.3, height: 7, depth: 1.57 },
    bom: { parts: [p], zones: [], exemptions: [] },
    board: { ...lab.doc.board, mode: 'absent' },
  }
  const recipe: LockedRecipe = { choices: [], zones: [], groups: [] }
  const item: GeometryItem = {
    owner: p.id,
    mode: 'library',
    key: el.key,
    pitch: 1,
    pins: 164,
    footprint: el.footprint,
    note: 'CEM 5.0 参考尺寸和 A/B 正面',
  }
  assert.throws(
    () => lock(lib, doc, recipe, { expected: 'fixture', items: [{ ...item, pitch: 0.8 }] }),
    /节距/,
  )
  assert.throws(() => lock(lib, doc, recipe, { expected: 'fixture', items: [{ ...item, turn: 90 }] }), /尺寸/)
  const { entries } = lock(lib, doc, recipe, { expected: 'fixture', items: [item] })
  bindEntries(lib, doc, entries)
  checkLocks(lib, doc, recipe.choices)
  const bytes = await build(lib, doc, recipe, [p])
  const sample = await inspectAssembly(lib, doc, recipe, bytes, [p], true)
  assert.ok(sample.metrics.rays > 2000)
  assert.equal(sample.metrics.contacts, 164)
  assert.equal(sample.metrics.library, 1)
  assert.ok(sample.tests[0] != null)
  assert.equal(required(sample.tests[0].gauge).id, 'pcie-x16')
  const mod = await readGLB(bytes)
  const mesh = required(mod.scene.listChildren()[0]?.getMesh(), 'Missing assembled slot')
  const material = required(mesh.listPrimitives()[0]?.getMaterial(), 'Missing slot material')
  material.setRoughnessFactor(0.001)
  const changed = Buffer.from(await io().writeBinary(mod.doc))
  await assert.rejects(inspectAssembly(lib, doc, recipe, changed, [p], true), /材质/)
})

test('bounded procedural shapes have closed extents, usable normals and no unsupported geometry fields', async (_t) => {
  const { makeSolid, validateSegment } = await import('../engine/crew/geometry/solids.ts')
  const doc = sampleProject('solid', 'solid')
  const p = samplePart('A', { w: 10, h: 10, d: 10 })
  const square = (z: number): Vector[] => [
    [-3, -3, z],
    [3, -3, z],
    [3, 3, z],
    [-3, 3, z],
  ]
  const shapes: Shape[] = [
    { type: 'box', bevel: 0.18 },
    {
      type: 'plate',
      bevel: 0.18,
      corner: 1,
      holes: [
        { kind: 'round', r: 1, xy: [-2, 0] },
        { kind: 'slot', width: 1.5, height: 4.5, xy: [2, 1] },
      ],
    },
    {
      type: 'cylinder',
      bevel: 0.12,
      holes: [
        {
          kind: 'polygon',
          outline: [
            [-1, -1],
            [0, 1],
            [1, -1],
          ],
        },
      ],
    },
    { type: 'loft', sections: [square(-1.5), square(1.5)] },
    {
      type: 'lathe',
      outline: [
        [1, -1],
        [2, -1],
        [2, 1],
        [1, 1],
      ],
    },
    {
      type: 'sweep',
      radius: 0.3,
      path: [
        [-3, 0, 0],
        [0, 0, 0],
        [2, 1, 0],
      ],
    },
    { type: 'sphere' },
  ]
  for (const s of shapes) {
    assert.ok(validateSegment(doc, p, s) > 0)
    const m = makeSolid(doc, p, s)
    for (const key of ['position', 'normal', 'uv']) {
      const field = m.getAttribute(key)
      assert.ok(field.count > 8 && field.array.every(Number.isFinite), s.type + ' / ' + key)
    }
    const n = m.getAttribute('normal')
    for (let j = 0; j < n.count; j++)
      assert.ok(Math.abs(Math.hypot(n.getX(j), n.getY(j), n.getZ(j)) - 1) < 0.0001, s.type + ' normal')
    m.dispose()
  }
  assert.throws(() => validateSegment(doc, p, { type: 'sphere', holes: [] }), /不使用/)
  assert.throws(
    () => makeSolid(doc, p, { type: 'plate', holes: [{ kind: 'round', r: 2, xy: [4, 4] }] }),
    /边界/,
  )
  assert.throws(
    () =>
      makeSolid(doc, p, {
        type: 'plate',
        holes: [
          { kind: 'round', r: 2 },
          { kind: 'round', r: 2.1 },
        ],
      }),
    /覆盖/,
  )
  assert.throws(
    () =>
      makeSolid(doc, p, {
        type: 'plate',
        outline: [
          [0, 0],
          [1, 1],
          [0, 1],
          [1, 0],
        ],
      }),
    /退化|自交/,
  )
})

test('point evidence, reverse projection, rejected claims and incremental repair keep other groups intact', async (t) => {
  const lab = await demo()
  t.after(() => lab.dispose())
  const { doc, lib, id } = lab
  const a = harness(lab, 'annotate')
  const front = required(doc.sources.find((s) => s.view === 'bare')).id,
    back = required(doc.sources.find((s) => s.view === 'back')).id
  const row = (await a.geometry_sites({ source: front, refs: ['C1'] })).sites[0]
  assert.ok(row)
  assert.deepEqual(row.px, [558, 396])
  assert.deepEqual(row.mm, [25, 17])
  assert.equal(row.pins, 2)
  assert.equal(row.status, 'part')
  await assert.rejects(a.geometry_sites({ source: back, refs: ['C1'] }), /面别/)
  assert.equal(required((await a.geometry_sites({ source: back, refs: ['U2'] })).sites[0]).side, 'back')
  const start = (await a.geometry_state()).stamp
  await assert.rejects(
    a.geometry_reconcile({
      expected: start,
      refs: ['C1'],
      source: front,
      box: [0, 0, 40, 40],
      kind: 'empty',
      note: '合成场景错误取景框',
    }),
    /未覆盖/,
  )
  await assert.rejects(
    a.geometry_reconcile({
      expected: start,
      refs: ['C1'],
      source: front,
      box: row.crop,
      kind: 'empty',
      note: '合成场景重复判定',
    }),
    /已关联/,
  )
  const stock = await common(lib)
  const manifest = sites(doc)
  const b = await a.geometry_annotate({ expected: start, ...manifest })
  const s = harness(lab, 'stock')
  const items = doc.bom.parts.map((p) => ({
    owner: p.id,
    note: '校验演练复核封装位置',
    ...(p.kind === 'passive' ? { mode: 'library', key: stock.key, pins: 2 } : { mode: 'custom' }),
  }))
  const lock = await s.geometry_lock({ expected: b.stamp, items })
  const m = harness(lab, 'model')
  const groups = [baseGroup(doc), ...mockDesign(doc)]
  const first = await m.geometry_define({ expected: lock.stamp, groups })
  assert.equal(first.metrics.defined, 6)
  const z = manifest.zones[0]
  const second = await a.geometry_annotate({
    expected: first.stamp,
    zones: [{ ...z, detail: '合成校验场景，重新研判机械孔边缘' }],
  })
  const changed = geometryResult(lib, id, 'model')
  assert.equal(changed.metrics.defined, 5)
  assert.deepEqual(changed.metrics.missing, ['PCB'])
  assert.equal(changed.metrics.library, 12)
  await assert.rejects(m.geometry_define({ expected: first.stamp, groups }), /变化|更新/)
  const edited = manifest.parts.find((p) => p.id === 'C1')
  const third = await a.geometry_annotate({
    expected: second.stamp,
    parts: [{ ...edited, detail: '以重新核对的实物为准' }],
  })
  const reported = geometryResult(lib, id, 'model')
  assert.equal(reported.metrics.library, 11)
  assert.equal(required(reported.metrics.rework[0]).role, 'stock')
  assert.deepEqual(geometryResult(lib, id, 'stock').metrics.missing, ['C1'])
  const fixed = await s.geometry_lock({ expected: third.stamp, items: [items.find((q) => q.owner === 'C1')] })
  assert.equal(fixed.metrics.library, 12)
  assert.equal(fixed.metrics.defined, 5)
  const update = await a.geometry_annotate({ expected: fixed.stamp, remove: ['C12'] })
  assert.ok(update.issues.length)
  assert.equal(required(geometryResult(lib, id, 'stock').metrics.rework[0]).role, 'annotate')
  const pending = await a.geometry_sites({ source: front })
  assert.equal(pending.sites.length, 1)
  assert.equal(required(pending.sites[0]).ref, 'C12')
  await assert.rejects(
    a.geometry_reconcile({
      expected: update.stamp,
      refs: ['C12'],
      source: front,
      box: row.crop,
      kind: 'empty',
      note: '错误位号区域',
    }),
    /未覆盖/,
  )
})

test('coincident probes on one conductive contact cause stock rework without emitting a frame', async (t) => {
  const lab = await demo()
  t.after(() => lab.dispose())
  const { doc, id, lib } = lab,
    approved = await common(lib)
  const a = harness(lab, 'annotate')
  const order = await a.geometry_annotate({ expected: (await a.geometry_state()).stamp, ...sites(doc) })
  const s = harness(lab, 'stock')
  const items: GeometryItem[] = doc.bom.parts.map((p) => ({
    owner: p.id,
    note: '合成夹具的尺寸与端部定位',
    ...(p.kind === 'passive' ? { mode: 'library', key: approved.key, pins: 2 } : { mode: 'custom' }),
  }))
  const first = items.find((q) => q.owner === 'C1')
  assert.ok(first != null)
  first.probes = [
    { at: [24, 17, -0.5], to: [24, 17, -2.3], number: 1, expect: 'conductor' },
    { at: [24, 17, -0.8], to: [24, 17, -2.3], number: 2, expect: 'conductor' },
  ]
  const lock = await s.geometry_lock({ expected: order.stamp, items })
  const m = harness(lab, 'model')
  await assert.rejects(m.geometry_push({ expected: lock.stamp, ids: ['C1'], label: '重合端部' }), /同一位置/)
  const state = geometryResult(lib, id, 'model')
  assert.equal(required(state.metrics.rework[0]).role, 'stock')
  assert.equal(state.metrics.previewGroups, 0)
  first.probes[1] = { at: [26, 17, -0.8], to: [26, 17, -2.3], number: 2, expect: 'conductor' }
  const repaired = await s.geometry_lock({ expected: lock.stamp, items: [first] })
  let frames = 0
  const snap = await harness(lab, 'model', () => {
    frames++
  }).geometry_push({ expected: repaired.stamp, ids: ['C1'], label: '独立端部' })
  assert.equal(frames, 1)
  assert.equal(snap.metrics.contacts, 2)
  assert.equal(snap.metrics.rays, 5)
  assert.equal(geometryResult(lib, id, 'model').metrics.rework.length, 0)
})

test('oblique photo extents invert only for constrained orientations, masks are not inferred at 45 degrees', async (t) => {
  const lab = await demo()
  t.after(() => lab.dispose())
  const { doc, lib, id } = lab,
    a = harness(lab, 'annotate')
  const site = {
    id: 'R45',
    name: '配准比例测试',
    source: required(doc.sources.find((v) => v.view === 'bare')).id,
    kind: 'other',
    material: 'resin',
    z: 0.1,
    d: 0.5,
    detail: '合成的旋转投影，仅供误差测试',
  }
  const project = (deg: number) => {
    const r = (deg * Math.PI) / 180
    return pixelBox({
      x: 24,
      y: 45,
      w: 5 * Math.cos(r) + 1.5 * Math.sin(r),
      h: 5 * Math.sin(r) + 1.5 * Math.cos(r),
    })
  }
  const stamp = (await a.geometry_state()).stamp
  await assert.rejects(
    a.geometry_annotate({ expected: stamp, parts: [{ ...site, angle: 45, box: project(45) }] }),
    /45/,
  )
  const marked = await a.geometry_annotate({
    expected: stamp,
    parts: [{ ...site, angle: 45, box: project(45), w: 5, h: 1.5 }],
  })
  const { stamp: next } = await a.geometry_annotate({
    expected: marked.stamp,
    parts: [{ ...site, angle: 30, box: project(30) }],
  })
  const p = lib.read(id).doc.bom.parts.find((q) => q.id === site.id)
  assert.ok(p != null)
  assert.ok(Math.abs(p.w - 5) < 0.0002 && Math.abs(p.h - 1.5) < 0.0002)
  await assert.rejects(
    a.geometry_annotate({ expected: next, parts: [{ ...site, angle: 30, box: project(30), w: 8, h: 2 }] }),
    /实拍框/,
  )
})

test('per-instance TrueType overlay leaves identical neighbouring stock meshes untouched', async (t) => {
  const lab = await demo()
  t.after(() => lab.dispose())
  const { lib, id, doc } = lab,
    a = harness(lab, 'annotate'),
    record = await common(lib)
  const manifest = sites(doc)
  // Synthetic glyph exercises the binding only; no real product or source.
  const c = manifest.parts.find((q) => q.id === 'C1')
  assert.ok(c != null)
  c.marking = '04'
  const written = await a.geometry_annotate({ expected: (await a.geometry_state()).stamp, ...manifest })
  const items = doc.bom.parts.map((p) => ({
    owner: p.id,
    note: '标记层合成校验',
    ...(p.kind === 'passive' ? { mode: 'library', key: record.key, pins: 2 } : { mode: 'custom' }),
  }))
  const locked = await harness(lab, 'stock').geometry_lock({ expected: written.stamp, items })
  let bytes: Buffer | undefined
  const m = harness(lab, 'model', async (b) => {
    bytes = b
  })
  const reading = await m.geometry_surface({
    owner: 'C1',
    points: [
      [0, 0],
      [0.3, 0.1],
      [8, 0],
    ],
  })
  const textAt = required(reading.points[0]?.textAt)
  assert.ok(Math.abs(required(textAt[2]) - 0.44556) < 0.00003)
  assert.equal(required(reading.points[2]).z, null)
  assert.equal(reading.stamp, locked.stamp)
  const surface = {
    type: 'text',
    size: [1.1, 0.5, 0.005],
    at: textAt,
    text: { label: '04', source: c.source, box: c.box, family: 'condensed' },
  }
  await assert.rejects(
    m.geometry_define({ expected: locked.stamp, groups: [custom('C2', [surface])] }),
    /标记/,
  )
  const invalid = await m.geometry_define({
    expected: locked.stamp,
    groups: [custom('C1', [{ ...surface, at: [0, 0, 0.51] }])],
  })
  await assert.rejects(
    m.geometry_push({ expected: invalid.stamp, ids: ['C1'], label: '错误悬空间距' }),
    /未平贴/,
  )
  assert.equal(bytes, undefined)
  const groups = [baseGroup(doc), ...mockDesign(doc), custom('C1', [surface])]
  const saved = await m.geometry_define({ expected: invalid.stamp, groups })
  const hole = await m.geometry_surface({
    owner: 'PCB',
    points: [
      [-39, -22],
      [0, 0],
    ],
  })
  assert.equal(required(hole.points[0]).z, null)
  assert.equal(required(hole.points[1]).z, 0.8)
  assert.equal(bytes, undefined)
  const frame = await m.geometry_push({ expected: saved.stamp, label: '独立印字与完整实体' })
  assert.equal(frame.metrics.overprints, 1)
  assert.equal(frame.metrics.printed, 2)
  assert.equal(frame.metrics.library, 12)
  const { readGLB } = await import('../engine/stock/shape.ts')
  const nodes = (await readGLB(required(bytes))).scene.listChildren()
  const c1 = nodes.find((x) => x.getName() === 'C1'),
    c2 = nodes.find((x) => x.getName() === 'C2')
  assert.ok(c1 != null)
  assert.ok(c2 != null)
  const front = required(c1.getMesh()).listPrimitives(),
    regular = required(c2.getMesh()).listPrimitives()
  assert.equal(front.length, regular.length + 1)
  assert.equal(c1.getExtras().stockModel, c2.getExtras().stockModel)
  assert.equal(required(required(front.at(-1)).getMaterial()).getName(), 'verified-print')
  for (let i = 0; i < regular.length; i++) {
    assert.ok(front[i] != null)
    assert.ok(regular[i] != null)
    assert.equal(required(front[i]).getMaterial(), required(regular[i]).getMaterial())
    assert.equal(required(front[i]).getAttribute('POSITION'), required(regular[i]).getAttribute('POSITION'))
  }
  const imported = await m.geometry_commit({ expected: frame.stamp })
  assert.ok(imported.ok, JSON.stringify(imported.issues))
  const state = geometryResult(lib, id, 'model')
  assert.equal(state.metrics.overprints, 1)
  const removed = await m.geometry_define({ expected: imported.stamp, groups: [], remove: ['C1'] })
  assert.equal(removed.metrics.overprints, 0)
  assert.equal(removed.metrics.library, 12)
  assert.equal(removed.metrics.geometryImported, false)
})
