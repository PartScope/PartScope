import test from 'node:test'
import assert from 'node:assert/strict'
import { validateSpecTargets } from '../tools/ps/product-view.ts'

test('spec links must target a labelled row in the final parts list', () => {
  const check = (n: unknown) =>
    validateSpecTargets(
      [
        [
          'Chip',
          [
            ['Speed', '21 Gb/s'],
            ['Model', 'GDDR', n],
          ],
        ],
      ],
      [['First'], ['Second'], []],
    )
  for (const n of [undefined, null, 0, 1]) assert.doesNotThrow(() => check(n))
  for (const n of [-1, 2, 3, 0.5, '1']) assert.throws(() => check(n), /Chip \/ Model/)
})
