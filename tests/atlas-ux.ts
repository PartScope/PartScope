// SPDX-License-Identifier: AGPL-3.0-only
import { strict as assert } from 'node:assert'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { brandKey, productBrands } from '../apps/web/src/branding/brand-key.ts'
import marks from '../apps/web/src/branding/brands.json' with { type: 'json' }
import {
  partGroups,
  pinGroups,
  hiddenOwners,
  hiddenLabels,
  pickedPart,
} from '../packages/renderer/src/part-visibility.ts'

const keys = (product: Parameters<typeof productBrands>[0]) =>
  productBrands(product, marks).map((item) => item.key)

test('shipped marks and the registry stay in sync in a clean checkout', () => {
  const base = new URL('../apps/web/src/branding/marks/', import.meta.url)
  const available = new Set<string>()
  for (const [key, entry] of Object.entries(marks)) {
    assert.equal(key, brandKey(key))
    assert.match(entry.file, /^[a-z0-9_-]+\.(svg|png|jpg|webp)$/)
    assert.ok(entry.w > 0 && entry.w <= 128, key)
    const data = readFileSync(new URL(entry.file, base))
    assert.ok(data.length > 48, entry.file)
    available.add(entry.file)
  }
  assert.deepEqual(available, new Set(readdirSync(base).filter((file) => !file.startsWith('.'))))
})

test('joint editions credit both partners once, preserving the manufacturer first', () => {
  for (const [id, brand, maker, partner] of [
    ['prime-tx-1600-noctua-edition', 'Seasonic', 'seasonic', 'noctua'],
    ['noctua4080', 'ASUS', 'asus', 'noctua'],
    ['antec-flux-pro-noctua-edition', 'Antec', 'antec', 'noctua'],
    ['lian-li-a4-h2o-x5', 'LIAN LI', 'lianli', 'dancases'],
  ] as const) {
    assert.deepEqual(keys({ id, brand }), [maker, partner])
    assert.ok(marks[maker]?.file && marks[partner]?.file)
  }
  assert.deepEqual(keys({ brand: 'Seasonic × Noctua', coBrands: ['NOCTUA', '猫头鹰', '', null] }), [
    'seasonic',
    'noctua',
  ])
  assert.deepEqual(keys({ brand: 'Seasonic', cn: '海韵 × 猫头鹰 联名电源' }), ['seasonic', 'noctua'])
  assert.deepEqual(keys({ brand: 'LIAN-LI', coBrands: ['DAN Cases'] }), ['lianli', 'dancases'])
  assert.deepEqual(keys({ brand: 'ＬＩＡＮ ＬＩ', cn: '机箱', name: 'case supplied with Noctua fans' }), [
    'lianli',
  ])
  assert.deepEqual(keys({ brand: 'Unknown Works', id: 'noctua4080' }), ['unknownworks'])
  assert.deepEqual(keys({ brand: 'Antec', id: 'antec-flux-pro-noctua-edition', coBrands: [] }), ['antec'])
  assert.deepEqual(keys({ brand: 'ASUS', id: 'noctua4080', coBrands: ['AMD'] }), ['asus', 'amd'])
  assert.deepEqual(keys({ cn: '机箱' }), [])
})

test('hiding physical parts suppresses their hits and labels without hiding unrelated geometry', () => {
  const def = {
    parts: [
      { id: 'socket' },
      { id: 'plate' },
      { id: 'sata1' },
      { id: 'sata2' },
      { id: 'storage', members: ['sata1', 'sata2'] },
      { id: 'holes', kind: 'mounts', members: ['socket', 'plate'] },
      { id: 'io', kind: 'ioBack' },
      { id: 'unused' },
      { id: 'bank' },
    ],
    pick: { plate: 'socket', lever: 'plate' },
    shots: {
      io: { main: { lit: ['socket'] } },
      unused: { main: { frame: ['socket', 'plate'] } },
      bank: { main: { lit: ['sata2', 'sata1', 'sata2'] } },
    },
  }
  const groups = partGroups(
    def,
    ['socket', 'plate', 'lever', 'sata1', 'sata2', 'pcb'].map((id) => ({ id })),
  )
  assert.deepEqual(groups.members, [[0], [1], [2], [3], [2, 3], [], [], [], [3, 2]])
  assert.deepEqual(hiddenOwners(groups, [1, 3, 11]), new Set(['plate', 'lever', 'sata2']))
  const hidden = hiddenLabels(groups, [0, 2])
  assert.deepEqual(hidden, new Set([0, 2]))
  assert.deepEqual(hiddenLabels(groups, [2, 3]), new Set([2, 3, 4, 8]))
  assert.equal(pickedPart(groups, def.pick, new Set(), 'plate'), 0)
  assert.equal(pickedPart(groups, def.pick, hidden, 'plate'), 1)
  assert.equal(pickedPart(groups, def.pick, hidden, 'socket'), -1)
  assert.equal(pickedPart(groups, def.pick, new Set([1]), 'plate'), -1)
  assert.equal(pickedPart(groups, def.pick, hidden, 'unknown'), -1)
  assert.equal(pickedPart(groups, def.pick, hidden, 'sata2'), 3)
  assert.deepEqual(hiddenOwners(groups, []), new Set())
})

test('procedural labels sharing a physical mesh are tracked as one item', () => {
  const panel = {},
    cage = {}
  assert.deepEqual(pinGroups([{ p: panel }, { p: cage }, { p: panel }, {}, { p: cage }]), [
    [0],
    [1],
    [0],
    [],
    [1],
  ])
})
