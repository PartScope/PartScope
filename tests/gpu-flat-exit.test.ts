// SPDX-License-Identifier: AGPL-3.0-only
import { xy, xyz } from './fit-fixtures.ts'
import type { Conductor, Wire } from '@partscope/fit/types'
import { map3 } from '../packages/fit/src/axes.ts'
import { required, corruptFixture } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
const { solveInstallation } = await import('@partscope/fit/loom/installed')
const { gpuClearances, plainGpuLead, pairedReturn } = await import('@partscope/fit/loom/flat-exit')
function scene(limit = 58, reverse = false) {
  const start = {
    at: xyz(-115, -90, -24),
    axis: xyz(1, 0, 0),
    up: xyz(0, 1, 0),
    depth: 19,
    size: xy(20.85, 11.63),
    keyed: true,
  }
  const end = {
    at: xyz(15, 64, 0),
    axis: xyz(0, 0, 1),
    up: xyz(0, 1, 0),
    depth: 25,
    size: xy(20.85, 11.63),
    keyed: true,
  }
  const plugs: [typeof start, typeof end] = reverse ? [end, start] : [start, end]
  const offset = (p: typeof end) => map3(p.at, (x, i) => x + p.axis[i] * p.depth)
  const a = plugs[0],
    b = plugs[1]
  const h = {
    id: 'GPU',
    kind: 'wire',
    family: 'gpu',
    termination: 'gpu16',
    cores: 16,
    radius: 5.4,
    from: offset(a),
    to: offset(b),
    fromAxis: a.axis,
    toAxis: b.axis,
    fromStraight: 43.9 - a.depth,
    toStraight: 43.9 - b.depth,
    plugs,
  }
  const w = {
    installed: true,
    bounds: { min: xyz(-170, -150, -70), max: xyz(170, 140, limit) },
    obstacles: [],
  }
  return { h, w }
}

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.001, a + ' differs from ' + b)
for (const reversed of [false, true])
  test(
    'A 12+4 wire array can bend at the ' +
      (reversed ? 'PSU' : 'card') +
      ' while both mating frames stay fixed',
    () => {
      const { h, w } = scene(58, reversed),
        original = structuredClone(h)
      const [s] = solveInstallation([h], w)
      assert.ok(s != null)
      assert.equal(s.report.ok, true, s.report.reason)
      assert.ok(s.report.exitSpace != null)
      assert.equal(s.report.exitSpace.end, reversed ? 'from' : 'to')
      assert.equal(s.report.strandCheck, null)
      assert.equal(s.report.flatReturn, true)
      assert.equal(s.report.blockedConnector, undefined)
      assert.equal(s.report.noVerifiedElbow, undefined)
      near(s.report.exitSpace.straight, 43.9)
      assert.ok(s.tracks != null)
      assert.equal(s.tracks.length, 16)
      for (const k of [0, 1] as const) {
        const a = h.plugs[k],
          seen = new Set<string>()
        const tracks: Conductor[] = s.tracks
        for (const track of tracks) {
          const pts = track.p,
            start = required(pts.at(k ? -1 : 0))
          const row = (start[1] - a.at[1]).toFixed(2)
          const col = start[a.axis[0] ? 2 : 0] - a.at[a.axis[0] ? 2 : 0]
          seen.add(row + ',' + col.toFixed(2))
          near(track.r, row === '-3.95' ? 0.54 : 0.95)
          for (let j = 0; j < pts.length; j++) {
            const pt = required(pts.at(k ? -1 - j : j))
            const d = a.axis[0] ? pt[0] - a.at[0] : pt[2] - a.at[2]
            if (d > 43.901) {
              assert.ok(j >= 10)
              break
            }
            near(pt[1], start[1])
            near(pt[a.axis[0] ? 2 : 0], start[a.axis[0] ? 2 : 0])
          }
          for (const pt of pts) assert.ok(pt[2] + track.r <= w.bounds.max[2] + 0.0001)
        }
        assert.equal(seen.size, 16)
      }
      assert.deepEqual(h, original)
    },
  )
