// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import test from 'node:test'
const load = (id: string) => import('@partscope/fit/loom/' + id)
const { solveInstallation } = await load('installed')
const { gpuClearances, plainGpuLead, pairedReturn } = await load('flat-exit')
function scene(limit = 58, reverse = false) {
  const start = {
    at: [-115, -90, -24],
    axis: [1, 0, 0],
    up: [0, 1, 0],
    depth: 19,
    size: [20.85, 11.63],
    keyed: true,
  }
  const end = {
    at: [15, 64, 0],
    axis: [0, 0, 1],
    up: [0, 1, 0],
    depth: 25,
    size: [20.85, 11.63],
    keyed: true,
  }
  const plugs = reverse ? [end, start] : [start, end]
  const offset = (p: typeof end) => p.at.map((x, i) => x + p.axis[i]! * p.depth)
  const a = plugs[0]!,
    b = plugs[1]!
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
  const w = { installed: true, bounds: { min: [-170, -150, -70], max: [170, 140, limit] }, obstacles: [] }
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
      assert.equal(s.report.ok, true, s.report.reason)
      assert.equal(s.report.exitSpace.end, reversed ? 'from' : 'to')
      assert.equal(s.report.strandCheck, null)
      assert.equal(s.report.flatReturn, true)
      assert.equal(s.report.blockedConnector, undefined)
      assert.equal(s.report.noVerifiedElbow, undefined)
      near(s.report.exitSpace.straight, 43.9)
      assert.equal(s.tracks.length, 16)
      for (const k of [0, 1]) {
        const a = h.plugs[k]!,
          seen = new Set<string>()
        for (const track of s.tracks) {
          const pts = track.p as number[][],
            start = pts.at(k ? -1 : 0)!
          const row = (start[1]! - a.at[1]!).toFixed(2)
          const col = start[a.axis[0] ? 2 : 0]! - a.at[a.axis[0] ? 2 : 0]!
          seen.add(row + ',' + col.toFixed(2))
          near(track.r, row === '-3.95' ? 0.54 : 0.95)
          for (let j = 0; j < pts.length; j++) {
            const pt = pts.at(k ? -1 - j : j)!
            const d = a.axis[0] ? pt[0]! - a.at[0]! : pt[2]! - a.at[2]!
            if (d > 43.901) {
              assert.ok(j >= 10)
              break
            }
            near(pt[1]!, start[1]!)
            near(pt[a.axis[0] ? 2 : 0]!, start[a.axis[0] ? 2 : 0]!)
          }
          for (const pt of pts) assert.ok(pt[2]! + track.r <= w.bounds.max[2]! + 0.0001)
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
  assert.equal(r.report.ok, false)
  assert.equal(r.path, undefined)
  assert.equal(r.report.blockedConnector, true)
  near(r.report.exitSpace.travel, 51.5)
  near(r.report.exitSpace.short, 2.85)
  assert.match(r.report.reason, /显卡端.*直出段/)
})
test('Never invent a cable, skip an assigned opening or override a stricter bend limit', () => {
  const { h, w } = scene(58)
  for (const override of [
    { boot: {} },
    { minBendRadius: 22 },
    { maxBendDegPer10: 20 },
    { requiredWindow: 'absent' },
    { fixed: [[0, 0, 0]] },
  ]) {
    const [s] = solveInstallation([{ ...h, ...override }], w)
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
    const line = { ...h, installed: true, ...override }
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
    at: [-6, y, -35],
    axis: [a, -a, 0],
    up: [-a, -a, 0],
    depth: 25,
    size: [20.85, 11.63],
  }
  const w = {
    installed: true,
    bounds: { min: [-165, -108, -66], max: [170, 112, 66] },
    obstacles: [{ owner: 'floor', min: [-165, -108, -66], max: [163, -107, 66] }],
  }
  const lines = [99, 122].map((x, i) => ({
    id: 'GPU ' + i,
    kind: 'wire',
    family: 'gpu',
    cores: 8,
    radius: 3.55,
    from: [x, 25.35, 12],
    to: [-6 + 25 * a, y - 25 * a, -35 + (i ? 4.5 : -4.5)],
    fromStraight: 10,
    toStraight: 13.9,
    fromAxis: [0, 1, 0],
    toAxis: plug.axis,
    plugs: [{ at: [x, 11, 12], axis: [0, 1, 0], depth: 14.35, size: [14.7, 7.7], up: [0, 0, 1], pitch: 3 }],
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
  assert.equal(ready.length, 2)
  const cavities = new Set<string>()
  for (const [i, s] of ready) {
    assert.equal(s.tracks.length, 8)
    const end = lines[i]!.to
    for (const t of s.tracks) {
      const pos = t.p.at(-1)
      assert.ok(i === 0 ? pos[2] < -35 : pos[2] > -35)
      const x = pos[2] + 35,
        y = -Math.SQRT1_2 * (pos[0] - end[0]! + pos[1] - end[1]!)
      cavities.add(x.toFixed(2) + ',' + y.toFixed(2))
      const prev = t.p.at(-11)
      near(prev[0] - pos[0], 13.9 * Math.SQRT1_2)
      near(prev[1] - pos[1], -13.9 * Math.SQRT1_2)
      near(prev[2], pos[2])
      near(t.tail[0] - pos[0], (8.9 - 25 - 0.16) * Math.SQRT1_2)
    }
  }
  assert.equal(cavities.size, 16)
  assert.deepEqual(d, before)
  assert.equal(
    pairedReturn(d, 0, () => false),
    undefined,
  )
  assert.deepEqual(d, before)
  sol[1]!.line.psuPort = sol[0]!.line.psuPort
  assert.equal(
    pairedReturn(d, 0, () => true),
    undefined,
  )
})
test('An oblique shared input measures the inner panel at the pins, not the round bundle or outer frame', () => {
  const { lines, w } = twin(-82)
  for (const s of solveInstallation(lines, w)) {
    assert.equal(s.report.ok, false)
    assert.equal(s.report.exitSpace.shared, true)
    near(s.report.exitSpace.travel, 25)
    near(s.report.exitSpace.straight, 38.9)
    assert.ok(s.report.exitSpace.available < 0)
    assert.ok(s.report.exitSpace.short < s.report.exitSpace.round)
    assert.equal(s.path, undefined)
  }
})
