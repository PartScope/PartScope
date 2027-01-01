import { xyz } from './fit-fixtures.ts'
import type { Triple } from '@partscope/fit/types'
import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

const { solveInstallation } = await import('@partscope/fit/loom/installed')
const { hits } = await import('@partscope/fit/loom/native')
const { fittedLine } = await import('@partscope/fit/flex')
const { assignKeys, openings, planInstallation } = await import('@partscope/fit/installed-routing')
const { restoreRoutes } = await import('../packages/renderer/src/assembly/route-planner.ts')

const wire = {
  kind: 'wire',
  family: 'audio',
  id: 'HD AUDIO',
  radius: 1.65,
  from: xyz(-80, 0, 0),
  to: xyz(80, 0, 0),
  fromAxis: xyz(1, 0, 0),
  toAxis: xyz(-1, 0, 0),
  fromStraight: 5,
  toStraight: 5,
  length: 5,
  overall: 5,
}
function scene() {
  const gate = { at: xyz(0, 0, 0), size: xyz(4, 40, 40) }
  return {
    installed: true,
    bounds: { min: xyz(-105, -50, -50), max: xyz(105, 50, 50) },
    obstacles: [],
    tray: {
      channels: [],
      plane: -28,
      passages: [],
      anchors: [],
      windows: [{ ...gate, gate, axis: 0, id: 'side', label: 'Side' }],
    },
  }
}
test('installed routing preserves catalog lengths as metadata and enforces coolant hose limits', () => {
  const before = structuredClone(wire)
  const [c] = solveInstallation([wire], scene())
  assert.ok(c != null)
  assert.ok(c.report.ok, c.report.reason)
  assert.ok(required(c.report.length) >= 160)
  assert.equal(c.report.lengthMode, 'free')
  assert.equal(c.report.overall, 5)
  assert.equal(c.report.slack, null)
  assert.deepEqual(wire, before)
  assert.deepEqual(required(c.tracks?.[0]).p[0], wire.from)
  assert.deepEqual(required(c.tracks?.[0]).p.at(-1), wire.to)
  const [hose] = solveInstallation([{ ...wire, kind: 'hose', family: 'hose' }], scene())
  assert.ok(hose != null)
  assert.equal(hose.report.ok, false)
  assert.match(required(hose.report.reason), /长度/)
})
test('only usable openings can be pinned, and every conductor must cross in the same direction', () => {
  const world = scene()
  const real = required(world.tray.windows[0])
  const tray = {
    ...world.tray,
    windows: [
      real,
      { ...real, id: 'slot', tieSlot: { ...real.gate, axis: 0, maxWidth: 4, maxThickness: 2 } },
      { ...real, id: 'hint', guideOnly: true },
    ],
  }
  assert.deepEqual(
    openings(tray).map((g) => g.id),
    ['side'],
  )
  const track = { p: [wire.from, wire.to], r: 1 }
  const opposite = { p: [wire.to, wire.from], r: 1 }
  assert.equal(required(hits([track, track], world.tray)[0]).count, 2)
  assert.equal(hits([track, opposite], world.tray).length, 0)
  const pinned = planInstallation([wire], world, { routing: { windows: { 'HD AUDIO': 'side' } } })
  assert.equal(required(pinned.lines[0]).requiredWindow, 'side')
  const [pass] = solveInstallation(pinned.lines, world)
  assert.ok(pass != null)
  assert.ok(pass.report.ok, pass.report.reason)
  assert.equal(required(pass.report.through?.[0]).id, 'side')
  const [fail] = solveInstallation([{ ...wire, requiredWindow: 'unknown' }], scene())
  assert.ok(fail != null)
  assert.equal(fail.report.ok, false)
  assert.match(required(fail.report.reason), /指定/)
  assert.equal(fail.path, null)
})
test('a keyed outlet follows the selected end of the fan rail without moving the fixed segment', () => {
  const outlets = [
    { from: [2, 1, 8], fromAxis: [0, 0, 1] },
    { from: [2, 1, -8], fromAxis: [0, 0, -1] },
  ] satisfies [{ from: Triple; fromAxis: Triple }, { from: Triple; fromAxis: Triple }]
  const h = { ...wire, module: { min: xyz(1, 0, -8), max: xyz(3, 2, 8) }, outlets }
  const selected = fittedLine(h, { exitIndex: 1 })
  assert.deepEqual(selected.from, outlets[1].from)
  assert.deepEqual(selected.fromAxis, outlets[1].fromAxis)
  assert.deepEqual(h.from, wire.from)
  const rows = assignKeys([
    { ...wire, slot: 'fan-1' },
    { ...wire, slot: 'fan-1' },
  ])
  assert.notEqual(required(rows[0]).connectionKey, required(rows[1]).connectionKey)
})
test('a solid obstruction at a plug cannot be bypassed by the fallback search', () => {
  const world = { ...scene(), obstacles: [{ min: xyz(-81, -8, -8), max: xyz(-74, 8, 8), label: 'plate' }] }
  const [result] = solveInstallation([wire], world)
  assert.ok(result != null)
  assert.equal(result.report.ok, false)
  assert.ok(!result.path)
})
test('worker restoration retains the relaxed strands and sampled route endpoints', () => {
  const center: Triple[] = [wire.from, [0, 2, 0], wire.to]
  const tracks = [{ p: center, r: 1.65 }]
  const [row] = restoreRoutes(structuredClone([{ report: { ok: true }, tracks, center }]))
  assert.ok(row != null)
  assert.deepEqual(row.tracks, tracks)
  assert.ok(row.path?.getPointAt && row.path.getLength)
  assert.deepEqual(row.path.getPointAt(0).toArray(), wire.from)
  assert.deepEqual(row.path.getPointAt(1).toArray(), wire.to)
  assert.ok(row.path.getLength() > 160)
})

