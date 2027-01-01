import { chassis as baseChassis } from './fixtures/hardware.ts'
import type { Bounds, Pair, Radiator, RadiatorMount, BuildConfig } from '@partscope/fit/types'
import { required } from './check.ts'
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import test from 'node:test'
import { decode, encode, sanitize } from '@partscope/fit/selection'
import { aboveBlock, canMoveRadiator, railTrials, slideOptions } from '../src/features/builder/rail-trial.ts'

const box = (y: number): Bounds => ({ min: [-3, y, -10], max: [3, y + 5, 10] })
const rail = (id: string, size = 240): RadiatorMount => ({
  id,
  label: id,
  owner: id,
  size,
  at: [0, 100, 0],
  into: [0, -1, 0],
  along: [1, 0, 0],
  fanIds: [],
})
const loop: Radiator = {
  ...rail('tank'),
  span: 240,
  size: [275, 121, 26],
  center: [0, 0, 0],
  stackDepth: 51,
  parts: ['bank'],
  hoses: ['supply', 'return'].map((id) => ({
    id,
    from: [0, 0, 0],
    to: [0, 1, 0],
    fromAxis: [0, 0, 1],
    toAxis: [0, -1, 0],
    length: 400,
    radius: 6,
  })),
}
const config = sanitize({
  cooler: 'unknown',
  gpu: 'new',
  board: 'different',
  psu: 'power',
  chassis: 'future',
  rail: 'left',
  railOffset: 2,
  gpuRail: 'right',
  gpuRailOffset: 10,
  pumpTurn: 0,
  routing: { windows: { lead: 'custom-gate' } },
})
const report = {
  config,
  hoses: [
    { kind: 'hose', ok: false },
    { kind: 'hose', ok: false },
  ],
  wires: [],
}
function machine(c: BuildConfig) {
  const seat = (id?: string, flip?: boolean, slide?: number) => ({
    id: required(id),
    flip,
    box: box(60),
    fixture: {
      ok: true,
      slide: slide || 0,
      ranges: [
        [-8, -5],
        [1, 4],
      ] satisfies Pair[],
    },
  })
  const chassis = {
    ...baseChassis(),
    mounts: {
      ...baseChassis().mounts,
      radiators: [rail('left'), rail('right'), rail('upper'), rail('wide', 360)],
    },
  }
  return {
    fit: {
      coolerTurn: c.pumpTurn,
      case: {
        loop: seat(c.rail, c.flipRail, c.railOffset),
        gpuLoop: seat(c.gpuRail, c.flipGpuRail, c.gpuRailOffset),
        cooler: box(-5),
        gpu: box(-45),
      },
    },
    counts: { bad: 0 },
    v: { chassis, cooler: { mountTurns: [0, 3], radiator: loop }, gpu: { radiator: loop } },
    unplaced: new Set<string>(),
  }
}
test('probe real travel windows independently without crossing a gap or reusing the current seat', () => {
  const values = slideOptions({
    ok: true,
    slide: 0,
    ranges: [
      [-6, -2],
      [0, 0],
      [18, 20],
      [23, 22],
    ],
  })
  assert.ok(values.includes(-4) && values.includes(19))
  assert.ok(values.every((x) => (x >= -6 && x <= -2) || (x >= 18 && x <= 20)))
  assert.deepEqual(slideOptions({ ok: false, ranges: [[-12, 12]] }), [])
})
test('physical up follows the installed case profile and missing block bounds cannot pass', () => {
  assert.ok(aboveBlock(baseChassis(), box(3), box(-4)))
  assert.equal(aboveBlock(baseChassis(), box(3), undefined), false)
  assert.equal(
    aboveBlock(
      {
        ...baseChassis(),
        activeProfile: {
          id: 'reverse',
          label: 'Reverse',
          rotation: [0, 0, 0],
          hide: [],
          worldRotation: [180, 0, 0],
        },
      },
      box(3),
      box(-4),
    ),
    false,
  )
})
test('CPU search respects occupied rails, mounting offsets, manual wiring and the saved rig', () => {
  const prior = JSON.stringify(config),
    r = machine(config)
  assert.ok(canMoveRadiator(r, { cpu: true }))
  const options = railTrials(config, r, report, machine)
  assert.ok(options.length > 1 && options.length <= 12)
  assert.ok(options.some((t) => t.move.change && t.move.id === 'upper'))
  assert.ok(options.some((t) => !t.move.change && t.move.offset < 0))
  for (const { candidate: c } of options) {
    assert.ok(c.rail != null)
    assert.ok(['left', 'upper'].includes(c.rail))
    assert.equal(c.gpuRailOffset, 10)
    assert.deepEqual(c.routing, config.routing)
    assert.equal(required(decode(encode(c).slice(12))).railOffset, c.railOffset)
  }
  assert.equal(JSON.stringify(config), prior)
  assert.deepEqual(railTrials(config, r, { ...report, config: { ...config } }, machine), [])
})
test('GPU rail travel never moves the CPU loop and only verified, elevated seats qualify', () => {
  const gpu = {
    ...report,
    hoses: [
      { kind: 'gpu-hose', ok: false },
      { kind: 'gpu-hose', ok: false },
    ],
  }
  const r = machine(config),
    a = railTrials(config, r, gpu, machine)
  assert.ok(
    a.length && a.every((t) => t.move.gpu && t.candidate.railOffset === 2 && t.candidate.pumpTurn === 0),
  )
  for (const damage of [
    (s) => {
      s.gpuLoop.box = box(-80)
    },
    (s) => {
      s.loop.fixture.slide++
    },
    (s) => {
      s.gpuLoop.fixture.ok = false
    },
    (s) => {
      s.gpuLoop.id = 'phantom'
    },
  ] satisfies ((s: ReturnType<typeof machine>['fit']['case']) => void)[])
    assert.deepEqual(
      railTrials(config, r, gpu, (c) => {
        const x = machine(c)
        damage(x.fit.case)
        return x
      }),
      [],
    )
})
