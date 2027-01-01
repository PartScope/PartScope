import { boardInfo, caseFit, caseMounts, sampleCase, sampleFit, xyz } from './fit-fixtures.ts'
import { required, corruptFixture } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

const { caseEquipment } = await import('../packages/fit/src/case-equipment.ts')
const { caseMatrices } = await import('../packages/fit/src/placement.ts')
const { sandwichBracketReview } = await import('../packages/fit/src/sandwich-seat.ts')
const { checkRiser, cardOverlaps, riserIssue } = await import('../packages/fit/src/riser.ts')

const hash = 'v-847002411fd846'
const close = (x: number, y: number) => assert.ok(Math.abs(x - y) < 1e-6, x + ' != ' + y)

function sample(step: number) {
  const z = -step * 5
  const ids = [
    'riser-seat',
    'riser-catch',
    'riser-host',
    'riser-ribbons',
    'riser-board',
    'riser-fastener-rear',
    'riser-fastener-front',
    'riser-bar',
    'gpu-clip-lock',
    'gpu-clip-long',
  ]
  return {
    ...sampleCase(),
    layout: 'riser' as const,
    gpuD: 65 + z,
    sideInnerZ: { negative: -66.137, positive: 66.103 },
    activeProfile: {
      label: 'Sandwich',
      hide: [],
      rotation: xyz(0, 0, 0),
      id: 'slot' + (325 - step * 25),
      moves: step ? [{ ids, translation: xyz(0, 0, z) }] : [],
    },
    keepouts: [
      {
        owner: 'riser-seat',
        label: 'riser-seat',
        min: xyz(-112.27, 42.832, -5.136 + z),
        max: xyz(-23.27, 53.927, 3.332 + z),
      },
    ],
    mounts: {
      ...caseMounts(),
      gpu: {
        at: xyz(-157.05, 49.824, 2.763 + z),
        slots: Math.floor((65 + z) / 20),
        riser: {
          face: 'pegTip' as const,
          owner: 'riser-seat',
          at: xyz(-67.77, 49.824, -0.902 + z),
          along: xyz(1, 0, 0),
          up: xyz(0, -1, 0),
          gen: 4,
          lanes: 16,
          folds: ['riser-ribbons', 'riser-wide'],
          host: { owner: 'riser-host', at: xyz(-67.77, -97.476, 13.808 + z) },
          positions: [
            {
              id: 'standard',
              label: 'Standard',
              offset: xyz(0, 0, 0),
              firstSlot: 0,
              maxGpu: 325,
              gpuD: 65 + z,
            },
          ],
        },
      },
    },
  }
}

test('T1 reverse receiver follows every spine stop; supports and ribbon do not move relative to the PCB', () => {
  for (let i = 0; i < 10; i++) {
    const source = sample(i),
      copy = structuredClone(source)
    const h = caseEquipment(source, hash)
    assert.equal(sandwichBracketReview(source, 2), false)
    assert.equal(sandwichBracketReview(h, 2), i === 5)
    assert.equal(sandwichBracketReview(h, 1), false)
    assert.ok(h.mounts != null)
    assert.equal(riserIssue(h.mounts.gpu), undefined)
    const matrix = caseMatrices({ activeProfile: h.activeProfile })
    const delta = (name: string, k: number) => matrix.get(name)?.elements[12 + k] ?? 0
    const z = -i * 5
    for (const id of ['riser-seat', 'riser-catch']) {
      close(delta(id, 0), 0.1)
      close(delta(id, 2), z - 3.4)
    }
    for (const id of [
      'riser-host',
      'riser-board',
      'riser-bar',
      'riser-ribbons',
      'riser-fastener-front',
      'riser-fastener-rear',
    ])
      close(delta(id, 2), z)
    for (const id of ['gpu-clip-lock', 'gpu-clip-long']) {
      close(delta(id, 1), 0.091)
      close(delta(id, 2), z)
    }
    assert.ok(h.mounts.gpu.riser != null)
    const seat = h.mounts.gpu.riser.at
    close(seat[0], -67.77 + delta('riser-seat', 0))
    close(seat[2], -0.902 + delta('riser-seat', 2))
    assert.ok(h.keepouts != null)
    close((required(h.keepouts[0]).min[2] + required(h.keepouts[0]).max[2]) / 2, seat[2])
    assert.deepEqual(source, copy)
    assert.equal(caseEquipment(source, 'another-revision'), source)
    assert.equal(caseEquipment(h, hash), h)
  }
})

test('full-height long card envelopes clear a flush SFX while actual PSU conflicts remain', () => {
  for (let i = 0; i < 6; i++) {
    const h = caseEquipment(sample(i), hash)
    assert.ok(h.mounts != null)
    const r = h.mounts.gpu.riser
    assert.ok(r != null)
    const board = {
      ...boardInfo(),
      peg: 'PEG',
      rules: { frame: { seats: { PEG: { axis: xyz(1, 0, 0), at: xyz(-67.77, 97.476, r.host.at[2]) } } } },
    }
    for (const gpu of [
      {
        size: xyz(304, 137, 40),
        edge: { tip: xyz(-57.8825, -61.3765, -15.5) },
        bodyBounds: { min: xyz(-146.1675, -61.3765, -20), max: xyz(157.8325, 75.6235, 20) },
      },
      { size: xyz(304.8, 137.16, 40), edge: { tip: xyz(-56.0924, -60.1549, -15.248) } },
      { size: xyz(325, 140, h.gpuD), edge: { tip: xyz(-60, -62, -17) } },
    ]) {
      const fit = sampleFit()
      fit.case = corruptFixture(caseFit(), {
        gpu: { min: [0, 0, NaN], max: [] },
        riser: { at: [] },
      })
      const unplaced = new Set<string>()
      checkRiser({ v: { chassis: h, board, gpu }, rows: {}, fit, config: {}, add: () => {}, unplaced })
      assert.equal(unplaced.has('gpu'), false)
      assert.ok(r != null)
      assert.deepEqual(required(fit.case.riser).at, r.at)
      assert.ok(h.sideInnerZ != null)
      assert.ok(required(fit.case.gpu).min[2] >= h.sideInnerZ.negative)
      const supply = {
        min: [30.13, -89.466, 1.783 - 5 * i] as [number, number, number],
        max: xyz(155.13, 10.534, 65.283 - 5 * i),
      }
      assert.equal(cardOverlaps(fit.case, supply, 0.2), false)
      supply.min[2] -= 3
      assert.equal(cardOverlaps(fit.case, supply, 0.2), true)
    }
  }
})
