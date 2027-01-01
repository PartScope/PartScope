import { routeSpec } from './fixtures/routes.ts'
import type { Bounds, Triple, TowerSpace } from '@partscope/fit/types'
import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { towerLeadPaths } from '../../../packages/fit/src/tower-egress.ts'

const post = (x: number, y: number, radius: number): TowerSpace['stems'][number] => ({
  id: 'post-' + x,
  low: [x, y, -40],
  high: [x, y, -3],
  radius,
})
const stems = [post(9, 12.6, 3), post(20.8, 5.8, 4.2)]
const barriers: Bounds[] = [{ min: [54, -36, -44], max: [96, 76, -10] }]
const plates = [-6, 2].map((y): Bounds => ({ min: [-95, y, -40], max: [39, y + 3.5, -8] }))
const geom: TowerSpace = { stems, barriers, plates }
function solveTurn(turn: boolean, geometry = geom, dy = 68) {
  const transform = ([x, y, z]: Triple): Triple => (turn ? [42 - z, 60 + x, 20 - y] : [x, y, z])
  const dir = ([x, y, z]: Triple) => new Vector3(...(turn ? [-z, x, -y] : [x, y, z])).normalize()
  const a = new Vector3(...transform([0, 0, 0])),
    b = new Vector3(...transform([140, dy, -30]))
  const ta = dir([-0.661, 0, -0.75]),
    tb = dir([0, 0, 1])
  const spec = routeSpec({
    kind: 'wire',
    owner: 'cooler',
    radius: 1.8,
    minBendRadius: 8,
    from: a.toArray(),
    to: b.toArray(),
    fromAxis: ta.toArray(),
    toAxis: tb.toArray(),
    fromStraight: 4,
    toStraight: 5,
    length: 300,
    lengthMode: 'maximum',
  })
  function place(box: Bounds): Bounds {
    const p = new Vector3(...transform(box.min)),
      q = new Vector3(...transform(box.max))
    return { min: p.clone().min(q).toArray(), max: p.max(q).toArray() }
  }
  const world = {
    stems: geometry.stems.map((s) => ({ ...s, low: transform(s.low), high: transform(s.high) })),
    barriers: geometry.barriers.map(place),
    plates: geometry.plates.map(place),
  }
  const out: { mode: 'slot' | 'stems'; pts: Vector3[]; turn: boolean; origin: Vector3 }[] = []
  towerLeadPaths(spec, world, (pts, tag) => out.push({ mode: tag.mode, pts, turn, origin: a }))
  return out
}

test('两根立柱、内存狭缝与板上凸起能分别引导扇线，装配旋转后路径一致', () => {
  const a = solveTurn(false),
    b = solveTurn(true)
  for (const mode of ['slot', 'stems']) {
    const original = a.filter((r) => r.mode === mode),
      rotated = b.filter((r) => r.mode === mode)
    assert.ok(original.length > 0)
    assert.equal(rotated.length, original.length)
    for (const [i, p] of required(original[0]).pts.entries()) {
      const q = required(rotated[0]).pts[i]
      assert.ok(new Vector3(42 - p.z, 60 + p.x, 20 - p.y).distanceTo(required(q)) < 1e-6)
    }
  }
})
test('关闭候选间隙后，不沿着旧槽口绕行', () => {
  const noSlots: TowerSpace = {
    ...geom,
    plates: [required(plates[0]), { min: [-95, 0.1, -40], max: [39, 4, -8] }],
  }
  const noPosts = { ...geom, stems: [post(9, 12.6, 5), post(13, 11, 6)] }
  assert.equal(
    solveTurn(false, noSlots).some((row) => row.mode === 'slot'),
    false,
  )
  assert.equal(
    solveTurn(false, noPosts).some((row) => row.mode === 'stems'),
    false,
  )
  assert.equal(solveTurn(false, { ...geom, barriers: [] }).length, 0)
})
