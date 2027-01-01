import { xy, xyz } from './fit-fixtures.ts'
import type { Installation, Wire, Triple } from '@partscope/fit/types'
import { required, corruptFixture } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

const { compactEdge, dressCompactEps } = await import('../packages/fit/src/paths/compact-eps.ts')
const { chains, scan, obstacles } = await import('@partscope/fit/loom/contact')
const { bendFloor, curvature } = await import('@partscope/fit/loom/relax')

function sample() {
  const line = {
    kind: 'wire',
    family: 'eps',
    installed: true,
    cores: 8,
    termination: 'eps8',
    radius: 3.7,
    from: xyz(68, 99, -32),
    to: xyz(-67, 30, 15.5),
    fromStraight: 12,
    toStraight: 4,
    fromAxis: xyz(1, 0, 0),
    toAxis: xyz(0, 0, 1),
    plugs: [
      { at: xyz(49, 99, -32), axis: xyz(1, 0, 0), depth: 19, size: xy(17, 10), up: xyz(0, 1, 0) },
      { at: xyz(-67, 30, -0.5), axis: xyz(0, 0, 1), depth: 16, size: xy(17.4, 10), up: xyz(1, 0, 0) },
    ],
  }
  const world = {
    bounds: { min: xyz(-105, -155, -78), max: xyz(111, 145, 78) },
    tray: { channels: [], anchors: [], plane: -13, windows: [], passages: [] },
    obstacles: [
      { host: 'psu', min: xyz(-101, 55, -75), max: xyz(49, 141, 75) },
      { min: xyz(-99, -120, -14.6), max: xyz(72, 51, -13) },
      { min: xyz(-86, -82, 48), max: xyz(34, 38, 63) },
      { min: xyz(36, -92, -8), max: xyz(54, 46, 43) },
    ],
  }
  return { world, line }
}

test('a compact edge follows the supply and socket instead of a fixed board corner', () => {
  const { world, line } = sample()
  const edge = required(compactEdge(world, line))
  const mirror = ([x, y, z]: Triple): Triple => [-y, -x, z]
  const mirrored = {
    ...world,
    obstacles: world.obstacles.map((o) => ({
      ...o,
      min: xyz(-o.max[1], -o.max[0], o.min[2]),
      max: xyz(-o.min[1], -o.min[0], o.max[2]),
    })),
  }
  const reversed = required(
    compactEdge(mirrored, {
      ...line,
      from: mirror(line.from),
      to: mirror(line.to),
      fromAxis: mirror(line.fromAxis),
    }),
  )
  assert.deepEqual(reversed.points(12), edge.points(12).map(mirror))
  assert.ok(edge.crosses([{ r: 0.852, p: [[0, 0, 69]] }]))
  assert.ok(
    !edge.crosses([
      {
        r: 0.852,
        p: [
          [0, 0, -25],
          [0, 48, 30],
        ],
      },
    ]),
  )
  assert.equal(compactEdge(world, { ...line, requiredWindow: 'front' }), undefined)
  assert.equal(compactEdge(world, corruptFixture<Wire>(line, { boot: { length: 18 } })), undefined)
  assert.equal(compactEdge({ ...world, obstacles: world.obstacles.slice(1) }, line), undefined)
})

function scene(): Installation {
  const { line, world } = sample()
  const tracks = Array.from({ length: 8 }, (_, i) => ({
    r: 0.852,
    p: [line.from, [90, 99, -32], [90, -84, -45], [90, -89, 35], [0, -41, 70], [-67, 45, 69], line.to].map(
      ([x, y, z]): Triple => [required(x) + i, required(y), required(z)],
    ),
  }))
  return { world, sol: [{ line, tracks, report: { ok: true } }] }
}
type Scene = ReturnType<typeof scene>
test('compact return uses eight collision-checked cores and keeps clear of the fan face', () => {
  const d = scene(),
    from = d.sol[0]
  let checked = false
  function validate(q: Scene) {
    if (q !== d) {
      const ws = chains(q.sol)
      assert.equal(ws.length, 8)
      assert.ok(ws.every((w) => curvature(w).r >= bendFloor(w) * 0.997))
      assert.equal(scan(ws, obstacles(q)).filter((x: { gap: number }) => x.gap < -0.0001).length, 0)
      checked = true
    }
    return new Map()
  }
  dressCompactEps(d, validate, (i: number, solution: Scene['sol'][number]) => {
    d.sol[i] = solution
  })
  assert.ok(checked)
  assert.notEqual(d.sol[0], from)
  const tracks = required(d.sol[0]).tracks
  assert.equal(tracks.length, 8)
  assert.ok(tracks.every((t) => t.p.every(([x, y, z]) => x > 34 || y > 38 || z < 63)))
})
test('a previously clear neighbour blocking the new path vetoes the whole trial', () => {
  const d = scene(),
    before = structuredClone(d)
  let tests = 0
  dressCompactEps(
    d,
    (q: Scene) => {
      if (q === d) return new Map()
      tests++
      return new Map([[1, 'contact']])
    },
    () => assert.fail('candidate must be discarded'),
  )
  assert.ok(tests > 0)
  assert.deepEqual(d, before)
})
