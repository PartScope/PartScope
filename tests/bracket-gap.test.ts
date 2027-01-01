// SPDX-License-Identifier: AGPL-3.0-only
import { xyz } from './fit-fixtures.ts'
import type { Triple } from '@partscope/fit/types'
import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
const { bracketGap, bracketRoutes, gapId } = await import('../packages/fit/src/paths/bracket-gap.ts')
const { planInstallation } = await import('../packages/fit/src/installed-routing.ts')
const { aperture, witness } = await import('../packages/fit/src/threading.ts')
function sample(dx = 0, dy = 0) {
  const move = (p: [number, number, number]): [number, number, number] => [p[0] + dx, p[1] + dy, p[2]]
  const box = (label: string, min: Triple, max: Triple, host?: string) => ({
    label,
    host,
    min: move(min),
    max: move(max),
  })
  const board = box('主板', [0, 0, 0], [170, 170, 1.6])
  const port = box('PCI_E1 · PCIe 5.0 ×16', [42, 5, 1.6], [132, 14, 12.5])
  const card = box('显卡', [1, -29, 18], [263, 16, 136], 'gpu')
  const fingers = box('显卡', [44, 8.7, 6], [128, 10.3, 18], 'gpu')
  const lip = box('显卡', [1, 8.7, 10.2], [44, 10.3, 18], 'gpu')
  const bracket = box('显卡', [-2, -34, 0], [17, 14, 80], 'gpu')
  const world = {
    obstacles: [board, port, card, fingers, lip, bracket],
    tray: { channels: [], anchors: [], plane: 0, windows: [], passages: [] },
    gpuOnRiser: false,
  }
  const audio = {
    family: 'audio',
    kind: 'wire',
    id: 'JAUD1',
    to: move([25, 17, 17]),
    toAxis: xyz(0, 0, 1),
    from: move([160, 192, -19]),
    fromAxis: xyz(0, -1, 0),
    radius: 1.5,
    toStraight: 5,
  }
  return { world, audio, move, box, bracket }
}
test('Front audio from an upper I/O panel descends behind the tray and crosses the occupied PCIe card', () => {
  for (const [dx, dy] of [
    [0, 0],
    [154, -192],
    [-412, 304],
  ] as const) {
    const { world, audio, move } = sample(dx, dy)
    const eye = bracketGap(world, [audio])
    assert.ok(eye != null)
    assert.equal(eye.id, gapId)
    assert.deepEqual(eye.at.map(Math.round), move([30, 10, 6]))
    assert.ok(Math.abs(eye.size[2] - 8.6) < 1e-5)
    const route = {
      label: 'Under tray',
      via: ['under'],
      evidence: ['https://example.com/manual'],
      points: [move([70, -90, -12]), move([46, -90, -5])],
    }
    const installed = {
      ...world,
      tray: { channels: [], anchors: [], windows: [], plane: 0, passages: [eye] },
    }
    const moves = bracketRoutes(audio, installed, [route])
    assert.equal(moves.length, 2)
    assert.ok(moves[0] != null)
    assert.deepEqual(moves[0].via, ['under', gapId])
    assert.deepEqual(required(moves[0]?.points).slice(0, 2), route.points)
    assert.equal(bracketRoutes({ ...audio, requiredWindow: 'front' }, installed, [route]).length, 0)
    const points = [move([32, 0, 5]), move([32, 22, 5])]
    assert.ok(witness({ points, radius: audio.radius }, required(aperture(eye, false))))
    assert.equal(
      witness(
        { points: points.map((p) => [p[0], p[1], 9.9]), radius: audio.radius },
        required(aperture(eye, false)),
      ),
      undefined,
    )
  }
})
test('The installed slot aperture follows the actual bracket foot and disappears if it is obstructed', () => {
  const { world, audio, bracket, box } = sample()
  bracket.max[0] = 35
  assert.equal(required(bracketGap(world, [audio])).size[0], 7)
  world.obstacles.push(box('rear brace', [35, 6, 1.6], [42, 12, 14]))
  assert.equal(bracketGap(world, [audio]), undefined)
})
test('Never offer a slot gap for a riser, empty slot, lower header, blocked plate or reversed board connector', () => {
  const { world, audio } = sample()
  assert.equal(bracketGap({ ...world, gpuOnRiser: true }, [audio]), undefined)
  assert.equal(bracketGap({ ...world, obstacles: world.obstacles.slice(0, 2) }, [audio]), undefined)
  assert.equal(bracketGap(world, [{ ...audio, to: [24, 2, 9] }]), undefined)
  assert.equal(bracketGap(world, [{ ...audio, toAxis: [0, 0, -1] }]), undefined)
  const p = planInstallation([audio], world, { freeRoute: true })
  assert.equal(p.meta.windows.filter((w) => w.id === gapId).length, 1)
  world.gpuOnRiser = true
  const q = planInstallation([audio], world, { freeRoute: true, routing: { windows: { JAUD1: gapId } } })
  assert.equal(q.meta.windows.length, 0)
  assert.equal(q.meta.routingIssues.length, 1)
})