test('Room is measured at the inside of a full panel, including the straight run and outer insulation', () => {
  const { h, w } = scene(58)
  const [r] = solveInstallation([h], {
    ...w,
    obstacles: [{ owner: 'side', min: [-170, -150, 51.5], max: [170, 140, 58] }],
  })
  assert.ok(r != null)
  assert.equal(r.report.ok, false)
  assert.equal(r.path, undefined)
  assert.equal(r.report.blockedConnector, true)
  assert.ok(r.report.exitSpace != null)
  near(r.report.exitSpace.travel, 51.5)
  near(r.report.exitSpace.short, 2.85)
  assert.ok(r.report.reason != null)
  assert.match(r.report.reason, /显卡端.*直出段/)
})
test('Never invent a cable, skip an assigned opening or override a stricter bend limit', () => {
  const { h, w } = scene(58)
  for (const override of [
    { boot: {} },
    { minBendRadius: 22 },
    { maxBendDegPer10: 20 },
    { requiredWindow: 'absent' },
    { fixed: [xyz(0, 0, 0)] },
  ]) {
    const [s] = solveInstallation([corruptFixture<Wire>(h, override)], w)
    assert.ok(s != null)
    assert.notEqual(s.report.flatReturn, true)
    assert.equal(s.report.ok, false)
  }
  for (const override of [
    { plugs: [null, null] },
    { commonPlug: {} },
    { bundle: 'p' },
    { termination: 'gpu-twin' },
    { cores: 10 },
    { factoryHarness: true },
    { deviceGuide: {} },
    { unavailable: 'no matching socket' },
  ]) {
    const line = corruptFixture<Wire>({ ...h, installed: true }, override)
    assert.equal(plainGpuLead(line), false)
    assert.deepEqual(gpuClearances(line, w.bounds), [])
  }
})
function twin(y = -56) {
  const a = Math.SQRT1_2
  const plug = {
    id: 's',
    pins: 16,
    keyed: true,
    at: xyz(-6, y, -35),
    axis: xyz(a, -a, 0),
    up: xyz(-a, -a, 0),
    depth: 25,
    size: xy(20.85, 11.63),
  }
  const w = {
    installed: true,
    bounds: { min: xyz(-165, -108, -66), max: xyz(170, 112, 66) },
    obstacles: [{ owner: 'floor', min: xyz(-165, -108, -66), max: xyz(163, -107, 66) }],
  }
  const lines = [99, 122].map((x, i) => ({
    id: 'GPU ' + i,
    kind: 'wire',
    family: 'gpu',
    cores: 8,
    radius: 3.55,
    from: xyz(x, 25.35, 12),
    to: xyz(-6 + 25 * a, y - 25 * a, -35 + (i ? 4.5 : -4.5)),
    fromStraight: 10,
    toStraight: 13.9,
    fromAxis: xyz(0, 1, 0),
    toAxis: plug.axis,
    plugs: [
      {
        at: xyz(x, 11, 12),
        axis: xyz(0, 1, 0),
        depth: 14.35,
        size: xy(14.7, 7.7),
        up: xyz(0, 0, 1),
        pitch: 3,
      },
    ],
    bundle: 's',
    termination: 'gpu-twin',
    commonPlug: plug,
    psuPort: 'pcie' + i,
  }))
  return { lines, w }
}

