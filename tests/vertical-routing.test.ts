import { sampleWire, xy, xyz } from './fit-fixtures.ts'
import { required, corruptFixture } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

const { chains, scan } = await import('@partscope/fit/loom/contact')

// The captive line ends flush on the display. Its five flat-cut wire ends
// touch that plane. A spherical cap would protrude on the inside of the panel.
function contacts(z: number, tether = true, buckle = false) {
  const line = {
    family: 'sata',
    radius: 3.2,
    kind: 'wire',
    cores: 5,
    from: xyz(0, 0, 0),
    fromAxis: xyz(0, 0, 1),
    to: xyz(0, 0, z),
    toAxis: xyz(0, 0, -1),
    tail: { tether, axis: xyz(0, 0, -1), up: xyz(0, 1, 0) },
    joint: { label: 'Tether', before: null, after: null, size: xyz(24, 8, 29) },
  }
  const tracks = [-4, -2, 0, 2, 4].map((x) => ({
    p: [xyz(x, 0, 0), xyz(x, 0, buckle ? 10.2 : 6), xyz(x, 0, 8), xyz(x, 0, z)],
    r: 0.85,
  }))
  const plate = { min: xyz(-12, -4, 10), max: xyz(12, 4, 11) }
  return scan(chains([{ line, tracks }]), [plate]).filter((hit) => hit.box)
}

test('SATA display tether has a flat end at the mounting plate', () => {
  assert.equal(contacts(10).length, 0)
  assert.ok(contacts(10.1).length > 0, 'embedded feed cannot clear the plate')
  assert.ok(contacts(10, false).length > 0, 'an unrelated harness has no mating face here')
  assert.ok(contacts(10, true, true).length > 0, 'an earlier bend crossing the plate still collides')
})

const { fittedLine } = await import('@partscope/fit/flex')
const { epsFaceGap, trayEdge } = await import('../packages/fit/src/paths/vertical-eps.ts')
test('selected loose ARGB lead retains its inspected bend and straight section', () => {
  const lead = { ...sampleWire(), family: 'argb', looseTail: true, toStraight: 5 }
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
    const marked = corruptFixture(lead, pinned)
    assert.deepEqual(fittedLine(marked, { compactTail }), marked)
  }
})

test('a tray top return requires a fitted upper beam and sufficient clearance', () => {
  const gate = { owner: 'tray', axis: 2, gate: { at: xyz(20, 110, -1), size: xyz(12, 12, 2) } }
  const tray = { channels: [], anchors: [], passages: [], plane: 0, windows: [{ ...gate, ...gate.gate }] }
  const lip = { owner: 'tray', min: xyz(-100, 113, -2), max: xyz(110, 120, 0) }
  const beam = { owner: 'cross', min: xyz(-120, 137, -2), max: xyz(110, 153, 0) }
  const line = { ...sampleWire(), to: xyz(30, 113, 15), radius: 3.7 }
  assert.deepEqual(trayEdge({ tray, obstacles: [lip, beam] }, line), { low: 120, high: 137, plane: -1 })
  assert.equal(trayEdge({ tray, obstacles: [lip] }, line), undefined)
  assert.equal(trayEdge({ tray, obstacles: [lip, { ...beam, min: [-120, 127, -2] }] }, line), undefined)
  assert.equal(trayEdge({ tray, obstacles: [lip, beam] }, { ...line, to: [30, 113, -20] }), undefined)
})

test('EPS diagnosis needs a continuous blocking face across the whole straight outlet', () => {
  const plug = { at: xyz(50, 50, -16), axis: xyz(0, 0, 1), depth: 16, size: xy(17.4, 10), up: xyz(0, 1, 0) }
  const h = {
    ...sampleWire(),
    family: 'eps',
    cores: 8,
    to: xyz(50, 50, 0),
    toAxis: xyz(0, 0, 1),
    plugs: [plug, plug],
  }
  const a = { min: xyz(20, 10, 7), max: xyz(80, 47, 24) }
  const b = { min: xyz(20, 47, 7), max: xyz(80, 100, 24) }
  assert.equal(required(epsFaceGap(h, [a, b])).gap, 7)
  assert.equal(epsFaceGap(h, [a, { ...b, min: [20, 50, 7] }]), undefined)
  assert.equal(epsFaceGap(h, [{ ...a, min: [20, 10, 12], max: [80, 100, 24] }]), undefined)
  assert.equal(epsFaceGap(corruptFixture(h, { plugs: [{}, { ...plug, elbow: true }] }), [a, b]), undefined)
  assert.equal(epsFaceGap({ ...h, minBendRadius: 4 }, [a, b]), undefined)
})

test('a five-pin single-row SATA outlet gathers its individual cores gradually', async () => {
  const { curve } = await import('@partscope/fit/loom/corridor')
  const { wires } = await import('@partscope/fit/loom/native')
  const { curvature, bendFloor } = await import('@partscope/fit/loom/relax')
  const line = {
    kind: 'wire',
    family: 'sata',
    installed: true,
    radius: 3.2,
    cores: 5,
    from: xyz(0, 0, 0),
    to: xyz(110, 0, 0),
    fromAxis: xyz(1, 0, 0),
    toAxis: xyz(-1, 0, 0),
    fromStraight: 13,
    toStraight: 6,
    plugs: [
      {
        at: xyz(-13, 0, 0),
        depth: 13,
        size: xy(24, 8),
        up: xyz(0, -1, 0),
        axis: xyz(1, 0, 0),
        pitch: 4.2,
        pins: 5,
      },
    ],
    tail: { up: xyz(0, 1, 0), axis: xyz(-1, 0, 0), tether: true },
  }
  const tracks = wires(curve([line.from, line.to]), line)
  assert.equal(tracks.length, 5)
  for (const core of chains([{ tracks, line }])) assert.ok(curvature(core).r >= bendFloor(core))
})
