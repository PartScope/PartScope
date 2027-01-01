import type { TestContext } from 'node:test'
import type { Alignment, Source } from '../engine/project-types.ts'
import { testLibrary } from './support.ts'
import { sampleFact, sampleModel, sampleProject, sampleSource } from './project-fixtures.ts'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { choices, referenceGrade, select } from '../engine/crew/review/evidence.ts'
import { admission } from '../engine/crew/review/gates.ts'
import { evidenceKey } from '../engine/crew/geometry/evidence.ts'
import { hash } from '../engine/util.ts'

// Synthetic metadata and a disposable evidence cache, without production models.
const sku = 'F5-8000J4048F24GX2-TR5G',
  silver = 'F5-8000J4048F24GX2-TR5S'
function scene(t: TestContext) {
  const lib = testLibrary(t),
    images: Source[] = [],
    align: Record<string, Alignment> = {},
    links: string[] = []
  function picture(id: string, view: string, opts: Partial<Source> = {}) {
    const url = 'https://images.example.org/' + id + '.jpg'
    const item = sampleSource(lib.put(Buffer.from(id)), {
      id,
      format: 'image',
      view,
      url,
      width: 1300,
      height: 700,
      role: 'photo',
      label: id,
      ...opts,
    })
    images.push(item)
    links.push('<img alt="' + (id === 'silver' ? silver : sku) + '" src="' + url + '">')
    align[id] = {
      hash: item.hash,
      side: view,
      width: 1300,
      height: 700,
      H: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      corners: [
        [18, 12],
        [1280, 12],
        [1280, 688],
        [18, 688],
      ],
    }
    return item
  }
  picture('front', 'front')
  picture('back', 'back')
  picture('back-crop', 'back', { width: 2300 })
  required(align['back-crop']).corners = [
    [18, 12],
    [3950, 12],
    [3950, 688],
    [18, 688],
  ]
  picture('back-detail', 'detail', { width: 2300, label: '背面局部' })
  picture('crop-by-label', 'front', { label: '只拍正面局部' })
  picture('uncalibrated', 'front', { width: 2500 })
  delete align.uncalibrated
  picture('silver', 'back', { width: 3456 })
  picture('replaced', 'back')
  required(align.replaced).hash = hash('archived')
  picture('wrong-side', 'front')
  required(align['wrong-side']).side = 'back'
  picture('wrong-batch', 'back', { batch: 'other' })
  picture('inside', 'bare', { role: 'teardown' })
  picture('type', 'angle')
  const title = 'G.SKILL Trident Z5 Royal 8000 Gold ' + sku
  const page = Buffer.from(
    '<html><head><title>' + title + '</title></head><body>' + title + links.join('') + '</body></html>',
  )
  const pageSource = sampleSource(lib.put(page), {
    id: 'maker',
    format: 'text',
    url: 'https://www.example.org/product',
    owner: 'maker',
    role: 'spec',
    extracted: lib.putJSON([title]),
  })
  const doc = sampleProject('ram-fixture', sku)
  Object.assign(doc.identity, { name: 'Trident Z5 Royal', batch: 'A' })
  doc.model = sampleModel(hash('fixture'), { geometry: hash('assembly') })
  doc.sources = [pageSource, ...images]
  doc.align = align
  const review = (reverse: string) =>
    lib.cache('crew/verification/1/' + doc.id, {
      outcome: 'continue',
      proof: evidenceKey(doc),
      sources: ['maker', 'front', reverse],
      rework: [],
    })
  review('back')
  return { doc, lib, review, pic: (id: string) => required(doc.sources.find((s) => s.id === id)) }
}
test('RAM selection checks this exact calibrated side, full coverage, material identity, batch and current source hash', (t) => {
  const { lib, doc, pic } = scene(t)
  const grade = required(referenceGrade(lib, doc))
  assert.equal(grade(pic('front')).tier, 'sku')
  assert.equal(grade(pic('silver')).tier, 'family')
  const ids = (view: string) => choices(doc, view, grade).map((s) => s.id)
  assert.deepEqual(ids('front'), ['front'])
  assert.deepEqual(ids('clay'), ['front'])
  assert.deepEqual(ids('back'), ['back'])
  assert.deepEqual(ids('detail'), ['back-detail'])
  assert.deepEqual(ids('inside'), ['inside'])
  assert.deepEqual(ids('explode'), ['inside'])
  assert.equal(choices(doc, 'back').length, 0)
  for (const id of ['back-crop', 'wrong-batch', 'silver', 'replaced'])
    assert.throws(() => select(doc, 'back', id, grade), /整面配准/)
  const exterior = (source: Source) => ({ ...grade(source), linkage: 'same-listing' })
  assert.equal(choices(doc, 'inside', exterior).length, 0)
  assert.equal(choices(doc, 'explode', exterior).length, 0)
  assert.deepEqual(
    choices(doc, 'back', exterior).map((s) => s.id),
    ['back'],
  )
  assert.equal(choices({ ...doc, category: 'board' }, 'back').length, 5)
})
test('RAM independent review requires the selected full reverse and rejects unregistered physical readings', (t) => {
  const { lib, doc, pic, review } = scene(t)
  const initial = admission(lib, doc)
  assert.deepEqual(initial.issues, [])
  review('back-crop')
  assert.ok(
    admission(lib, doc).issues.some(
      (e) => e.role === 'register' && /Independent review did not cover the RAM back face/.test(e.issue),
    ),
  )
  review('back')
  pic('back').quarantine = 'superseded'
  const missing = admission(lib, doc)
  assert.ok(
    missing.issues.some(
      (e) =>
        e.role === 'register' && /RAM back face requires a current full-image registration/.test(e.issue),
    ),
  )
  assert.notEqual(missing.stamp, initial.stamp)
  delete pic('back').quarantine
  doc.facts.push(
    sampleFact('unchecked', {
      status: 'accepted',
      field: '板边机械基准 · 触点中心节距',
      source: 'front',
      value: '0.85 mm',
    }),
  )
  assert.ok(admission(lib, doc).issues.some((e) => e.role === 'facts' && /独立读图凭据/.test(e.issue)))
})
