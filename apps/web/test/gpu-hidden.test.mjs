import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gpuHidden } from '@partscope/fit/cooling'

const card = {
  modules: {
    default: 'low',
    options: [
      { id: 'low', label: 'Low profile', ids: ['short-bracket'] },
      { id: 'full', label: 'Full height', ids: ['tall-bracket', 'retaining-screw'] },
    ],
  },
}

test('the installed PCIe bracket follows the chassis selection, then the card default', () => {
  assert.deepEqual(gpuHidden(card, { gpuBracket: 'full' }), ['short-bracket'])
  assert.deepEqual(gpuHidden(card, { gpuBracket: 'low' }), ['tall-bracket', 'retaining-screw'])
  assert.deepEqual(gpuHidden(card), ['tall-bracket', 'retaining-screw'])
  assert.deepEqual(gpuHidden({}, {}), [])
})

test('card inspection and display exclude only the removed stock, caps and routed hoses', () => {
  const fit = { gpuBracket: 'full', gpuLoop: { fixture: { fanSupport: { hideScrews: ['short-bolts'] } } } }
  const model = {
    ...card,
    fitHidden: ['cap'],
    radiator: { hoses: [{ id: 'out', mesh: 'out-shell' }, { id: 'in' }] },
  }
  const swaps = [
    { owner: 'cooler', hide: ['cpu-fan'] },
    { owner: 'gpu', hide: ['fan-rim', 'rotor'] },
  ]
  assert.deepEqual(
    new Set(gpuHidden(model, fit, swaps)),
    new Set(['fan-rim', 'rotor', 'short-bolts', 'cap', 'short-bracket', 'out-shell', 'in']),
  )
  assert.deepEqual(gpuHidden(model, { gpuBracket: 'full' }), ['cap', 'short-bracket'])
})
