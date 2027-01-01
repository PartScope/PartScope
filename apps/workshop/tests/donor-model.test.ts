import { sampleJob, sampleOrder } from './crew-fixtures.ts'
import type { DonorStock } from '../engine/crew/donor/model-plan.ts'
import type { Node } from '@gltf-transform/core'
import { z } from 'zod'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { temporary } from './support.ts'
import { donorFixture } from './donor-model-fixture.ts'
import { Library } from '../engine/library.ts'
import { readGLB } from '../engine/stock/shape.ts'
import { writeAssembly } from '../engine/crew/geometry/build.ts'
import { preparePackage, verifyPackage } from '../engine/crew/donor/package.ts'
import { sha, hash } from '../engine/util.ts'
import { donorPlan } from '../engine/crew/donor/model-plan.ts'
import { gaugeDonor } from '../engine/crew/donor/model-gauge.ts'
import { composeDonor, donorPicture } from '../engine/crew/donor/model-compose.ts'
import {
  donorModelTools,
  donorModelResult,
  verifyDonorModel,
  donorModelFrame,
} from '../engine/crew/donor/model.ts'

test('isolated overlay preserves original hardware, replays all placements and exposes removable covers', async () => {
  const { original, stock } = await donorFixture()
  const exterior = sha(original.bytes),
    bill = hash(original.bp)
  const first = await composeDonor(original, stock),
    second = await composeDonor(original, stock)
  assert.equal(first.receipt.asset, second.receipt.asset)
  assert.equal(hash(first.receipt), hash(second.receipt))
  assert.equal(first.receipt.probes.length, 2)
  assert.deepEqual(first.receipt.banks, { front: [69, 75], back: [75, 69] })
  assert.equal(first.receipt.contacts, 288)
  assert.ok(first.receipt.rays > 5000 && first.receipt.seamRays >= 22)
  assert.ok(first.receipt.placements.every((q) => q.foot > 0 && q.seat > 0))
  assert.deepEqual(
    first.receipt.placements.map((p) => p.angle),
    [0, 90, -11],
  )
  const { scene } = await readGLB(first.bytes)
  const all = scene.listChildren(),
    get = (id: string) => required(all.find((q) => q.getName() === id))
  const provenance = (node: Node) => z.record(z.string(), z.unknown()).parse(node.getExtras().source)
  assert.equal(all.length, 10)
  assert.equal(required(get('DNR_T1').getMesh()), required(get('DNR_T2').getMesh()))
  assert.equal(provenance(get('EDGE_PCB')).kind, 'donor-overlay')
  for (const p of all.filter((n) => n.getName().startsWith('DNR_'))) {
    assert.equal(provenance(p).level, 'inferred')
    assert.deepEqual(p.getScale(), [1, 1, 1])
  }
  assert.ok(stock.locks[0] != null)
  assert.equal(provenance(get('DNR_T1')).stockModel, stock.locks[0].model)
  const layers = Object.fromEntries(first.parts.map((p) => [p.id, p.explode]))
  assert.notDeepEqual(layers['sample-cover'], layers['sample-prism'])
  assert.ok(required(layers['sample-cover'])[2] > required(layers['sample-prism'])[2])
  assert.ok(required(layers.DNR_T1)[2] < 0)
  assert.deepEqual(layers.DNR_PCB, layers.EDGE)
  assert.deepEqual(layers.EDGE_LEFT, layers.EDGE)
  assert.ok(first.parts.every((p) => !('marking' in p && p.marking)))
  const seen = new Set<string>()
  for (const view of ['back', 'front', 'explode']) {
    const image = await donorPicture(first, view)
    assert.ok(image.length > 2000)
    seen.add(sha(image))
  }
  assert.equal(seen.size, 3)
  const spaced = await composeDonor(original, stock, 22)
  assert.equal(first.receipt.asset, spaced.receipt.asset)
  assert.notEqual(first.receipt.partsDigest, spaced.receipt.partsDigest)
  assert.equal(sha(original.bytes), exterior)
  assert.equal(hash(original.bp), bill)
})
test('neutral stock profiles retain real two-ended materials and proper seating, without adding hidden die or labels', async (t) => {
  const tmp = temporary('donor-shape'),
    lib = new Library(tmp.dir)
  t.after(() => {
    lib.close()
    tmp.dispose()
  })
  const { original, stock } = await donorFixture()
  const sample = required(stock.parts[0]),
    z = stock.frame.seatZ
  stock.parts = []
  stock.locks = []
  stock.bytes.clear()
  const set = [
    ['dram', 10, 9, 0.92],
    ['pmic', 4.6, 6, 0.92],
    ['inductor', 2, 2.3, 1.05],
    ['resistor', 0.54, 0.27, 0.19],
    ['capacitor', 0.37, 0.82, 0.23],
    ['passive', 3.4, 1.39, 0.72],
    ['testpoint', 0.37, 0.37, 0.025],
    ['pad', 0.63, 1.53, 0.022],
    ['led', 2.2, 1.7, 0.58],
  ] as const
  for (const [i, [category, w, h, d]] of set.entries()) {
    assert.ok(d != null)
    const p = {
      ...sample,
      id: 'X' + i,
      name: '合成外形 ' + i,
      category,
      w,
      h,
      d,
      shape: category === 'testpoint' ? 'circle' : 'rect',
      material: category === 'testpoint' ? 'gold' : 'resin',
      z: z - d / 2,
      x: 12 + i * 12,
      y: i % 2 ? 32 : 23,
      angle: i % 3 ? 90 : 0,
    }
    const r = await preparePackage(lib, 'fixture-packages', { members: [p], w, h, thickness: [d, d] }, d)
    p.stockKey = r.key
    p.stockModel = r.model
    const bytes = await verifyPackage(lib, r, p)
    stock.parts.push(p)
    stock.locks.push(r)
    stock.bytes.set(r.key, bytes)
  }
  const a = await composeDonor(original, stock)
  assert.equal(a.receipt.placements.length, set.length)
  assert.ok(a.receipt.placements.every((x) => x.seat > 0))
  assert.deepEqual(
    a.receipt.placements.slice(3, 6).map((x) => x.tips),
    [2, 2, 2],
  )
  const { scene } = await readGLB(a.bytes)
  const tank = scene.listChildren().find((n) => n.getName() === 'DNR_X4')
  assert.ok(tank != null)
  assert.ok(required(tank.getMesh()).listPrimitives().length >= 2)
  assert.ok(
    a.parts
      .filter((p) => p.id.startsWith('DNR_'))
      .every((p) => p.level === 'inferred' && !('marking' in p && p.marking)),
  )
})