test('each EPS lead must enter the rear before the shroud and stay there until its chosen window', async () => {
  const { rearFeed, rearArrival } = await import('@partscope/fit/loom/rear-feed')
  for (const sign of [1, -1]) {
    const pos = (x: number, y: number, z: number): Triple => [x, sign * y, z]
    const deck = { axis: 1, id: 'graphics', gate: { at: pos(0, 20, 15), size: xyz(25, 2, 24) } }
    const gate = { axis: 2, id: 'cpu', gate: { at: pos(33, 80, 0), size: xyz(20, 20, 2) } }
    const alt = { ...gate, id: 'alt', gate: { ...gate.gate, at: pos(-45, 80, 0) } }
    const tray = {
      channels: [],
      anchors: [],
      passages: [],
      plane: 0,
      windows: [gate, alt, deck].map((g) => ({ ...g, ...g.gate })),
    }
    const eps = {
      ...wire,
      family: 'eps',
      from: pos(0, 0, 15),
      to: pos(33, 92, 10),
      routes: [{ label: 'CPU', rear: true, via: ['cpu'] }],
    }
    const feed = rearFeed(eps, tray)
    assert.ok(feed)
    assert.equal(feed.sign, sign)
    assert.equal(rearFeed({ ...eps, family: 'gpu' }, tray), undefined)
    assert.equal(rearFeed(eps, { ...tray, windows: [{ ...gate, ...gate.gate }] }), undefined)
    const path = (x: number, ...intermediate: Triple[]) => ({
      r: 1,
      p: [eps.from, ...intermediate, pos(x, 80, -5), pos(x, 80, 6), eps.to],
    })
    const behind = pos(12, 10, -5),
      good = path(33, behind)
    assert.ok(rearArrival(feed, [good]))
    assert.ok(!rearArrival(feed, [good, path(33, pos(0, 20, 15), pos(0, 26, -5))]))
    assert.ok(!rearArrival(feed, [good, path(33, behind, pos(0, 30, -0.5))]))
    assert.ok(!rearArrival(feed, [good, path(33, behind, pos(20, 40, 10), pos(20, 65, -2))]))
    assert.ok(!rearArrival(feed, [path(-45, behind)]))
    assert.ok(rearArrival(rearFeed({ ...eps, requiredWindow: 'alt' }, tray), [path(-45, behind)]))
  }
})
