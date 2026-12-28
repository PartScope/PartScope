import assert from 'node:assert/strict'
import test from 'node:test'
import { inspectChassis } from '@partscope/contract/chassis'

const load = (name: string) => import('@partscope/fit/' + name)
const { evaluate, replace } = await load('selection')
const { exportDrives, mismatch, storageHidden } = await load('storage')
const zero = [0, 0, 0]
const small = ['SFX', 'SFX-L']
const steps = ['sfx', 'sfx-24', 'sfx-26']
const components = ['psu', 'bracket', 'tray', 'plate', 'screw', 'panel', 'rail'].map((id) => ({ id }))

function chassis() {
  const donor = (
    psuMount: string[],
    factors: string[],
    limits: { maxHeight?: number; maxPsuDepth?: number } = {},
  ) => ({ psuMount, factors, hide: ['plate'], fanSlots: [], ...limits })
  const bay = (id: string, donors: ReturnType<typeof donor>[]) => ({
    id,
    label: id,
    formats: ['3.5'],
    donors,
    maxWidth: 101.8,
    maxHeight: 22,
    maxDepth: 147,
    placements: {
      '3.5': {
        owner: 'bracket',
        at: [0, -90, 0],
        along: [1, 0, 0],
        normal: [0, 1, 0],
        hide: [],
        show: ['screw'],
      },
    },
  })
  return {
    version: 1,
    layout: 'direct',
    revision: 'fixture',
    size: [400, 300, 250],
    center: zero,
    formats: ['Mini-ITX'],
    power: [...small, 'ATX'],
    maxAir: 90,
    maxGpu: 290,
    gpuH: 120,
    gpuD: 40,
    maxPsu: 160,
    topRad: 0,
    fanSizes: [120],
    fanPos: 'side',
    desc: '',
    manual: 'https://example.test/doc',
    groups: { open: ['panel'], frame: ['panel', 'tray'] },
    mounts: {
      board: {
        at: [-120, 90, 0],
        holes: [
          [0, 0, -2],
          [10, 0, -2],
          [0, -10, -2],
        ],
        owner: 'tray',
        io: { min: [-125, -70, 0], max: [-120, 80, 40] },
      },
      gpu: { at: [-120, -75, 0], slots: 1, covers: [['panel']] },
      fans: [{ id: 'side', owner: 'rail', size: 120, at: zero, into: [0, -1, 0], label: 'Side' }],
      psu: {
        at: [-90, 75, 0],
        into: [1, 0, 0],
        across: [0, 0, 1],
        owner: 'psu',
        positions: [
          ...steps.map((id, i) => ({
            id,
            label: id,
            factors: small,
            depth: [90, 130],
            offset: [0, 2 * i, 0],
            move: ['bracket'],
          })),
          { id: 'atx', label: 'ATX', factors: ['ATX'], depth: [120, 160], offset: zero },
        ],
      },
    },
    storage: {
      version: 1,
      bays: [
        {
          ...bay(
            'floor',
            steps.map((step, i) => donor([step], small, { maxHeight: 22 + 2 * i })),
          ),
          excludes: ['front'],
        },
        bay('front', [donor(steps, ['SFX'])]),
        bay('atx', [donor(['atx'], ['ATX'], { maxPsuDepth: 150 })]),
      ],
    },
  }
}
type Config = Record<string, unknown>
const drive = (height = 22, width = 101.8) => ({
  form: 'SATA',
  bay: '3.5',
  height,
  size: [width, 147, height],
})
const supply = (factor: string, depth: number) => ({ factor, size: [depth, 63.5, 125], sataPlugs: 4 })

function fixture(body = chassis(), disk = drive()) {
  const row = (role: string, id: string, info: unknown) => ({ role, id, name: id, info })
  const rows = [
    row('chassis', 'body', body),
    row('drive', 'disk', disk),
    row('psu', 'sfx', supply('SFX', 100)),
    row('psu', 'long', supply('SFX-L', 130)),
    row('psu', 'atx', supply('ATX', 150)),
    row('psu', 'over', supply('ATX', 150.1)),
    row('psu', 'deep', supply('SFX-L', 161)),
    row('psu', 'unknown', { factor: 'SFX' }),
    row('psu', 'unspecified', { size: [100, 63.5, 125] }),
  ]
  const index = {
    lookup: new Map(rows.map((r) => [r.id, r])),
    groups: Object.fromEntries(rows.map((r) => [r.role, rows.filter((s) => s.role === r.role)])),
  }
  return (override: Config = {}) => {
    const result = evaluate(index, { chassis: 'body', drive: 'disk', ...override })
    const { units, positions } = result.fit.storage
    return {
      ...result,
      unit: units[0],
      position: (id: string) => positions.find((q: { id: string }) => q.id === 'case/' + id),
      mounted: exportDrives(result)[0].installed,
    }
  }
}

