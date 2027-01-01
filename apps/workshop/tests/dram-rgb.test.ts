import type { Primitive } from '@gltf-transform/core'
import { zoneSchema } from '../engine/assembly.ts'
import type { Measurement } from '../engine/production/types.ts'
import { positionData, indexData, attribute } from '../engine/production/mesh.ts'
import { sampleSolid } from './solid-fixtures.ts'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readGLB } from '../engine/stock/shape.ts'
import { dramSolid } from '../engine/production/dram/index.ts'
import { sideEmitter } from '../engine/production/dram/radiator.ts'
import { carrierAsset, edgeAsset } from '../engine/production/dram/card.ts'
import { verifyInterfaces } from '../engine/production/gauges.ts'
const parts = async (bytes: Buffer) =>
  required(required((await readGLB(bytes)).scene.listChildren()[0]).getMesh()).listPrimitives()

test('real 44 mm spreader envelope preserves key, 288 contacts, variant bores and clips', async () => {
  const type = 'd5-udimm'
  const zones = [1.75, 131.6].map((x, i) =>
    zoneSchema.parse({ kind: 'bore', id: 'hole' + i, name: 'mount', x, y: 41.6, r: 0.75, z: 0, d: 1.27 }),
  )
  const board = await carrierAsset(type, {
    corner: 'round',
    holes: zones.map((z) => ({ x: z.x, y: z.y - 12.75, r: required(z.r) })),
  })
  const stock = await edgeAsset(type)
  const places: Measurement['places'] = []
  for (const [id, item, cy] of [
    ['board', board, 28.375],
    ['fingers', stock, 42.575],
  ] as const) {
    assert.ok(item != null)
    const primitives = (await parts(item.bytes)).map((p) => {
      const position = positionData(p).slice()
      for (let i = 1; i < position.length; i += 3) position[i] = required(position[i]) + (22 - cy) * 0.001
      return {
        position,
        index: indexData(p),
        color: required(p.getMaterial()).getBaseColorFactor(),
        metal: required(p.getMaterial()).getMetallicFactor(),
      }
    })
    places.push({ id, primitives })
  }
  const plan = {
    size: [133.35, 44] as [number, number],
    thickness: 1.27,
    assemblyDatum: 'envelope',
    zones,
    base: 'board',
    parts: [{ id: 'board', angle: 0, side: 'front', family: 'carrier', x: 66.675, y: 28.375 }],
    gauges: [{ id: 'edge', type, contacts: 288, pitch: 0.85, owner: 'fingers' }],
  }
  const check = () => {
    const report = verifyInterfaces({ size: [133.35, 44, 7.99], places }, plan, 0)[0]
    assert.ok(report && 'pins' in report)
    return report
  }
  assert.equal(check().contacts, 288)
  assert.equal(check().pins.length, 288)
  assert.ok(plan.parts[0] != null)
  plan.parts[0].y -= 0.2
  assert.throws(check, /下缘/)
  plan.parts[0].y += 0.2
  assert.ok(plan.zones[0] != null)
  plan.zones[0].y -= 1.1
  assert.throws(check)
})
test('opposite side LED bodies are mirror assemblies with distinct solder, carrier and aperture', async (t) => {
  for (const tilt of [0, 11, 56, -56]) {
    const { bytes, size } = await sideEmitter(tilt)
    const prim = await parts(bytes)
    assert.deepEqual(
      prim.map((q) => required(q.getMaterial()).getName()),
      ['ceramic carrier', 'LED cathode finish', 'solder', 'leadframe', 'LED aperture'],
    )
    assert.equal(
      prim.some((p) => required(p.getMaterial()).getBaseColorTexture()),
      false,
    )
    assert(Math.abs(required(size[2]) - 1.095) < 1e-4)
    if (Math.abs(tilt) === 56) {
      assert(Math.abs(required(size[0]) - 3.516) < 0.005)
      assert(Math.abs(required(size[1]) - 4.574) < 0.005)
    }
    const bounds = (m: Primitive | undefined) => {
      const p = attribute(required(m), 'POSITION')
      return [0, 1].map((j) => {
        const c = p.filter((_, i) => i % 3 === j)
        return (Math.max(...c) + Math.min(...c)) / 2
      })
    }
    const a = bounds(prim[4]),
      b = bounds(prim[0])
    assert(required(a[1]) > required(b[1]))
    if (tilt) assert((required(a[0]) - required(b[0])) * tilt > 0)
  }
  assert.throws(() => sideEmitter(undefined))
  await assert.rejects(dramSolid(sampleSolid(t, 'd5-flat-coil', {}, {}, { dram: { tilt: 15 } })), /倾斜角/)
})
test('light guide and blades use independent solids and reject unreviewed branding', async (t) => {
  const base = sampleSolid(t, 'd5-neo-shell', {}, { assemblyDatum: 'envelope', size: [133.35, 44] })
  const make = (design: string, kind: string, material: string, artwork = false) =>
    dramSolid({ ...base, f: { ...base.f, kind, material }, p: { ...base.p, design, artwork } })
  const shell = await make('d5-neo-shell', 'spreader', 'aluminium')
  const guide = await make('d5-neo-guide', 'guard', 'plastic')
  assert.deepEqual(
    shell.size.map((n) => +n.toFixed(3)),
    [128.82, 39, 1.687],
  )
  assert.deepEqual(guide.size, [126.844, 8.954, 4.27])
  const materials = (await parts(shell.bytes)).map((p) => required(p.getMaterial()).getName())
  assert.deepEqual(materials, ['diamond cut', 'white anodized', 'black fascia'])
  assert.deepEqual(
    (await parts(guide.bytes)).map((p) => required(p.getMaterial()).getName()),
    ['opal diffuser'],
  )
  await assert.rejects(make('d5-neo-shell', 'spreader', 'aluminium', true), /专用印刷/)
  base.ctx.plan.size[1] = 31.25
  await assert.rejects(make('d5-neo-guide', 'guard', 'plastic'), /44 mm/)
})
