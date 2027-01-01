import type { Installation, FanSite, Triple } from '@partscope/fit/types'
import { assertConnected, sampleEvaluation, xyz } from './fit-fixtures.ts'
import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

const { Quaternion, Vector3 } = await import('three')
const { expandFanChains, orientFanInputs } = await import('@partscope/fit/fan-orientation')
const { displayFaces, exposure, dressFaces, epsRimGuides } = await import('@partscope/fit/loom/frontage')
const { Field } = await import('@partscope/fit/loom/lattice')
const { polylen } = await import('@partscope/fit/loom/contact')

function fanAt(
  target: number,
  manual?: number,
  overrides: Partial<FanSite> = {},
  blocked = false,
  height = 23,
) {
  const at: Triple = [14, 0, 52],
    into: Triple = [0, 0, 1]
  const wires = [-1, 1].map((s): Triple[] => [
    [-38.5, 52.5 * s, 72.4],
    [66.5, 52.5 * s, 72.4],
  ])
  const site = {
    id: 'top',
    size: 120,
    pitch: 105,
    mount: 'wire',
    stockThickness: 15,
    flow: xyz(0, 0, -1),
    up: xyz(0, 1, 0),
    at,
    into,
    clipParts: ['clip-a', 'clip-b'],
    fanParts: ['fan', 'clip-a', 'clip-b'],
    fanZones: ['face'],
    mounts: [{ size: 120, stockThickness: 15, pitch: 105, at, into, wires }],
    ...overrides,
  }
  const slot = 'cooler/top'
  const [root] = orientFanInputs(
    sampleEvaluation({ cooler: { size: [120, 120, 67], sockets: ['AM5'], fanSites: [site] } }),
    { hidden: new Set(), plan: { cooler: [{ center: new Vector3(-14, 0, 0), rot: new Quaternion() }] } },
    { routing: { turns: manual == null ? {} : { [slot]: manual } } },
    [
      {
        owner: 'cooler',
        slot,
        lead: {},
        usage: 'cpu',
        at: new Vector3(-60, -28, 53),
        axis: new Vector3(-1, 0, 0),
      },
    ],
  )
  assert.ok(root != null)
  const pin = required(root.at).toArray()
  const tray = { channels: [], anchors: [], windows: [], passages: [], plane: -13 }
  const clip = { zoneId: 'clip-a', min: xyz(-59, -62, 48), max: xyz(59, -55, 66) }
  const obstacles = [clip, { zoneId: 'face', min: xyz(-60, -60, 52), max: xyz(60, 60, 67) }]
  if (blocked) obstacles.push({ zoneId: 'dimm', min: [61, 24, 46], max: [72, 32, 60] })
  const space = { tray, obstacles }
  const [result] = expandFanChains(
    [
      {
        slot: root.slot,
        owner: root.owner,
        usage: root.usage,
        fanTurns: root.fanTurns,
        kind: 'wire',
        family: 'pwm',
        from: pin,
        exit: pin,
        fromAxis: required(root.axis).toArray(),
        fromStraight: 4,
        fixed: [pin],
        radius: 1.4,
        to: [target, height, 2],
        toAxis: [0, 0, 1],
      },
    ],
    space,
  )
  assert.equal(space.obstacles[0], clip)
  assertConnected(result)
  return result
}

test('opposed clip tips allow a half-turn towards the actual CPU header, retaining the lead and clips', () => {
  const line = required(fanAt(85))
  const turn = required(line.fanTurns?.[0])
  assert.deepEqual(turn.parts, ['fan'])
  assert.deepEqual(turn.quarters, [0, 2])
  assert.equal(turn.quarter, 2)
  assert.deepEqual(required(line.from).map(Math.round), [60, 28, 53])
  assert.ok(required(line.fromAxis)[0] > 0.999)
  assert.deepEqual(required(line.fixed).at(-1), line.from)
  assert.equal(required(fanAt(-85)?.fanTurns?.[0]).quarter, 0)
  assert.equal(required(fanAt(-16, undefined, {}, false, 68)?.fanTurns?.[0]).quarter, 0)
  assert.equal(required(fanAt(85, 0)?.fanTurns?.[0]).quarter, 0)
  assert.equal(required(fanAt(85, undefined, {}, true)?.fanTurns?.[0]).quarter, 0)
})

test('a different bracket, an asymmetric keyed pattern or unverified clips stay locked', () => {
  for (const metadata of [
    { mount: 'rail' },
    { clipParts: ['only'] },
    {
      holes: [xyz(0, 0, 0), xyz(0, 2, 0), xyz(1, 0, 0)],
    },
    { mounts: [] },
    { size: 92 },
    { pitch: 92 },
  ])
    assert.deepEqual(required(fanAt(85, undefined, metadata)?.fanTurns?.[0]).quarters, [0])
})

