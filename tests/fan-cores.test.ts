// SPDX-License-Identifier: AGPL-3.0-only
import type { Wire, Triple } from '@partscope/fit/types'
import { assertConnected, xy, xyz } from './fit-fixtures.ts'
import { required, corruptFixture } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'

const { expandFanChains } = await import('../packages/fit/src/fan-orientation.ts')
const { solveInstallation } = await import('../packages/fit/src/loom/installed.ts')
const { chains, obstacles, polylen, scan } = await import('../packages/fit/src/loom/contact.ts')
const { curvature } = await import('../packages/fit/src/loom/relax.ts')
const { loomMesh } = await import('../packages/renderer/src/assembly/harness.ts')
const { V: Vector3 } = await import('../packages/fit/src/loom/native.ts')

const profile = { length: 3.4, radius: 0.519, pitch: 1.146, gather: 0.66, lift: 0.42 }
type Box = { min: Triple; max: Triple; label: string }
type Track = { p: Triple[]; r: number }
const world = (gap = 1.98, extra: Box[] = []) => ({
  installed: true,
  bounds: { min: xyz(-120, -120, -120), max: xyz(120, 120, 120) },
  obstacles: [
    { min: xyz(-4, -50, -16), max: xyz(-gap, 50, 25), label: 'rail' },
    { min: xyz(-1.98, -50, 0.2), max: xyz(23, 50, 100), label: 'rim' },
    ...extra,
  ],
})
function wire(outletCores: typeof profile | null = profile) {
  const from: [number, number, number] = [0, 0, 0]
  const fromAxis: [number, number, number] = [0, 0, -1]
  const slot = 'square'
  return {
    kind: 'wire',
    family: 'pwm',
    radius: 2.05,
    cores: 4,
    slot,
    from,
    fromAxis,
    fromStraight: 4,
    exit: from,
    outletCores,
    to: xyz(27, 14, -62),
    toAxis: xyz(0, 0, 1),
    toStraight: 7,
    minBendRadius: 9.5,
    length: 200,
    fanTurns: [
      {
        slot,
        standalone: true,
        role: 'fan',
        parts: [],
        quarter: 1,
        delta: 0,
        pivot: from,
        dir: fromAxis,
        source: from,
        axis: xyz(1, 0, 0),
        fromAxis,
        exit: from,
        from,
        quarters: [1],
        manual: true,
      },
    ],
  }
}

test('A blocked fan exit retains the board plug without interrupting other cable checks', () => {
  const plug = { at: xyz(10, 20, 30), up: xyz(1, 0, 0), axis: xyz(0, 0, 1), depth: 10, size: xy(11, 6) }
  const line = corruptFixture<Wire>(
    { ...wire(), plugs: [plug], unavailable: 'blocked outlet' },
    { from: undefined },
  )
  const scene = world()
  const socket = obstacles({ world: scene, sol: [{ line }] }).find((b: { own?: number }) => b.own === 0)
  assert.ok(socket != null)
  assert.equal(socket.exit, false)
  assert.equal(socket.min[2], 30)
  const [solved] = solveInstallation([line], scene)
  assert.ok(solved != null)
  assert.equal(solved.report.ok, false)
})

test('Only a fan’s own registered opening can admit the first tilted ring at its rim', () => {
  const h = wire()
  const own = { min: xyz(-1.98, -50, 0), max: xyz(23, 50, 100), label: 'fan', fanSlot: 'square' }
  const run = (box: typeof own) => expandFanChains([h], world(1.98, [box]))[0]
  assert.ok(required(run(own)).from)
  assert.ok(required(run({ ...own, fanSlot: 'other' })).unavailable)
  assert.ok(required(run({ ...own, min: [-1.98, -50, -0.5] })).unavailable)
})

