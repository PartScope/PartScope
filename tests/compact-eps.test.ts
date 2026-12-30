import assert from 'node:assert/strict'
import test from 'node:test'

const load = (path: string) => import(path)
const { compactEdge, dressCompactEps } = await load('../packages/fit/src/paths/compact-eps.js')
const { chains, scan, obstacles } = await load('@partscope/fit/loom/contact')
const { bendFloor, curvature } = await load('@partscope/fit/loom/relax')

function sample() {
  const line = {
    kind: 'wire',
    family: 'eps',
    installed: true,
    cores: 8,
    termination: 'eps8',
    radius: 3.7,
    from: [68, 99, -32],
    to: [-67, 30, 15.5],
    fromStraight: 12,
    toStraight: 4,
    fromAxis: [1, 0, 0],
    toAxis: [0, 0, 1],
    plugs: [
      { at: [49, 99, -32], axis: [1, 0, 0], depth: 19, size: [17, 10], up: [0, 1, 0] },
      { at: [-67, 30, -0.5], axis: [0, 0, 1], depth: 16, size: [17.4, 10], up: [1, 0, 0] },
    ],
  }
  const world = {
    bounds: { min: [-105, -155, -78], max: [111, 145, 78] },
    tray: { plane: -13, windows: [], passages: [] },
    obstacles: [
      { host: 'psu', min: [-101, 55, -75], max: [49, 141, 75] },
      { min: [-99, -120, -14.6], max: [72, 51, -13] },
      { min: [-86, -82, 48], max: [34, 38, 63] },
      { min: [36, -92, -8], max: [54, 46, 43] },
    ],
  }
  return { world, line }
}

test('a compact edge follows the supply and socket instead of a fixed board corner', () => {
  const { world, line } = sample()
  const edge = compactEdge(world, line)
  const mirror = ([x, y, z]: number[]) => [-y!, -x!, z!]
  const mirrored = {
    ...world,
    obstacles: world.obstacles.map((o) => ({
      ...o,
      min: [-o.max[1]!, -o.max[0]!, o.min[2]],
      max: [-o.min[1]!, -o.min[0]!, o.max[2]],
    })),
  }
  const reversed = compactEdge(mirrored, {
    ...line,
    from: mirror(line.from),
    to: mirror(line.to),
    fromAxis: mirror(line.fromAxis),
  })
  assert.deepEqual(reversed.points(12), edge.points(12).map(mirror))
  assert.ok(edge.crosses([{ p: [[0, 0, 69]] }]))
  assert.ok(
    !edge.crosses([
      {
        p: [
          [0, 0, -25],
          [0, 48, 30],
        ],
      },
    ]),
  )
  assert.equal(compactEdge(world, { ...line, requiredWindow: 'front' }), undefined)
  assert.equal(compactEdge(world, { ...line, boot: { length: 18 } }), undefined)
  assert.equal(compactEdge({ ...world, obstacles: world.obstacles.slice(1) }, line), undefined)
})

type Track = { p: number[][]; r: number }
function scene() {
  const { line, world } = sample()
  const tracks = Array.from({ length: 8 }, (_, i) => ({
    r: 0.852,
    p: [line.from, [90, 99, -32], [90, -84, -45], [90, -89, 35], [0, -41, 70], [-67, 45, 69], line.to].map(
      (v) => v.map((x, k) => x + (k === 0 ? i : 0)),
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
      assert.ok(ws.every((w: unknown) => curvature(w).r >= bendFloor(w) * 0.997))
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
  assert.equal(d.sol[0]!.tracks.length, 8)
  assert.ok(d.sol[0]!.tracks.every((t: Track) => t.p.every(([x, y, z]) => x! > 34 || y! > 38 || z! < 63)))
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
