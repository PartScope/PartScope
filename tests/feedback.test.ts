import test from 'node:test'
import assert from 'node:assert/strict'
import {
  compose,
  existingIssues,
  intakeFor,
  newDraft,
  type Subject,
} from '../apps/web/src/shared/feedback-draft.ts'
import { publicBuild } from '../apps/web/src/features/builder/public-feedback.ts'
import { decode } from '@partscope/fit/selection'
import type { HardwareProduct } from '@partscope/fit/types'

const atlas: Subject = {
  type: 'model',
  name: 'FormD T1 Sandwich',
  part: 'Rail',
  version: 'v1.0.4',
  url: 'https://partscope.madtom.us/#formd-t1-sandwich/17',
}
const pc: Subject = { type: 'build', name: 'MQ5', url: 'https://partscope.madtom.us/#build/list/abc' }
test('single-part requests use the model form, keep the query intact and omit the previous selection', () => {
  const entered = ' RTX 5000 & #spec + 16 GB?template=feature.yml '
  const form = compose('request', newDraft(entered), atlas, 'production')
  const url = new URL(form.href)
  assert.equal(url.origin + url.pathname, 'https://github.com/PartScope/PartScope-Models/issues/new')
  assert.deepEqual(url.searchParams.getAll('template'), ['request.yml'])
  assert.equal(url.searchParams.get('field-2'), entered.trim())
  assert.equal(url.searchParams.get('title'), '[Request] ' + entered.trim())
  assert.ok(!form.text.includes(atlas.url))
  assert.equal(
    new URL(existingIssues('request', entered)).searchParams.get('q'),
    'is:issue "' + entered.trim() + '"',
  )
})
test('model corrections include only the inspected public version, part and canonical url', () => {
  const fix = compose(
    'fix',
    { ...newDraft(), description: 'hole pattern', reference: 'manual p.3' },
    atlas,
    'production',
  )
  const url = new URL(fix.href)
  assert.equal(url.searchParams.get('template'), 'model-fix.yml')
  assert.equal(url.searchParams.get('field-1'), [atlas.name, atlas.version, atlas.part, atlas.url].join('\n'))
  assert.equal(url.searchParams.get('field-2'), 'hole pattern')
  assert.equal(url.searchParams.get('field-3'), 'manual p.3')
})
test('link inclusion requires consent for this build and the right kind of form', () => {
  const draft = { ...newDraft('COOJ MQ5'), description: 'PSU bay', fullBuild: true }
  for (const k of ['request', 'fix', 'fit', 'feature', 'bug'] as const) {
    const closed = compose(k, draft, pc, 'public')
    const opt = compose(k, { ...draft, withLink: true }, pc, 'public')
    assert.ok(!closed.text.includes(pc.url) && !closed.href.includes('madtom'))
    const expected = k === 'fit' || k === 'request'
    assert.equal(opt.text.includes(pc.url), expected)
    const dest = new URL(opt.href)
    assert.equal(
      dest.pathname,
      '/PartScope/PartScope' + (k === 'fix' || k === 'request' ? '-Models' : '') + '/issues/new',
    )
    if (k === 'feature') assert.equal(dest.searchParams.get('template'), 'feature.yml')
    if (k === 'fit' || k === 'bug') assert.equal(dest.searchParams.get('template'), 'bug.yml')
  }
  assert.ok(
    !compose('request', { ...draft, withLink: true, fullBuild: false }, pc, 'public').text.includes(pc.url),
  )
})
test('long issue forms retain the full offline copy without opening a truncated public report', () => {
  const note = '1234 试装'.repeat(400) + 'END'
  const result = compose(
    'bug',
    { ...newDraft(), description: note, outcome: 'expected' },
    undefined,
    'public',
  )
  assert.ok(result.needsCopy)
  assert.ok(result.text.includes(note))
  assert.deepEqual(Array.from(new URL(result.href).searchParams.keys()), ['template', 'title'])
})
test('private, absent and draft models, including nested parts, disable public build attachments', () => {
  const sample = (id: string, scope = 'public'): HardwareProduct => {
    const _bundle = { scope, version: '1.0.0', source: 'inventory' }
    return { id, _bundle, brand: 'FormD', name: id, specs: [], tags: [], parts: [], type: 7 }
  }
  const selection = { chassis: 't1', caseProfile: 'slot225', cooler: 'x67', coolerTurn: 2 }
  const rows = [sample('t1'), sample('x67')]
  const target = publicBuild(selection, rows)
  assert.ok(target)
  assert.deepEqual(decode(target.url.split('#build/list/')[1]), selection)
  assert.equal(publicBuild(selection, rows.slice(0, 1)), undefined)
  assert.equal(publicBuild(selection, [rows[0]!, sample('x67', 'local')]), undefined)
  assert.equal(publicBuild(selection, [rows[0]!, { ...sample('x67'), draft: true }]), undefined)
  assert.equal(publicBuild({ ...selection, fans: [{ slot: 'top-1', id: 'private' }] }, rows), undefined)
  assert.equal(publicBuild({}, rows), undefined)
})

test('native intake includes only eligible, explicitly selected public builds and the current product', () => {
  const draft = { ...newDraft('Example build'), description: 'check', outcome: 'result', reference: 'manual' }
  const report = intakeFor('fit', draft, pc, 'browser information')
  assert.equal(report.link, '')
  assert.equal(report.hardware, '')
  assert.equal(report.context, 'browser information')
  const yes = { ...draft, withLink: true }
  assert.equal(intakeFor('fit', yes, pc, '').link, pc.url)
  assert.equal(intakeFor('request', yes, pc, '').link, '')
  assert.equal(intakeFor('request', { ...yes, fullBuild: true }, pc, '').link, pc.url)
  assert.equal(intakeFor('feature', yes, pc, '').link, '')
  const single = intakeFor('request', yes, atlas, '', 'GPU')
  assert.equal(single.context, 'GPU')
  assert.equal(single.link, '')
  const fix = intakeFor('fix', draft, atlas, '')
  assert.equal(fix.hardware, atlas.name)
  assert.equal(fix.context, 'v1.0.4 · Rail')
  assert.equal(fix.link, atlas.url)
  const evidence = intakeFor('request', yes, pc, 'not for sharing', '', { id: 'test', title: 'name' })
  assert.equal(evidence.target, 'test')
  assert.equal(evidence.kind, 'evidence')
  assert.deepEqual([evidence.link, evidence.hardware, evidence.context, evidence.outcome], ['', '', '', ''])
})