test('A split feed keeps sixteen distinct cavities, two PSU outlets and both straight runs or neither half', () => {
  const { lines, w } = twin()
  const sol = lines.map((h) => ({ line: { ...h, installed: true }, report: { ok: false }, tracks: [] }))
  const d = { sol, world: w },
    before = structuredClone(d)
  const ready = pairedReturn(d, 0, () => true)
  assert.ok(ready != null)
  assert.equal(ready.length, 2)
  const cavities = new Set<string>()
  for (const [i, s] of ready) {
    assert.ok(s != null)
    assert.equal(s.tracks.length, 8)
    const end = required(lines[i]).to
    for (const t of s.tracks) {
      const pos = required(t.p.at(-1))
      assert.ok(i === 0 ? pos[2] < -35 : pos[2] > -35)
      const x = pos[2] + 35,
        y = -Math.SQRT1_2 * (pos[0] - end[0] + pos[1] - end[1])
      cavities.add(x.toFixed(2) + ',' + y.toFixed(2))
      const prev = required(t.p.at(-11))
      near(prev[0] - pos[0], 13.9 * Math.SQRT1_2)
      near(prev[1] - pos[1], -13.9 * Math.SQRT1_2)
      near(prev[2], pos[2])
      near(required(t.tail)[0] - pos[0], (8.9 - 25 - 0.16) * Math.SQRT1_2)
    }
  }
  assert.equal(cavities.size, 16)
  assert.deepEqual(d, before)
  assert.equal(
    pairedReturn(d, 0, () => false),
    undefined,
  )
  assert.deepEqual(d, before)
  required(sol[1]).line.psuPort = required(sol[0]).line.psuPort
  assert.equal(
    pairedReturn(d, 0, () => true),
    undefined,
  )
})
test('An oblique shared input measures the inner panel at the pins, not the round bundle or outer frame', () => {
  const { lines, w } = twin(-82)
  for (const s of solveInstallation(lines, w)) {
    assert.equal(s.report.ok, false)
    assert.ok(s.report.exitSpace != null)
    assert.equal(s.report.exitSpace.shared, true)
    near(s.report.exitSpace.travel, 25)
    near(s.report.exitSpace.straight, 38.9)
    assert.ok(s.report.exitSpace.available < 0)
    assert.ok(s.report.exitSpace.short < s.report.exitSpace.round)
    assert.equal(s.path, undefined)
  }
})

