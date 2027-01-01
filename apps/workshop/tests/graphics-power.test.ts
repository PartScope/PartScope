import type { Measurement } from '../engine/production/types.ts'
import type { Primitive, Mesh } from '@gltf-transform/core'
import { attribute } from '../engine/production/mesh.ts'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from 'three'
import { readGLB, io, normalizeGLB } from '../engine/stock/shape.ts'
import { inspectModel } from '../engine/glb.ts'
import { verifyInterfaces } from '../engine/production/gauges.ts'
import { worldGeometry } from '../engine/production/assembly.ts'
import {
  graphicsSolid,
  standards,
  headerPlacement,
  powerFootprint,
  validatePower12v2x6,
} from '../engine/production/graphics/index.ts'

const fixtures: Record<string, { bytes: Buffer }> = {}
for (const card of ['astral-5080', 'waterforce-5090']) {
  const measure = headerPlacement(card)
  const { id, version, center } = measure
  const profile = standards.find((p) => p.id === id)
  assert.ok(profile != null)
  const stock = await profile.make()
  fixtures[version] = stock
  test(id + ' · reloaded GLB, registration and projected drill fit', async () => {
    assert.ok(profile != null)
    assert.equal(profile.footprint, powerFootprint(version))
    assert.equal(profile.mount, 'tht')
    assert.deepEqual(stock.size, [18.85, 15.79, 14.43])
    assert.deepEqual(stock.datum, [0, -2.105, -4.035])
    assert.equal((await inspectModel(stock.bytes)).normalMissing, 0)
    const glb = await normalizeGLB(stock.bytes)
    const r = await profile.validate(glb.bytes)
    assert.ok('profile' in r)
    assert.equal(r.profile, version)
    assert.equal(r.contacts, 16)
    assert.ok(r.rays > 490)
    assert.equal(required(r.keys.find((k) => k.cut === 'square')).pin, 9)
    assert.deepEqual(
      r.keys.filter((k) => k.cut === 'upper-right').map((k) => k.pin),
      [2, 8],
    )
    assert.ok(r.pins.filter((p) => p.width === 0.64).every((p) => p.engagement === 4.45 && p.tip === 2.15))
    assert.ok(r.pins.filter((p) => p.width === 0.3).every((p) => p.engagement === 2.75 && p.tip === 1.7))
    assert.equal(measure.tabs.length, 2)
    for (const lead of [...measure.signals, ...measure.power]) {
      const measured: { x: number; tail: number; width: number } = required(
        r.pins.find((p) => p.pin === lead.pin),
      )
      assert.ok(Math.abs(measure.datum[0] + measured.x - lead.x) < 0.0001)
      assert.ok(Math.abs(measure.datum[1] + measured.tail - lead.y) < 0.0001)
      assert.ok(measured.width * Math.sqrt(2) < lead.bore)
    }
    const p = { design: 'power-12v2x6', graphics: { card, orientation: 'inverted' } }
    const f = { scope: 'common', ...profile }
    assert.ok((await graphicsSolid({ f, p })).bytes.equals(stock.bytes))
    await assert.rejects(
      graphicsSolid({
        f,
        p: {
          ...p,
          graphics: { card, version: version === 'covered' ? 'open' : 'covered', orientation: 'inverted' },
        },
      }),
      /不符/,
    )
    const opposite = standards.find((other) => other.id !== id)
    assert.ok(opposite != null)
    await assert.rejects(opposite.validate(stock.bytes), /版型/)
  })
  test(id + ' · offset assembly seat uses the same geometry gauge', async () => {
    const { scene } = await readGLB(stock.bytes)
    const [x, y, z] = center
    const offset = 1.4
    const mat = new Matrix4().makeTranslation((x - 172) * 0.001, (75 - y) * 0.001, (z - offset) * 0.001)
    const body = {
      id: 'header',
      primitives: required(required(scene.listChildren()[0]).getMesh())
        .listPrimitives()
        .map((p) => worldGeometry(p, mat)),
    }
    const model: Measurement = { size: [344, 150, 20], places: [body] }
    const part = { x, y, z, id: 'header', family: id, angle: '0', side: 'front' }
    const plan = {
      parts: [part],
      size: model.size,
      gauges: [{ type: id, id: 'g', owner: part.id, pitch: 3, contacts: 16 }],
    }
    const r = verifyInterfaces(model, plan, offset)[0]
    assert.ok(r && 'profile' in r)
    assert.equal(r.profile, version)
    const shifted = { ...plan, parts: [{ ...part, x: x + 0.09 }] }
    assert.throws(() => verifyInterfaces(model, shifted, offset), /12V-2x6/)
  })
}
async function change(name: string, edit: (primitive: Primitive, mesh: Mesh) => unknown) {
  const { doc, scene } = await readGLB(required(fixtures.open).bytes)
  const mesh = required(scene.listChildren()[0]).getMesh()
  assert.ok(mesh != null)
  const prim = mesh.listPrimitives().find((p) => required(p.getMaterial()).getName() === name)
  await edit(required(prim), mesh)
  return Buffer.from(await io().writeBinary(doc))
}
test('A legacy-length auxiliary contact, missing tab or exposed terminal fails inspection', async () => {
  const protruding = await change('pin', (p) => {
    const v = attribute(required(p), 'POSITION')
    for (let i = 0; i < v.length; i += 3)
      if (required(v[i + 2]) > 0.004) v[i + 1] = required(v[i + 1]) + 0.00074
  })
  await assert.rejects(validatePower12v2x6(protruding, 'open'), /针尖/)
  const hollow = await change('steel', (p, m) => m.removePrimitive(p))
  await assert.rejects(validatePower12v2x6(hollow, 'open'), /固持脚/)
  const wrong = await change('pin', (p) => required(required(p).getMaterial()).setMetallicFactor(0.12))
  await assert.rejects(validatePower12v2x6(wrong, 'open'), /端子缺失/)
})
