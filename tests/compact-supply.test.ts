// SPDX-License-Identifier: AGPL-3.0-only
import { xyz } from './fit-fixtures.ts'
import { required } from './assertions.ts'
import type { Installation, InstalledWire, Wire, Triple } from '@partscope/fit/types'
import assert from 'node:assert/strict'
import test from 'node:test'

const { compactSupply } = await import('../packages/fit/src/loom/compact-supply.ts')
const { chains, scan, obstacles } = await import('../packages/fit/src/loom/contact.ts')
const { curvature, bendFloor } = await import('../packages/fit/src/loom/relax.ts')

type Track = { p: Triple[]; r: number }
const down: [number, number, number] = [0, -1, 0],
  forward: [number, number, number] = [1, 0, 0],
  out: Triple = [0, 0, 1]
const drawing =
  'https://www.molex.com/content/dam/molex/molex-dot-com/products/automated/en-us/salesdrawingpdf/455/45559/455590002_sd.pdf'

// Reduced to the fixed upper PSU and the installed front fan. The case and
// slot keys are deliberately absent. Move both origins with the fixture.
function fixture(shift = 0) {
  const pos = (x: number, y: number, z: number): [number, number, number] => [x + shift, y - shift, z]
  const world = {
    installed: true,
    tray: { channels: [], anchors: [], plane: -13.25, windows: [], passages: [] },
    bounds: { min: pos(-103.7, -159.765, -76.04), max: pos(110.8, 144.235, 76.04) },
    obstacles: [
      { host: 'psu', min: pos(-101.1, 55.235, -75), max: pos(48.9, 141.235, 75) },
      { min: pos(88.8, -99.765, -70), max: pos(104.8, 40.235, 70) },
    ],
  }
  const sol = [true, false].map((gpu): InstalledWire => {
    const from = pos(67.73, gpu ? 78.135 : 78.935, gpu ? 49.85 : 29.55)
    const to = gpu ? pos(58.415, -99.915, -31) : pos(-68.218, -117.534, 52.099)
    const line: Wire = {
      kind: 'wire',
      family: gpu ? 'gpu' : 'pcie',
      id: gpu ? 'graphics' : 'accessory',
      installed: true,
      termination: gpu ? 'gpu16' : 'pcie6',
      cores: gpu ? 16 : 6,
      psuPort: gpu ? 'a' : 'b',
      radius: gpu ? 5.4 : 3.1,
      from,
      to,
      fromAxis: forward,
      toAxis: gpu ? down : out,
      fromStraight: gpu ? 21 : 12,
      toStraight: gpu ? 17 : 10,
      housingSource: gpu ? undefined : drawing,
      plugs: [
        {
          at: xyz(from[0] - 19, from[1], from[2]),
          axis: forward,
          up: down,
          depth: 19,
          keyed: gpu,
          pins: gpu ? 16 : 8,
          pitch: 4.2,
          size: gpu ? [20.85, 11.63] : [16.92, 9.84],
        },
        {
          at: gpu ? pos(58.415, -74.915, -31) : pos(-68.218, -117.534, 41.399),
          axis: gpu ? down : out,
          up: gpu ? out : down,
          depth: gpu ? 25 : 10.7,
          pins: gpu ? 16 : 6,
          pitch: 4.2,
          size: gpu ? [20.85, 11.63] : [13.8, 11.6],
        },
      ],
    }
    return { line, tracks: [] as Track[], report: { ok: false, blockedConnector: true, exitWall: true } }
  })
  return { world, sol }
}
type Scene = ReturnType<typeof fixture>
function validate(d: Installation) {
  const ws = chains(d.sol),
    bad = new Map<number, string>()
  for (const w of ws) if (curvature(w).r < bendFloor(w) * 0.997) bad.set(w.line, 'clearance')
  for (const c of scan(ws, obstacles(d)))
    if (c.gap < -0.0001) {
      bad.set(c.a.line, 'clearance')
      if (c.b) bad.set(c.b.line, 'clearance')
    }
  return bad
}
function fit(d: Scene) {
  compactSupply(d, validate, (i: number, s: Scene['sol'][number]) => {
    d.sol[i] = { ...s, report: { ...s.report, ok: true } }
  })
}