const guide = (mm: number) => ({ mm, source: 'https://example.org/lead-spec' })
test('Manufacturer straight runs are targets. A shorter fit has a warning and real, distinct pin paths', () => {
  const { h, w } = scene(51.5)
  const [s] = solveInstallation([{ ...h, exitGuide: guide(35) }], w)
  assert.ok(s != null)
  assert.equal(s.report.ok, true)
  assert.equal(s.report.strandCheck, null)
  const fit = s.report.cableFit
  assert.ok(fit != null)
  assert.equal(fit.mode, 'stock')
  assert.equal(fit.belowGuide, true)
  assert.equal(fit.guideEnds, 'both')
  near(fit.from, 35)
  assert.ok(fit.to > 0 && fit.to < 35)
  assert.equal(fit.customLengths, undefined)
  assert.ok(s.report.exitGuide != null)
  assert.equal(s.report.exitGuide.mm, 35)
  assert.ok(s.tracks != null)
  assert.equal(s.tracks.length, 16)
})
test('A custom lead moves only the flexible anchor; the outside of the plug, hard limits and locked openings are preserved', () => {
  const { h, w } = scene(34)
  const line = { ...h, exitGuide: guide(35) }
  assert.equal(required(solveInstallation([line], w)[0]).report.ok, false)
  const world = { ...w, gpuCable: 'custom' }
  const [s] = solveInstallation([line], world)
  assert.ok(s != null)
  assert.equal(s.report.ok, true)
  assert.ok(s.report.cableFit != null)
  assert.equal(s.report.cableFit.mode, 'custom')
  assert.ok(s.report.cableFit.customLengths != null)
  assert.equal(s.report.cableFit.customLengths.length, 16)
  assert.equal(s.report.cableFit.belowGuide, true)
  assert.equal(s.report.strandCheck, null)
  assert.ok(s.report.exitSpace != null)
  near(s.report.exitSpace.housing, 8.9)
  for (const track of required(s.tracks)) {
    assert.ok(track.tail != null)
    near(track.tail[2], 8.9 - 0.16)
    for (const pt of track.p) assert.ok(pt[2] + track.r <= 34.0001)
  }
  for (const override of [
    { toStraight: 35 },
    { maxBendDegPer10: 8 },
    { requiredWindow: 'missing' },
    { factoryHarness: true },
    { deviceGuide: {} },
  ]) {
    const [skip] = solveInstallation([corruptFixture<Wire>(line, override)], world)
    assert.ok(skip != null)
    assert.equal(skip.report.ok, false)
    assert.equal(skip.report.cableFit?.customLengths, undefined)
  }
})
test('Both SF-style halves turn parallel to the floor and rise beyond the installed card in a T1', () => {
  for (const mode of ['stock', 'custom']) {
    const { w, lines } = twin(mode === 'custom' ? -84 : -82)
    const gpu = { host: 'gpu', min: xyz(-150, -70, -56), max: xyz(145, 39, -9) }
    const world = { ...w, chassis: 'formd-t1-sandwich', gpuCable: mode, obstacles: [...w.obstacles, gpu] }
    const leads = lines.map((h) => ({ ...h, exitGuide: guide(30) }))
    const before = structuredClone(leads)
    const rows = solveInstallation(leads, world)
    const pins = new Set<string>()
    assert.equal(rows.length, 2)
    for (const row of rows) {
      assert.equal(row.report.ok, true, row.report.reason)
      assert.equal(row.report.frontRise, true)
      assert.ok(row.report.routeEvidence != null)
      assert.ok(row.report.routeEvidence.some((url: string) => url.endsWith('/assembly/')))
      assert.equal(row.report.sharedReturn, true)
      assert.equal(row.report.strandCheck, null)
      const fit = row.report.cableFit
      assert.ok(fit != null)
      assert.equal(fit.mode, mode)
      assert.equal(fit.guideEnds, 'to')
      assert.equal(fit.belowGuide, true)
      assert.equal(fit.shared, 's')
      assert.ok(fit.to > 0 && fit.to < 30)
      assert.equal(fit.customLengths?.length, mode === 'custom' ? 8 : undefined)
      for (const track of required(row.tracks)) {
        const end = track.p.at(-1)
        assert.ok(end != null)
        pins.add(end.map((v: number) => v.toFixed(3)).join(','))
        assert.ok(track.p.some((p) => p[0] > 145 + track.r))
        for (const pt of track.p) assert.ok(pt[1] - track.r >= -107.0001)
      }
    }
    assert.equal(pins.size, 16)
    assert.deepEqual(leads, before)
  }
})
test('A shared custom cable never creates a missing socket or passes through a solid or a locked cutout', () => {
  for (const fixture of ['shell', 'incomplete', 'same-port', 'locked', 'radius']) {
    const { w, lines } = twin(fixture === 'shell' ? -96 : -82)
    const leads = lines.slice(0, fixture === 'incomplete' ? 1 : 2).map((h, i) => ({
      ...h,
      exitGuide: guide(30),
      ...(fixture === 'same-port' ? { psuPort: 'same' } : {}),
      ...(fixture === 'locked' && i === 1 ? { requiredWindow: 'not-an-opening' } : {}),
      ...(fixture === 'radius' ? { minBendRadius: 50 } : {}),
    }))
    for (const s of solveInstallation(leads, { ...w, gpuCable: 'custom' })) {
      assert.equal(s.report.ok, false, fixture)
      assert.equal(s.report.cableFit?.customLengths, undefined)
      assert.equal(s.report.sharedReturn, undefined)
    }
  }
})

