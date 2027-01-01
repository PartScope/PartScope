import type { Primitive, Mesh } from '@gltf-transform/core'
import { attribute } from '../engine/production/mesh.ts'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { io, readGLB, normalizeGLB } from '../engine/stock/shape.ts'
import { inspectModel } from '../engine/glb.ts'
import {
  pcieX16,
  validatePcieX16,
  x16Pinout,
  x16Envelope,
  x16Origin,
  x16Footprint,
  graphicsSolid,
} from '../engine/production/graphics/index.ts'

const stock = await pcieX16()
async function edit(label: string, fn: (primitive: Primitive, mesh: Mesh) => unknown) {
  const { doc, scene } = await readGLB(stock.bytes)
  const mesh = required(scene.listChildren()[0]).getMesh()
  assert.ok(mesh != null)
  const prim = mesh.listPrimitives().find((p) => required(p.getMaterial()).getName() === label)
  assert.ok(prim)
  await fn(prim, mesh)
  return Buffer.from(await io().writeBinary(doc))
}
test('Reproducible common part, fully reloaded from its glTF payload', async () => {
  const family = { pins: 164, pitch: 1, size: [84.3, 7, 1.57], footprint: x16Footprint, scope: 'common' }
  const out = await graphicsSolid({ f: family, p: { design: 'pcie-x16' } })
  assert.ok(out.bytes.equals(stock.bytes))
  assert.deepEqual(out.size, x16Envelope)
  assert.deepEqual(out.datum, x16Origin)
  const glb = await inspectModel(out.bytes)
  assert.equal(glb.normalMissing, 0)
  assert.equal(glb.noPBR, 0)
  const { pins, thickness, contacts, pitch, keys, bevel, vias, rays } = await validatePcieX16(out.bytes)
  assert.deepEqual([contacts, pitch, pins.length, thickness, bevel], [164, 1, 164, 1.57, 20])
  assert.deepEqual(keys, [{ x: 12.15, width: 1.9, openTo: 7 }])
  assert.deepEqual(vias, { south: 70, north: 70, finishedBore: 0.2, barWidth: 0.71 })
  assert.ok(pins.every((p) => p.length === 3 && p.width === 0.6 && p.leading === 2.6))
  assert.ok(rays > 2000)
  const normalized = await normalizeGLB(stock.bytes)
  assert.equal((await validatePcieX16(normalized.bytes)).contacts, 164)
})
test('A and B card orientation, 16 differential pairs each, no legacy PRSNT short fingers', () => {
  assert.equal(new Set(x16Pinout.map((p) => p.number)).size, 164)
  const presence = x16Pinout
    .filter((p) => p.signal.startsWith('PRSNT'))
    .map((p) => p.number)
    .sort()
  assert.deepEqual(presence, ['A1', 'B17', 'B31', 'B48', 'B81'])
  for (const side of ['A', 'B']) {
    const row = x16Pinout.filter((p) => p.side === side)
    assert.ok(row[0] != null)
    assert.ok(row[10] != null)
    assert.ok(row[11] != null)
    assert.ok(row[81] != null)
    assert.deepEqual([row[0].x, row[10].x, row[11].x, row[81].x], [0.65, 10.65, 13.65, 83.65])
    for (let lane = 0; lane < 16; lane++) {
      const pair = row.filter((p) => p.lane === lane)
      assert.deepEqual(
        pair.map((p) => p.signal),
        ['p', 'n'].map((sign) => (side === 'A' ? 'PER' : 'PET') + sign + lane),
      )
      assert.ok(pair[1] != null)
      assert.ok(pair[0] != null)
      assert.equal(pair[1].n - pair[0].n, 1)
    }
  }
})
test('Legacy B81 short finger must be rejected, even with correct part metadata', async () => {
  const broken = await edit('Contact Au', (p) => {
    const a = attribute(required(p), 'POSITION')
    for (let i = 0; i < a.length; i += 3)
      if (
        required(a[i + 2]) > 0 &&
        Math.abs(required(a[i]) * 1000 + 42.15 - 82.65) < 0.31 &&
        required(a[i + 1]) < 0
      )
        a[i + 1] = required(a[i + 1]) + 0.00076
  })
  await assert.rejects(validatePcieX16(broken), /B81/)
})
test('Concealed PTH, ground bridge and buried copper are inspected', async () => {
  for (const [label, pattern] of [
    ['South N-1 A', /N-1/],
    ['Ground shield B', /屏蔽/],
    ['PTH copper', /镀铜/],
    ['Ground I-bar', /接地条/],
  ] as const) {
    assert.ok(label != null)
    const broken = await edit(label, (prim, mesh) => mesh.removePrimitive(prim))
    await assert.rejects(validatePcieX16(broken), pattern)
  }
})
test('Changing only colour to fake gold plating does not pass the gauge', async () => {
  const broken = await edit('Contact Au', (p) => required(required(p).getMaterial()).setMetallicFactor(0.03))
  await assert.rejects(validatePcieX16(broken), /数量/)
})