function covered(blowers: boolean, shift = 0) {
  const d = fixture(shift)
  const pos = (x: number, y: number, z: number): [number, number, number] => [x + shift, y - shift, z]
  const fans = blowers
    ? [-90.45, -30.45, 29.55].map((x) => ({
        min: pos(x, -152.465, -72.3),
        max: pos(x + 60, -124.465, -12.3),
      }))
    : [{ min: pos(-70.45, -154.165, -70), max: pos(69.55, -138.165, 70) }]
  d.world.obstacles.push(
    ...fans,
    { min: pos(-85.69, -81.54, 47.97), max: pos(34.62, 38.43, 62.97) },
    { min: pos(-60.95, -119.56, -23.25), max: pos(104.8, -98.27, -20.85) },
    { min: pos(-22, -123, 26), max: pos(32, -117, 34) },
  )
  return { d, fans }
}

test('a transverse fan leaves room for both stock leads and the six-pin grid at its outer rim', () => {
  const { d, fans } = covered(false, 11)
  const originals = structuredClone(d.sol.map((s) => s.line))
  fit(d)
  assert.deepEqual(
    d.sol.map((s) => s.tracks.length),
    [16, 6],
  )
  assert.deepEqual(
    d.sol.map((s) => s.line),
    originals,
  )
  assert.equal(validate(d).size, 0)
  assert.equal(scan(chains(d.sol), fans, 0.1, { cross: true }).filter((c) => c.box).length, 0)
  const { tracks, line } = required(d.sol[1])
  const offsets = tracks.map((t) => {
    assert(t.p.every((p) => p[2] + t.r < d.world.bounds.max[2] - 1.4))
    assert(t.p.some((p) => p[1] < required(fans[0]).max[1] && p[2] - t.r > required(fans[0]).max[2]))
    const end = required(t.p.at(-1))
    const last = required(t.p.at(-1 - Math.ceil(required(line.toStraight) / 1.5)))
    assert(Math.abs(last[2] - end[2] - required(line.toStraight)) < 0.001)
    return end.map((v, j) => Math.round((v - required(line.to[j])) * 10)).join()
  })
  assert.deepEqual(offsets.sort(), [-42, 0, 42].flatMap((x) => [-21, 21].map((y) => [x, y, 0].join())).sort())
})

test('a deeper fan can use a staggered return with all 16 stock exit positions intact', () => {
  const { d, fans } = covered(false)
  required(fans[0]).max[1] = -129.165
  const original = structuredClone(required(d.sol[0]).line)
  fit(d)
  const { tracks, line } = required(d.sol[0])
  assert.deepEqual(line, original)
  assert.equal(tracks.length, 16)
  assert.equal(new Set(tracks.map((t) => t.p.length)).size, 1)
  assert.equal(required(d.sol[1]).tracks.length, 6)
  assert.equal(validate(d).size, 0)
  const offsets = tracks.map((t, i) => {
    assert.equal(t.r, i < 12 ? 0.95 : 0.54)
    const end = required(t.p.at(-1))
    const last = required(t.p.at(-1 - Math.ceil(required(line.toStraight) / 1.5)))
    assert(Math.abs(end[1] - last[1] - required(line.toStraight)) < 0.001)
    assert(Math.abs(last[0] - end[0]) < 0.001 && Math.abs(last[2] - end[2]) < 0.001)
    return end.map((v, j) => Math.round((v - required(line.to[j])) * 100)).join()
  })
  const pins = [
    ...[-150, 150].flatMap((z) => [-750, -450, -150, 150, 450, 750].map((x) => [x, 0, z].join())),
    ...[-300, -100, 100, 300].map((x) => [x, 0, -395].join()),
  ]
  assert.deepEqual(offsets.sort(), pins.sort())
})

test('report a GPU-end clearance deficit only when the fan covers the bend', () => {
  for (const nearEdge of [false, true]) {
    const { d, fans } = covered(true)
    const fan = required(fans.at(-1))
    Object.assign(fan, { label: '顶部离心扇 3' })
    if (nearEdge) {
      fan.min[0] = 57
      fan.max[0] = 117
    }
    fit(d)
    const { report, tracks } = required(d.sol[0])
    assert.equal(report.ok, false)
    assert.equal(tracks.length, 0)
    if (nearEdge) {
      assert(!('exitSpace' in report))
      continue
    }
    assert(
      'reason' in report &&
        report.reason === '显卡端朝向顶部离心扇 3，保留直出段后，单芯弯折净空估算还差约 2.9 mm',
    )
    assert('exitSpace' in report)
    const space = report.exitSpace as { end: string; obstacle: string; available: number; need: number }
    assert.equal(space.end, 'to')
    assert.equal(space.obstacle, '顶部离心扇 3')
    assert(Math.abs(space.available - 7.55) < 0.001 && Math.abs(space.need - 10.45) < 0.001)
  }
})

