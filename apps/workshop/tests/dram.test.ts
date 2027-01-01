import { z } from 'zod'
import type { Measurement, GaugeFixture } from '../engine/production/types.ts'
import { positionData, indexData, attribute } from '../engine/production/mesh.ts'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readGLB } from '../engine/stock/shape.ts'
import { edgeAsset, carrierAsset } from '../engine/production/dram/card.ts'
import { verifyInterfaces } from '../engine/production/gauges.ts'
import { standards } from '../engine/production/dram/index.ts'
import { io } from '../engine/stock/shape.ts'

const edgeReadings = z.object({
  pins: z.array(z.object({ number: z.number(), face: z.number(), center: z.number() })),
  keys: z.array(z.object({ x: z.number() })),
  rays: z.number(),
})
const fixtures = [
  ['d5-udimm', 133.35, 31.25, 1.27, 288, 0.85, 29.825, 68.1, 75, 69],
  ['d4-udimm', 133.35, 31.25, 1.4, 288, 0.85, 29.84, 72.25, 77, 67],
  ['d5-sodimm', 69.6, 30, 1.2, 262, 0.5, 28.475, 33.55, 63, 68],
] as const
async function fixture(f: (typeof fixtures)[number]) {
  const [type, w, h, t, contacts, pitch, keyY] = f
  const places: Measurement['places'] = []
  for (const [id, item, cy] of [
    ['substrate', await carrierAsset(type), h / 2],
    ['contacts', await edgeAsset(type), keyY],
  ] as const) {
    const { scene } = await readGLB(item.bytes)
    const primitives = required(required(scene.listChildren()[0]).getMesh())
      .listPrimitives()
      .map((prim) => {
        const m = prim.getMaterial()
        const index = indexData(prim)
        const position = positionData(prim).slice()
        for (let j = 1; j < position.length; j += 3)
          position[j] = required(position[j]) + (h / 2 - cy) * 0.001
        assert.ok(m != null)
        return { position, index, color: m.getBaseColorFactor(), metal: m.getMetallicFactor() }
      })
    places.push({ id, primitives })
  }
  const model: Measurement = { size: [w, h, t], places }
  const plan: GaugeFixture = {
    size: [w, h],
    base: 'substrate',
    thickness: t,
    gauges: [{ id: 'edge', type, contacts, pitch, owner: 'contacts' }],
  }
  return {
    model,
    plan,
    check: () => {
      const out = verifyInterfaces(model, plan, 0)[0]
      assert.ok(out && 'pins' in out && 'keys' in out)
      return edgeReadings.parse(out)
    },
  }
}
test('standalone edge inserts fit the intended fixtures only', async () => {
  const cards = standards.filter((item) => !('group' in item) || item.group !== 'semiconductor')
  const samples = await Promise.all(cards.map((item) => item.make()))
  for (const [i, s] of cards.entries()) {
    assert.ok(samples[i] != null)
    const result = await s.validate(samples[i].bytes)
    assert.equal(result.contacts, s.pins)
    assert.deepEqual(samples[i].size, s.size)
    await assert.rejects(s.validate(required(samples[(i + 1) % samples.length]).bytes))
  }
})
test('82-ball A-die footprint has asymmetric missing columns and refuses a shifted post-reflow ball', async () => {
  const s = standards.find((item) => item.id === 'd5-fbga82')
  assert.ok(s && 'group' in s && s.group === 'semiconductor')
  const { bytes, size } = await s.make()
  assert.deepEqual(size, [9.5, 11, 0.9])
  const { contacts, rays, pins } = await s.validate(bytes)
  assert.equal(contacts, 82)
  assert.equal(rays, 246)
  assert.equal(pins.filter((p) => p.name.startsWith('A')).length, 8)
  assert.equal(pins.filter((p) => p.name.startsWith('B')).length, 6)
  assert.equal(
    pins.some((p) => p.name === 'A5' || p.name === 'B1' || p.name === 'N6'),
    false,
  )
  const { scene, doc } = await readGLB(bytes)
  const solder = required(required(scene.listChildren()[0]).getMesh())
    .listPrimitives()
    .find((p) => required(p.getMaterial()).getMetallicFactor() > 0.52)
  assert.ok(solder != null)
  const a = attribute(solder, 'POSITION')
  for (let j = 0; j < required(a).length; j += 3)
    if (required(required(a)[j]) < -0.0036 && required(required(a)[j + 1]) > 0.0044)
      a[j] = required(a[j]) + 0.000054
  await assert.rejects(s.validate(Buffer.from(await io().writeBinary(doc))), /球位偏移/)
})
for (const f of fixtures)
  test(f[0] + ' contacts and mechanical fit are measured on the reloaded paired GLB', async () => {
    const { check } = await fixture(f)
    const { pins, keys, rays } = check()
    assert.equal(pins.length, f[4])
    assert.equal(new Set(pins.map((p) => p.number)).size, f[4])
    assert.equal(required(keys[0]).x, f[7])
    for (const side of [1, -1]) {
      assert.equal(pins.filter((p) => p.face === side && p.center < required(f[7])).length, f[8])
      assert.equal(pins.filter((p) => p.face === side && p.center > required(f[7])).length, f[9])
    }
    if (f[0] === 'd5-sodimm')
      assert.ok(
        Math.abs(
          required(pins.find((p) => p.number === 2)).center -
            required(pins.find((p) => p.number === 1)).center -
            0.25,
        ) < 0.001,
      )
    assert.ok(rays > 2000)
  })
test('a bridge, a missing finger and a DDR4 key substituted for DDR5 fail', async () => {
  const { model, plan, check } = await fixture(fixtures[0])
  assert.ok(model.places[1] != null)
  const row = model.places[1].primitives[0],
    p = required(row).position
  assert.ok(row != null)
  const idx = row.index
  const x = p[0]
  assert.ok(x != null)
  p[0] = x + 0.00085
  assert.throws(check, /短接|镀层/)
  p[0] = x
  assert.ok(idx != null)
  row.index = idx.slice(0, idx.length / 2)
  assert.throws(check, /缺失/)
  row.index = idx
  assert.ok(plan.gauges[0] != null)
  plan.gauges[0].type = 'd4-udimm'
  plan.thickness = 1.4
  assert.throws(check, /边界|键槽/)
})