test('one PSU choice drives the seat, bracket transform, clearances and hardware visibility', () => {
  const body = chassis()
  const check = fixture(body, drive(24))
  const base = { psu: 'long', driveSlot: 'case/floor' }
  const lower = check(base)
  assert.equal(lower.fit.case.powerMount.id, 'sfx')
  assert.match(lower.unit.reason, /22 mm/)
  assert.equal(lower.mounted, false)
  for (const [i, id] of steps.entries()) {
    const state = check({ ...base, psuMount: id })
    assert.equal(state.fit.case.powerMount.id, id)
    assert.equal(state.position('floor').maxHeight, 22 + 2 * i)
    assert.equal(state.fit.case.psu.center[1], 75 + 2 * i)
    assert.equal(state.mounted, i >= 1)
    if (i >= 1) {
      assert.deepEqual(state.unit.place.at, [0, -90 + 2 * i, 0])
      assert.ok(storageHidden(state.fit).has('plate'))
    }
  }
  assert.equal(body.storage.bays[0]?.maxHeight, 22)
  assert.equal(check(base).mounted, false)
  for (const [i, id] of steps.entries()) {
    const options = { ...base, psuMount: id }
    assert.equal(fixture(body, drive(22 + 2 * i))(options).mounted, true)
    assert.equal(fixture(body, drive(22.01 + 2 * i))(options).mounted, false)
  }
})

test('replacing SFX with SFX-L releases its pinned drive, shared bay and screws', () => {
  const check = fixture()
  const config = { chassis: 'body', psu: 'sfx', drive: 'disk', driveSlot: 'case/front' }
  const before = check(config)
  assert.equal(before.mounted, true)
  assert.deepEqual(before.position('floor').excludedBy, ['system'])
  const after = check(replace(config, 'psu', 'long'))
  assert.equal(after.fit.case.powerMount.id, 'sfx')
  assert.match(after.unit.reason, /SFX.*SFX-L/)
  assert.ok(after.unplaced.has('drive'))
  assert.equal(after.mounted, false)
  assert.equal(after.unit.place, undefined)
  assert.equal(after.position('front').taken, undefined)
  assert.equal(after.position('floor').disabled, undefined)
  assert.equal(storageHidden(after.fit).has('plate'), false)
  assert.ok(storageHidden(after.fit).has('screw'))
  assert.equal(check({ psu: 'long' }).unit.position, 'case/floor')
})

test('auto placement considers mount depth, while explicit incompatible positions remain unseated', () => {
  const body = chassis()
  body.mounts.psu.positions[0]!.depth = [90, 120]
  const check = fixture(body, drive(24))
  const auto = check({ psu: 'long', driveSlot: 'case/floor' })
  assert.equal(auto.fit.case.powerMount.id, 'sfx-24')
  assert.equal(auto.unit.place.at[1], -88)
  assert.equal(auto.mounted, true)
  const pinned = check({ psu: 'long', psuMount: 'sfx', driveSlot: 'case/floor' })
  assert.equal(pinned.fit.case.powerMount.id, 'sfx')
  assert.equal(pinned.fit.case.psu, undefined)
  assert.match(pinned.unit.reason, /挂位不匹配/)
  assert.equal(pinned.mounted, false)
  assert.equal(check({ psu: 'sfx' }).fit.case.powerMount.id, 'sfx')
})

