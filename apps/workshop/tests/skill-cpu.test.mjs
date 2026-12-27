import test from 'node:test'
import assert from 'node:assert/strict'
import { sceneFor } from '../tools/ps/product-view.mjs'
import { keepReferences, stationComparison } from '../engine/station-references.mjs'

test('package leaders accept a bounded anchor without shifting the camera or the physical part', () => {
  const components = [
    { id: 'lid', kind: 'ihs', center: [20, 20, 2], size: [32, 30, 2] },
    { id: 'core', kind: 'die', center: [8, 18, -1], size: [6, 6, 1] },
    { id: 'lands', side: 'back', center: [20, 20, -3], size: [40, 40, 0.02] },
  ]
  const views = { hide: ['lid'], exterior: ['lid'], focus: ['core', 'lands'] }
  const scene = (anchors) => sceneFor({ components, views: { ...views, anchors } }, components)
  const valid = [6, 17, 3]
  const base = scene()
  const custom = scene({ lid: valid, core: [0, 0, 99], lands: [8, 8, NaN] })
  assert.deepEqual(custom.shots, base.shots)
  assert.deepEqual(
    custom.markers.map((m) => m.origin),
    [valid, [8, 18, -0.5], [20, 20, -3.01]],
  )
  assert.deepEqual(custom.markers[0].cover, true)
  assert.ok(custom.markers[1].covered)
  valid[0] = 200
  assert.equal(custom.markers[0].origin[0], 6)
})

test('read-only station references are scoped to the project and the exact document revision', () => {
  const cached = new Map()
  let rev = 9
  const lib = {
    head: () => ({ rev }),
    compare: (id, n) => assert.equal(n, rev),
    cache: (k, v) => (v ? cached.set(k, v) : cached.get(k)),
    present: (hash) => hash === 'shot',
    get: (hash) => Buffer.from(hash),
  }
  const route = (id, item = '') =>
    stationComparison({ lib }, new URL('http://localhost/?project=' + id + '&item=' + item), () =>
      item ? { status: 404 } : { body: { id, items: [{ hash: 'legacy' }] } },
    )
  keepReferences(lib, 'demo', 9, [
    { hash: 'shot', format: 'webp' },
    { hash: 'missing', format: 'png' },
  ])
  assert.deepEqual(
    route('demo').body.items.map((p) => p.hash),
    ['shot', 'legacy'],
  )
  assert.equal(route('demo', 'shot').mime, 'image/webp')
  assert.equal(route('demo', 'shot').body.toString(), 'shot')
  assert.equal(route('other', 'shot').status, 404)
  assert.throws(() => route('demo', 'missing'), /工位原图不可用/)
  assert.throws(() => route('../demo'), /编号/)
  rev++
  assert.equal(route('demo', 'shot').status, 404)
  assert.deepEqual(route('demo').body.items, [{ hash: 'legacy' }])
  assert.throws(() => keepReferences(lib, 'demo', 9, []))
})
