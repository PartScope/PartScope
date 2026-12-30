// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import test from 'node:test'

const load = (path: string) => import(path)
const { rankOpenings } = await load('@partscope/fit/loom/choices')
const { sampledPath, solveInstallation } = await load('@partscope/fit/loom/installed')
const { planInstallation } = await load('@partscope/fit/installed-routing')
const { installedExit } = await load('@partscope/fit/flex')
const { wires } = await load('@partscope/fit/loom/native')
const { service } = await load('@partscope/fit/loom/clearance')

function opening(id: string, x: number, y = 0) {
  const gate = { at: [x, y, 0], size: [26, 20, 2] }
  return { id, label: id, axis: 2, gate, ...gate }
}
const bounds = { min: [-130, -100, -65], max: [130, 100, 80] }
function rig() {
  return {
    installed: true,
    bounds,
    obstacles: [],
    tray: {
      plane: 1,
      channels: [],
      anchors: [],
      passages: [],
      windows: [opening('p', -76), opening('q', 76)],
    },
  }
}
const lead = {
  family: 'eps',
  id: 'auxiliary',
  kind: 'wire',
  from: [0, -60, -37],
  to: [72, 8, 30],
  fromAxis: [0, 1, 0],
  toAxis: [0, 0, 1],
  fromStraight: 5,
  toStraight: 5,
  radius: 3.7,
  cores: 8,
}
test('a moved socket and a blocked aperture change the ranking without a parts lookup', () => {
  const w = rig()
  assert.equal(rankOpenings(lead, w)[0].id, 'q')
  assert.equal(rankOpenings({ ...lead, to: [-73, 8, 25] }, w)[0].id, 'p')
  const switched = { ...w, tray: { ...w.tray, windows: [opening('fresh', 76), opening('q', -76)] } }
  assert.equal(rankOpenings(lead, switched)[0].id, 'fresh')
  const obstructed = { ...w, obstacles: [{ min: [60, -16, -8], max: [91, 16, 9] }] }
  assert.equal(rankOpenings(lead, obstructed)[0].id, 'p')
  assert.deepEqual(rankOpenings({ ...lead, requiredWindow: 'q' }, obstructed), [{ id: 'q' }])
  assert.deepEqual(rankOpenings({ ...lead, requiredWindow: 'missing' }, w), [])
  const rear = { ...lead, from: [0, 20, 28], to: [67, 0, -20] }
  assert.equal(rankOpenings(rear, w)[0].firstSide, 1)
})
test('shared openings account for installed wires and ignore tie points', () => {
  const w = rig(),
    two = { ...lead, to: [0, 8, 30] }
  const tie = { ...opening('tie', 0), tieSlot: true }
  w.tray.windows.push(tie)
  assert.equal(rankOpenings(two, w, new Map([['p', 180]]))[0].id, 'q')
  assert.equal(rankOpenings(two, w, new Map([['q', 180]]))[0].id, 'p')
})
test('new case and board IDs use their actual two faces and obey a selected hole', () => {
  const h = {
    ...lead,
    family: 'audio',
    cores: 0,
    radius: 1.4,
    from: [-64, 0, -35],
    to: [-64, 0, 35],
    fromAxis: [0, 0, 1],
    toAxis: [0, 0, -1],
    length: 6,
  }
  for (const x of [-64, 64]) {
    const w = rig()
    w.tray.windows = [opening('my-port', x), opening('other', -x)]
    const current = { ...h, from: [x, 0, -35], to: [x, 0, 35] }
    const input = planInstallation([current], w, {
      chassis: 'unknown',
      board: 'not-in-gallery',
      freeRoute: true,
    })
    const [row] = solveInstallation(input.lines, input.world)
    assert.equal(row.report.ok, true, row.report.reason)
    assert.equal(row.report.through[0].id, 'my-port')
    assert.ok(row.report.length > h.length)
  }
})
const plugged = {
  ...lead,
  installed: true,
  length: 10000,
  from: [-99, 0, -35],
  fromAxis: [-1, 0, 0],
  to: [90, 20, 10],
  toAxis: [1, 0, 0],
  plugs: [
    { up: [0, 1, 0], axis: [-1, 0, 0], at: [-99, 0, -35] },
    { up: [0, 1, 0], axis: [1, 0, 0], at: [90, 20, 10] },
  ],
}
test('only the inferred loose-core exit retries a round envelope failure', () => {
  const narrow = { ...bounds, min: [-124, -100, -65] }
  assert.equal(installedExit(plugged, narrow).bendGrade, 'inferred')
  assert.equal(installedExit(plugged, bounds), plugged)
  for (const override of [
    { boot: true },
    { minBendRadius: 14 },
    { maxBendDegPer10: 32 },
    { strandDiameter: 2.2 },
    { plugs: [] },
    { family: 'gpu' },
  ]) {
    const h = { ...plugged, ...override }
    assert.equal(installedExit(h, narrow), h)
  }
})
test('every core stays on a long curved sampled path between connector frames', () => {
  const p = sampledPath([
    [-99, 0, -35],
    [-105, 0, -35],
    [-109, 11, -35],
    [-82, 60, -35],
    [0, 70, -35],
    [55, 55, -1],
    [110, 38, 10],
    [100, 20, 10],
    [90, 20, 10],
  ])
  const tracks = wires(p, plugged)
  assert.equal(tracks.length, 8)
  for (const t of tracks) {
    assert.ok(t.p.length > 120)
    assert.ok(t.p.some((q: number[]) => Math.abs(q[0]!) < 5 && q[1]! > 64))
  }
})
test('tray markings behind a panel are not service holes', () => {
  const section = (y: number, z: number) => ({ owner: 'tray', min: [-33, y, z], max: [33, y + 5, z + 1] })
  const w = rig()
  assert.deepEqual(service({ ...w, obstacles: [section(-70, 3), section(65, 3)] }), [])
  assert.equal(service({ ...w, obstacles: [section(-70, 0), section(65, 0)] }, true)[0].min[2], 0)
})