test('a blower above the GPU allows a custom return without shortening the stock exit', () => {
  const { d, fans } = covered(true, -8)
  const original = structuredClone(required(d.sol[0]))
  const custom = structuredClone(d)
  fit(d)
  assert.deepEqual(d.sol[0], original)
  assert.equal(required(d.sol[1]).tracks.length, 6)
  Object.assign(custom.world, { gpuCable: 'custom' })
  const guided = structuredClone(custom)
  Object.assign(required(guided.sol[0]).line, { exitGuide: { mm: 33.1, source: drawing } })
  const before = structuredClone(guided.sol[0])
  fit(guided)
  assert.deepEqual(guided.sol[0], before)
  fit(custom)
  const { line, tracks } = required(custom.sol[0])
  assert.equal(tracks.length, 16)
  assert.equal(required(custom.sol[1]).tracks.length, 6)
  assert.equal(validate(custom).size, 0)
  assert(required(line.toStraight) > 0 && required(line.toStraight) < required(original.line.toStraight))
  assert.deepEqual({ ...line, toStraight: original.line.toStraight }, original.line)
  for (const t of tracks) {
    assert(t.p.some((p) => p[0] - t.r > required(fans.at(-1)).max[0] && p[2] < custom.world.tray.plane))
    const end = required(t.p.at(-1))
    const last = required(t.p.at(-1 - Math.ceil(required(line.toStraight) / 1.5)))
    assert(Math.abs(end[1] - last[1] - required(line.toStraight)) < 0.001)
  }
})

test('dual-chamber supply preserves both straight exits, actual pins and side-panel clearance', () => {
  const d = fixture(7),
    initial = structuredClone(d)
  fit(d)
  assert.deepEqual(
    d.sol.map((s) => s.tracks.length),
    [16, 6],
  )
  assert.deepEqual(
    d.sol.map((s) => s.line),
    initial.sol.map((s) => s.line),
  )
  assert.equal(validate(d).size, 0)
  for (const { line: h, tracks, report } of d.sol) {
    assert(report.ok && !report.exitWall && !report.blockedConnector)
    for (const t of tracks) {
      for (const end of ['from', 'to'] as const) {
        const points = end === 'from' ? t.p : [...t.p].reverse()
        const axis = end === 'from' ? h.fromAxis : h.toAxis
        const length = required(end === 'from' ? h.fromStraight : h.toStraight)
        const start = required(points[0])
        const j = axis.findIndex((n) => Math.abs(n) === 1)
        assert.ok(j === 0 || j === 1 || j === 2)
        assert(Math.abs(start[j] - h[end][j]) < 0.001)
        const last = required(points[Math.ceil(length / 1.5)])
        assert(Math.abs(last[j] - start[j] - length * axis[j]) < 0.001)
        assert(start.every((x, k) => k === j || Math.abs(required(last[k]) - x) < 0.001))
      }
    }
  }
  for (const t of required(d.sol[1]).tracks) {
    assert(t.p.every((p) => p[2] + t.r < d.world.bounds.max[2] - 1.4))
    assert(t.p.some((p) => Math.abs(p[0] - 7) < 2 && p[1] < d.world.bounds.min[1] + 10))
  }
})
test('an obstructed bend, missing housing drawing or user-selected gate never gets a false success', () => {
  for (const reason of ['panel', 'spec', 'gate']) {
    const d = fixture()
    d.sol.shift()
    if (reason === 'panel') d.world.bounds.max[2] = 71
    if (reason === 'spec') required(d.sol[0]).line.housingSource = undefined
    if (reason === 'gate') Object.assign(required(d.sol[0]).line, { requiredWindow: 'pinned' })
    const before = structuredClone(d)
    fit(d)
    assert.deepEqual(d, before)
  }
})
