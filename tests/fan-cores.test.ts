// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'

const load = (file: string) => import('../packages/fit/src/' + file + '.js')
const { expandFanChains } = await load('fan-orientation')
const { solveInstallation } = await load('loom/installed')
const { chains, obstacles, polylen, scan } = await load('loom/contact')
const { curvature } = await load('loom/relax')
const { loomMesh } = await import('../packages/renderer/src/assembly/' + 'harness.js')
const { V: Vector3 } = await load('loom/native')

const profile = { length: 3.4, radius: 0.519, pitch: 1.146, gather: 0.66, lift: 0.42 }
type Box = { min: number[]; max: number[]; label: string }
type Track = { p: number[][]; r: number }
const world = (gap = 1.98, extra: Box[] = []) => ({
  installed: true,
  bounds: { min: [-120, -120, -120], max: [120, 120, 120] },
  obstacles: [
    { min: [-4, -50, -16], max: [-gap, 50, 25], label: 'rail' },
    { min: [-1.98, -50, 0.2], max: [23, 50, 100], label: 'rim' },
    ...extra,
  ],
})
function wire(outletCores: unknown = profile) {
  const from = [0, 0, 0]
  const fromAxis = [0, 0, -1]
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
    to: [27, 14, -62],
    toAxis: [0, 0, 1],
    toStraight: 7,
    minBendRadius: 9.5,
    length: 200,
    fanTurns: [
      { slot, standalone: true, axis: [1, 0, 0], fromAxis, exit: from, from, quarters: [1], manual: true },
    ],
  }
}

test('A blocked fan exit retains the board plug without interrupting other cable checks', () => {
  const plug = { at: [10, 20, 30], up: [1, 0, 0], axis: [0, 0, 1], depth: 10, size: [11, 6] }
  const line = { ...wire(), from: undefined, plugs: [plug], unavailable: 'blocked outlet' }
  const scene = world()
  const socket = obstacles({ world: scene, sol: [{ line }] }).find((b: { own?: number }) => b.own === 0)
  assert.equal(socket.exit, false)
  assert.equal(socket.min[2], 30)
  const [solved] = solveInstallation([line], scene)
  assert.equal(solved.report.ok, false)
})

test('Only a fan’s own registered opening can admit the first tilted ring at its rim', () => {
  const h = wire()
  const own = { min: [-1.98, -50, 0], max: [23, 50, 100], label: 'fan', fanSlot: 'square' }
  const run = (box: typeof own) => expandFanChains([h], world(1.98, [box]))[0]
  assert.ok(run(own).from)
  assert.ok(run({ ...own, fanSlot: 'other' }).unavailable)
  assert.ok(run({ ...own, min: [-1.98, -50, -0.5] }).unavailable)
})

test('A measured row leaves its aperture, gathers into a full jacket and retains both lengths', () => {
  const h = wire()
  const scene = world()
  const [line] = expandFanChains([h], scene)
  assert.deepEqual(line.exit, [0, 0, 0])
  assert.deepEqual(line.fixed[0], line.exit)
  assert.deepEqual(line.fixed.at(-1), line.from)
  assert.equal(line.radius, 2.05)
  assert.equal(line.minBendRadius, 9.5)
  assert.ok(line.from[0] > 0.07 && line.from[0] <= profile.radius / 2)
  assert.equal(line.from[2] - line.fromStraight, -4)
  assert.equal(line.fixedCores.length, 4)
  const wires = chains([{ line, tracks: line.fixedCores }])
  assert.equal(scan(wires).length, 0)
  for (const w of wires) assert.ok(curvature(w).r >= 10 * profile.radius)
  const [solved] = solveInstallation([line], scene)
  assert.equal(solved.report.ok, true, solved.report.reason)
  const sol = [{ ...solved, line }]
  assert.deepEqual(scan(chains(sol), obstacles({ sol, world: scene })), [])
  const run = polylen(solved.tracks[0].p)
  const longest = Math.max(...line.fixedCores.map((t: Track) => polylen(t.p)))
  assert.equal(solved.report.length, Math.round((run + polylen(line.fixed)) * 10) / 10)
  assert.equal(solved.report.longest, Math.round((run + longest) * 10) / 10)
  assert.equal(h.length, 200)
  assert.deepEqual(h.from, [0, 0, 0])

  // Every triangle vertex lies in the reserved strip or inside the jacket.
  const geometry = loomMesh(
    line.fixedCores.map((t: Track) => ({ points: t.p.map((p) => new Vector3(...p)), radius: t.r })),
    16,
  )
  const pos = geometry.attributes.position
  const box = scene.obstacles.at(-1)!
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i)
    if (z < -profile.length) assert.ok(z >= -4 && Math.hypot(x - line.from[0], y) <= line.radius)
    else assert.ok([x, y, z].every((v, k) => v >= box.min[k]! - 1e-6 && v <= box.max[k]! + 1e-6))
  }
  geometry.dispose()
})

test('A solid at the outer strand or the sleeve blocks even a manually selected outlet', () => {
  const clip = { min: [-0.2, 1.61, -1], max: [0.2, 1.85, -0.5], label: 'clip' }
  for (const scene of [world(1.98, [clip]), world(1.6)]) {
    const [line] = expandFanChains([wire()], scene)
    const [solved] = solveInstallation([line], scene)
    assert.equal(solved.report.ok, false)
    assert.match(solved.report.reason, /clip|rail/)
  }
})

test('The departure follows the fan axis in either mounting direction and stays centred in open space', () => {
  const h = wire()
  const [open] = expandFanChains([h], world(3))
  assert.equal(open, h)
  const scene = world()
  scene.obstacles[0] = { min: [1.98, -50, -16], max: [4, 50, 25], label: 'back plate' }
  const [line] = expandFanChains([h], scene)
  assert.ok(line.from[0] < -0.07)
  assert.deepEqual(line.fromAxis, h.fromAxis)
  assert.equal(line.fanTurns[0].manual, true)
  const [again] = expandFanChains([line], scene)
  assert.deepEqual(again, line)
  assert.equal(scene.obstacles.length, 3)
})

test('Other wires must clear the occupied fan-out after the movable cables are solved', () => {
  const scene = world()
  const [line] = expandFanChains([wire()], scene)
  const crossing = {
    ...line,
    from: [-1, 0, -1],
    to: [1, 0, -1],
    fromAxis: [1, 0, 0],
    toAxis: [-1, 0, 0],
    radius: 0.2,
  }
  const sol = [{ line: crossing, tracks: [{ r: crossing.radius, p: [crossing.from, crossing.to] }] }]
  const [collision] = scan(chains(sol), obstacles({ sol, world: scene }))
  assert.match(collision.box.label, /风扇引出线/)
  assert.ok(collision.gap < 0)
})

test('No outlet data, invalid geometry and moulded boots retain the round sweep', () => {
  for (const h of [
    wire(null),
    wire({ ...profile, radius: 0 }),
    wire({ ...profile, length: 9 }),
    wire({ ...profile, gather: 0.01 }),
    { ...wire(), boot: { depth: 4 } },
  ]) {
    const scene = world()
    const [line] = expandFanChains([h], scene)
    assert.equal(line.fixedCores, undefined)
    assert.deepEqual(line.from, h.exit)
    assert.equal(scene.obstacles.length, 2)
    assert.equal(solveInstallation([line], scene)[0].report.ok, false)
  }
})
