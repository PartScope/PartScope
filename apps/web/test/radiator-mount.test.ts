import { inventory } from '@partscope/fit/inventory'
import { product, evaluation } from './fixtures/hardware.ts'
import type { ValidLoop } from '@partscope/fit/cooling'
type Rail = RadiatorMount & { carrier: NonNullable<RadiatorMount['carrier']> }
import type {
  Pair,
  Triple,
  Radiator,
  RadiatorMount,
  RadiatorFan,
  InventoryRow,
  FanSite,
  CoolerInfo,
  GpuInfo,
} from '@partscope/fit/types'
import { required } from './check.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountPattern, validCarrier } from '@partscope/fit/mount-pattern'
import { radiatorPose } from '@partscope/fit/liquid'
import {
  fanSites,
  changeRotor,
  replacement,
  arrangeRotors,
  validateFanSites,
  exportRotors,
} from '@partscope/fit/cooling-fans'
import { sanitize, encode, decode, replace } from '@partscope/fit/selection'
import { recipeLoop } from '@partscope/fit/recipe-loop'
import { selectMountKit, radiatorFit, validLoop } from '@partscope/fit/cooling'

function grid(count: number, width: number) {
  const pitch = width === 120 ? 105 : 124.5
  const fans = Array.from({ length: count }, (_, i): RadiatorFan => ({
    axis: [0, 0, 1],
    center: [width * (i - (count - 1) / 2), 0, 40],
    frame: 'frame' + i,
    rotor: 'blade' + i,
    guard: 'guard' + i,
    screws: 'bolt' + i,
    pitch,
  }))
  const holes = fans.flatMap((f) =>
    [-pitch / 2, pitch / 2].flatMap((u) => [-pitch / 2, pitch / 2].map((v): Pair => [f.center[0] + u, v])),
  )
  const carrier: Rail['carrier'] = {
    version: 1,
    inspect: [],
    steps: [],
    travel: [-12, 12],
    headroom: 6,
    sheet: 1.3,
    profile: [
      [-7, -2.5],
      [7, -2.5],
      [7, 2.5],
      [-7, 2.5],
    ],
    slots: holes.map((at, i) => ({ owner: 'rail' + (i % 2), at })),
  }
  const seat: Rail = {
    size: count * width,
    id: 'top',
    owner: 'top',
    label: 'Top',
    at: [7, 4, 8],
    along: [1, 0, 0],
    into: [0, -1, 0],
    carrier,
    fanIds: [],
  }
  const mount: NonNullable<Radiator['mount']> = {
    version: 1,
    bore: 3.2,
    depth: 3.5,
    holes,
    fastener: { major: 3, shaft: 2.9, head: 6.8, height: 3, insert: 2.6 },
  }
  const loop: ValidLoop & { mount: typeof mount; fans: RadiatorFan[] } = {
    parts: ['radiator', ...fans.flatMap((f) => [f.frame, f.rotor])],
    hoses: [-17, 17].map((y, i) => ({
      id: 'hose-' + i,
      from: [0, y, 120],
      fromAxis: [1, 0, 0],
      to: [(count * width) / 2, y, 27],
      toAxis: [0, 0, 1],
      radius: 6,
      length: 400,
    })),
    span: count * width,
    size: [count * width + 24, width, 27],
    center: [3, 0, 13.5],
    mount,
    at: [0, 0, 0],
    into: [0, 0, 1],
    along: [1, 0, 0],
    stackDepth: 57,
    fans,
  }
  return { loop, seat }
}

test('换薄扇保留螺钉头，按最厚工位取并排厚度，实际螺杆从内侧反向穿入', () => {
  const { loop, seat } = grid(2, 120)
  loop.size[2] = 38
  loop.stackDepth = 66
  const fan = required(loop.fans[0])
  Object.assign(fan, {
    changed: true,
    thickness: 16,
    padDepth: 1,
    frameDepth: 16,
    fastenerDepth: 3,
    fastener: loop.mount.fastener,
    holes: loop.mount.holes.slice(0, 4).map((p) => [...p, 42]),
  })
  Object.assign(required(loop.fans[1]), { thickness: 25, frameDepth: 25, fastenerDepth: 3 })
  assert.equal(radiatorFit(loop).stackDepth, 66)
  Object.assign(required(loop.fans[1]), { thickness: 16, padDepth: 1, frameDepth: 16 })
  loop.stackDepth = 57
  const fit = radiatorFit(loop)
  assert.ok(validLoop(fit))
  assert.equal(fit.stackDepth, 56)
  assert.equal(fit.envelopeDepth, 57)
  assert.equal(radiatorFit(fit), fit)
  for (const flip of [false, true]) {
    const { fixture } = radiatorPose(fit, seat, flip)
    assert.ok(fixture.ok)
    assert.equal(required(fixture.fanSets).length, 1)
    const set = required(fixture.fanSets)[0]
    assert.ok(set != null)
    assert.equal(set.sheet, 15)
    assert.equal(set.into[1], 1)
    assert.equal(set.screws.length, 4)
    assert.ok(set.screws.every((s) => s.at[1] === seat.at[1] - 38))
  }
  assert.ok(fit.fans != null)
  delete required(fit.fans[0]).fastenerDepth
  assert.equal(radiatorPose(fit, seat).fixture.fanSets, undefined)
})

