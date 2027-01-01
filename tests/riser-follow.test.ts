import { required, corruptFixture } from './assertions.ts'
import { boardInfo, caseFit, caseMounts, riserFit, sampleCase, sampleFit, xyz } from './fit-fixtures.ts'
import test from 'node:test'
import assert from 'node:assert/strict'

const { checkRiser, riserIssue, riserHidden, riserHostAt } = await import('@partscope/fit/riser')

function sample() {
  const mounts = ['inner', 'outer']
  const paths = mounts.flatMap((mount) =>
    [0, -20.32].map((offset) => ({
      mount,
      offset,
      owner: mount + (offset ? '2' : '1'),
      length: 190,
      bend: 8,
    })),
  )
  const host = {
    owner: 'plug',
    at: xyz(0, 0, 0),
    follow: { ids: ['plug'], axis: xyz(0, 1, 0), min: -20.32, max: 0, paths },
  }
  const gpu = {
    at: xyz(0, 0, 0),
    slots: 1,
    covers: [[]],
    riser: {
      face: 'pegTip' as const,
      owner: 'seat',
      at: xyz(0, 0, 0),
      gen: 5,
      lanes: 16,
      along: xyz(1, 0, 0),
      up: xyz(0, 0, 1),
      host,
      positions: mounts.map((id, i) => ({
        id,
        label: id,
        firstSlot: 0,
        offset: xyz(0, 0, i * 40),
        moves: [{ ids: ['seat'], translation: xyz(0, 0, i * 40) }],
        show: [id + '1'],
        hide: paths.map((p) => p.owner).filter((v) => v !== id + '1'),
      })),
    },
  }
  return {
    paths,
    host,
    gpu,
    chassis: { ...sampleCase(), layout: 'riser' as const, mounts: { ...caseMounts(), gpu } },
  }
}

test('the primary PEG position selects the host and one continuous cable without moving the slide', () => {
  const { paths, host, gpu, chassis } = sample()
  assert.equal(riserIssue(gpu), undefined)
  for (const p of paths) {
    const board = {
      ...boardInfo(),
      peg: 'other',
      expansionSlots: [{ id: 'PEG', primary: true, position: 1, mechanical: 16 }],
      rules: {
        frame: {
          seats: {
            PEG: { axis: xyz(1, 0, 0), at: xyz(0, -p.offset, -0.334) },
            other: { axis: xyz(1, 0, 0), at: xyz(0, 42, 0) },
          },
        },
      },
    }
    const fit = sampleFit()
    fit.case = caseFit({ riser: corruptFixture(riserFit(host), { hostError: Infinity, at: [], moves: [] }) })
    checkRiser({
      v: { chassis, board },
      rows: {},
      fit,
      config: { riserMount: p.mount },
      add: () => {},
      unplaced: new Set(),
    })
    const seat = required(fit.case.riser)
    assert.equal(seat.hostError, 0.334)
    assert.deepEqual(seat.host.at, [0, p.offset, 0])
    assert.deepEqual(seat.at, [0, 0, p.mount === 'outer' ? 40 : 0])
    assert.equal(required(seat.moves).length, p.offset ? 2 : 1)
    const hidden = riserHidden(chassis, fit.case)
    assert.deepEqual(
      paths.filter((c) => !hidden.includes(c.owner)),
      [p],
    )
  }
  assert.deepEqual(riserHostAt(host, [0, -8, 0]), [0, 0, 0])
  assert.deepEqual(riserHostAt(host, [0, -40, 0]), [0, -20.32, 0])
})

test('every slider needs a distinct cable of the same length for each supported host stop', () => {
  const { gpu, paths } = sample()
  const path = required(paths[0])
  path.length++
  assert.ok(riserIssue(gpu))
  path.length--
  paths.pop()
  assert.ok(riserIssue(gpu))
})
