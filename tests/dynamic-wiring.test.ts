// SPDX-License-Identifier: AGPL-3.0-only
import {
  assertConnected,
  boardInfo,
  caseFit,
  fittedRadiator,
  sampleFit,
  sampleWire,
  xy,
  xyz,
} from './fit-fixtures.ts'
import type { Wire, Triple } from '@partscope/fit/types'
import { required, corruptFixture } from './assertions.ts'
import { Vector3 } from 'three'
import assert from 'node:assert/strict'
import test from 'node:test'

const { rankOpenings, rearReturns } = await import('@partscope/fit/loom/choices')
const { sampledPath, solveInstallation } = await import('@partscope/fit/loom/installed')
const { planInstallation } = await import('@partscope/fit/installed-routing')
const { installedExit } = await import('@partscope/fit/flex')
const { wires } = await import('@partscope/fit/loom/native')
const { service } = await import('@partscope/fit/loom/clearance')

function opening(id: string, x: number, y = 0) {
  const gate = { at: xyz(x, y, 0), size: xyz(26, 20, 2) }
  return { id, label: id, axis: 2, gate, ...gate }
}
const bounds = { min: xyz(-130, -100, -65), max: xyz(130, 100, 80) }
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
  from: xyz(0, -60, -37),
  to: xyz(72, 8, 30),
  fromAxis: xyz(0, 1, 0),
  toAxis: xyz(0, 0, 1),
  fromStraight: 5,
  toStraight: 5,
  radius: 3.7,
  cores: 8,
}
test('a moved socket and a blocked aperture change the ranking without a parts lookup', () => {
  const w = rig()
  assert.equal(required(rankOpenings(lead, w)[0]).id, 'q')
  assert.equal(required(rankOpenings({ ...lead, to: [-73, 8, 25] }, w)[0]).id, 'p')
  const switched = { ...w, tray: { ...w.tray, windows: [opening('fresh', 76), opening('q', -76)] } }
  assert.equal(required(rankOpenings(lead, switched)[0]).id, 'fresh')
  const obstructed = { ...w, obstacles: [{ min: xyz(60, -16, -8), max: xyz(91, 16, 9) }] }
  assert.equal(required(rankOpenings(lead, obstructed)[0]).id, 'p')
  assert.deepEqual(rankOpenings({ ...lead, requiredWindow: 'q' }, obstructed), [{ id: 'q' }])
  assert.deepEqual(rankOpenings({ ...lead, requiredWindow: 'missing' }, w), [])
  const rear = { ...lead, from: xyz(0, 20, 28), to: xyz(67, 0, -20) }
  assert.equal(required(rankOpenings(rear, w)[0]).firstSide, 1)
})
test('shared openings account for installed wires and ignore tie points', () => {
  const w = rig(),
    two = { ...lead, to: xyz(0, 8, 30) }
  const tie = { ...opening('tie', 0), tieSlot: true }
  w.tray.windows.push(tie)
  assert.equal(required(rankOpenings(two, w, new Map([['p', 180]]))[0]).id, 'q')
  assert.equal(required(rankOpenings(two, w, new Map([['q', 180]]))[0]).id, 'p')
})
test('new case and board IDs use their actual two faces and obey a selected hole', () => {
  const h = {
    ...lead,
    family: 'audio',
    cores: 0,
    radius: 1.4,
    from: xyz(-64, 0, -35),
    to: xyz(-64, 0, 35),
    fromAxis: xyz(0, 0, 1),
    toAxis: xyz(0, 0, -1),
    length: 6,
  }
  for (const x of [-64, 64]) {
    const w = rig()
    w.tray.windows = [opening('my-port', x), opening('other', -x)]
    const current = { ...h, from: xyz(x, 0, -35), to: xyz(x, 0, 35) }
    const input = planInstallation([current], w, {
      chassis: 'unknown',
      board: 'not-in-gallery',
      freeRoute: true,
    })
    const [row] = solveInstallation(input.lines, input.world)
    assert.ok(row != null)
    assert.equal(row.report.ok, true, row.report.reason)
    assert.equal(required(row.report.through?.[0]).id, 'my-port')
    assert.ok(required(row.report.length) > h.length)
  }
})
const plugged = {
  ...lead,
  installed: true,
  length: 10000,
  from: xyz(-99, 0, -35),
  fromAxis: xyz(-1, 0, 0),
  to: xyz(90, 20, 10),
  toAxis: xyz(1, 0, 0),
  plugs: [
    { depth: 0, size: xy(13, 8), up: xyz(0, 1, 0), axis: xyz(-1, 0, 0), at: xyz(-99, 0, -35) },
    { depth: 0, size: xy(13, 8), up: xyz(0, 1, 0), axis: xyz(1, 0, 0), at: xyz(90, 20, 10) },
  ],
}
test('only the inferred loose-core exit retries a round envelope failure', () => {
  const narrow = { ...bounds, min: xyz(-124, -100, -65) }
  assert.equal(installedExit(plugged, narrow).bendGrade, 'inferred')
  assert.equal(installedExit(plugged, bounds), plugged)
  for (const override of [
    { boot: true as const },
    { minBendRadius: 14 },
    { maxBendDegPer10: 32 },
    { strandDiameter: 2.2 },
    { plugs: [] },
    { family: 'gpu' },
  ]) {
    const h = override.boot
      ? corruptFixture<Wire>(plugged, { boot: override.boot })
      : { ...plugged, ...override }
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
    assert.ok(t.p.some((q) => Math.abs(q[0]) < 5 && q[1] > 64))
  }
})
test('tray markings behind a panel are not service holes', () => {
  const section = (y: number, z: number) => ({
    owner: 'tray',
    min: xyz(-33, y, z),
    max: xyz(33, y + 5, z + 1),
  })
  const w = rig()
  assert.deepEqual(service({ ...w, obstacles: [section(-70, 3), section(65, 3)] }), [])
  assert.equal(required(service({ ...w, obstacles: [section(-70, 0), section(65, 0)] }, true)[0]).min[2], 0)
})

