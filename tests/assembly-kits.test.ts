// SPDX-License-Identifier: AGPL-3.0-only
import { boardInfo, caseFit, caseMounts, fanMount, sampleCase, xyz } from './fit-fixtures.ts'
import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

const { Vector3 } = await import('three')
const { mountPattern } = await import('@partscope/fit/mount-pattern')
const { riserHidden } = await import('@partscope/fit/riser')
const { removableSupplyParts } = await import('@partscope/fit/placement')
const { headerCovers, syncHeaderCovers } = await import('@partscope/fit/routing')
const { fanBounds } = await import('../packages/fit/src/fan-pose.ts')
const { arcWallGap } = await import('../packages/fit/src/upper-hoses.ts')
const { epsGuidePair, guideRims } = await import('@partscope/fit/loom/choices')

test('spring jaws retain the whole radiator stack without any screw inference', () => {
  const seat = {
    id: 'roof',
    label: 'Roof',
    owner: 'frame',
    size: 240,
    fanIds: [],
    along: xyz(1, 0, 0),
    at: xyz(0, 3, -2),
    into: xyz(0, 0, -1),
    clamp: { min: 52, max: 65 },
  }
  for (const stackDepth of [52, 57, 65]) {
    const fit = mountPattern({ stackDepth }, seat)
    assert.equal(fit.ok, true)
    assert.equal(required(fit.clamp).total, stackDepth)
    assert.deepEqual(fit.screws, [])
    assert.equal(fit.slide, 0)
  }
  for (const stackDepth of [51.9, 65.1, NaN, undefined])
    assert.equal(mountPattern({ stackDepth }, seat).ok, false)
  for (const key of ['carrier', 'sandwich'])
    assert.equal(mountPattern({ stackDepth: 57 }, { ...seat, [key]: {} }).ok, false)
})
test('a fitted rectangular fan span does not leak into a replacement', () => {
  const seat = {
    ...fanMount('installed'),
    pattern: 'oblong',
    installedSpan: xyz(82, 18, 117),
    into: xyz(0, 1, 0),
  }
  assert.deepEqual(fanBounds(seat, {}, 120, 18), [82, 18, 117])
  assert.deepEqual(fanBounds(seat, { diameter: 120 }, 120, 25), [120, 25, 120])
})
test('the PSU grille kit removes only named hardware on the intended supply', () => {
  const h = {
    ...sampleCase(),
    mounts: {
      ...caseMounts(),
      psu: {
        ...caseMounts().psu,
        removeParts: [{ model: 'reference', ids: ['cover', 'screws', 'supply', 'fan'] }],
      },
    },
  }
  const data = [
    { kind: 'guard', id: 'cover' },
    { kind: 'mount', id: 'screws' },
    { kind: 'pcb', id: 'supply' },
    { kind: 'fan', id: 'fan' },
  ].map((item) => ({ ...item, center: xyz(0, 0, 0), size: xyz(1, 1, 1) }))
  assert.deepEqual(removableSupplyParts(h, 'reference', data), ['cover', 'screws'])
  assert.deepEqual(removableSupplyParts(h, 'other', data), [])
  assert.deepEqual(removableSupplyParts(h, 'reference', data.slice(1)), [])
})
test('connected header caps follow the actual hub uplink, never the whole bank', () => {
  const board = {
    ...boardInfo(),
    headers: [
      { id: 'p1', hide: ['c1'] },
      { id: 'p2', hide: ['c2', 'fixed'] },
    ].map((header) => ({
      ...header,
      type: 'fan',
      pins: 4,
      at: xyz(0, 0, 0),
      up: xyz(0, 1, 0),
      out: xyz(0, 0, 1),
      source: 'test',
    })),
  }
  const parts = [
    { id: 'c1', kind: 'guard' },
    { id: 'c2', kind: 'cover' },
    { id: 'fixed', kind: 'connector' },
  ].map((item) => ({ ...item, center: xyz(0, 0, 0), size: xyz(1, 1, 1) }))
  assert.deepEqual(
    headerCovers(board, parts, [
      { header: 'p1', hub: true },
      { header: 'p2', hub: true, control: true },
    ]),
    ['c2'],
  )
  assert.deepEqual(headerCovers(board, parts, [{ header: 'p1', unavailable: 'missing' }]), [])
  assert.deepEqual(headerCovers(board, parts, []), [])
  const layout = { hidden: new Set(['preserved']) }
  syncHeaderCovers(layout, ['c1', 'preserved'])
  syncHeaderCovers(layout, ['c2'])
  assert.deepEqual([...layout.hidden], ['preserved', 'c2'])
  syncHeaderCovers(layout, [])
  assert.deepEqual([...layout.hidden], ['preserved'])
})
test('a parked riser shows the neutral host ribbon just once', () => {
  const h = {
    ...sampleCase(),
    mounts: {
      ...caseMounts(),
      gpu: {
        slots: 1,
        at: xyz(0, 0, 0),
        riser: {
          face: 'pegTip' as const,
          owner: 'seat',
          gen: 5,
          lanes: 16,
          at: xyz(0, 0, 0),
          along: xyz(1, 0, 0),
          up: xyz(0, 0, 1),
          positions: [],
          folds: ['default', 'long'],
          host: {
            owner: 'plug',
            at: xyz(0, 0, 0),
            follow: {
              ids: ['plug'],
              axis: xyz(0, 1, 0),
              min: -10,
              max: 10,
              paths: [
                { owner: 'zero', offset: 0 },
                { owner: 'long', offset: 10 },
                { owner: 'short', offset: -10 },
              ].map((path) => ({ ...path, mount: 'default', length: 190, bend: 8 })),
            },
          },
        },
      },
    },
  }
  assert.deepEqual(riserHidden(h, caseFit()), ['long', 'short'])
})
test('a hose can clear both arc endpoints but intersect a tilted tabletop midway', () => {
  const s = Math.SQRT1_2
  const arc = {
    at: new Vector3(0, 0, 0),
    dir: new Vector3(1, 0, 0),
    side: new Vector3(0, 0, 1),
    start: 0,
    end: 5 * Math.PI,
    radius: 10,
  }
  const bounds = { min: xyz(-50, -50, -50), max: xyz(50, 50, 50) }
  assert.ok(arcWallGap(arc, 1, bounds) > 0)
  const gap = arcWallGap(arc, 1, { ...bounds, floor: { normal: [-s, 0, s], level: -2 } })
  assert.ok(Math.abs(gap - (10 * s - 9)) < 1e-6)
})
test('EPS crossing uses the real socket side, and never overrules a manual opening or a short direct run', () => {
  const eye = (id: string, x: number, y: number) => ({
    id,
    axis: 2,
    gate: { at: xyz(x, y, -89), size: xyz(22, 20, 2) },
  })
  const tray = {
    plane: -88,
    channels: [{ at: xyz(0, 0, -96), size: xyz(300, 300, 15) }],
    windows: [eye('base', 0, -130), eye('left', -100, 140), eye('right', 100, 140)],
  }
  const world = { tray, obstacles: [] }
  for (const side of [1, -1]) {
    const h = {
      family: 'eps',
      from: xyz(0, -130, 0),
      to: xyz(100 * side, 140, -55),
      cores: 8,
      strandDiameter: 1.85,
    }
    const q = required(epsGuidePair(h, world))
    assert.equal(q.entry.id, 'base')
    assert.equal(q.exit.id, side > 0 ? 'right' : 'left')
    assert.equal(guideRims(q.exit).length, 4)
    assert.equal(epsGuidePair({ ...h, requiredWindow: 'base' }, world), undefined)
    assert.equal(epsGuidePair({ ...h, routes: [{ via: ['base'] }] }, world), undefined)
    assert.equal(epsGuidePair({ ...h, from: [105 * side, 130, 5] }, world), undefined)
    assert.equal(epsGuidePair({ ...h, family: 'pwm' }, world), undefined)
    assert.equal(epsGuidePair(h, { ...world, tray: { ...tray, windows: tray.windows.slice(1) } }), undefined)
  }
})