test('different exterior, misplaced or missing holes, unrelated inventory, interference and unverified placements stop before composition', async () => {
  const { original, stock } = await donorFixture()
  const corrupt = (
    edit: (stock: DonorStock, part: DonorStock['parts'][number]) => unknown,
    pattern: RegExp,
  ) => {
    const q = { ...structuredClone(stock), bytes: new Map(stock.bytes) }
    edit(q, required(q.parts[0]))
    assert.throws(() => donorPlan(original.bp, q), pattern)
  }
  corrupt((q) => (q.frame.prefab = sha('substitute')), /版次/)
  corrupt((q) => q.zones.splice(0, 1), /定位孔/)
  corrupt((q) => (required(q.zones.find((t) => t.kind === 'bore')).x += 0.57), /定位孔/)
  corrupt((q) => (required(q.parts[0]).w *= 1.1), /尺寸/)
  corrupt((q, p) => (p.z += 0.012), /高度/)
  corrupt((q, p) => (p.level = 'verified'), /原件/)
  corrupt((q, p) => Reflect.set(p, 'sourceBox', null), /定位框/)
  corrupt((q, p) => {
    const other = required(q.parts[1])
    other.x = p.x
    other.y = p.y
  }, /干涉/)
  corrupt((q, p) => (p.y = q.frame.bottom - 4), /保留区/)
  corrupt((q, p) => (p.stockModel = 'wrong'), /尺寸/)
  corrupt((q, p) => q.bytes.set(p.stockKey, Buffer.alloc(80)), /指纹/)
  const bad = structuredClone(original.bp)
  bad.edge.flip = false
  assert.throws(() => donorPlan(bad, stock), /方向/)
  assert.throws(() => donorPlan(original.bp, stock, 100), /拆分距离/)
})
test('an independently corrupted binary is rejected even with intact upstream entries', async () => {
  const { original, stock } = await donorFixture(),
    plan = donorPlan(original.bp, stock)
  const a = await composeDonor(original, stock)
  async function damage(id: string, edit: (node: Node) => unknown, pattern: RegExp) {
    const { doc, scene } = await readGLB(a.bytes),
      node = scene.listChildren().find((q) => q.getName() === id)
    edit(required(node))
    const bytes = await writeAssembly(doc)
    await assert.rejects(gaugeDonor(bytes, original, plan), pattern)
  }
  await damage('DNR_T1', (node) => node.setRotation([0, 0, 0, 1]), /落位或朝向/)
  await damage('DNR_T1', (node) => node.setScale([-1, 1, 1]), /缩放/)
  await damage(
    'DNR_T2',
    (node) => required(node.getMesh()?.listPrimitives()[0]?.getMaterial()).setRoughnessFactor(0.015),
    /材质/,
  )
  await damage(
    'DNR_T3',
    (node) => node.setExtras({ partscopeId: 'DNR_T3', source: { level: 'verified' } }),
    /来源/,
  )
  await damage('sample-cover', (node) => node.setTranslation([0.009, 0, 0]), /外观复用/)
  await damage('DNR_PCB', (node) => node.setTranslation([0, 0, 0]), /错位|闭合/)
})
test('a blank, unsigned or wrong-role call never reaches the preview writer or exposes a tool', async () => {
  const tmp = temporary('donor-empty'),
    lib = new Library(tmp.dir)
  try {
    const id = 'synthetic-coupon',
      grant = { id }
    const deny = () => assert.fail('unexpected write or tool')
    const order = sampleOrder(id, { key: 'job' })
    Reflect.set(order, 'donor', { grant })
    const ctx = { ...sampleJob(lib, id, 'model', { session: 's', order, tool: deny }), frame: deny }
    assert.throws(() => donorModelTools(ctx), /仅限/)
    assert.throws(() => donorModelTools({ ...ctx, role: 'donorModel' }), /授权/)
    assert.equal((await donorModelResult(lib, id, grant)).ok, false)
    assert.equal((await verifyDonorModel(lib, { id }, grant)).ok, false)
    await assert.rejects(donorModelFrame(lib, id, grant), /授权/)
  } finally {
    lib.close()
    tmp.dispose()
  }
})
