import { caseFit } from './fixtures/hardware.ts'
import { recipeLoop } from '@partscope/fit/recipe-loop'
import { radiatorPose } from '@partscope/fit/liquid'
import type { FittedRotor, RotorChoice, GpuInfo } from '@partscope/fit/types'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gpuHidden, validLoop } from '@partscope/fit/cooling'

const card: GpuInfo = {
  size: [180, 120, 40],
  modules: {
    label: 'Bracket',
    default: 'low',
    options: [
      { id: 'low', label: 'Low profile', ids: ['short-bracket'] },
      { id: 'full', label: 'Full height', ids: ['tall-bracket', 'retaining-screw'] },
    ],
  },
}

test('the installed PCIe bracket follows the chassis selection, then the card default', () => {
  assert.deepEqual(gpuHidden(card, { ...caseFit(), gpuBracket: 'full' }), ['short-bracket'])
  assert.deepEqual(gpuHidden(card, { ...caseFit(), gpuBracket: 'low' }), ['tall-bracket', 'retaining-screw'])
  assert.deepEqual(gpuHidden(card), ['tall-bracket', 'retaining-screw'])
  assert.deepEqual(gpuHidden({ size: [180, 120, 40] }, caseFit()), [])
})

test('card inspection and display exclude only the removed stock, caps and routed hoses', () => {
  const radiator = recipeLoop()
  assert.ok(validLoop(radiator))
  const [supply, returnLine] = radiator.hoses
  assert.ok(supply && returnLine)
  const { mesh: _mesh, ...returnPort } = returnLine
  radiator.hoses = [
    { ...supply, id: 'out', mesh: 'out-shell' },
    { ...returnPort, id: 'in' },
  ]
  const gpuLoop = radiatorPose(radiator, {
    id: 'top',
    label: 'Top',
    owner: 'top',
    size: 360,
    fanIds: [],
    at: [0, 0, 0],
    along: [1, 0, 0],
    into: [0, -1, 0],
  })
  gpuLoop.fixture.fanSupport = { selected: [0], core: 27, grip: 15, hideScrews: ['short-bolts'] }
  const fit = { ...caseFit(), gpuBracket: 'full', gpuLoop }
  const model = { ...card, fitHidden: ['cap'], radiator }
  const swap = (owner: RotorChoice['owner'], hide: string[]): FittedRotor => ({
    owner,
    hide,
    assetKey: 'rotor@' + owner + '/rad-1',
    site: undefined,
    choice: { id: 'off', host: owner, owner, slot: 'rad-1' },
  })
  const swaps = [swap('cooler', ['cpu-fan']), swap('gpu', ['fan-rim', 'rotor'])]
  assert.deepEqual(
    new Set(gpuHidden(model, fit, swaps)),
    new Set(['fan-rim', 'rotor', 'short-bolts', 'cap', 'short-bracket', 'out-shell', 'in']),
  )
  assert.deepEqual(gpuHidden(model, { ...caseFit(), gpuBracket: 'full' }), ['cap', 'short-bracket'])
})