test('A measured row leaves its aperture, gathers into a full jacket and retains both lengths', () => {
  const h = wire()
  const scene = world()
  const [line] = expandFanChains([h], scene)
  assert.ok(line != null)
  assert.deepEqual(line.exit, [0, 0, 0])
  assert.deepEqual(required(line.fixed)[0], line.exit)
  assert.deepEqual(required(line.fixed).at(-1), line.from)
  assert.equal(line.radius, 2.05)
  assert.equal(line.minBendRadius, 9.5)
  assert.ok(required(line.from)[0] > 0.07 && required(line.from)[0] <= profile.radius / 2)
  assert.equal(required(line.from)[2] - required(line.fromStraight), -4)
  assert.equal(required(line.fixedCores).length, 4)
  assertConnected(line)
  const wires = chains([{ line, tracks: required(line.fixedCores) }])
  assert.equal(scan(wires).length, 0)
  for (const w of wires) assert.ok(curvature(w).r >= 10 * profile.radius)
  const [solved] = solveInstallation([line], scene)
  assert.ok(solved != null)
  assert.equal(solved.report.ok, true, solved.report.reason)
  const sol = [{ ...solved, line, tracks: required(solved.tracks) }]
  assert.deepEqual(scan(chains(sol), obstacles({ sol, world: scene })), [])
  assert.ok(solved.tracks != null)
  const run = polylen(required(solved.tracks[0]).p)
  const longest = Math.max(...required(line.fixedCores).map((t: Track) => polylen(t.p)))
  assert.equal(solved.report.length, Math.round((run + polylen(required(line.fixed))) * 10) / 10)
  assert.equal(solved.report.longest, Math.round((run + longest) * 10) / 10)
  assert.equal(h.length, 200)
  assert.deepEqual(h.from, [0, 0, 0])

  // Every triangle vertex lies in the reserved strip or inside the jacket.
  const geometry = loomMesh(
    required(line.fixedCores).map((t: Track) => ({ points: t.p.map((p) => new Vector3(...p)), radius: t.r })),
    16,
  )
  const pos = required(geometry.attributes.position)
  const box = required(scene.obstacles.at(-1))
  for (let i = 0; i < pos.count; i++) {
    assert.ok(pos != null)
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i)
    if (z < -profile.length) assert.ok(z >= -4 && Math.hypot(x - required(line.from)[0], y) <= line.radius)
    else
      assert.ok(
        [x, y, z].every((v, k) => v >= required(box.min[k]) - 1e-6 && v <= required(box.max[k]) + 1e-6),
      )
  }
  geometry.dispose()
})

test('A solid at the outer strand or the sleeve blocks even a manually selected outlet', () => {
  const clip = { min: xyz(-0.2, 1.61, -1), max: xyz(0.2, 1.85, -0.5), label: 'clip' }
  for (const scene of [world(1.98, [clip]), world(1.6)]) {
    const [line] = expandFanChains([wire()], scene)
    const [solved] = solveInstallation([required(line)], scene)
    assert.ok(solved != null)
    assert.equal(solved.report.ok, false)
    assert.ok(solved.report.reason != null)
    assert.match(solved.report.reason, /clip|rail/)
  }
})

test('The departure follows the fan axis in either mounting direction and stays centred in open space', () => {
  const h = wire()
  const [open] = expandFanChains([h], world(3))
  assert.equal(open, h)
  const scene = world()
  scene.obstacles[0] = { min: xyz(1.98, -50, -16), max: xyz(4, 50, 25), label: 'back plate' }
  const [line] = expandFanChains([h], scene)
  assert.ok(line != null)
  assert.ok(required(line.from)[0] < -0.07)
  assert.deepEqual(line.fromAxis, h.fromAxis)
  assert.equal(required(line.fanTurns?.[0]).manual, true)
  const [again] = expandFanChains([line], scene)
  assert.deepEqual(again, line)
  assert.equal(scene.obstacles.length, 3)
})

test('Other wires must clear the occupied fan-out after the movable cables are solved', () => {
  const scene = world()
  const [line] = expandFanChains([wire()], scene)
  assert.ok(line && line.length != null && line.from && line.to)
  const crossing = {
    ...line,
    from: xyz(-1, 0, -1),
    to: xyz(1, 0, -1),
    fromAxis: xyz(1, 0, 0),
    toAxis: xyz(-1, 0, 0),
    radius: 0.2,
  }
  const sol = [{ line: crossing, tracks: [{ r: crossing.radius, p: [crossing.from, crossing.to] }] }]
  const [collision] = scan(chains(sol), obstacles({ sol, world: scene }))
  assert.ok(collision != null)
  assert.match(required(collision.box?.label), /风扇引出线/)
  assert.ok(collision.gap < 0)
})

test('No outlet data, invalid geometry and moulded boots retain the round sweep', () => {
  for (const h of [
    wire(null),
    wire({ ...profile, radius: 0 }),
    wire({ ...profile, length: 9 }),
    wire({ ...profile, gather: 0.01 }),
    corruptFixture<Wire>(wire(), { boot: { depth: 4 } }),
  ]) {
    const scene = world()
    const [line] = expandFanChains([h], scene)
    assert.ok(line != null)
    assert.equal(line.fixedCores, undefined)
    assert.deepEqual(line.from, h.exit)
    assert.equal(scene.obstacles.length, 2)
    assert.equal(required(solveInstallation([line], scene)[0]).report.ok, false)
  }
})
