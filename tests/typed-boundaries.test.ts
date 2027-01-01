import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inventorySchema, manifestSchema, mutationSchema } from '@partscope/contract'
import { pcieSurveyIssues } from '@partscope/contract/pcie'
import { indexable } from '../apps/web/src/platform/products.ts'
import { chooseLanguage, getLocale } from '@partscope/i18n'
import { failureText, routeLabel } from '../apps/web/src/features/builder/wiring-text.ts'
import { sample, sandbox } from './fixture.ts'

test('model installation, manifest and inventory use the same contract as the package manager', async (t) => {
  const { root, store, close } = await sandbox()
  t.after(close)
  const installed = mutationSchema.parse(await store.install(await sample(root)))
  const inventory = inventorySchema.parse(store.inventory())
  assert.equal(inventory.items[0]?.version, installed.version)
  assert.equal(manifestSchema.parse(store.files(installed.id, installed.version)).id, installed.id)
  const [model] = indexable(store.catalog().products)
  assert.equal(model?.id, installed.id)
  assert.throws(() => indexable([{ ...model, _bundle: undefined }]))
  assert.throws(() => indexable([{ ...model, parts: [['name', false]] }]))
  assert.throws(() => indexable([{ ...model, optics: { dies: [null] } }]))
  assert.throws(() => indexable([{ ...model, specs: [['group', [['x', 12]]]] }]))
  assert.throws(() =>
    inventorySchema.parse({ ...inventory, items: [{ ...inventory.items[0], releases: [{}] }] }),
  )
  assert.throws(() => mutationSchema.parse({ ...installed, state: 'unknown' }))
})
test('PCIe and removable cover checks reject malformed input without calling methods on untrusted values', () => {
  const slot = {
    id: 'PCIe1',
    mechanical: 16,
    lanes: 4,
    open: false,
    maxEdge: 16,
    removableParts: [],
    fixedBlockers: ['plate'],
  }
  assert.deepEqual(pcieSurveyIssues([slot], new Set(['plate'])), [])
  assert.ok(pcieSurveyIssues([{ ...slot, coverParts: ['plate'] }]).length)
  for (const row of [
    null,
    { ...slot, fixedBlockers: { some: true } },
    { ...slot, removableParts: [{}] },
    { ...slot, mechanical: '16' },
  ]) {
    assert.ok(pcieSurveyIssues([row]).length)
  }
})
test('routing uses the active language for failures and legacy labels', (t) => {
  const before = getLocale()
  t.after(() => chooseLanguage(before))
  const failure = { code: 'opening', id: 'EPS' } as const
  chooseLanguage('en')
  assert.equal(failureText('en', failure), 'EPS · The selected opening was not reached.')
  assert.equal(routeLabel('机箱风扇集线器', 'Hub').includes('机箱'), false)
  chooseLanguage('zh-CN')
  assert.equal(failureText('zh-CN', failure), 'EPS · 没有经过指定穿线孔。')
  assert.equal(routeLabel('机箱风扇集线器', 'Hub'), '机箱风扇集线器')
})