test('page references round-trip as numbered pages, without invented video timestamps', async () => {
  const { wiringSpec } = await import('../packages/contract/src/wiring.ts')
  const info = {
    id: 'cooling',
    url: 'https://maker.example/guide',
    build: 'Assembly',
    author: 'Manufacturer',
    scope: 'exact',
    family: 'eps',
    visible: 'partial',
    note: 'CPU header',
    layout: 'Tower',
  }
  const parse = (source: object) =>
    wiringSpec.safeParse({ version: 1, zones: [], patterns: [], sources: [{ ...info, ...source }] }).success
  const page = { kind: 'manual', page: 1 }
  assert.ok(parse(page))
  assert.ok(parse({ start: 4, end: 6 }))
  assert.ok(!parse({ ...page, scope: 'series' }))
  assert.ok(!parse({ ...page, page: 0 }))
  assert.ok(!parse({ ...page, start: 1, end: 2 }))
  assert.ok(!parse({ start: 1, end: 1 }))
})

test('zero GPU or PSU capacity requires an explicit slotless or external mount', async () => {
  const { validateFit } = await import('../packages/store/src/view.ts')
  const info = {
    size: xyz(257, 186, 71),
    formats: ['YTX'],
    power: ['DC'],
    fanSizes: [],
    maxGpu: 0,
    maxPsu: 0,
    maxAir: 36,
  }
  const gpu = { slots: 0 },
    psu = { external: true }
  const check = (mounts: unknown) =>
    validateFit({ ...info, mounts }, 'chassis', { chassis: { ...info, mounts } })
  assert.doesNotThrow(() => check({ gpu, psu }))
  assert.throws(() => check({ psu }))
  assert.throws(() => check({ gpu, psu: { external: 'false' } }))
  assert.throws(() => check({ gpu: { slots: 1 }, psu }))
})