test('A tilted split plug follows the side of a direct-mounted card and clears its tail on both banks', () => {
  const a = Math.SQRT1_2
  const { lines } = twin()
  const start: [number, number, number] = [-3.72, -79.9, 52.92]
  const plug = { ...required(lines[0]).commonPlug, at: start, axis: xyz(a, 0, a), up: xyz(-a, 0, a) }
  const leads = lines.map((h, i) => {
    const x = i ? 66.53 : 89.23
    return {
      ...h,
      exitGuide: guide(30),
      from: xyz(x, -24.76, -39.52),
      fromAxis: xyz(0, -1, 0),
      plugs: [{ ...required(h.plugs[0]), at: xyz(x, -10.41, -39.52), axis: xyz(0, -1, 0) }],
      commonPlug: plug,
      toAxis: plug.axis,
      to: xyz(start[0] + 25 * a, start[1] + (i ? 4.5 : -4.5), start[2] + 25 * a),
    }
  })
  const w = {
    installed: true,
    gpuCable: 'custom',
    bounds: { min: xyz(-164, -108, -65), max: xyz(171, 112, 66.58) },
    obstacles: [
      { host: 'gpu', min: xyz(10.42, -100.61, -39.74), max: xyz(83.93, -61.96, 58.76) },
      { host: 'gpu', min: xyz(83.93, -97.92, -24.84), max: xyz(88.67, -63, 43.85) },
    ],
  }
  const baseline = structuredClone(leads)
  const rows = solveInstallation(leads, w)
  const pins = new Set<string>()
  for (const row of rows) {
    assert.equal(row.report.ok, true, row.report.reason)
    assert.equal(row.report.sideReturn, true)
    assert.equal(row.report.strandCheck, null)
    assert.ok(row.report.cableFit != null)
    assert.equal(row.report.cableFit.belowGuide, true)
    assert.ok(row.report.cableFit.customLengths != null)
    assert.equal(row.report.cableFit.customLengths.length, 8)
    assert.ok(row.report.sharedExit != null)
    assert.ok(row.report.sharedExit.depth >= 8.9)
    for (const track of required(row.tracks)) {
      assert.ok(track.p.some((p) => p[0] > 88.67 + track.r))
      assert.ok(track.p.every((p) => p[2] + track.r <= 66.581))
      assert.ok(track.tail != null)
      pins.add(track.tail.map((v: number) => v.toFixed(3)).join('/'))
    }
  }
  assert.equal(pins.size, 16)
  assert.deepEqual(leads, baseline)
  for (const blocked of [
    { ...w, gpuCable: 'stock' },
    { ...w, bounds: { ...w.bounds, max: xyz(171, 112, 61) } },
    { ...w, obstacles: [...w.obstacles, { min: xyz(25, -105, 58), max: xyz(40, -60, 67) }] },
  ]) {
    const fail = solveInstallation(leads, blocked)
    assert.ok(fail.every((r: { report: { ok: boolean } }) => !r.report.ok))
  }
  for (const override of [{ requiredWindow: 'missing' }, { factoryHarness: true }, { maxBendDegPer10: 8 }]) {
    const fail = solveInstallation(
      leads.map((h) => corruptFixture<Wire>(h, override)),
      w,
    )
    assert.ok(fail.every((r: { report: { ok: boolean } }) => !r.report.ok))
  }
})

test('PSU-side turn around a drive cage preserves both plug frames and reports the short run', async () => {
  const { supplyTurns, cableFit } = await import('@partscope/fit/loom/flat-exit')
  const { h, w } = scene(105)
  const cage = { ...w, obstacles: [{ min: xyz(-65, -115, -40), max: xyz(-58, -78, 16) }] }
  const guide = { mm: 35, source: 'https://example.com/cable-guide' }
  const h0 = { ...h, installed: true, exitGuide: guide }
  assert.deepEqual(supplyTurns(h0, w), [])
  assert.deepEqual(supplyTurns({ ...h0, exitGuide: undefined }, cage), [])
  assert.deepEqual(supplyTurns(corruptFixture<Wire>(h0, { boot: true }), cage), [])
  assert.deepEqual(supplyTurns({ ...h0, fromStraight: 30 }, cage), [])
  const trials = supplyTurns(h0, cage)
  assert.ok(trials.length > 0)
  for (const t of trials) {
    assert.ok(t.fromStraight > 0 && t.fromStraight < h0.fromStraight)
    assert.deepEqual(t, { ...h0, fromStraight: t.fromStraight })
    assert.equal(required(cableFit(t, false, [], true)).belowGuide, true)
    assert.equal(required(cableFit(t, false, [], false)).belowGuide, false)
  }
})

