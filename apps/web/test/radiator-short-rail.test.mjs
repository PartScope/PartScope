import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountPattern, validCarrier } from '@partscope/fit/mount-pattern'
import { clearPortSlide, radiatorPose } from '@partscope/fit/liquid'
import { fastenerBounds, fastenerSets } from '@partscope/fit/fasteners'

// Dimensional gauges only. No catalogue radiator, product ID or cable routing
// is assumed by this fixture. The two as-built slots have different lengths.
function fixture(depths = [15, 15]) {
  const slot = (w) => [
    [-w / 2, -2.624],
    [w / 2, -2.624],
    [w / 2, 2.624],
    [-w / 2, 2.624],
  ]
  const fans = depths.map((depth, i) => {
    const x = i * 120 - 60
    const z = 27 + depth / 2
    return {
      center: [x, 0, z],
      frame: 'body-' + i,
      screws: 'bolts-' + i,
      pitch: 105,
      frameDepth: depth,
      mountDepth: depth,
      thickness: depth,
      holes: [-52.5, 52.5].flatMap((dx) => [-52.5, 52.5].map((y) => [x + dx, y, z])),
    }
  })
  const holes = fans.flatMap((f) => f.holes.map(([x, y]) => [x, y]))
  const loop = {
    at: [0, 0, 0],
    into: [0, 0, 1],
    along: [1, 0, 0],
    center: [2, 0, 13.5],
    size: [273, 120, 27],
    span: 240,
    stackDepth: 27 + Math.max(...depths),
    mount: {
      version: 1,
      holes,
      bore: 3.5,
      depth: 4,
      fastener: { major: 3.3, shaft: 3, head: 7.36, height: 2.25, insert: 3 },
    },
    fans,
    hoses: [
      { to: [133, -17, 27], toAxis: [0, 0, 1] },
      { to: [133, 17, 27], toAxis: [0, 0, 1] },
    ],
  }
  const seat = {
    id: 'upper',
    at: [8.5, 62.16, 0],
    into: [0, 1, 0],
    along: [1, 0, 0],
    fanIds: ['rear', 'front'],
    limit: 46,
    maxWidth: 123,
    maxLength: 278,
    carrier: {
      version: 1,
      travel: [-3, 4.5],
      bearing: [-130.29, 2.68],
      sheet: 1.397,
      headroom: 4,
      throughFans: true,
      requiredBanks: [0],
      overhang: 10,
      profile: slot(47.06),
      slots: [-52.5, 52.5].flatMap((v, i) => [
        { owner: 'side-' + i, at: [-96.96 - 8.5, v] },
        { owner: 'side-' + i, at: [-30.7 - 8.5, v], profile: slot(77.51) },
      ]),
    },
  }
  return { loop, seat }
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, String(a) + ' != ' + b)
test('clamp four real holes, keep both banks and turn the complete radiator without mirroring', () => {
  const { loop, seat } = fixture()
  const before = structuredClone({ loop, seat })
  for (const flip of [false, true]) {
    const pose = radiatorPose(loop, seat, flip)
    const m = pose.fixture
    assert.ok(m.ok, m.reason)
    assert.equal(m.screws.length, 4)
    assert.equal(new Set(m.screws.map((o) => o.slot)).size, 4)
    assert.ok(m.screws.every((o) => o.at[0] < 2 && o.at[1] === 77.16 && o.clearance > 0))
    assert.deepEqual(m.fanSupport.selected, [Number(flip)])
    assert.deepEqual(m.fanSupport.hideScrews, ['bolts-' + Number(flip)])
    assert.equal(fastenerSets(m).length, 1)
    near(m.sheet, 16.397)
    near(fastenerBounds(m)[0].max[1], seat.at[1] - seat.carrier.sheet)
    near(pose.solids[0].min[1], 77.16)
    near(pose.solids[0].max[1], 104.16)
    near(pose.solids[1].min[1], 62.16)
    near(pose.solids[2].min[1], 62.16)
    near(pose.ports[0].to[0], 8.5 + (flip ? -133 : 133))
    near(pose.ports[0].to[1], 77.16)
    near(pose.ports[0].to[2], flip ? 17 : -17)
    near(pose.ports[0].toAxis[1], -1)
    near(pose.ports[1].to[2], -pose.ports[0].to[2])
    assert.equal(mountPattern(loop, seat, flip, -3).ok, false)
  }
  assert.deepEqual({ loop, seat }, before)
})
test('a taller cantilevered fan needs actual space past the rail end and beneath the bracket', () => {
  const { loop, seat } = fixture([15, 25])
  const pose = radiatorPose(loop, seat)
  assert.ok(pose.fixture.ok, pose.fixture.reason)
  near(pose.fixture.slide, 2.69)
  near(pose.solids[2].min[0], 11.19)
  near(pose.solids[2].min[1], 52.16)
  near(pose.solids[1].min[1], 62.16)
  near(pose.solids[0].max[1], 104.16)
  assert.equal(mountPattern(loop, seat, false, 0).ok, false)
  assert.equal(mountPattern(loop, seat, false, 4).ok, true)
  seat.carrier.overhang = 9.99
  assert.equal(mountPattern(loop, seat).ok, false)
  seat.carrier.overhang = 10
  seat.carrier.travel = [-3, 2]
  assert.equal(mountPattern(loop, seat).ok, false)
  assert.ok(mountPattern(loop, seat, true).ok)
  near(radiatorPose(loop, seat, true).solids[0].max[1], 114.16)
})
test('the real PCB edge narrows travel at the overhang and cannot override an explicit offset', () => {
  const pcb = { min: [-157.5, -107, 7.65], max: [12.5, 62, 9.7] }
  for (const flip of [true, false]) {
    const { loop, seat } = fixture(flip ? [25, 15] : [15, 25])
    const solve = (board, offset) => clearPortSlide(loop, seat, flip, offset, [], board).fixture
    const fit = solve(pcb)
    assert.equal(fit.ok, true)
    near(fit.slide, 4.1)
    near(fit.ranges[0][0], 4.1)
    near(fit.ranges[0][1], 4.5)
    assert.ok(solve(pcb, 4.2).ok)
    const blocked = solve(pcb, 3)
    assert.equal(blocked.ok, false)
    assert.equal(blocked.blockedBy, 'board')
    near(blocked.suggested, 4.1)
    const deep = solve({ ...pcb, max: [20, 62, 9.7] })
    assert.deepEqual(deep.ranges, [])
    assert.equal(deep.ok, false)
    assert.ok(solve({ ...pcb, max: [12.5, 50, 9.7] }, 3).ok)
  }
})
test('retired heads do not consume space on the clamped side, free fasteners still do', () => {
  const { loop, seat } = fixture()
  for (const f of loop.fans) {
    f.mountDepth += 2.25
    f.fastenerDepth = 2.25
    f.fastenerParts = [f.screws, f.screws + '-washer']
  }
  loop.stackDepth += 2.25
  const pose = radiatorPose(loop, seat)
  assert.deepEqual(pose.fixture.fanSupport.hideScrews, ['bolts-0', 'bolts-0-washer'])
  near(pose.solids[1].min[1], seat.at[1])
  near(pose.solids[2].min[1], seat.at[1] - 2.25)
  loop.fans[1].fastenerParts.push('bolts-0-washer')
  assert.equal(mountPattern(loop, seat).ok, false)
})
test('the omitted end is explicit and never masks missing holes, screws or clamping faces', () => {
  for (const change of [
    (r, c) => {
      delete c.requiredBanks
    },
    (r, c) => {
      c.slots.pop()
    },
    (r, c) => {
      for (const slot of c.slots) delete slot.profile
    },
    (r, c) => {
      c.slots[0].at[1] += 1.2
    },
    (r) => r.mount.holes.pop(),
    (r) => {
      r.fans[0].holes[1][0] += 2
    },
    (r) => {
      r.fans[0].frameDepth = 0
    },
    (r) => {
      r.fans[0].mountDepth += 2
    },
    (r) => {
      r.fans[0].center[2] -= 3
    },
    (r) => {
      r.mount.fastener.length = 5
    },
    (r) => {
      r.fans[0].screws = r.fans[1].screws
    },
    (r, c) => {
      c.requiredBanks = [0, 1]
    },
  ]) {
    const { loop, seat } = fixture()
    change(loop, seat.carrier)
    assert.ok(!mountPattern(loop, seat).ok, change.toString())
  }
})
test('carrier metadata rejects ambiguous supports and malformed per-slot outlines', () => {
  const {
    seat: { carrier: c },
  } = fixture()
  assert.ok(validCarrier(c))
  for (const data of [
    { requiredBanks: [] },
    { requiredBanks: [-1] },
    { requiredBanks: [0.5] },
    { requiredBanks: [0, 0] },
    { throughFans: false },
    { bearing: undefined },
    { bearing: [2, 2] },
    { bearing: [12, 0] },
    { overhang: -1 },
    {
      slots: [
        {
          ...c.slots[0],
          profile: [
            [3, 5],
            [6, 8],
            [0, 0],
          ],
        },
      ],
    },
  ])
    assert.ok(!validCarrier({ ...c, ...data }), JSON.stringify(data))
})
