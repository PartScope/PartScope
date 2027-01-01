import { sampleSolid } from './solid-fixtures.ts'
import { instanceType } from '../engine/production/contract.ts'
import type { Measurement, GaugeFixture } from '../engine/production/types.ts'
import { required } from './assertions.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readGLB } from '../engine/stock/shape.ts'
import { edge1C, sata22, sff8639 } from '../engine/production/enterprise/connectors.ts'
import { enterpriseSolid } from '../engine/production/enterprise/index.ts'
import { transformOf, worldGeometry } from '../engine/production/assembly.ts'
import { verifyInterfaces } from '../engine/production/gauges.ts'

const setups = [
  ['sff-ta-1002-1c', edge1C, 56, 0.6, 118.75, 33.75, 9.5, 'front', 12.415, 0],
  ['sff-ta-1002-1c', edge1C, 56, 0.6, 118.75, 33.75, 15, 'front', 12.415, 2.75],
  ['sff-ta-1002-1c', edge1C, 56, 0.6, 118.75, 33.75, 25, 'front', 12.415, 7.75],
  ['sff-ta-1002-1c', edge1C, 56, 0.6, 318.75, 38.4, 9.5, 'front', 12.415, 0],
  ['sff-ta-1002-1c', edge1C, 56, 0.6, 318.75, 38.4, 18, 'front', 12.415, 0],
  ['sff-ta-1002-1c', edge1C, 56, 0.6, 112.75, 76, 7.5, 'back', 48.3, 0],
  ['sff-ta-1002-1c', edge1C, 56, 0.6, 142.2, 76, 7.5, 'back', 48.3, 0],
  ['sff-8639', sff8639, 68, 1.27, 100.5, 69.85, 15, 'back', 39.725, -4.58],
  ['sata-22', sata22, 22, 1.27, 100.3, 69.85, 7, 'back', 39.725, -0.58],
] as const
async function read(row: (typeof setups)[number]) {
  const [type, make, contacts, pitch, width, height, thickness, side, y, z] = row
  const { bytes, size } = await make()
  const { scene } = await readGLB(bytes),
    mesh = required(scene.listChildren()[0]).getMesh()
  const offset = 0.023
  const plan: GaugeFixture = {
    size: [width, height],
    thickness,
    gauges: [{ id: 'g', owner: 'blade', type, contacts, pitch }],
  }
  const matrix = transformOf({ width, height }, { side, angle: 0, x: width - size[0] / 2, y, z: z - offset })
  assert.ok(mesh != null)
  const primitives = mesh.listPrimitives().map((p) => worldGeometry(p, matrix))
  const model: Measurement = { size: plan.size, places: [{ id: 'blade', primitives }] }
  return {
    plan,
    model,
    offset,
    gold: primitives.find((p) => p.metal > 0.8),
    verify: () => verifyInterfaces(model, plan, offset)[0],
  }
}
for (const row of setups)
  test('设备端 GLB · ' + row[0] + ' · ' + row.slice(4, 7).join('×'), async () => {
    const { verify, gold } = await read(row)
    const report = verify()
    assert.ok(report && 'pitches' in report)
    assert.equal(report.contacts, row[2])
    assert.equal(report.pins.length, row[2])
    assert.equal(
      report.pins.filter((p) => p.level === 1).length,
      row[2] === 56 ? 18 : row[2] === 68 ? 24 : 11,
    )
    assert.ok(report.rays >= row[2] * 6)
    assert.ok(gold != null)
    const z = gold.position
    for (let j = 1; j < z.length; j += 3) z[j] = required(z[j]) + 0.00019
    assert.throws(verify, /触点错位/)
  })
test('SATA 不能冒充 U.2，且不允许以错误针数复用', async (t) => {
  const { plan, verify } = await read(required(setups.at(-1)))
  assert.ok(plan.gauges[0] != null)
  plan.gauges[0].type = 'sff-8639'
  assert.throws(verify, /触点数/)
  plan.gauges[0].contacts = 68
  assert.throws(verify, /导体数量/)
  const input = sampleSolid(t, 'sff-8639', {
    id: 'A',
    kind: 'socket',
    scope: 'common',
    group: 'connector',
    pins: 22,
    pitch: 1.27,
  })
  input.ctx.plan.gauges = [{ ...plan.gauges[0], lines: [], basis: input.ctx.plan.basis }]
  input.ctx.parts.set(
    'blade',
    instanceType.parse({
      id: 'blade',
      family: 'A',
      side: 'front',
      x: 0,
      y: 0,
      phase: 0,
      box: [0, 0, 1, 1],
      area: 'board',
      proof: 'front',
    }),
  )
  await assert.rejects(enterpriseSolid(input), /公用库/)
})
test('EDSFF 触点桥接导致连通域数量错误', async () => {
  const { verify, gold } = await read(setups[0])
  assert.ok(gold != null)
  const count = gold.index.length / 56
  gold.index = new Uint32Array([
    ...gold.index,
    0,
    required(gold.index[count]),
    required(gold.index[count + 1]),
  ])
  assert.throws(verify, /导体数量/)
})
test('SATA 缺口遭异物阻塞', async () => {
  const { verify, model } = await read(required(setups.at(-1)))
  const pts = [0.048, 0.001, -0.003, 0.048, 0.001, 0.002, 0.048, -0.001, -0.003]
  const position = Float32Array.from(pts, (x, i) => (i % 3 === 1 ? x + 0.00028 : x))
  model.places.push({
    id: 'debris',
    primitives: [{ position, index: Uint16Array.of(0, 1, 2), metal: 0.1, color: [0, 0, 0] }],
  })
  assert.throws(verify, /SATA 两舌间隙/)
})