for (const d of [120, 140, 240, 280, 360, 420]) {
  test('registration · ' + d + ' both tube directions and all corner holes', () => {
    const width = d % 120 === 0 ? 120 : 140
    const { loop, seat } = grid(d / width, width)
    for (const flip of [false, true]) {
      const m = mountPattern(loop, seat, flip, 4)
      assert.ok(m.ok, m.reason)
      assert.equal(m.screws.length, (4 * d) / width)
      assert.deepEqual(m.at, [11, 4, 8])
      assert.ok(m.screws.every((q) => q.clearance > 0.99 && q.at[1] === 4))
      assert.equal(mountPattern(loop, seat, flip, 6).ok, false)
      const p = radiatorPose(loop, seat, flip, 4)
      assert.deepEqual(p.center, [11 + (flip ? -3 : 3), -24.5, 8])
      assert.equal(p.solids.length, 1 + d / width)
    }
    seat.carrier.slots.pop()
    assert.equal(mountPattern(loop, seat).ok, false)
  })
}
test('sheet, screw and reservoir individually veto an unsafe offset', () => {
  const { loop, seat } = grid(2, 140)
  assert.ok(validCarrier(seat.carrier))
  loop.mount.fastener.length = 6
  assert.match(required(mountPattern(loop, seat).reason), /排芯/)
  loop.mount.fastener.length = 3
  seat.carrier.headroom = 1
  assert.match(required(mountPattern(loop, seat).reason), /外盖/)
  seat.carrier.headroom = 4
  seat.carrier.stops = [{ at: [-157, 0], owner: 'lock', radius: 3, depth: 4 }]
  assert.ok(!mountPattern(loop, seat, true, -4).ok)
  assert.ok(mountPattern(loop, seat, true, 4).ok)
  seat.carrier.profile[0] = [8, 5]
  assert.equal(validCarrier(seat.carrier), false)
})

