import { sampleProduct, xy, xyz } from './fit-fixtures.ts'
import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
const { Vector3 } = await import('three')
const vec = (x = 0, y = 0, z = 0) => new Vector3(x, y, z)
const { fanFitDepth, radiatorFit, compatibleSeat, matchesFanPitch } = await import('@partscope/fit/cooling')
const { fanVariant } = await import('@partscope/fit/fan-bank')
const { arcWallGap } = await import('../packages/fit/src/upper-hoses.ts')

test('parallel padded fans clear a 58 mm rail without discounting fasteners twice', () => {
  const row = { thickness: 29, frameDepth: 27, padDepth: 2 }
  const raw = { size: xyz(399.5, 120, 30), stackDepth: 59, fans: [row, row, row] }
  const fitted = radiatorFit(raw)
  assert.equal(fitted.stackDepth, 57)
  assert.ok(fitted.fans != null)
  assert.equal(required(fitted.fans[0]).frameDepth, 25)
  assert.equal(required(fitted.fans[0]).mountDepth, 27)
  assert.equal(radiatorFit(fitted), fitted)
  assert.equal(raw.stackDepth, 59)
  assert.equal(raw.fans[0]?.frameDepth, 27)
  assert.equal(radiatorFit({ ...raw, fans: [row, row, { thickness: 28 }] }).stackDepth, 58)
  assert.equal(radiatorFit({ ...raw, fans: [row, row, { thickness: 29 }] }).stackDepth, 59)
  assert.equal(
    radiatorFit({ size: [394, 119, 27], stackDepth: 62.034, fanThickness: 30, fans: [{ padDepth: 0.42 }] })
      .stackDepth,
    61.614,
  )
})

test('pad overhang is excluded for case and replacement fans, including guarded fans', () => {
  const fan = { thickness: 27, nominal: 25, padIds: ['left', 'right'] }
  const guarded = { thickness: 35.034, nominal: 30, guard: { depth: 5.034, ids: ['wires'] }, padDepth: 0.42 }
  assert.ok(compatibleSeat({ maxThickness: 25 }, fan))
  assert.equal(fanVariant(fan, false).thickness, 25)
  assert.equal(fanVariant(fan, true).thickness, 25)
  assert.equal(fanVariant(fan, false).envelopeDepth, 27)
  assert.equal(fanVariant(fan, true).envelopeDepth, 25)
  const slim = { thickness: 16, nominal: 15, padDepth: 1, padIds: ['inlet', 'exhaust'] }
  assert.equal(fanVariant(slim, true).envelopeDepth, 15)
  assert.equal(fanVariant(fanVariant(slim, false), true).envelopeDepth, 15)
  assert.equal(fanFitDepth(guarded), 34.614)
  assert.equal(fanVariant(guarded, true).thickness, 29.58)
  assert.equal(fanVariant(guarded, true).envelopeDepth, 30)
  assert.equal(fanVariant(fanVariant(guarded, false), true).thickness, 29.58)
  assert.equal(fanFitDepth({ ...guarded, padDepth: undefined }), 35.034)
  for (const padDepth of [-1, 35, NaN]) assert.equal(fanFitDepth({ ...guarded, padDepth }), 35.034)
  assert.ok(!compatibleSeat({ maxThickness: 34 }, guarded))
})

test('an arc can touch the glass between sample points even when both ends clear it', () => {
  const arc = {
    start: 0,
    end: Math.PI * 0.75 * 40,
    radius: 40,
    at: vec(),
    dir: vec(0, 0, 1),
    side: vec(0, 1, 0),
  }
  const gap = (top: number) => arcWallGap(arc, 6, { min: [-100, -100, -100], max: [100, 100, top] })
  assert.ok(gap(46.001) > 0 && gap(45.999) < 0)
  assert.equal(gap(46), 0)
})

test('installed fan clearances are shared across consumers and do not mutate registered envelopes', async () => {
  const { caseEquipment } = await import('../packages/fit/src/case-equipment.ts')
  const seat = { installedThickness: 40, installedPadDepth: 0.64 }
  const source = { mounts: { fans: [seat] } }
  const adjusted = caseEquipment(source)
  assert.ok(adjusted.mounts != null)
  assert.equal(required(adjusted.mounts.fans[0]).installedThickness, 39.36)
  assert.equal(required(caseEquipment(adjusted).mounts?.fans[0]).installedThickness, 39.36)
  assert.equal(seat.installedThickness, 40)
})

