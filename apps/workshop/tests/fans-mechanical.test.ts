import type { Primitive } from '@gltf-transform/core'
import type { FanChecks } from '../engine/production/fans/types.ts'
import { attribute } from '../engine/production/mesh.ts'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readGLB, io, normalizeGLB } from '../engine/stock/shape.ts'
import { standards, fanKits, fansSolid } from '../engine/production/fans/index.ts'
import { plugins, gauges } from '../engine/production/extensions.ts'
import { sha } from '../engine/util.ts'

const stock = (key: string, role: string) =>
  required(standards.find((e) => e.id === 'fan-' + key + '-' + role))
const noctua = (role: string) => stock('nf-a12x25', role)
const arctic = (role: string) => stock('p12-max', role)
async function changed(e: (typeof standards)[number], callback: (primitives: Primitive[]) => void) {
  const b = await e.make(),
    { scene, doc } = await readGLB(b.bytes)
  callback(required(required(scene.listChildren()[0]).getMesh()).listPrimitives())
  return Buffer.from(await io().writeBinary(doc))
}

test('fan module is registered. Rotor is isolated and versions share only observed exteriors', () => {
  assert.equal(plugins.fans.standards, standards)
  assert.equal(typeof gauges.get('fan-mechanical'), 'function')
  for (const id of ['fan', 'p12-max', 'p12-max-dbb'] as const) {
    const k = fanKits[id]
    assert.equal(k.parts.filter((p) => p.spin).length, 1)
    assert.equal(required(k.parts.find((p) => p.spin)).role, 'impeller')
    assert.deepEqual(k.pivot, [0, 0, 0])
    assert.equal(k.parts.length, 5)
    assert.equal(k.pitch, 105)
  }
  assert.deepEqual(fanKits['p12-max'].parts, fanKits['p12-max-dbb'].parts)
  assert.notEqual(fanKits['p12-max'].bearing, fanKits['p12-max-dbb'].bearing)
  assert.notDeepEqual(fanKits.fan.parts, fanKits['p12-max'].parts)
})
test('both product families meet mechanical tests before and after stock normalization', async () => {
  const results: Record<string, FanChecks> = {}
  for (const e of standards.filter((e) => ['arctic', 'noctua'].includes(e.shape))) {
    const b = await e.make()
    const x = await e.validate(b.bytes)
    const stored = await normalizeGLB(b.bytes)
    const y = await e.validate(stored.bytes)
    assert.deepEqual(y.checks, x.checks)
    assert.ok('mechanical' in y && typeof y.checks === 'object' && 'radialMm' in y.checks)
    assert.equal(y.mechanical, true)
    assert.equal(y.contacts, null)
    assert.equal(y.pitch, null)
    assert.equal(e.group, 'fan')
    assert.equal(e.mount, 'other')
    assert.equal(e.pins, null)
    assert.ok(y.rays >= 32)
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(required(e.size[i]) - required(b.size[i])) < 0.01)
    const copy = await fansSolid({
      f: e,
      p: {
        design: 'fan-' + e.role,
        fans: { product: e.shape === 'arctic' ? 'p12-max' : 'fan', part: e.role },
      },
    })
    assert.equal(sha(copy.bytes), sha(b.bytes), 'deterministic stock asset')
    results[e.id] = y.checks
  }
  assert.equal(required(results['fan-nf-a12x25-impeller']).tipClearance, 0.5)
  assert.equal(required(results['fan-p12-max-impeller']).tipClearance, 1.07)
  assert.equal(required(results['fan-p12-max-impeller']).closedHoop, true)
  assert.equal(required(results['fan-nf-a12x25-impeller']).closedHoop, false)
  assert.deepEqual(required(results['fan-nf-a12x25-frame']).radialMm[0], 55.55)
})
test('reject a fan-frame request with the wrong SKU envelope or pin metadata', async () => {
  const p = { design: 'fan-frame', fans: { product: 'fan', part: 'frame' } }
  await assert.rejects(fansSolid({ f: arctic('frame'), p }), /封装/)
  await assert.rejects(fansSolid({ f: { ...noctua('frame'), pins: 4, pitch: 2.54 }, p }), /封装/)
})
test('a bore blocked by a flange is not a through hole even when overall bounds match', async () => {
  const entry = noctua('frame')
  const bytes = await changed(entry, ([p]) => {
    const v = attribute(required(p), 'POSITION')
    for (let i = 0; i < v.length; i += 3)
      if (
        Math.hypot(required(v[i]) - 0.0525, required(v[i + 1]) - 0.0525) < 0.003 &&
        required(v[i + 2]) > 0.008
      ) {
        v[i] = 0.0525 + (required(v[i]) - 0.0525) * 0.45
        v[i + 1] = 0.0525 + (required(v[i + 1]) - 0.0525) * 0.45
      }
  })
  assert.ok(entry != null)
  await assert.rejects(entry.validate(bytes), /孔径|孔位/)
})
test('reject a mirrored rotor even with the right count and diameter', async () => {
  const entry = arctic('impeller')
  const bytes = await changed(entry, (primitives) => {
    const v = attribute(required(primitives[0]), 'POSITION')
    for (let i = 1; i < v.length; i += 3) v[i] = -required(v[i])
  })
  assert.ok(entry != null)
  await assert.rejects(entry.validate(bytes), /叶片轮廓/)
})
test('a flat blade image cannot pass the axial section test', async () => {
  const entry = noctua('impeller')
  const bytes = await changed(entry, (primitives) => {
    for (const primitive of primitives) {
      const v = attribute(required(primitive), 'POSITION')
      for (let i = 0; i < v.length; i += 3)
        if (Math.hypot(required(v[i]), required(v[i + 1])) > 0.026) v[i + 2] = required(v[i + 2]) * 0.08
    }
  })
  assert.ok(entry != null)
  await assert.rejects(entry.validate(bytes), /叶片缺少/)
})
test('missing substrate or reversed UVs cannot be sent to the printer', async () => {
  const entry = noctua('hub')
  assert.ok(entry != null)
  await assert.rejects(
    entry.validate(
      await changed(entry, ([p]) => required(required(p).getMaterial()).setBaseColorTexture(null)),
    ),
    /UV/,
  )
  const bytes = await changed(entry, ([p]) => {
    const uv = attribute(required(p), 'TEXCOORD_0')
    for (let i = 0; i < uv.length; i += 2) uv[i] = 1 - required(uv[i])
  })
  await assert.rejects(entry.validate(bytes), /水平方向/)
})
