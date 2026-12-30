// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import test from 'node:test'

const load = (name: string) => import('../packages/fit/src/loom/' + name + '.js')
const { compactSupply } = await load('compact-supply')
const { chains, scan, obstacles } = await load('contact')
const { curvature, bendFloor } = await load('relax')

type Track = { p: number[][]; r: number }
const down = [0, -1, 0],
  forward = [1, 0, 0],
  out = [0, 0, 1]
const drawing =
  'https://www.molex.com/content/dam/molex/molex-dot-com/products/automated/en-us/salesdrawingpdf/455/45559/455590002_sd.pdf'

// Reduced to the fixed upper PSU and the installed front fan. The case and
// slot keys are deliberately absent. Move both origins with the fixture.
function fixture(shift = 0) {
  const pos = (x: number, y: number, z: number) => [x + shift, y - shift, z]
  const world = {
    installed: true,
    tray: { plane: -13.25, windows: [], passages: [] },
    bounds: { min: pos(-103.7, -159.765, -76.04), max: pos(110.8, 144.235, 76.04) },
    obstacles: [
      { host: 'psu', min: pos(-101.1, 55.235, -75), max: pos(48.9, 141.235, 75) },
      { min: pos(88.8, -99.765, -70), max: pos(104.8, 40.235, 70) },
    ],
  }
  const sol = [true, false].map((gpu) => {
    const from = pos(67.73, gpu ? 78.135 : 78.935, gpu ? 49.85 : 29.55)
    const to = gpu ? pos(58.415, -99.915, -31) : pos(-68.218, -117.534, 52.099)
    const line = {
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
          at: [from[0]! - 19, from[1], from[2]],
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
function validate(d: Scene) {
  const ws = chains(d.sol),
    bad = new Set<number>()
  for (const w of ws) if (curvature(w).r < bendFloor(w) * 0.997) bad.add(w.line)
  for (const c of scan(ws, obstacles(d)))
    if (c.gap < -0.0001) {
      bad.add(c.a.line)
      if (c.b) bad.add(c.b.line)
    }
  return bad
}
function fit(d: Scene) {
  compactSupply(d, validate, (i: number, s: Scene['sol'][number]) => {
    d.sol[i] = { ...s, report: { ...s.report, ok: true } }
  })
}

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
        const axis = h[(end + 'Axis') as 'fromAxis' | 'toAxis']
        const length = h[(end + 'Straight') as 'fromStraight' | 'toStraight']
        const start = points[0]!
        const j = axis.findIndex((n) => Math.abs(n) === 1)
        assert(Math.abs(start[j]! - h[end][j]!) < 0.001)
        const last = points[Math.ceil(length / 1.5)]!
        assert(Math.abs(last[j]! - start[j]! - length * axis[j]!) < 0.001)
        assert(start.every((x, k) => k === j || Math.abs(last[k]! - x) < 0.001))
      }
    }
  }
  for (const t of d.sol[1]!.tracks) {
    assert(t.p.every((p) => p[2]! + t.r < d.world.bounds.max[2]! - 1.4))
    assert(t.p.some((p) => Math.abs(p[0]! - 7) < 2 && p[1]! < d.world.bounds.min[1]! + 10))
  }
})
test('an obstructed bend, missing housing drawing or user-selected gate never gets a false success', () => {
  for (const reason of ['panel', 'spec', 'gate']) {
    const d = fixture()
    d.sol.shift()
    if (reason === 'panel') d.world.bounds.max[2] = 71
    if (reason === 'spec') d.sol[0]!.line.housingSource = undefined
    if (reason === 'gate') Object.assign(d.sol[0]!.line, { requiredWindow: 'pinned' })
    const before = structuredClone(d)
    fit(d)
    assert.deepEqual(d, before)
  }
})