const { alternatePumpTurns } = await import('@partscope/fit/case-fit')
const { obstacles, chains, scan } = await import('@partscope/fit/loom/contact')

test('automatic pump clearance follows the installed pad, both hoses and explicit pins', () => {
  const obstacle = { id: 'component', min: xyz(18, 19, 4), max: xyz(22, 21, 8) }
  const hoses = [101, 99].map((y, i) => ({
    id: 'hose-' + i,
    from: xyz(110, y, 0),
    fromAxis: xyz(1, 0, 0),
    to: xyz(-11 + 2 * i, 19, 1),
    toAxis: xyz(0, -1, 0),
    radius: 1,
    length: 14,
  }))
  const layout = {
    v: {
      cooler: {
        size: xyz(32, 32, 10),
        sockets: [],
        mountTurns: [0, 1, 2, 3],
        contact: xyz(100, 100, 0),
        loopLeads: {
          version: 1,
          fixed: [
            {
              id: 'lead',
              at: xyz(10, 0, 6),
              axis: xyz(1, 0, 0),
              usage: 'pump',
              location: 'block',
              radius: 1,
              bootSize: xyz(4, 2, 2),
              bootCenter: xyz(10, 0, 6),
            },
          ],
        },
        radiator: { hoses },
      },
      board: { ...boardInfo(), mount: { outliers: [obstacle] } },
    },
    fit: {
      ...sampleFit(),
      coolerTurn: 0,
      case: {
        ...caseFit(),
        origin: xyz(-20, -20, 0),
        coldPlate: xyz(-10, 0, 0),
        loop: {
          ...fittedRadiator(obstacle),
          ports: hoses.map(({ to, toAxis }) => ({ to, toAxis, collar: [] })),
        },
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
  const secondHose = required(hoses[1])
  secondHose.length = 7
  assert.deepEqual(alternatePumpTurns(layout, {}), [])
  secondHose.length = 14
  layout.v.board.mount.outliers = []
  assert.deepEqual(alternatePumpTurns(layout, {}), [])
})

test('a turned collar moves with its joint without moving the bearing or waiving collisions', () => {
  const port = { port: 'joint', min: xyz(-2, -2, 0), max: xyz(2, 2, 14) }
  const bearing = { ...port, bearing: 'joint', min: xyz(-3, -3, -3), max: xyz(3, 3, 0) }
  const world = { bounds, obstacles: [port, bearing] }
  const swivel = {
    min: -90,
    max: 90,
    radius: 2,
    from: xyz(0, 0, 14),
    fromAxis: xyz(0, 0, 1),
    angle: 45,
    axis: xyz(0, 1, 0),
    pivot: xyz(0, 0, 0),
    parts: ['joint'],
  }
  const report = { ok: true, swivel }
  const sol = [{ line: { ...sampleWire(), fromOwner: 'joint' }, report }]
  const [rotated, base] = obstacles({ world, sol })
  assert.ok(base != null)
  assert.ok(rotated != null)
  assert.deepEqual(base.min, bearing.min)
  assert.deepEqual(base.max, bearing.max)
  assert.ok(Math.abs(required(rotated.obb).center[0] - 7 * Math.SQRT1_2) < 1e-8)
  const intersect = (x: number, z: number) => {
    const from: Triple = [x, -5, z],
      to: Triple = [x, 5, z]
    return scan(
      chains([
        {
          line: { kind: 'wire', radius: 0.4, from, to, fromAxis: [0, 1, 0], toAxis: [0, -1, 0] },
          tracks: [{ p: [from, to], r: 0.4 }],
        },
      ]),
      [rotated],
    )
  }
  assert.equal(intersect(0, 10).length, 0)
  assert.ok(intersect(6, 6).length > 0)
  const at = (d: number): Triple => [d * Math.SQRT1_2, 0, d * Math.SQRT1_2]
  const collar = (l: number) =>
    scan(
      chains([
        {
          line: {
            kind: 'wire',
            radius: 1,
            fromOwner: 'joint',
            from: at(l),
            to: at(24),
            fromAxis: at(1),
            toAxis: at(-1),
          },
          tracks: [{ p: [at(l), at(24)], r: 1 }],
        },
      ]),
      [rotated],
    )
  assert.equal(collar(14).length, 0)
  assert.ok(collar(13).length > 0)
  assert.deepEqual(port.min, [-2, -2, 0])
  report.ok = false
  assert.deepEqual(required(obstacles({ world, sol })[0]).min, port.min)
})

test('long returns use real openings even with arbitrary case, port and socket IDs', () => {
  const base = rig(),
    source = { ...lead, family: 'type-e', cores: 0, from: xyz(-70, 42, 25), to: xyz(71, 0, 18) }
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
  const { traySpace } = await import('../packages/fit/src/tray-routes.ts')
  const { pairedOpenings } = await import('@partscope/fit/loom/choices')
  const gate = (id: string, x: number, y: number, width: number, height: number) => {
    const at: Triple = [x, y, 0]
    return {
      role: 'window' as const,
      label: id,
      id,
      owner: 'panel',
      axis: 2 as const,
      at,
      size: xyz(width, height, 4),
      gate: { at, size: xyz(width, height, 1) },
    }
  }
  for (const x of [-130, 10]) {
    const zones = [gate('feed', -22, -166, 112, 68), gate('socket-end', x, 190, 53, 19)]
    const tray = required(
      traySpace({ version: 1, zones, patterns: [], sources: [] }, new Map(), new Set(), new Vector3(0, 0, 7)),
    )
    assert.equal(tray.channel, undefined)
    assert.equal(
      traySpace(
        { version: 1, zones, patterns: [], sources: [] },
        new Map(),
        new Set(['panel']),
        new Vector3(0, 0, 7),
      ),
      undefined,
    )
    const raw = {
      ...lead,
      from: xyz(-60, -185, 95),
      to: xyz(x, 163, 36),
      fromAxis: xyz(1, 0, 0),
      toAxis: xyz(0, 0, 1),
      fromStraight: 12,
      toStraight: 4,
      plugs: [
        { at: xyz(-79, -185, 95), axis: xyz(1, 0, 0), up: xyz(0, -1, 0), depth: 19, size: xy(17, 10) },
        { at: xyz(x, 163, 20), axis: xyz(0, 0, 1), up: xyz(0, 1, 0), depth: 16, size: xy(17, 10) },
      ],
    }
    const w = {
      installed: true,
      bounds: { min: xyz(-210, -240, -34), max: xyz(210, 230, 182) },
      obstacles: [],
      tray,
    }
    const { lines, world } = planInstallation([raw], w, {
      chassis: 'arbitrary',
      board: 'unknown',
      freeRoute: true,
    })
    assertConnected(lines[0])
    assert.deepEqual(pairedOpenings(lines[0], world)[0], { into: 'feed', out: 'socket-end' })
    assert.deepEqual(pairedOpenings({ ...raw, requiredWindow: 'missing' }, world), [])
    assert.deepEqual(pairedOpenings({ ...raw, from: [-60, -185, -30] }, world), [])
    const [r] = solveInstallation(lines, world)
    assert.ok(r != null)
    assert.equal(r.report.ok, true, r.report.reason)
    assert.equal(r.report.strandCheck, null)
    assert.deepEqual(
      required(r.report.through).map((g) => g.id),
      ['feed', 'socket-end'],
    )
    assert.equal(required(r.tracks).length, 8)
    for (const t of required(r.tracks)) assert.ok(t.p.some((p) => p[2] < 0))
  }
})