function mountPattern(x: number, y: number) {
  return {
    pitch: xy(x, y),
    holes: [-1, 1].flatMap((u) =>
      [-1, 1].map((v): [number, number, number] => [3 + (u * x) / 2, -5 + (v * y) / 2, 7]),
    ),
  }
}
test('a multi-pattern fan requires four actual bores from the same layout', async () => {
  const fan = {
    diameter: 200,
    thickness: 32,
    padDepth: 2,
    pitch: 154,
    center: xyz(3, -5, 7),
    mountPatterns: [mountPattern(154, 154), mountPattern(170, 170), mountPattern(110, 180)],
  }
  const base = { size: 200, pitch: 170, maxThickness: 30 }
  assert.ok(compatibleSeat(base, fan))
  assert.ok(compatibleSeat({ ...base, pitch: 154 }, fan))
  assert.ok(!compatibleSeat({ ...base, maxThickness: 25.5 }, fan))
  assert.ok(!compatibleSeat({ ...base, pattern: 'dedicated' }, fan))
  assert.ok(!compatibleSeat({ ...base, pitch: 165 }, fan))
  assert.ok(!compatibleSeat({ ...base, pitch: 110 }, fan))
  assert.ok(!compatibleSeat({ ...base, pitch: [154, 170] }, fan))
  assert.ok(compatibleSeat({ ...base, pitch: [110, 180] }, fan))
  assert.ok(!compatibleSeat({ ...base, pitch: [180, 110] }, fan))
  assert.ok(compatibleSeat({ ...base, pitch: [180, 110], quarter: 1 }, fan))
  const invalid = mountPattern(170, 170)
  invalid.holes[1] = required(invalid.holes[0])
  assert.ok(!compatibleSeat(base, { ...fan, mountPatterns: [invalid] }))
  assert.ok(!compatibleSeat(base, { ...fan, mountPatterns: [{ pitch: [170, 170] }] }))
  const { replacement } = await import('@partscope/fit/cooling-fans')
  const host = {
    ...base,
    id: 'seat',
    mount: 'screw',
    stockThickness: 30,
    at: xyz(0, 0, 0),
    into: xyz(0, 0, 1),
    up: xyz(0, 1, 0),
    flow: xyz(0, 0, -1),
    fanParts: ['stock'],
    clipParts: [],
  }
  const row = {
    role: 'fan' as const,
    id: 'fan',
    brand: 'Test',
    name: 'Trial',
    product: sampleProduct({ id: 'fan', type: 5 }),
    info: fan,
  }
  assert.equal(replacement(host, row).reason, undefined)
  assert.ok(replacement({ ...host, pitch: 165 }, row).reason)
  assert.ok(replacement({ ...host, maxThickness: 25.5 }, row).reason)
})

test('140 mm case through-bolts require radial clearance at all four corners', async () => {
  const { matchesFanPitch } = await import('@partscope/fit/cooling')
  const seat = { size: 140, pitch: 124.5, maxThickness: 16 }
  const fan = {
    diameter: 140,
    pitch: 125,
    thickness: 16,
    mountingHoleDiameter: 4.3,
    caseFastenerDiameter: 3,
    center: xyz(3, -5, 7),
    mountPatterns: [mountPattern(125, 125)],
  }
  assert.ok(compatibleSeat(seat, fan))
  assert.ok(!matchesFanPitch(fan, seat.pitch))
  assert.ok(!compatibleSeat(seat, { ...fan, mountPatterns: [mountPattern(125, 124)] }))
  assert.ok(!compatibleSeat(seat, { ...fan, mountPatterns: undefined }))
  assert.ok(!compatibleSeat(seat, { ...fan, mountingHoleDiameter: 3.7 }))
  assert.ok(!compatibleSeat(seat, { ...fan, mountingHoleDiameter: NaN }))
  assert.ok(!compatibleSeat(seat, { ...fan, caseFastenerDiameter: undefined }))
  assert.ok(!compatibleSeat(seat, { ...fan, thickness: 16.5 }))
  assert.ok(!compatibleSeat(seat, { ...fan, mountPatterns: [] }))
  assert.ok(!compatibleSeat({ ...seat, pitch: 124 }, fan))
  assert.ok(!compatibleSeat({ ...seat, pattern: 'clip' }, { ...fan, pattern: 'clip' }))
})

test('case obrounds consider shank clearance along each axis and the rounded ends', () => {
  const fan = { diameter: 140, pitch: 124.5, thickness: 25 }
  const slotHole = { width: 4.95, length: 10.2, gauge: 4.37 }
  const seat = { size: 140, pitch: 125, maxThickness: 28, slotHole }
  assert.ok(compatibleSeat(seat, fan))
  assert.ok(!compatibleSeat({ ...seat, slotHole: undefined }, fan))
  assert.ok(!compatibleSeat({ ...seat, slotHole: { ...slotHole, length: 4.95 } }, fan))
  assert.ok(!compatibleSeat(seat, { ...fan, caseFastenerDiameter: 4.46 }))
  assert.ok(!compatibleSeat(seat, { ...fan, thickness: 30 }))
  assert.ok(!compatibleSeat(seat, { ...fan, pitch: 124 }))
  assert.ok(!compatibleSeat(seat, { ...fan, mountPatterns: [mountPattern(124.5, 124)] }))
  assert.ok(!compatibleSeat({ ...seat, pattern: 'other' }, { ...fan, pattern: 'other' }))
  assert.ok(!matchesFanPitch(fan, seat.pitch))
})

test('a dedicated 180 mm frame also fits independently verified 165 mm mounts', () => {
  const f = {
    diameter: 180,
    thickness: 40,
    padDepth: 0.61,
    center: xyz(3, -5, 7),
    pitch: 165,
    pattern: 'rear-180',
    mountPatterns: [mountPattern(165, 165)],
  }
  const seat = { size: 180, pitch: 165, maxThickness: 40 }
  for (let quarter = 0; quarter < 4; quarter++) assert.ok(compatibleSeat({ ...seat, quarter }, f))
  assert.ok(compatibleSeat({ ...seat, pattern: 'rear-180' }, f))
  assert.ok(!compatibleSeat({ ...seat, pattern: 'oem' }, f))
  assert.ok(!compatibleSeat({ ...seat, pitch: 170 }, f))
  assert.ok(!compatibleSeat({ ...seat, size: 200 }, f))
  assert.ok(!compatibleSeat({ ...seat, maxThickness: 38 }, f))
  assert.ok(!compatibleSeat(seat, { ...f, mountPatterns: undefined }))
  assert.ok(!compatibleSeat(seat, { ...f, mountPatterns: [] }))
  const bad = mountPattern(165, 165)
  bad.holes[3] = required(bad.holes[1])
  assert.ok(!compatibleSeat(seat, { ...f, mountPatterns: [bad] }))
})
