// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import test from 'node:test'

const load = (path: string) => import(path)
const { rankOpenings, rearReturns } = await load('@partscope/fit/loom/choices')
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

const { alternatePumpTurns } = await load('@partscope/fit/case-fit')
const { obstacles, chains, scan } = await load('@partscope/fit/loom/contact')

test('automatic pump clearance follows the installed pad, both hoses and explicit pins', () => {
  const obstacle = { min: [18, 19, 4], max: [22, 21, 8] }
  const hoses = [
    { from: [110, 101, 0], length: 14 },
    { from: [110, 99, 0], length: 14 },
  ]
  const layout = {
    v: {
      cooler: {
        mountTurns: [0, 1, 2, 3],
        contact: [100, 100, 0],
        loopLeads: { fixed: [{ bootSize: [4, 2, 2], bootCenter: [10, 0, 6] }] },
        radiator: { hoses },
      },
      board: { mount: { outliers: [obstacle] } },
    },
    fit: {
      coolerTurn: 0,
      case: {
        origin: [-20, -20, 0],
        coldPlate: [-10, 0, 0],
        loop: { ports: [{ to: [-11, 19, 1] }, { to: [-9, 19, 1] }] },
      },
    },
    unplaced: new Set<string>(),
  }
  assert.deepEqual(alternatePumpTurns(layout, {}), [1])
  assert.deepEqual(alternatePumpTurns(layout, { pumpTurn: 0 }), [])
  assert.deepEqual(alternatePumpTurns(layout, { coolerTurn: 0 }), [])
  layout.unplaced.add('board')
  assert.deepEqual(alternatePumpTurns(layout, {}), [])
  layout.unplaced.clear()
  hoses[1]!.length = 7
  assert.deepEqual(alternatePumpTurns(layout, {}), [])
  hoses[1]!.length = 14
  layout.v.board.mount.outliers = []
  assert.deepEqual(alternatePumpTurns(layout, {}), [])
})

test('a turned collar moves with its joint without moving the bearing or waiving collisions', () => {
  const port = { port: 'joint', min: [-2, -2, 0], max: [2, 2, 14] }
  const bearing = { ...port, bearing: 'joint', min: [-3, -3, -3], max: [3, 3, 0] }
  const world = { bounds, obstacles: [port, bearing] }
  const swivel = { angle: 45, axis: [0, 1, 0], pivot: [0, 0, 0], parts: ['joint'] }
  const report = { ok: true, swivel }
  const sol = [{ line: { fromOwner: 'joint' }, report }]
  const [rotated, base] = obstacles({ world, sol })
  assert.deepEqual(base.min, bearing.min)
  assert.deepEqual(base.max, bearing.max)
  assert.ok(Math.abs(rotated.obb.center[0] - 7 * Math.SQRT1_2) < 1e-8)
  const intersect = (x: number, z: number) => {
    const from = [x, -5, z],
      to = [x, 5, z]
    return scan(
      chains([
        { line: { from, to, fromAxis: [0, 1, 0], toAxis: [0, -1, 0] }, tracks: [{ p: [from, to], r: 0.4 }] },
      ]),
      [rotated],
    )
  }
  assert.equal(intersect(0, 10).length, 0)
  assert.ok(intersect(6, 6).length > 0)
  const at = (d: number) => [d * Math.SQRT1_2, 0, d * Math.SQRT1_2]
  const collar = (l: number) =>
    scan(
      chains([
        {
          line: { fromOwner: 'joint', from: at(l), to: at(24), fromAxis: at(1), toAxis: at(-1) },
          tracks: [{ p: [at(l), at(24)], r: 1 }],
        },
      ]),
      [rotated],
    )
  assert.equal(collar(14).length, 0)
  assert.ok(collar(13).length > 0)
  assert.deepEqual(port.min, [-2, -2, 0])
  report.ok = false
  assert.deepEqual(obstacles({ world, sol })[0].min, port.min)
})

test('long returns use real openings even with arbitrary case, port and socket IDs', () => {
  const base = rig(),
    source = { ...lead, family: 'type-e', cores: 0, from: [-70, 42, 25], to: [71, 0, 18] }
  const first = rearReturns(source, base)
  assert.deepEqual(first, ['q', 'p'])
  assert.equal(rearReturns({ ...source, to: [-78, 5, 20] }, base)[0], 'p')
  const other = {
    ...base,
    tray: {
      ...base.tray,
      windows: [
        opening('field', 65),
        { ...opening('tie', 71), tieSlot: true },
        { ...opening('vertical', 71), axis: 0 },
        { ...opening('not-a-hole', 71), guideOnly: true },
      ],
    },
  }
  assert.deepEqual(rearReturns(source, other), ['field'])
  assert.deepEqual(rearReturns({ ...source, requiredWindow: 'user-selection' }, other), [])
  assert.deepEqual(rearReturns({ ...source, to: [71, 0, -17] }, other), [])
  assert.deepEqual(rearReturns(source, { ...base, tray: { windows: base.tray.windows } }), [])
})

test('without a cable spine each end selects its own opening, on either side of an unseen board', async () => {
  const { traySpace } = await load('../packages/fit/src/tray-routes.js')
  const { pairedOpenings } = await load('@partscope/fit/loom/choices')
  const gate = (id: string, x: number, y: number, width: number, height: number) => {
    const at = [x, y, 0]
    return {
      role: 'window',
      id,
      owner: 'panel',
      axis: 2,
      at,
      size: [width, height, 4],
      gate: { at, size: [width, height, 1] },
    }
  }
  for (const x of [-130, 10]) {
    const zones = [gate('feed', -22, -166, 112, 68), gate('socket-end', x, 190, 53, 19)]
    const tray = traySpace({ version: 1, zones }, new Map(), new Set(), { z: 7 })
    assert.equal(tray.channel, undefined)
    assert.equal(traySpace({ version: 1, zones }, new Map(), new Set(['panel']), { z: 7 }), undefined)
    const raw = {
      ...lead,
      from: [-60, -185, 95],
      to: [x, 163, 36],
      fromAxis: [1, 0, 0],
      toAxis: [0, 0, 1],
      fromStraight: 12,
      toStraight: 4,
      plugs: [
        { at: [-79, -185, 95], axis: [1, 0, 0], up: [0, -1, 0], depth: 19, size: [17, 10] },
        { at: [x, 163, 20], axis: [0, 0, 1], up: [0, 1, 0], depth: 16, size: [17, 10] },
      ],
    }
    const w = {
      installed: true,
      bounds: { min: [-210, -240, -34], max: [210, 230, 182] },
      obstacles: [],
      tray,
    }
    const { lines, world } = planInstallation([raw], w, {
      chassis: 'arbitrary',
      board: 'unknown',
      freeRoute: true,
    })
    assert.deepEqual(pairedOpenings(lines[0], world)[0], { into: 'feed', out: 'socket-end' })
    assert.deepEqual(pairedOpenings({ ...raw, requiredWindow: 'missing' }, world), [])
    assert.deepEqual(pairedOpenings({ ...raw, from: [-60, -185, -30] }, world), [])
    const [r] = solveInstallation(lines, world)
    assert.equal(r.report.ok, true, r.report.reason)
    assert.equal(r.report.strandCheck, null)
    assert.deepEqual(
      r.report.through.map((g: { id: string }) => g.id),
      ['feed', 'socket-end'],
    )
    assert.equal(r.tracks.length, 8)
    for (const t of r.tracks) assert.ok(t.p.some((p: number[]) => p[2]! < 0))
  }
})