test('ATX depth is independent from drive width, saved mounts stay explicit and stale IDs recover', () => {
  const check = fixture()
  for (const psuMount of [undefined, 'old-version', 'atx']) {
    const state = check({ psu: 'atx', psuMount })
    assert.equal(state.fit.case.powerMount.id, 'atx')
    assert.equal(state.unit.position, 'case/atx')
    assert.ok(state.mounted)
  }
  const wrong = check({ psu: 'atx', psuMount: 'sfx', driveSlot: 'case/floor' })
  assert.equal(wrong.fit.case.powerMount.id, 'sfx')
  assert.ok(wrong.unplaced.has('psu'))
  assert.equal(wrong.mounted, false)
  const long = check({ psu: 'over', driveSlot: 'case/atx' })
  assert.ok(long.fit.case.psu)
  assert.match(long.unit.reason, /150.1.*150 mm/)
  assert.equal(check({ psu: 'over' }).unit.reason, long.unit.reason)
  assert.equal(long.mounted, false)
  const deep = check({ psu: 'deep', driveSlot: 'case/floor' })
  assert.ok(deep.unplaced.has('psu'))
  assert.equal(deep.mounted, false)
  assert.ok(!JSON.stringify(deep.issues).includes('需 ATX 转接框'))
  const limits = { formats: ['3.5'], maxWidth: 101.8, maxDepth: 147 }
  assert.equal(mismatch(limits, drive()), undefined)
  assert.match(mismatch(limits, drive(22, 101.81)), /101.81.*101.8/)
  assert.match(mismatch(limits, { ...drive(), size: undefined }), /盘宽/)
  const bay = check({ psu: 'atx' }).position('atx')
  assert.match(mismatch(bay, { ...drive(), height: undefined }), /盘厚/)
  assert.match(mismatch(bay, { ...drive(), size: [100] }), /盘深/)
  assert.equal(fixture(chassis(), drive(22, 102))({ psu: 'atx' }).mounted, false)
})

test('a PSU-free preview is provisional, while missing specs cannot release a constrained bay', () => {
  const check = fixture()
  const preview = check({ psuMount: 'atx', driveSlot: 'case/atx' })
  assert.equal(preview.mounted, true)
  assert.ok(JSON.stringify(preview.issues).includes('盘位需核对电源'))
  assert.equal(check().fit.case.powerMount.id, 'sfx')
  for (const psu of ['unknown', 'unspecified', 'missing']) {
    const state = check({ psu, driveSlot: 'case/floor' })
    assert.equal(state.mounted, false)
    assert.match(state.unit.reason, /待核对/)
    assert.equal(state.fit.case.psu, undefined)
  }
})

test('registered donor constraints survive validation and reject impossible mounting combinations', () => {
  const body = chassis()
  const valid = inspectChassis(body, { components })
  assert.deepEqual(valid.issues, [])
  assert.deepEqual(valid.body?.storage, body.storage)
  const donor = body.storage.bays[2]!.donors[0]!
  for (const changes of [
    { factors: [] },
    { factors: ['SFX'] },
    { factors: ['ATX', 'ATX'] },
    { factors: ['other'] },
    { maxPsuDepth: 119 },
    { maxHeight: -1 },
    { psuMount: ['atx', 'atx'] },
    { psuMount: ['missing'] },
  ]) {
    const copy = structuredClone(body)
    copy.storage.bays[2]!.donors[0] = { ...donor, ...changes }
    assert.ok(!inspectChassis(copy, { components }).body, JSON.stringify(changes))
  }
})

test('native case exports preserve front leads and reject stale geometry or a disconnected fixed segment', () => {
  const base = chassis()
  const lead = {
    source: base.manual,
    at: [0, 12, 10],
    axis: [0, -1, 0],
    hide: ['screw'],
    fixed: [
      [0, 13, 10],
      [0, 12, 10],
    ],
  }
  const h = {
    ...base,
    frontIO: [{ ...lead, type: 'typeE' }],
    mounts: {
      ...base.mounts,
      fans: base.mounts.fans.map((f) => ({
        ...f,
        installed: ['plate'],
        lead: { ...lead, pins: 4, wireLength: 500 },
      })),
    },
  }
  const valid = inspectChassis(h, { components })
  assert.ok(valid.body, valid.issues.join(', '))
  for (const changes of [
    { hide: ['missing'] },
    { axis: [0, 0, 0] },
    { at: [0, 5, 0] },
    { type: 'usb-c-unknown' },
    { pins: 2 },
  ]) {
    const invalid = { ...h, frontIO: [{ ...h.frontIO[0], ...changes }] }
    assert.ok(!inspectChassis(invalid, { components }).body)
  }
})
