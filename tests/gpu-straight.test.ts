// SPDX-License-Identifier: AGPL-3.0-only
import { xyz } from './fit-fixtures.ts'
import type { Wire, Triple } from '@partscope/fit/types'
import { map3 } from '../packages/fit/src/axes.ts'
import { required, corruptFixture } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
const { solveInstallation } = await import('@partscope/fit/loom/installed')
const { gpuDuctRoute, retryStraight } = await import('@partscope/fit/loom/gpu-straight')

// Summit mounting frame and a 45-degree card inlet, in millimetres.
function build(z = 113.5) {
  const d = Math.SQRT1_2
  const fromAxis: [number, number, number] = [1, 0, 0],
    toAxis: [number, number, number] = [d, 0, d]
  const size: [number, number] = [20.85, 11.63]
  const at: Triple = [-74.69, -6.39, 39.84]
  const h = {
    id: 'GPU · 12+4',
    family: 'gpu',
    kind: 'wire',
    cores: 16,
    termination: 'gpu16',
    radius: 5.4,
    from: xyz(-71.67, -162.9, -48.85),
    to: map3(at, (x, i) => x + 25 * toAxis[i]),
    fromAxis,
    toAxis,
    fromStraight: 21,
    toStraight: 17,
    plugs: [
      { at: xyz(-90.67, -162.9, -48.85), axis: fromAxis, size, up: xyz(0, 1, 0), depth: 19, keyed: true },
      { at, axis: toAxis, size, up: xyz(-d, 0, d), depth: 25, keyed: true },
    ],
  }
  const w = {
    chassis: 'fractal-summit',
    installed: true,
    bounds: { min: xyz(-247.5, -257.5, -113.5), max: xyz(247.5, 257.5, z) },
    obstacles: [
      { owner: 'deck', min: xyz(-239, -137, -78), max: xyz(35.5, -136, 100) },
      { owner: 'deck', min: xyz(-239, -203, 99.8), max: xyz(194, -138, 101.1) },
      { owner: 'scoop', min: xyz(36, -202, -66), max: xyz(180, -135, 78) },
      { owner: 'floor', min: xyz(-239, -229, -104), max: xyz(195, -228, 104) },
    ],
    tray: {
      channels: [],
      plane: -70.446,
      windows: [
        {
          id: 'atx',
          axis: 2,
          at: xyz(55, 27, -79),
          size: xyz(23, 214, 25),
          gate: { at: xyz(55, 27, -79), size: xyz(23, 214, 4.3) },
        },
      ],
      passages: [],
      anchors: [],
    },
  }
  return { h, w }
}
test('a straight 12+4 can reach the lower grommet around the air duct without adding an elbow', () => {
  const { h, w } = build()
  const before = structuredClone(h)
  const [result] = solveInstallation([h], w)
  assert.ok(result != null)
  assert.equal(result.report.ok, true, result.report.reason)
  assert.equal(result.report.noVerifiedElbow, undefined)
  assert.equal(result.report.elbow, undefined)
  assert.equal(result.report.sourceElbow, undefined)
  assert.equal(result.report.strandCheck, null)
  assert.ok(result.tracks != null)
  assert.equal(result.tracks.length, 16)
  assert.ok(result.report.through != null)
  assert.equal(required(result.report.through[0]).id, 'atx')
  assert.ok(result.report.routeEvidence != null)
  assert.equal(result.report.routeEvidence.length, 2)
  assert.deepEqual(h, before)
})
test('a shell collision and a terminal straight-run deficit cannot enter the soft-wire retry', () => {
  for (const z of [50, 76]) {
    const { h, w } = build(z)
    const [result] = solveInstallation([h], w)
    assert.ok(result != null)
    assert.equal(result.report.ok, false)
    assert.equal(result.report.blockedConnector, true)
    assert.equal(result.report.noVerifiedElbow, true)
    assert.equal(result.path, undefined)
    assert.ok(result.report.reason != null)
    assert.match(result.report.reason, z === 50 ? /插头包络/ : /直出段/)
  }
})
test('only the native straight lead is eligible, and a selected opening remains mandatory', () => {
  const { h, w } = build()
  const report = { ok: false, noVerifiedElbow: true }
  assert.equal(retryStraight(h, report), true)
  for (const change of [
    { boot: true },
    { joint: {} },
    { bundle: 'split' },
    { commonPlug: {} },
    { termination: 'gpu-twin' },
    { cores: 8 },
    { fixed: [xyz(1, 2, 3)] },
  ])
    assert.equal(retryStraight(corruptFixture<Wire>(h, change), report), false)
  assert.equal(gpuDuctRoute({ ...h, requiredWindow: 'right' }, w), undefined)
  assert.equal(gpuDuctRoute(h, { ...w, obstacles: [] }), undefined)
  assert.equal(gpuDuctRoute(h, { ...w, chassis: 'other' }), undefined)
  assert.equal(gpuDuctRoute({ ...h, fromAxis: [0, 1, 0] }, w), undefined)
})
