import assert from 'node:assert/strict'
import test from 'node:test'
const load = (name: string) => import('../packages/fit/src/' + name + '.js')
const { solveFlexible } = await load('flex')
const wire = { kind: 'wire', lengthMode: 'maximum', maxBendDegPer10: 90 }
const plug = {
  ...wire,
  id: 'GPU',
  family: 'gpu',
  owner: 'gpu',
  from: [-35, 156, -50],
  fromAxis: [1, 0, 0],
  fromStraight: 21,
  to: [24, -100, 83],
  toAxis: [1, 0, 1],
  toStraight: 17,
  radius: 5.4,
  length: 655,
  budget: 655,
}
const signal = {
  ...wire,
  from: [121, 164, 51],
  fromAxis: [0, -1, 0],
  fromStraight: 4,
  toAxis: [0, 0, 1],
  toStraight: 5,
  owner: 'chassis',
  usage: 'chassis',
  radius: 1.56,
  length: 940,
}
const audio = { ...signal, id: 'small', family: 'audio', chassisCircuit: 'HD AUDIO', to: [-161, -76, -54] }
const panel = { ...signal, id: 'panel', family: 'panel', chassisCircuit: 'F_PANEL', to: [-35, -72, -54] }
const channel = { at: [56, -3, -91], size: [51, 204, 16], depth: 16, axis: 1 }
const windows = [
  { id: 'one', at: [36, -114, -78], size: [65, 18, 21], axis: 2 },
  { id: 'two', at: [-148, -114, -78], size: [65, 18, 21], axis: 2 },
  { id: 'three', at: [1, -41, -78], size: [20, 64, 21], axis: 2 },
]
const world = {
  tray: { passages: [], ties: [], plane: -70, channel, channels: [channel], windows },
  bounds: { min: [-208, -187, -107], max: [208, 187, 107] },
  obstacles: [
    { host: 'gpu', min: [-189, -119, -53], max: [104, -79, 70] },
    { host: 'board', min: [-187, -92, -72], max: [-17, 78, -70] },
  ],
}

test('power returns underneath the card, small headers can return through different adjacent cutouts', () => {
  const paths = solveFlexible([plug, audio, panel], world)
  paths.forEach(
    (
      q: {
        report: { ok: boolean; backRun: number }
        path: { getPoint: (value: number) => { x: number; y: number; z: number } }
      },
      i: number,
    ) => {
      assert.equal(q.report.ok, true)
      assert.ok(q.report.backRun > 200)
      const points = Array.from({ length: 1001 }, (_, k) => q.path.getPoint(k / 1000))
      const hole = windows[i]!
      assert.ok(
        points.some(
          (p) =>
            Math.abs(p.z + 78) < 1 &&
            Math.abs(p.x - hole.at[0]!) < hole.size[0]! / 2 &&
            Math.abs(p.y - hole.at[1]!) < hole.size[1]! / 2,
        ),
      )
      if (!i) assert.ok(points.some((p) => p.y < -124 && p.z > 60))
    },
  )
})
test('a short lead or a closed lower window cannot use the detour', () => {
  const blocked = {
    ...world,
    obstacles: [...world.obstacles, { host: 'tray', min: [0, -135, -80], max: [74, -96, -76] }],
  }
  const short = { ...plug, length: 430, budget: 430 }
  for (const q of [solveFlexible([plug], blocked)[0], solveFlexible([short], world)[0]]) {
    assert.equal(q.report.ok, true)
    assert.ok(!q.report.backRun)
  }
})
