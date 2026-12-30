import assert from 'node:assert/strict'
import test from 'node:test'

const load = (path: string) => import(path)
const { chains, scan } = await load('@partscope/fit/loom/contact')

// The captive line ends flush on the display. Its five flat-cut wire ends
// touch that plane. A spherical cap would protrude on the inside of the panel.
function contacts(z: number, tether = true, buckle = false) {
  const line = {
    family: 'sata',
    kind: 'wire',
    cores: 5,
    from: [0, 0, 0],
    fromAxis: [0, 0, 1],
    to: [0, 0, z],
    toAxis: [0, 0, -1],
    tail: { tether },
    joint: { size: [24, 8, 29] },
  }
  const tracks = [-4, -2, 0, 2, 4].map((x) => ({
    p: [
      [x, 0, 0],
      [x, 0, buckle ? 10.2 : 6],
      [x, 0, 8],
      [x, 0, z],
    ],
    r: 0.85,
  }))
  const plate = { min: [-12, -4, 10], max: [12, 4, 11] }
  return scan(chains([{ line, tracks }]), [plate]).filter((hit: { box: unknown }) => hit.box)
}

test('SATA display tether has a flat end at the mounting plate', () => {
  assert.equal(contacts(10).length, 0)
  assert.ok(contacts(10.1).length > 0, 'embedded feed cannot clear the plate')
  assert.ok(contacts(10, false).length > 0, 'an unrelated harness has no mating face here')
  assert.ok(contacts(10, true, true).length > 0, 'an earlier bend crossing the plate still collides')
})

const { fittedLine } = await load('@partscope/fit/flex')
const { epsFaceGap, trayEdge } = await load('../packages/fit/src/paths/vertical-eps.js')
test('selected loose ARGB lead retains its inspected bend and straight section', () => {
  const lead = { family: 'argb', looseTail: true, toStraight: 5 }
  const compactTail = { minBendRadius: 4.26, toStraight: 1 }
  const selected = fittedLine(lead, { compactTail })
  assert.equal(selected.minBendRadius, 4.26)
  assert.equal(selected.toStraight, 1)
  assert.equal(lead.toStraight, 5)
  for (const pinned of [
    { boot: true },
    { minBendRadius: 9 },
    { maxBendDegPer10: 50 },
    { looseTail: false },
  ]) {
    const marked = { ...lead, ...pinned }
    assert.deepEqual(fittedLine(marked, { compactTail }), marked)
  }
})

test('a tray top return requires a fitted upper beam and sufficient clearance', () => {
  const gate = { owner: 'tray', axis: 2, gate: { at: [20, 110, -1] } }
  const tray = { windows: [gate] }
  const lip = { owner: 'tray', min: [-100, 113, -2], max: [110, 120, 0] }
  const beam = { owner: 'cross', min: [-120, 137, -2], max: [110, 153, 0] }
  const line = { to: [30, 113, 15], radius: 3.7 }
  assert.deepEqual(trayEdge({ tray, obstacles: [lip, beam] }, line), { low: 120, high: 137, plane: -1 })
  assert.equal(trayEdge({ tray, obstacles: [lip] }, line), undefined)
  assert.equal(trayEdge({ tray, obstacles: [lip, { ...beam, min: [-120, 127, -2] }] }, line), undefined)
  assert.equal(trayEdge({ tray, obstacles: [lip, beam] }, { ...line, to: [30, 113, -20] }), undefined)
})

test('EPS diagnosis needs a continuous blocking face across the whole straight outlet', () => {
  const plug = { size: [17.4, 10], up: [0, 1, 0] }
  const h = { family: 'eps', cores: 8, to: [50, 50, 0], toAxis: [0, 0, 1], plugs: [{}, plug] }
  const a = { min: [20, 10, 7], max: [80, 47, 24] }
  const b = { min: [20, 47, 7], max: [80, 100, 24] }
  assert.equal(epsFaceGap(h, [a, b]).gap, 7)
  assert.equal(epsFaceGap(h, [a, { ...b, min: [20, 50, 7] }]), undefined)
  assert.equal(epsFaceGap(h, [{ ...a, min: [20, 10, 12], max: [80, 100, 24] }]), undefined)
  assert.equal(epsFaceGap({ ...h, plugs: [{}, { ...plug, elbow: true }] }, [a, b]), undefined)
  assert.equal(epsFaceGap({ ...h, minBendRadius: 4 }, [a, b]), undefined)
})

test('a five-pin single-row SATA outlet gathers its individual cores gradually', async () => {
  const { curve } = await load('@partscope/fit/loom/corridor')
  const { wires } = await load('@partscope/fit/loom/native')
  const { curvature, bendFloor } = await load('@partscope/fit/loom/relax')
  const line = {
    kind: 'wire',
    family: 'sata',
    installed: true,
    radius: 3.2,
    cores: 5,
    from: [0, 0, 0],
    to: [110, 0, 0],
    fromAxis: [1, 0, 0],
    toAxis: [-1, 0, 0],
    fromStraight: 13,
    toStraight: 6,
    plugs: [{ up: [0, -1, 0], axis: [1, 0, 0], pitch: 4.2, pins: 5 }],
    tail: { up: [0, 1, 0], axis: [-1, 0, 0], tether: true },
  }
  const tracks = wires(curve([line.from, line.to]), line)
  assert.equal(tracks.length, 5)
  for (const core of chains([{ tracks, line }])) assert.ok(curvature(core).r >= bendFloor(core))
})
