// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import test from 'node:test'
const load = (name: string) => import(name)
const { Vector3 } = await load('three')
const { mountPattern } = await load('@partscope/fit/mount-pattern')
const { riserHidden } = await load('@partscope/fit/riser')
const { removableSupplyParts } = await load('@partscope/fit/placement')
const { headerCovers, syncHeaderCovers } = await load('@partscope/fit/routing')
const { fanBounds } = await load('../packages/fit/src/fan-pose.js')
const { arcWallGap } = await load('../packages/fit/src/upper-hoses.js')
const { epsGuidePair, guideRims } = await load('@partscope/fit/loom/choices')

test('spring jaws retain the whole radiator stack without any screw inference', () => {
  const seat = { at: [0, 3, -2], into: [0, 0, -1], clamp: { min: 52, max: 65 } }
  for (const stackDepth of [52, 57, 65]) {
    const fit = mountPattern({ stackDepth }, seat)
    assert.equal(fit.ok, true)
    assert.equal(fit.clamp.total, stackDepth)
    assert.deepEqual(fit.screws, [])
    assert.equal(fit.slide, 0)
  }
  for (const stackDepth of [51.9, 65.1, NaN, undefined])
    assert.equal(mountPattern({ stackDepth }, seat).ok, false)
  for (const key of ['carrier', 'sandwich'])
    assert.equal(mountPattern({ stackDepth: 57 }, { ...seat, [key]: {} }).ok, false)
})
test('a fitted rectangular fan span does not leak into a replacement', () => {
  const seat = { pattern: 'oblong', installedSpan: [82, 18, 117], into: [0, 1, 0] }
  assert.deepEqual(fanBounds(seat, {}, 120, 18), [82, 18, 117])
  assert.deepEqual(fanBounds(seat, { diameter: 120 }, 120, 25), [120, 25, 120])
})
test('the PSU grille kit removes only named hardware on the intended supply', () => {
  const h = {
    mounts: { psu: { removeParts: [{ model: 'reference', ids: ['cover', 'screws', 'supply', 'fan'] }] } },
  }
  const data = [
    { kind: 'guard', id: 'cover' },
    { kind: 'mount', id: 'screws' },
    { kind: 'pcb', id: 'supply' },
    { kind: 'fan', id: 'fan' },
  ]
  assert.deepEqual(removableSupplyParts(h, 'reference', data), ['cover', 'screws'])
  assert.deepEqual(removableSupplyParts(h, 'other', data), [])
  assert.deepEqual(removableSupplyParts(h, 'reference', data.slice(1)), [])
})
test('connected header caps follow the actual hub uplink, never the whole bank', () => {
  const board = {
    headers: [
      { id: 'p1', hide: ['c1'] },
      { id: 'p2', hide: ['c2', 'fixed'] },
    ],
  }
  const parts = [
    { id: 'c1', kind: 'guard' },
    { id: 'c2', kind: 'cover' },
    { id: 'fixed', kind: 'connector' },
  ]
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
    mounts: {
      gpu: {
        riser: {
          folds: ['default', 'long'],
          host: {
            follow: {
              paths: [
                { owner: 'zero', offset: 0 },
                { owner: 'long', offset: 10 },
                { owner: 'short', offset: -10 },
              ],
            },
          },
        },
      },
    },
  }
  assert.deepEqual(riserHidden(h, {}), ['long', 'short'])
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
  const bounds = { min: [-50, -50, -50], max: [50, 50, 50] }
  assert.ok(arcWallGap(arc, 1, bounds) > 0)
  const gap = arcWallGap(arc, 1, { ...bounds, floor: { normal: [-s, 0, s], level: -2 } })
  assert.ok(Math.abs(gap - (10 * s - 9)) < 1e-6)
})
test('EPS crossing uses the real socket side, and never overrules a manual opening or a short direct run', () => {
  const eye = (id: string, x: number, y: number) => ({
    id,
    axis: 2,
    gate: { at: [x, y, -89], size: [22, 20, 2] },
  })
  const tray = {
    plane: -88,
    channels: [{ at: [0, 0, -96], size: [300, 300, 15] }],
    windows: [eye('base', 0, -130), eye('left', -100, 140), eye('right', 100, 140)],
  }
  const world = { tray, obstacles: [] }
  for (const side of [1, -1]) {
    const h = {
      family: 'eps',
      from: [0, -130, 0],
      to: [100 * side, 140, -55],
      cores: 8,
      strandDiameter: 1.85,
    }
    const q = epsGuidePair(h, world)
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
  const { wiringSpec } = await load('../packages/contract/src/wiring.mjs')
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
  const { validateFit } = await load('../packages/store/src/view.ts')
  const info = {
    size: [257, 186, 71],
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
  const { wiringSpec, inspectWiring } = await load('../packages/contract/src/wiring.mjs')
  const area = {
    id: 'rim',
    owner: 'frame',
    role: 'window',
    label: 'Top return',
    guideOnly: true,
    at: [0, 10, 0],
    size: [30, 5, 10],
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
