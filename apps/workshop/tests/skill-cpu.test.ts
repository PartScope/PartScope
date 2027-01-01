import { sampleProject } from './project-fixtures.ts'
import { testLibrary } from './support.ts'
import { Orders } from '../engine/crew/store.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { sceneFor } from '../tools/ps/product-view.ts'
import { keepReferences, stationComparison } from '../engine/station-references.ts'

test('package leaders accept a bounded anchor without shifting the camera or the physical part', () => {
  const components = [
    { id: 'lid', kind: 'ihs', center: [20, 20, 2], size: [32, 30, 2] },
    { id: 'core', kind: 'die', center: [8, 18, -1], size: [6, 6, 1] },
    { id: 'lands', side: 'back', center: [20, 20, -3], size: [40, 40, 0.02] },
  ]
  const views = { hide: ['lid'], exterior: ['lid'], focus: ['core', 'lands'] }
  const scene = (anchors?: unknown) =>
    sceneFor({ components, views: { ...views, anchors } }, components, views.exterior, undefined)
  const valid: [number, number, number] = [6, 17, 3]
  const base = scene()
  const custom = scene({ lid: valid, core: [0, 0, 99], lands: [8, 8, NaN] })
  assert.deepEqual(custom.shots, base.shots)
  assert.deepEqual(
    custom.markers.map((m) => m.origin),
    [valid, [8, 18, -0.5], [20, 20, -3.01]],
  )
  assert.ok(custom.markers[0] != null)
  assert.deepEqual(custom.markers[0].cover, true)
  assert.ok(custom.markers[1] != null)
  assert.ok(custom.markers[1].covered)
  valid[0] = 200
  assert.equal(custom.markers[0].origin[0], 6)
})

test('read-only station references are scoped to the project and the exact document revision', (t) => {
  const lib = testLibrary(t, 'station')
  const doc = sampleProject('demo', 'DEMO')
  const store = new Orders(lib)
  for (let i = 0; i < 9; i++) {
    doc.identity.revision = String(i)
    lib.commit(doc, i, 'Synthetic revision')
  }
  const shot = lib.put(Buffer.from('shot'))
  const missing = 'f'.repeat(64)
  const route = (id: string, item = '') =>
    stationComparison(store, new URL('http://localhost/?project=' + id + '&item=' + item), () =>
      item ? { status: 404 } : { body: { id, items: [{ hash: 'legacy' }] } },
    )
  keepReferences(lib, 'demo', 9, [
    { hash: shot, format: 'webp' },
    { hash: missing, format: 'png' },
  ])
  const items = () => {
    const { body } = route('demo')
    assert.ok(body && 'items' in body)
    return body.items
  }
  assert.deepEqual(
    items().map((p) => p.hash),
    [shot, 'legacy'],
  )
  const preview = route('demo', shot)
  assert.ok('mime' in preview)
  assert.equal(preview.mime, 'image/webp')
  assert.equal(preview.body.toString(), 'shot')
  assert.deepEqual(route('other', shot), { status: 404 })
  assert.throws(() => route('demo', missing), /工位原图不可用/)
  assert.throws(() => route('../demo'), /编号/)
  doc.identity.revision = '10'
  lib.commit(doc, 9, 'New revision')
  assert.deepEqual(route('demo', shot), { status: 404 })
  assert.deepEqual(items(), [{ hash: 'legacy' }])
  assert.throws(() => keepReferences(lib, 'demo', 9, []))
})