function hangingSupply() {
  const a = Math.SQRT1_2
  const plug = {
    id: 'gpu',
    pins: 16,
    keyed: true,
    at: xyz(-56.15, 22.81, 55.6),
    axis: xyz(a, a, 0),
    up: xyz(-a, a, 0),
    depth: 25,
    size: xy(20.85, 11.63),
  }
  const outlet = (x: number, z: number) => ({
    at: xyz(x, 19.2, z),
    axis: xyz(0, -1, 0),
    depth: 14.35,
    size: xy(14.71, 7.74),
    up: xyz(0, 0, -1),
    pitch: 3,
  })
  const gpu = [109.7, 132.4].map((x, i) => ({
    id: 'GPU ' + i,
    kind: 'wire',
    family: 'gpu',
    cores: 8,
    radius: 3.55,
    from: xyz(x, 4.85, -25.4),
    to: xyz(-56.15 + 25 * a, 22.81 + 25 * a, i ? 51.1 : 60.1),
    fromStraight: 10,
    toStraight: 13.9,
    fromAxis: xyz(0, -1, 0),
    toAxis: plug.axis,
    plugs: [outlet(x, -25.4)],
    bundle: plug.id,
    termination: 'gpu-twin',
    commonPlug: plug,
    psuPort: 'gpu' + i,
    exitGuide: guide(30),
  }))
  const eps = [87, 109.7].map((x, i) => {
    const u = i ? -136.57 : -155.41
    return {
      id: 'EPS ' + i,
      kind: 'wire',
      family: 'eps',
      cores: 8,
      radius: 3.7,
      strandDiameter: 1.8,
      from: xyz(x, 4.85, -11.4),
      to: xyz(u, 141.56, -48.58),
      fromStraight: 12,
      toStraight: 4,
      fromAxis: xyz(0, -1, 0),
      toAxis: xyz(0, 0, 1),
      plugs: [
        outlet(x, -11.4),
        {
          at: xyz(u, 141.56, -64.58),
          axis: xyz(0, 0, 1),
          depth: 16,
          size: xy(17.4, 10),
          up: xyz(0, 1, 0),
          pitch: 4.2,
        },
      ],
      termination: 'eps8',
      psuPort: 'eps' + i,
    }
  })
  const w = {
    installed: true,
    bounds: { min: xyz(-215.5, -196, -108.37), max: xyz(219.5, 196, 108.37) },
    tray: { channels: [], anchors: [], plane: -77.309, windows: [], passages: [] },
    obstacles: [],
  }
  return { lines: [...gpu, ...eps], w }
}

test('a hanging PSU can take up both visible GPU loops without moving either EPS lead', () => {
  const { lines, w } = hangingSupply()
  const original = solveInstallation(lines, { ...w, freeRoute: true })
  const solved = solveInstallation(lines, w)
  const ends = new Set<string>()
  for (const [i, s] of solved.entries()) {
    assert.equal(s.report.ok, true)
    assert.ok(s.tracks != null)
    assert.equal(s.tracks.length, 8)
    if (i >= 2) {
      assert.ok(original[i] != null)
      assert.deepEqual(s.tracks, original[i].tracks)
      continue
    }
    assert.ok(s.report.length != null)
    assert.ok(s.report.length < 310)
    assert.ok(s.report.cableFit != null)
    near(s.report.cableFit.to, 30)
    assert.equal(s.report.cableFit.belowGuide, false)
    for (const track of s.tracks) {
      ends.add(required(track.p.at(-1)).join(','))
      for (const p of track.p) assert.ok(p[1] > -60)
    }
  }
  assert.equal(ends.size, 16)
})