test('front ports and hub leads retain their evidence without creating new tray openings', async () => {
  const { wiringSpec, inspectWiring } = await import('../packages/contract/src/wiring.ts')
  const area = {
    id: 'rim',
    owner: 'frame',
    role: 'window',
    label: 'Top return',
    guideOnly: true,
    at: xyz(0, 10, 0),
    size: xyz(30, 5, 10),
  }
  const source = {
    id: 'lead',
    kind: 'manual',
    page: 7,
    build: 'ITX',
    author: 'Maker',
    url: 'https://maker.example/guide',
    scope: 'exact',
    visible: 'partial',
    family: 'harness',
    note: 'A loom follows the edge',
    layout: 'Vertical',
  }
  const pattern = {
    id: 'a',
    family: 'type-e',
    via: ['rim'],
    label: 'Front USB-C',
    evidence: ['lead'],
    steps: ['Follow the rim'],
    when: { circuit: 'front-io' },
  }
  const input = { version: 1, zones: [area], sources: [source], patterns: [pattern] }
  assert.deepEqual(wiringSpec.parse(input), input)
  const gate = { at: area.at, size: area.size }
  for (const fields of [{ axis: 2, gate }, { open: true }]) {
    assert.ok(!wiringSpec.safeParse({ ...input, zones: [{ ...area, ...fields }] }).success)
  }
  const issuesFor = (family: string, when: object) => {
    const issues: string[] = []
    const routing = wiringSpec.parse({ ...input, patterns: [{ ...pattern, family, when }] })
    const mounts = { psu: {}, fans: [{ id: 'rear' }] }
    const storage = { bays: [{ id: 'floor' }] }
    inspectWiring({ routing, mounts, storage }, new Set(['frame']), () => {}, issues)
    return issues
  }
  assert.deepEqual(issuesFor('audio', { circuit: 'front-io' }), [])
  assert.deepEqual(issuesFor('argb', { circuit: 'hub-input' }), [])
  assert.deepEqual(issuesFor('pwm', { circuit: 'hub-fan', fanSlots: ['rear'], pins: 4, tach: true }), [])
  assert.deepEqual(issuesFor('sata-data', { circuit: 'drive', bays: ['floor'] }), [])
  assert.ok(issuesFor('sata', { bays: ['missing'] }).length)
  assert.ok(issuesFor('pwm', { fanSlots: ['missing'] }).length)
  assert.ok(issuesFor('argb', { circuit: 'drive' }).length)
  assert.ok(issuesFor('panel', { pins: 3 }).length)
})
