// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import test from 'node:test'
const load = (name: string) => import('../packages/fit/src/' + name + '.js')
const { inventory, resolveConfig } = await load('inventory')
const { withFans } = await load('fan-bank')
const { encode, decode } = await load('selection')
const old = 'sl-inf-r120b'
const fan = (id: string, sku = 'UF-RSLIN120-1B', reverse = true, diameter = 120) => ({
  type: 5,
  id,
  brand: 'Lian Li',
  name: 'Imported model',
  fan: { sku },
  rig: { info: { diameter, reverse, thickness: 25 } },
})
test('sharing resolves the same fan by exact part number without changing mounts, exits or chain membership', () => {
  const index = inventory([fan('new-package')])
  const config = withFans(
    {
      chassis: 'case',
      cooler: 'sink',
      rotors: [
        { owner: 'cooler', host: 'sink', slot: 'left', id: old, quarter: 3 },
        { owner: 'cooler', host: 'sink', slot: 'right', id: 'off' },
      ],
      routing: { targets: { 'bay-3': 'B' }, turns: { 'bay-3': 0 }, rpm: { B: 'bay-3' } },
    },
    [1, 2, 3].map((n) => ({ slot: 'bay-' + n, id: old, reverse: true })),
  )
  const next = resolveConfig(index, config)
  assert.equal(config.fan, old)
  assert.equal(next.fan, 'new-package')
  assert.deepEqual(
    next.fans,
    config.fans.map((b: Record<string, unknown>) => ({ ...b, id: 'new-package' })),
  )
  assert.deepEqual(next.rotors, [{ ...config.rotors[0], id: 'new-package' }, config.rotors[1]])
  assert.equal(next.routing, config.routing)
  assert.equal(index.groups.fan.filter((r: { product?: unknown }) => r.product).length, 1)
  assert.equal(resolveConfig(index, next), next)
  const shared = resolveConfig(index, decode(encode(config).split('/').at(-1)))
  assert.deepEqual(shared.fans, next.fans)
  assert.deepEqual(shared.rotors, next.rotors)
})
test('do not replace an installed fan, mismatched blade, unknown SKU or ambiguous revision', () => {
  const saved = { fan: old }
  for (const catalog of [
    [fan(old), fan('replacement')],
    [fan('one'), fan('two')],
    [fan('wrong', 'other')],
    [fan('normal', undefined, false)],
    [fan('big', undefined, true, 140)],
    [{ ...fan('other'), brand: 'Other' }],
    [],
  ]) {
    assert.equal(resolveConfig(inventory(catalog), saved), saved)
  }
})