const bounds = { min: xyz(-105, -160, -76), max: xyz(111, 145, 76) }
const plate = { min: xyz(-99, -112.5, -10), max: xyz(75.4, -111, 58), owner: 'aic/a/pcb' }
test('EPS uses the socket-side rim across mirrored front supplies and rejects a closed gap', () => {
  for (const sign of [-1, 1]) {
    const board = { min: xyz(-86, -85, -65.6), max: xyz(84, 85, -64) }
    const psu = {
      host: 'psu',
      min: xyz(135, sign > 0 ? 8 : -108, -64),
      max: xyz(198, sign > 0 ? 108 : -8, 61),
    }
    const world = {
      tray: { channels: [], anchors: [], windows: [], passages: [], plane: -64 },
      obstacles: [psu, board],
    }
    const fan = {
      pivot: xyz(0, 10 * sign, -10),
      n: 2 as const,
      u: 0 as const,
      v: 1 as const,
      radius: 42,
      min: xyz(-42, -52, -3),
      max: xyz(42, 52, 84),
    }
    const h = {
      kind: 'wire',
      family: 'eps',
      from: xyz(172, -10 * sign, 12),
      to: xyz(-68, 76 * sign, -36),
      fromAxis: xyz(0, -sign, 0),
      toAxis: xyz(0, 0, 1),
      fromStraight: 12,
      toStraight: 4,
      radius: 3.7,
    }
    const choices = [...epsRimGuides(world, h, fan)]
    assert.ok(choices.length)
    for (const points of choices) {
      assert.equal(exposure([h.from, ...points, h.to], [fan]), 0)
      assert.ok(points.some(([x, y]) => x > board.max[0] && x < psu.min[0] && y * sign > 50))
    }
    psu.min[0] = 90
    assert.deepEqual([...epsRimGuides(world, h, fan)], [])
  }
})
function scene(): Installation {
  const world = {
    bounds,
    obstacles: [plate, { min: xyz(88.8, -99.76, -70), max: xyz(104.8, 40.23, 70) }],
    tray: { channels: [], anchors: [], plane: -13, passages: [], windows: [] },
  }
  const line = {
    kind: 'wire',
    family: 'pwm',
    installed: true,
    cores: 4,
    radius: 2.264,
    minBendRadius: 10,
    from: xyz(90.13, -99.86, 24.9),
    fromAxis: xyz(0, -1, 0),
    to: xyz(-72.61, -100.55, 1.85),
    toAxis: xyz(0, 0, 1),
    fromStraight: 5,
    toStraight: 7,
    requiredWindow: '',
  }
  const p: Triple[] = [
    line.from,
    [90, -130, 22],
    [66, -140, 30],
    [4, -142, 44],
    [-50, -130, 62],
    [-73, -112, 65],
    [-73, -100, 34],
    line.to,
  ]
  return { world, sol: [{ line, tracks: [{ p, r: line.radius }], report: { ok: true } }] }
}
type Scene = ReturnType<typeof scene>
function dress(d: Scene, fail = false) {
  const original = required(d.sol[0])
  dressFaces(
    d,
    (_: number, entry: typeof original) => (d.sol[0] = entry),
    () => true,
    (s: typeof original) => ({ cost: polylen(required(s.tracks[0]).p) }),
    () => new Map(fail ? [[0, 'failed']] : []),
  )
  return original !== d.sol[0]
}
test('a fan lead without any preset can follow an expansion-card edge without crossing the drives', () => {
  const d = scene(),
    faces = displayFaces(d)
  assert.ok(exposure(required(d.sol[0]?.tracks[0]).p, faces) > 100)
  assert.ok(dress(d))
  const wire = required(d.sol[0])
  const pts = required(wire.tracks[0]).p
  assert.deepEqual(pts[0], wire.line.from)
  assert.deepEqual(pts.at(-1), wire.line.to)
  assert.ok(exposure(pts, faces) < 5)
  assert.ok(pts.every((p) => p[0] > 75.4 || p[1] > -109))
})
test('a pinned opening or failed final check leaves the old lead untouched', () => {
  const d = scene()
  assert.ok(!dress(d, true))
  required(d.sol[0]).line.requiredWindow = 'my-opening'
  assert.ok(!dress(d))
})

test('fan projection only charges exposed runs and leaves solid voxels intact', () => {
  const line = fanAt(85)
  const faces = displayFaces({
    world: { bounds, obstacles: [{ zoneId: 'face', min: [-60, -60, 52], max: [60, 60, 67] }] },
    sol: [{ line: required(line), tracks: [], report: { ok: true } }],
  })
  const cross = (z: number) => Array.from({ length: 121 }, (_, i): Triple => [i - 60, 0, z])
  assert.ok(exposure(cross(70), faces) > 100)
  assert.equal(exposure(cross(40), faces), 0)
  const field = new Field([{ min: xyz(-5, -5, 68), max: xyz(5, 5, 74) }], [], bounds, 1, 2)
  field.discourage(required(faces[0]), 190)
  assert.equal(field.costAt([0, 0, 70]), 255)
  assert.equal(field.costAt([30, 0, 70]), 190)
  assert.equal(field.costAt([30, 0, 35]), 0)
})
