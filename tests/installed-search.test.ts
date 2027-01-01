// SPDX-License-Identifier: AGPL-3.0-only
import { xyz } from './fit-fixtures.ts'
import { required } from './assertions.ts'
import type { Triple } from '@partscope/fit/types'
import assert from 'node:assert/strict'
import test from 'node:test'

const { blocks, chains, fixedContacts, scan } = await import('@partscope/fit/loom/contact')
const { solveFlexible } = await import('@partscope/fit/flex')

function run(x: number, y: number, z: number, r: number, vertical = false) {
  const p = Array.from({ length: 20 }, (_, i): Triple => [x + (vertical ? 0 : i), y + (vertical ? i : 0), z])
  return {
    line: {
      family: 'pwm',
      kind: 'wire',
      radius: r,
      from: required(p[0]),
      to: required(p.at(-1)),
      fromAxis: xyz(1, 0, 0),
      toAxis: xyz(-1, 0, 0),
    },
    tracks: [{ p, r }],
  }
}
test('indexed contacts retain exact fixed wire and obstacle hits across relaxation passes', () => {
  const boxes = Array.from({ length: 100 }, (_, i) => ({
    id: i,
    min: xyz(i * 4, 0, -1),
    max: xyz(i * 4 + 0.75, 3, 2),
  }))
  const fixed = blocks(
    chains(Array.from({ length: 50 }, (_, i) => run(i * 8 - 0.5, -9, i % 4, 0.6 + (i % 5) * 0.15, true))),
  )
  const frame = fixedContacts(boxes, fixed)
  for (const x of [5, 322, 15, 147, 277]) {
    const active = chains([run(x, 1.1, 0.5, 1), run(x + 0.1, 1.4, 2, 0.95)])
    for (const pad of [0, 0.06]) {
      const expected = scan(active, boxes, pad, { stationary: fixed })
      assert.ok(expected.some((v: { box?: object }) => v.box))
      assert.ok(expected.some((v: { b?: object }) => v.b && fixed.some((b: { w: object }) => v.b === b.w)))
      assert.deepEqual(scan(active, boxes, pad, frame), expected)
    }
  }
})

test('a successful installed pass never enumerates spare PSU ports', () => {
  let attempts = 0
  const line = {
    kind: 'wire',
    family: 'pcie',
    id: 'aux',
    radius: 1.2,
    from: xyz(0, 0, 0),
    to: xyz(40, 0, 0),
    fromAxis: xyz(1, 0, 0),
    toAxis: xyz(-1, 0, 0),
    length: 20,
    outletBank: 'shared',
    get spareOutlets() {
      attempts++
      return []
    },
  }
  let completed = 0
  const [row] = solveFlexible([line], {}, (rows: { report: { ok: boolean } }[]) => {
    completed++
    assert.equal(required(rows[0]).report.ok, false)
    return [{ report: { ok: true } }]
  })
  assert.ok(row != null)
  assert.equal(row.report.ok, true)
  assert.equal(completed, 1)
  assert.equal(attempts, 0)
  solveFlexible([line])
  assert.equal(attempts, 1)
})
