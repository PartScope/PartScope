// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import test from 'node:test'
const load = (id: string) => import('@partscope/fit/loom/' + id)
const { solveInstallation } = await load('installed')
const { gpuDuctRoute, retryStraight } = await load('gpu-straight')

// Summit mounting frame and a 45-degree card inlet, in millimetres.
function build(z = 113.5) {
  const d = Math.SQRT1_2
  const fromAxis = [1, 0, 0],
    toAxis = [d, 0, d]
  const size = [20.85, 11.63]
  const at = [-74.69, -6.39, 39.84]
  const h = {
    id: 'GPU · 12+4',
    family: 'gpu',
    kind: 'wire',
    cores: 16,
    termination: 'gpu16',
    radius: 5.4,
    from: [-71.67, -162.9, -48.85],
    to: at.map((x, i) => x + 25 * toAxis[i]!),
    fromAxis,
    toAxis,
    fromStraight: 21,
    toStraight: 17,
    plugs: [
      { at: [-90.67, -162.9, -48.85], axis: fromAxis, size, up: [0, 1, 0], depth: 19, keyed: true },
      { at, axis: toAxis, size, up: [-d, 0, d], depth: 25, keyed: true },
    ],
  }
  const w = {
    chassis: 'fractal-summit',
    installed: true,
    bounds: { min: [-247.5, -257.5, -113.5], max: [247.5, 257.5, z] },
    obstacles: [
      { owner: 'deck', min: [-239, -137, -78], max: [35.5, -136, 100] },
      { owner: 'deck', min: [-239, -203, 99.8], max: [194, -138, 101.1] },
      { owner: 'scoop', min: [36, -202, -66], max: [180, -135, 78] },
      { owner: 'floor', min: [-239, -229, -104], max: [195, -228, 104] },
    ],
    tray: {
      plane: -70.446,
      windows: [
        {
          id: 'atx',
          axis: 2,
          at: [55, 27, -79],
          size: [23, 214, 25],
          gate: { at: [55, 27, -79], size: [23, 214, 4.3] },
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
  assert.equal(result.report.ok, true, result.report.reason)
  assert.equal(result.report.noVerifiedElbow, undefined)
  assert.equal(result.report.elbow, undefined)
  assert.equal(result.report.sourceElbow, undefined)
  assert.equal(result.report.strandCheck, null)
  assert.equal(result.tracks.length, 16)
  assert.equal(result.report.through[0].id, 'atx')
  assert.equal(result.report.routeEvidence.length, 2)
  assert.deepEqual(h, before)
})
test('a shell collision and a terminal straight-run deficit cannot enter the soft-wire retry', () => {
  for (const z of [50, 76]) {
    const { h, w } = build(z)
    const [result] = solveInstallation([h], w)
    assert.equal(result.report.ok, false)
    assert.equal(result.report.blockedConnector, true)
    assert.equal(result.report.noVerifiedElbow, true)
    assert.equal(result.path, undefined)
    assert.match(result.report.reason, z === 50 ? /插头包络/ : /直出段/)
  }
})
test('only the native straight lead is eligible, and a selected opening remains mandatory', () => {
  const { h, w } = build()
  const report = { noVerifiedElbow: true }
  assert.equal(retryStraight(h, report), true)
  for (const change of [
    { boot: true },
    { joint: {} },
    { bundle: 'split' },
    { commonPlug: {} },
    { termination: 'gpu-twin' },
    { cores: 8 },
    { fixed: [[1, 2, 3]] },
  ])
    assert.equal(retryStraight({ ...h, ...change }, report), false)
  assert.equal(gpuDuctRoute({ ...h, requiredWindow: 'right' }, w), undefined)
  assert.equal(gpuDuctRoute(h, { ...w, obstacles: [] }), undefined)
  assert.equal(gpuDuctRoute(h, { ...w, chassis: 'other' }), undefined)
  assert.equal(gpuDuctRoute({ ...h, fromAxis: [0, 1, 0] }, w), undefined)
})