const row: InventoryRow<'fan'> = {
  brand: 'Test',
  role: 'fan',
  id: 'unit',
  name: '120',
  info: { diameter: 120, pitch: 105, thickness: 27, nominal: 25 },
  product: { ...product(5, 'unit'), _bundle: { version: '1', source: 'fixture' } },
}
const index = inventory([])
index.lookup.set(row.id, row)
test('CPU and GPU seats with identical names persist independently of case fans and disk slots', () => {
  const a = {
    chassis: 'case',
    cooler: 'tower',
    gpu: 'wet',
    fans: [{ slot: 'back', id: 'unit' }],
    disks: [{ id: 'ssd', key: 'd1', slot: 'M2_1' }],
  }
  const b = changeRotor(a, 'cooler', 'rad-1', {
    id: 'unit',
    quarter: 2,
    reverse: true,
    finish: 'silver',
    bare: true,
  })
  const c = changeRotor(b, 'gpu', ['rad-1', 'rad-2'], { id: 'off' })
  const d = decode(encode(c).slice('#build/list/'.length))
  assert.deepEqual(d, sanitize(c))
  assert.deepEqual(replace(d, 'gpu', 'air').rotors, b.rotors)
  assert.equal(required(replace(d, 'fan', 'unit').rotors).length, 3)
  assert.equal(required(changeRotor(c, 'cooler', 'rad-1', null).rotors).length, 2)
  assert.equal(required(sanitize({ ...d, gpu: 'another' }).rotors).length, 1)
  assert.equal(
    sanitize({ ...a, rotors: [{ host: 'wet', owner: 'gpu', id: '../bad', slot: 'oops' }] }).rotors,
    undefined,
  )
})
test('mixed fan stack retains all screw axes, individual gaps and GPU frame identity', () => {
  const { loop, seat } = grid(3, 120)
  const v = {
    cooler: { size: [60, 60, 45], sockets: ['AM5'], radiator: loop } satisfies CoolerInfo,
    gpu: { size: [300, 120, 42], radiator: recipeLoop() } satisfies GpuInfo,
  }
  const a = changeRotor({ cooler: 'cpu', gpu: 'wet' }, 'cooler', 'rad-2', { id: 'unit', bare: true })
  const b = changeRotor(a, 'gpu', ['rad-1', 'rad-2', 'rad-3'], { id: 'unit' })
  const c = changeRotor(b, 'cooler', 'rad-1', { id: 'off' })
  const result = evaluation(),
    { fit } = result
  result.v = v
  arrangeRotors(index, c, v, result.rows, fit, () => {})
  assert.equal(v.cooler.radiator.stackDepth, 57)
  assert.deepEqual(
    v.cooler.radiator.fans.map((f) => f.mountDepth),
    [0, 25, 30],
  )
  const pose = radiatorPose(v.cooler.radiator, seat)
  assert.equal(required(pose.fixture.screws).length, 12)
  assert.equal(pose.solids.length, 3)
  assert.deepEqual(
    pose.solids.map((s) => s.max[1] - s.min[1]),
    [27, 25, 30],
  )
  assert.ok(!loop.fans.some((f) => 'mountDepth' in f))
  assert.equal(v.gpu.radiator.stackDepth, 51.82)
  assert.deepEqual(
    required(fit.rotors)
      .filter((u) => u.owner === 'gpu')
      .map((u) => required(u.hide)[0]),
    ['fan-frame-1', 'fan-frame-2', 'fan-frame-3'],
  )
  assert.equal(exportRotors(result).length, 5)
  assert.equal(fanSites(loop).length, 0)
})
test('removable guards, air reversal, bore mismatches and verified outlet rotations', () => {
  const front = {
    ...required(fanSites({ size: [300, 120, 42], radiator: recipeLoop() })[0]),
    cover: ['hood'],
    samples: [{ id: 'unit', version: '1', depth: 27, turns: [0, 1, 3] }],
  }
  const metal = { ...row, info: { ...row.info, guard: { ids: ['guard'], depth: 2 } } }
  assert.match(required(replacement(front, metal).reason), /护网/)
  assert.equal(replacement(front, metal, { bare: true }).depth, 25)
  assert.match(required(replacement(front, metal, { reverse: true }).reason), /夹持面/)
  assert.match(required(replacement(front, row, { quarter: 2 }).reason), /相交/)
  assert.ok(replacement(front, row, { quarter: 3 }).verified)
  assert.match(required(replacement(front, { ...row, info: { ...row.info, pitch: 114 } }).reason), /孔距/)
  assert.match(
    required(replacement(front, { ...row, info: Object.assign({ ...row.info }, { pitch: null }) }).reason),
    /缺少/,
  )
})
test('tower frame validation rejects missing meshes, overlapping fragments and misaligned bores', () => {
  const at: [number, number, number] = [40, 0, 0],
    info: Pick<CoolerInfo, 'contact' | 'zones'> = {
      contact: [0, 0, 0],
      zones: [{ id: 'front-fan', min: [40, -60, -60], max: [70, 60, 60] }],
    }
  const site: FanSite & { holes: Triple[] } = {
    mount: 'wire',
    id: 'front',
    label: '前风扇',
    owner: 'clip',
    size: 120,
    pitch: 105,
    stockThickness: 30,
    holes: [-52.5, 52.5].flatMap((y) => [-52.5, 52.5].map((z): Triple => [40, y, z])),
    frame: 'A',
    rotor: 'B',
    fanParts: ['A', 'B'],
    clipParts: ['clip'],
    at,
    into: [1, 0, 0],
    up: [0, 0, 1],
    flow: [-1, 0, 0],
  }
  const spec = { unit: 'mm', version: 1, sites: [site] },
    parts = new Set(['A', 'B', 'clip'])
  assert.equal(validateFanSites(spec, parts, info).length, 1)
  assert.throws(() => validateFanSites({ ...spec, sites: [site, { ...site, id: 'back' }] }, parts, info))
  assert.throws(() => validateFanSites(spec, new Set(['B', 'clip']), info))
  assert.ok(site.holes[0] != null)
  site.holes[0][1] += 1
  assert.throws(() => validateFanSites(spec, parts, info))
  const kits: CoolerInfo = {
    size: [140, 125, 160],
    sockets: ['AM5', 'LGA1851'],
    mountKits: [
      { sockets: ['AM5'], ids: ['bars'] },
      { sockets: ['LGA1851'], ids: ['back'] },
    ],
    fitHidden: ['lead'],
  }
  assert.deepEqual(selectMountKit(kits, 'AM5').info.fitHidden, ['lead', 'back'])
  assert.deepEqual(kits.fitHidden, ['lead'])
})
