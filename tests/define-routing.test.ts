// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import test from 'node:test'
const modulePath = '../packages/fit/src/paths/define.js'
const { suggestions } = await import(modulePath)

function demo(offset = 0) {
  // Invented fixture with a pair of upper openings and a horizontal PSU deck.
  const pos = (x: number, y: number, z: number) => [x + offset, y, z]
  const window = (id: string, x: number, y: number) => ({
    id,
    axis: 2,
    gate: { at: pos(x, y, -84), size: [96, 21, 4] },
  })
  const tray = {
    channels: [
      { id: 'tail-run', at: pos(-265, 28, -98) },
      { id: 'spine', at: pos(-72, 28, -98) },
    ],
    windows: [
      window('eps', -210, 205),
      window('top-core', -75, 205),
      { id: 'shroud-main', axis: 1, gate: { at: pos(-110, -167, -53), size: [70, 2, 20] } },
    ],
    anchors: ['tie0', 'tie1', 'tie2', 'tie3', 'tie4'].map((id, i) => ({
      id,
      style: 'strap',
      at: pos(i < 3 ? -72 : -265, 105 - 80 * (i % 3), -98),
    })),
  }
  const power = (id: string, x: number, z: number) => ({
    id,
    family: 'eps',
    kind: 'wire',
    from: pos(-130, -210, z),
    fromAxis: [1, 0, 0],
    to: pos(x, 180, -50),
    toAxis: [0, 0, 1],
    radius: 3.7,
    fromStraight: 12,
    toStraight: 4,
  })
  const lines = [power('A', -226, 8), power('B', -198, 29)]
  const world = { tray, obstacles: [] as { owner: string; min: number[]; max: number[] }[] }
  const get = (index: number) =>
    suggestions({ chassis: 'define-7-xl-black-solid', line: lines[index], index, lines, world })
  return { get, lines, world }
}

test('adjacent EPS headers use different rear runs and distinct positions within one actual cutout', () => {
  const { get, lines, world } = demo()
  const before = JSON.stringify({ lines, world })
  const first = get(0)[0],
    second = get(1)[0]
  assert.deepEqual(first.via, ['eps'])
  assert.deepEqual(first.anchors, ['tie4', 'tie3'])
  assert.deepEqual(second.anchors, ['tie2', 'tie1', 'tie0'])
  assert.ok(first.points.at(-2)[0] + lines[0]!.radius * 2 < second.points.at(-2)[0])
  assert.equal(JSON.stringify({ lines, world }), before)
  lines.reverse()
  assert.deepEqual(get(0)[0], second)
  assert.deepEqual(get(1)[0], first)
  const translated = demo(80).get(1)[0]
  for (const [i, p] of translated.points.entries())
    assert.ok(Math.abs(p[0] - second.points[i][0] - 80) < 1e-6)
})

test('a moved supply header, an installed lower cover or a missing opening invalidates the old feed', () => {
  const { get, lines, world } = demo()
  const original = get(0)[0]
  world.obstacles.push({ owner: 'shield', min: [-280, -248, -112], max: [235, -168, -108] })
  assert.notDeepEqual(get(0)[0], original)
  world.obstacles.pop()
  lines[1]!.to[0] = -58
  assert.deepEqual(get(1)[0].via, ['top-core'])
  world.tray.windows.shift()
  assert.ok(get(0).every((option: { via: string[] }) => !option.via.includes('eps')))
})
