import assert from 'node:assert/strict'
import test from 'node:test'

const { categoryFields, specSheet, compareSheet } = await import('@partscope/fit/' + 'catalog-fields')
test('chassis retention kits have no post or floor base and cannot enter the floor solver', async () => {
  const { inventory } = await import('@partscope/fit/' + 'inventory')
  const kit = {
    type: 11,
    id: 'fixed-kit',
    rig: { info: { mountType: 'chassis', size: [148, 147, 14], unavailable: true } },
  }
  assert.deepEqual(specSheet(kit).missing, [])
  assert.equal(inventory([kit]).lookup.has(kit.id), false)
  const post = { type: 11, rig: { info: { size: [40, 130, 40] } } }
  assert.deepEqual(specSheet(post).missing, ['min', 'max', 'footprint'])
  assert.deepEqual(compareSheet([kit, post]).find((r: { key: string }) => r.key === 'min').values, [
    'N/A',
    '—',
  ])
})
test('all twelve hardware categories have a stable comparison contract', () => {
  assert.equal(categoryFields.length, 12)
  for (const [type, fields] of categoryFields.entries()) {
    const keys = fields.map((f: { key: string }) => f.key)
    assert.equal(new Set(keys).size, fields.length)
    const sheet = specSheet({ type })
    assert.ok(sheet.missing.length)
    assert.deepEqual(
      sheet.missing,
      fields.filter((f: { required: boolean }) => f.required).map((f: { key: string }) => f.key),
    )
  }
})
test('stable fields align aliases and keep supplemental rows, zeroes and targets', () => {
  const a = {
    type: 4,
    capacity: '2 TB',
    cell: 'TLC',
    rig: { info: { length: 80, bus: 'PCIe 5.0', form: 'M.2', format: 2280 } },
    specs: [
      [
        'Board',
        [
          ['主控芯片', 'ASIC', 'die'],
          ['Count', 0, 'a'],
          ['Count', 2, 'b'],
        ],
      ],
      ['Top', [['Count', 1, 'c']]],
    ],
  }
  const b = {
    ...a,
    capacity: undefined,
    specs: [
      [
        'Specs',
        [
          ['标称容量', '2TB'],
          ['控制器', 'Controller', 'chip'],
        ],
      ],
      ['Board', [['Count', 0, 'd']]],
    ],
  }
  assert.deepEqual(specSheet(a).missing, [])
  assert.deepEqual(specSheet({ ...a, cell: '—' }).missing, ['cell'])
  const matrix = compareSheet([a, b])
  const get = (k: string) => matrix.find((r: { key: string }) => r.key === k)
  assert.equal(get('capacity').different, false)
  assert.ok(get('controller').different)
  assert.deepEqual(get('controller').targets, ['die', 'chip'])
  assert.equal(get('plp'), undefined)
  assert.deepEqual(
    matrix.filter((q: { label: string }) => q.label === 'Count').map((q: { values: unknown[] }) => q.values),
    [
      [0, 0],
      [2, '—'],
      [1, '—'],
    ],
  )
  assert.throws(() => compareSheet([a, { type: 1 }]), /Mixed product categories/)
})
