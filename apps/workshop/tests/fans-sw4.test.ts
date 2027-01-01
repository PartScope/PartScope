import type { Primitive } from '@gltf-transform/core'
import type { FanChecks } from '../engine/production/fans/types.ts'
import { attribute } from '../engine/production/mesh.ts'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { io, readGLB, normalizeGLB } from '../engine/stock/shape.ts'
import { fanKits, standards, fansSolid } from '../engine/production/fans/index.ts'

const kit = fanKits['sw4-pro']
const get = (role: string) => required(standards.find((e) => e.id === 'fan-sw4-pro-bl099-' + role))
async function tamper(role: string, mutate: (primitives: Primitive[]) => void) {
  const b = await get(role).make(),
    { doc, scene } = await readGLB(b.bytes)
  mutate(required(required(scene.listChildren()[0]).getMesh()).listPrimitives())
  return Buffer.from(await io().writeBinary(doc))
}
test('BL099 is the original 140 mm black radiator configuration', () => {
  assert.equal(kit.sku, 'BL099')
  assert.deepEqual([kit.width, kit.height, kit.total, kit.pitch], [140, 140, 25, 124.5])
  assert.deepEqual(
    kit.parts.filter((p) => p.spin).map((p) => p.role),
    ['impeller'],
  )
  assert.equal(kit.selector.mode, 'UHS')
  assert.deepEqual(
    kit.selector.stations.map((p) => p.maxRpm),
    [1100, 1900, 2400],
  )
  assert.deepEqual(
    kit.selector.stations.map((p) => required(get('speed-switch').at[0]) + required(p.moveMm[0])),
    [2, 0, -2],
  )
  for (const item of kit.selector.stations) {
    const x = required(get('speed-switch').at[0]) + required(item.moveMm[0])
    assert.ok(Math.abs(x) + required(get('speed-switch').size[0]) / 2 < 22.44 / 2)
  }
})
test('six normalized BL099 stock models retain actual ripple relief, switch recess and sleeve bores', async () => {
  let rays = 0
  const tests: Record<string, FanChecks> = {}
  for (const p of kit.parts) {
    const e = get(p.role)
    const b = await fansSolid({
      f: e,
      p: { design: 'fan-' + p.role, fans: { product: 'sw4-pro', part: p.role } },
    })
    const stored = await normalizeGLB(b.bytes)
    assert.ok(e != null)
    const result = await e.validate(stored.bytes)
    assert.deepEqual(result.checks, (await e.validate(b.bytes)).checks)
    assert.equal(result.contacts, null)
    assert.ok('mechanical' in result && typeof result.checks === 'object' && 'radialMm' in result.checks)
    assert.equal(result.mechanical, true)
    assert.equal(e.pins, null)
    rays += result.rays
    tests[e.role] = result.checks
  }
  assert.ok(rays >= 1989)
  assert.equal(required(tests['cushion']).screwPitch, 124.5)
  assert.equal(required(tests['cushion']).bore, 4.6)
  assert.ok(required(tests.impeller?.rippleCycles) >= 6)
  assert.equal(required(tests['impeller']).tipClearance, 0.95)
  assert.ok(required(tests.brace?.radialMm[1]) < required(tests.frame?.duct))
  assert.equal(required(tests['hub']).truncated, true)
  assert.equal(required(tests['speed-switch']).mode, 'UHS')
})
test('flat rear sticker cannot hide the actual slider', async () => {
  const b = await tamper('hub', ([p]) => {
    const v = attribute(required(p), 'POSITION')
    for (let i = 1; i < v.length; i += 3) if (required(v[i]) > 0.01754) v[i] = required(v[i]) + 0.002
  })
  await assert.rejects(get('hub').validate(b), /包围盒|铭牌/)
})
test('rotor print cannot be replaced with a mirrored or missing substrate', async () => {
  const b = await tamper('impeller', (primitives) => {
    const p = primitives.find((v) => v.getMaterial()?.getBaseColorTexture())
    const uv = attribute(required(p), 'TEXCOORD_0')
    for (let i = 0; i < uv.length; i += 2) uv[i] = 1 - required(uv[i])
  })
  await assert.rejects(get('impeller').validate(b), /铭牌水平方向/)
})
test('a filled mounting bore is detected through both flange faces', async () => {
  const b = await tamper('cushion', (primitives) => {
    for (const p of primitives) {
      const v = attribute(required(p), 'POSITION')
      for (let i = 0; i < v.length; i += 3)
        if (Math.hypot(required(v[i]) - 0.06225, required(v[i + 1]) - 0.06225) < 0.003) {
          v[i] = 0.06225 + 0.75 * (required(v[i]) - 0.06225)
          v[i + 1] = 0.06225 + 0.75 * (required(v[i + 1]) - 0.06225)
        }
    }
  })
  await assert.rejects(get('cushion').validate(b), /孔径|衬套/)
})
