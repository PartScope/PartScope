import { caseGroups, caseMounts, fanMount, hardware, sampleInventory, xyz } from './fit-fixtures.ts'
import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

// Like an installed package, this fixture carries two real mount sets and
// only data. There is no dependency on the user's library or product names.
const {
  caseProfile,
  caseProfiles,
  profileBasis,
  profileHidden,
  profileMatrices,
  selectCaseProfile,
  changeCaseProfile,
} = await import('@partscope/fit/case-profiles')
const { availablePlans, exampleFor } = await import('@partscope/fit/inventory')
const { caseCandidate, evaluate, sanitize, encode, decode, replace } =
  await import('@partscope/fit/selection')
const { caseMatrices, plan } = await import('@partscope/fit/placement')
const { parkedHardware } = await import('@partscope/fit/case-fit')

function fixture() {
  const mounts = {
    board: { io: caseMounts().board.io, at: xyz(10, 110, 6), holes: [xyz(10, 110, 4.4)] },
    gpu: { at: xyz(8, 100, -3), slots: 2, covers: [['rear1'], ['rear2']] },
    fans: [],
    psu: { at: xyz(20, 50, -25), into: xyz(1, 0, 0), across: xyz(0, 0, 1) },
  }
  const direct = {
    version: 1 as const,
    revision: 'Trial',
    manual: 'https://example.org/manual',
    desc: 'Trial case',
    layout: 'direct' as const,
    fanPos: 'Front',
    topRad: 0,
    sideRad: [],
    gpuSupport: [],
    psuLengthBasis: 'reference' as const,
    notes: [],
    center: xyz(120, 0, 0),
    size: xyz(300, 260, 220),
    sideInnerZ: { negative: -75, positive: 100 },
    formats: ['Mini-ITX'],
    maxGpu: 192,
    gpuH: 133,
    gpuD: 45,
    maxAir: 135,
    power: ['SFX'],
    maxPsu: 140,
    fanSizes: [],
    groups: caseGroups(),
    mounts,
  }
  const rear = {
    ...direct,
    layout: 'bkb' as const,
    maxAir: 81,
    maxGpu: 204,
    gpuD: 54,
    mounts: {
      ...mounts,
      gpu: {
        ...mounts.gpu,
        rearDirect: {
          at: xyz(97, 100, -6),
          along: xyz(1, 0, 0),
          up: xyz(0, -1, 0),
          frontSlots: 1,
          frontCovers: [['front1']],
          frontLowProfile: true,
          frontMaxLength: 205,
        },
      },
    },
    profiles: {
      version: 1 as const,
      default: 'dual',
      options: [
        {
          id: 'dual',
          label: 'Two faces',
          rotation: xyz(180, 0, 0),
          hide: ['tower-tray'],
          moves: [{ ids: ['brace'], rotation: xyz(0, 0, 90), translation: xyz(0, 5, 10) }],
        },
        {
          id: 'tower',
          label: 'Tower',
          rotation: xyz(0, 0, 0),
          hide: ['front1'],
          spec: direct,
          example: { board: 'normal', gpu: 'zephyr-rtx-4070-itx' },
        },
      ],
    },
  }
  const normal = {
    w: 170,
    h: 170,
    shape: 'Mini-ITX',
    peg: 'PEG',
    gen: 5,
    expansionSlots: [{ id: 'PEG', primary: true, mechanical: 16, lanes: 16, position: 1 }],
    rules: { frame: { seats: { PEG: { axis: xyz(1, 0, 0), at: xyz(87, 162, 4) } } } },
  }
  const board = {
    ...normal,
    pegMount: { kind: 'rear-direct', along: xyz(1, 0, 0), up: xyz(0, -1, 0) },
    rules: { frame: { seats: { PEG: { axis: xyz(1, 0, 0), at: xyz(87, 10, -12) } } } },
  }
  const index = sampleInventory([
    { id: 'two', name: 'Two', type: 7, chassis: rear, rig: { example: { chassis: 'two', board: 'rear' } } },
    { id: 'normal', name: 'Front board', type: 0, rig: { info: normal } },
    { id: 'rear', name: 'Rear board', type: 0, rig: { info: board } },
  ])
  return { rear, direct, index }
}

test('layout selectors take complete specs and never mutate or cumulatively transform a model', () => {
  const { rear, direct } = fixture()
  const saved = JSON.stringify(rear)
  assert.equal(caseProfiles(direct).length, 0)
  assert.equal(selectCaseProfile(direct, 'dual'), direct)
  assert.equal(required(caseProfile(rear, 'missing')).id, 'dual')
  const first = selectCaseProfile(rear)
  const second = selectCaseProfile({ ...first }, 'tower')
  assert.equal(second.layout, 'direct')
  assert.equal(second.maxAir, 135)
  assert.ok(second.mounts != null)
  assert.equal(second.mounts.gpu.rearDirect, undefined)
  assert.ok(second.activeProfile != null)
  assert.equal('spec' in second.activeProfile ? second.activeProfile.spec : undefined, undefined)
  assert.equal(profileMatrices(second).size, 0)
  const returned = selectCaseProfile({ ...second }, 'dual')
  assert.equal(returned.layout, 'bkb')
  assert.equal(returned.maxAir, 81)
  assert.deepEqual(profileHidden(returned), new Set(['tower-tray']))
  assert.deepEqual(parkedHardware(second), new Set(['front1']))
  assert.equal(JSON.stringify(rear), saved)
  assert.deepEqual(caseProfiles({ ...rear, profiles: { ...rear.profiles, version: 99 } }), [])
  const a = required(rear.profiles.options[0])
  assert.deepEqual(caseProfiles({ ...rear, profiles: { ...rear.profiles, options: [a, a] } }), [])
})

test('physical pose, solver settings and inverse display rotation compose exactly once', () => {
  const { index } = fixture()
  const config = { chassis: 'two', caseProfile: 'dual' }
  const result = evaluate(index, config)
  const c = result.fit.case,
    h = result.v.chassis
  const pose = required(plan(result, { chassis: {} }, config).plan.chassis?.[0])
  assert.ok(pose?.center != null)
  const physical = pose.center.clone().set(3, 0, 1)
  assert.ok(h != null)
  const located = physical.clone().applyMatrix4(required(profileMatrices(h).get('brace')))
  assert.ok(located.distanceTo(pose.center.clone().set(0, 8, 11)) < 1e-8)
  assert.ok(c != null)
  c.powerMount = { id: 'trial', label: 'Trial', move: ['brace'], offset: xyz(0, 2, 4) }
  assert.ok(pose.rot != null)
  const placed = physical
    .clone()
    .applyQuaternion(pose.rot)
    .applyMatrix4(required(caseMatrices(c).get('brace')))
  assert.ok(placed.distanceTo(pose.center.clone().set(0, -6, -7)) < 1e-8)
  const alreadyFitted = located
    .clone()
    .applyMatrix4(profileBasis(h))
    .applyMatrix4(required(caseMatrices(c, new Set(), false).get('brace')))
  assert.ok(placed.distanceTo(alreadyFitted) < 1e-8)
  assert.ok(placed.applyMatrix4(profileBasis(c).invert()).distanceTo(pose.center.clone().set(0, 6, 7)) < 1e-8)
  assert.equal(caseMatrices(c).size, 1)
})

test('a shared choice retains the mode, finish, drives and fans, and clears only obsolete mount settings', () => {
  const { rear } = fixture()
  const saved = {
    chassis: 'two',
    caseProfile: 'dual',
    board: 'normal',
    psuMount: 'old',
    rearMount: 'old',
    riserMount: 'old',
    removedFans: ['top'],
    hubOffset: xyz(4, 0, 0),
    removedTrays: ['old'],
    rail: 'roof',
    railOffset: 12,
    gpuRail: 'roof',
    flipGpuRail: true,
    sideTest: 'old',
    drive: 'root',
    driveSlot: 'M2_1',
    finishes: { chassis: 'white' },
    fans: [{ id: 'a6x25', slot: 'front' }],
  }
  const next = changeCaseProfile(saved, rear, 'tower')
  assert.equal(next.board, 'normal')
  assert.deepEqual(next.fans, saved.fans)
  assert.equal(saved.psuMount, 'old')
  for (const k of [
    'psuMount',
    'riserMount',
    'rearMount',
    'removedTrays',
    'removedFans',
    'sideTest',
    'hubOffset',
    'rail',
    'railOffset',
    'gpuRail',
    'flipGpuRail',
  ])
    assert.equal(k in next, false)
  const copy = decode(encode(next).split('/').at(-1))
  assert.ok(copy != null)
  assert.equal(copy.caseProfile, 'tower')
  assert.ok(copy.finishes != null)
  assert.equal(copy.finishes.chassis, 'white')
  assert.equal(copy.driveSlot, 'M2_1')
  assert.ok(copy.fans != null)
  assert.equal(required(copy.fans[0]).slot, 'front')
  assert.equal(replace(copy, 'chassis', 'new').caseProfile, undefined)
  assert.equal(changeCaseProfile(next, rear, 'unknown'), next)
  for (const value of [
    null,
    {},
    '../dual',
    'constructor',
    '__proto__',
    'prototype',
    'x'.repeat(37),
    ['tower'],
  ])
    assert.equal(sanitize({ chassis: 'two', caseProfile: value }).caseProfile, undefined)
  assert.deepEqual(sanitize({ caseProfile: 'tower' }), {})
})

test('the picker tries alternate layouts, keeps explicit incompatible choices and explains stale links', () => {
  const { index } = fixture()
  const n = caseCandidate(index, { board: 'normal' }, 'two')
  const b = caseCandidate(index, { board: 'rear' }, 'two')
  assert.equal(n.choice.caseProfile, 'tower')
  assert.equal(b.choice.caseProfile, 'dual')
  assert.ok('test' in n && n.test != null)
  assert.equal(n.test.unplaced.has('board'), false)
  assert.ok('test' in b && b.test != null)
  assert.equal(b.test.unplaced.has('board'), false)
  const explicit = caseCandidate(index, { board: 'normal' }, 'two', 'dual').choice
  assert.equal(explicit.caseProfile, 'dual')
  assert.ok(evaluate(index, explicit).unplaced.has('board'))
  const stale = evaluate(index, { ...explicit, caseProfile: 'gone' })
  assert.ok(stale.v.chassis?.activeProfile != null)
  assert.equal(stale.v.chassis.activeProfile.id, 'dual')
  assert.ok(stale.issues.some((i: { label: string }) => i.label === '安装模式已失效'))
})

test('distinct layout examples appear once and route to the same motherboard and card', () => {
  const { index } = fixture()
  const all = availablePlans(index).filter((p) => 'caseSample' in p && p.caseSample)
  assert.equal(all.length, 2)
  assert.equal(required(exampleFor(index, 'two')).board, 'rear')
  assert.equal(required(exampleFor(index, 'two', undefined, 'tower')).board, 'normal')
  assert.equal(exampleFor(index, 'two', undefined, 'gone'), undefined)
  for (const entry of all)
    assert.deepEqual(entry.config, exampleFor(index, 'two', undefined, entry.config.caseProfile))
  assert.deepEqual(hardware(index, 'zephyr-rtx-4070-itx', 'gpu').info.size, [172, 123, 42])
  assert.equal(hardware(index, 'axp120-x67', 'cooler').info.size[2], 67)
})

test('small changes to a PSU bracket can displace a fixed shield before reaching the board', () => {
  const { index } = fixture()
  const shell = hardware(index, 'two', 'chassis').info
  const info = hardware(index, 'rear', 'board').info
  info.mount = {
    width: 170,
    height: 170,
    thickness: 1.6,
    holes: [[0, 0]],
    outliers: [{ id: 'shield', min: xyz(-2, -150, 0), max: xyz(1, 3.72, 35) }],
  }
  required(shell.mounts).psu = {
    at: xyz(8, 147.09, 0),
    into: xyz(1, 0, 0),
    across: xyz(0, 0, 1),
    positions: [0, 2, 4].map((dy) => ({ id: 'shift' + dy, label: String(dy), offset: xyz(0, -dy, 0) })),
  }
  const build = (dy: number) =>
    evaluate(index, { board: 'rear', chassis: 'two', psu: 'sf750', psuMount: 'shift' + dy })
  const clear = build(0)
  assert.ok(clear.fit.case != null)
  assert.equal(clear.fit.case.psuGap, 1.62)
  assert.equal(clear.unplaced.has('psu'), false)
  for (const [shift, depth] of [
    [2, 0.38],
    [4, 2.38],
  ] as const) {
    const blocked = build(shift)
    assert.ok(blocked.fit.case?.boardPsuGap != null)
    assert.ok(blocked.fit.case.boardPsuGap > 1)
    assert.equal(blocked.fit.case.nearestPart, 'shield')
    assert.equal(blocked.fit.case.psuOverlap, depth)
    assert.ok(blocked.unplaced.has('psu'))
    assert.ok(!blocked.unplaced.has('board'))
  }
  assert.equal(required(build(0).fit.case).psuOverlap, undefined)
})

test('a long socket through a tray cutout does not mask another measured close fit', () => {
  const { index } = fixture()
  const shell = hardware(index, 'two', 'chassis')
  const board = hardware(index, 'rear', 'board')
  assert.ok(board?.product != null)
  board.product._bundle = { source: 'test', version: '1.0.0' }
  board.info.mount = {
    width: 170,
    height: 170,
    thickness: 1.6,
    holes: [[0, 0]],
    outliers: [
      { id: 'PEG', min: xyz(0, -10, -16), max: xyz(90, 0, -1) },
      { id: 'M2', min: xyz(70, -100, -5.51), max: xyz(90, -60, -1) },
    ],
  }
  assert.ok(shell != null)
  assert.ok(shell.info.mounts)
  shell.info.mounts.board.owner = 'tray'
  shell.info.mounts.board.trayZ = 0
  const points = { trayPoint: xyz(0, 0, 0), partPoint: xyz(0, 0, 0) }
  const sample = {
    source: 'partscope:rear@1.0.0',
    near: [
      { ...points, frame: 'tray', part: 'removed', gap: 0 },
      { ...points, frame: 'tray', part: 'M2', gap: 0.49 },
      { ...points, frame: 'other', part: 'PEG', gap: 0 },
    ],
  }
  assert.ok(shell.product != null)
  shell.product.trayChecks = { 'dual/rear': sample }
  const run = () => evaluate(index, { board: 'rear', chassis: 'two' }).fit.case
  assert.equal(required(run()?.traySurface).part, 'M2')
  assert.equal(required(run()?.traySurface).gap, 0.49)
  sample.source += '-stale'
  assert.equal(required(run()).traySurface, undefined)
})

test('a closed side panel caps the rated height from the installed IHS in the active profile', () => {
  const { direct } = fixture()
  const board = {
    w: 170,
    h: 170,
    shape: 'Mini-ITX',
    socket: 'AM5',
    mount: { outliers: [], cpu: { id: 'AM5', min: xyz(52, -105, 0.04), max: xyz(103, -52.5, 4.81) } },
    rules: { frame: { contactOffset: -1.35 } },
  }
  const trial = (height: number, wall: number, known = true, fanZ?: number | null) => {
    const fans =
      typeof fanZ === 'number'
        ? [
            {
              id: 'side',
              label: 'Side',
              owner: 'side',
              at: xyz(86, 28, fanZ),
              into: xyz(0, 0, -1),
              size: 120,
              maxThickness: 28,
              installed: [],
            },
          ]
        : []
    const chassis = {
      ...direct,
      sideInnerZ: { negative: -75, positive: wall },
      mounts: { ...direct.mounts, fans },
      fanSizes: fans.map((f) => f.size),
    }
    const cpu = { socket: 'AM5', ...(known && { contactZ: -2.888, ihsZ: 2.876 }) }
    const cooler = { sockets: ['AM5'], height, size: xyz(100, 100, height) }
    const rows = sampleInventory([
      { id: 'box', name: 'Box', type: 7, chassis },
      { id: 'normal', name: 'Normal', type: 0, rig: { info: board } },
      { id: 'cpu', name: 'CPU', type: 1, rig: { info: cpu } },
      { id: 'tower', name: 'Tower', type: 8, rig: { info: cooler } },
      { id: 'fan', name: 'Fan', type: 5, rig: { info: { diameter: 120, pitch: 105, thickness: 25 } } },
    ])
    return evaluate(
      rows,
      sanitize({
        chassis: 'box',
        board: 'normal',
        cpu: 'cpu',
        cooler: 'tower',
        ...(fanZ === undefined ? {} : { fan: 'fan', fanSlot: 'side' }),
      }),
    )
  }
  const nominal = trial(135, 148.906)
  assert.equal(nominal.fit.airMargin, -1.32)
  assert.ok(nominal.fit.case != null)
  assert.equal(nominal.fit.case.airLimit, 133.68)
  assert.ok(nominal.unplaced.has('cooler'))
  const short = trial(110, 148.906)
  assert.equal(short.fit.airMargin, 23.68)
  assert.ok(!short.unplaced.has('cooler'))
  assert.equal(trial(135, 155).fit.airMargin, 0)
  assert.equal(trial(135, 148.906, false).fit.airMargin, 0)
  // A rear fan can project onto the IHS without limiting the CPU side.
  const rear = trial(110, 148.906, true, -35)
  assert.ok(rear.fit.case != null)
  assert.equal(rear.fit.case.fans.length, 1)
  assert.ok(short.fit.case != null)
  assert.equal(rear.fit.case.airLimit, short.fit.case.airLimit)
  assert.equal(required(trial(110, 148.906, true, 136).fit.case).airLimit, 95.78)
  assert.match(JSON.stringify(trial(110, 148.906, true, null).issues), /此机箱没有独立风扇安装位/)
})

test('fixed and moving panel leads follow their owners without accumulating profile rotations', () => {
  const { rear } = fixture()
  const lead = {
    type: 'panel' as const,
    source: 'https://example.org/panel',
    owner: 'front',
    at: xyz(2, 3, 4),
    axis: xyz(1, 0, 0),
    fixed: [xyz(1, 3, 4), xyz(2, 3, 4)],
  }
  const plain = {
    sku: 'Trial',
    url: 'https://example.org/edition',
    base: 'standard',
    front: 'front',
    id: 'a',
    label: 'A',
    finish: 'black',
    dimensions: xyz(300, 260, 220),
    hide: [],
  }
  const next = {
    ...plain,
    id: 'b',
    frontIO: [lead, { ...lead, owner: 'brace' }, { ...lead, owner: undefined }],
  }
  const h = { ...rear, editions: { version: 1 as const, default: 'a', options: [plain, next] } }
  const tailored = {
    ...h,
    profiles: {
      ...h.profiles,
      options: h.profiles.options.map((o) => ({ ...o, example: { caseEdition: 'b' } })),
    },
  }
  assert.equal(required(selectCaseProfile(tailored, 'dual').activeEdition).id, 'b')
  assert.equal(required(selectCaseProfile(tailored, 'dual', 'a').activeEdition).id, 'a')
  assert.equal(required(selectCaseProfile(tailored, 'dual', undefined, 'black').activeEdition).id, 'a')
  const rotated = selectCaseProfile(h, 'dual', 'b')
  const clean = (p: number[]) => p.map((n) => Number(n.toFixed(4)))
  assert.ok(rotated.frontIO != null)
  assert.deepEqual(clean(required(rotated.frontIO[0]).at), [2, -3, -4])
  assert.deepEqual(clean(required(rotated.frontIO[1]).at), [-3, -7, -14])
  assert.deepEqual(clean(required(rotated.frontIO[1]).axis), [0, -1, 0])
  assert.deepEqual(required(rotated.frontIO[1]?.fixed).at(-1), required(rotated.frontIO[1]).at)
  assert.deepEqual(required(rotated.frontIO[2]).at, lead.at)
  assert.deepEqual(required(selectCaseProfile(rotated, 'tower', 'b').frontIO?.[0]).at, lead.at)
})

test('switching a case edition keeps the mount profile and restores the previous fan slots', async () => {
  const { rear } = fixture()
  const { changeCaseEdition, caseEditions } = await import('@partscope/fit/case-profiles')
  const plain = {
    sku: 'Trial',
    url: 'https://example.org/edition',
    base: 'standard',
    front: 'front',
    id: 'silver',
    label: 'Silver',
    finish: 'silver',
    dimensions: xyz(280, 325, 191),
    hide: ['black-cover'],
  }
  const wood = {
    ...plain,
    id: 'wood',
    label: 'Wood',
    finish: 'black',
    hide: ['silver-cover'],
    disabledFans: ['front'],
    maxGpu: rear.maxGpu - 1,
  }
  const shell = {
    ...rear,
    mounts: { ...rear.mounts, fans: [fanMount('front'), fanMount('rear')] },
    editions: { version: 1 as const, default: 'silver', options: [plain, wood] },
  }
  const original = JSON.stringify(shell)
  const draft = { chassis: 'dual-case', caseProfile: 'dual' }
  const selected = changeCaseEdition(draft, shell, 'wood')
  const restored = decode(encode(selected).split('/').at(-1))
  assert.ok(restored != null)
  assert.equal(restored.caseEdition, 'wood')
  assert.equal(restored.caseProfile, 'dual')
  assert.ok(restored.finishes != null)
  assert.equal(restored.finishes.chassis, 'black')
  const one = selectCaseProfile(shell, 'dual', restored.caseEdition)
  assert.equal(one.maxGpu, shell.maxGpu - 1)
  const deeper = {
    ...shell,
    editions: { ...shell.editions, options: [plain, { ...wood, maxGpu: shell.maxGpu + 10 }] },
  }
  assert.equal(selectCaseProfile(deeper, 'dual', 'wood').maxGpu, shell.maxGpu)
  assert.deepEqual(profileHidden(one), new Set(['tower-tray', 'silver-cover']))
  assert.ok(one.mounts != null)
  assert.deepEqual(one.mounts.fans, [fanMount('rear')])
  const two = selectCaseProfile(one, 'dual', 'silver')
  assert.equal(two.maxGpu, shell.maxGpu)
  assert.ok(two.mounts != null)
  assert.deepEqual(two.mounts.fans, shell.mounts.fans)
  assert.deepEqual(profileHidden(two), new Set(['tower-tray', 'black-cover']))
  assert.equal(changeCaseEdition(selected, shell, 'typo'), selected)
  assert.deepEqual(caseEditions({ ...shell, editions: { ...shell.editions, options: [plain, plain] } }), [])
  assert.equal(JSON.stringify(shell), original)
})

test('a keyed layout checks the exact board, PSU, each card and the installed DIMM height', () => {
  const { index } = fixture()
  const shell = hardware(index, 'two', 'chassis').info
  const front = required(caseProfile(shell, 'tower')?.spec)
  const config = {
    board: 'normal',
    chassis: 'two',
    caseProfile: 'tower',
    psu: 'sf750',
    memory: 'rd5',
    gpu: 'zephyr-rtx-4070-itx',
  }
  const height = hardware(index, config.memory, 'memory').info.height
  const inspect = () => evaluate(index, config)
  front.gpuSupport = ['Another card']
  const blocked = (r: ReturnType<typeof evaluate>) =>
    r.issues.filter((i: { text: string }) => i.text.startsWith('此布局仅支持以下型号。'))
  assert.deepEqual(blocked(inspect()), [])
  front.modelLimits = {
    board: { ids: ['normal'], label: 'Matched board' },
    psu: { ids: ['sf750'], label: 'Matched PSU' },
    gpu: { ids: [config.gpu], label: 'Matched GPU' },
    maxMemoryHeight: height,
  }
  const ok = inspect()
  assert.deepEqual(blocked(ok), [])
  assert.ok(!ok.issues.some((i: { label: string }) => i.label === '内存超过机箱限高'))
  const mixed = evaluate(index, sanitize({ ...config, gpus: [['g1', '5070fe', 'PEG']] }))
  assert.ok(mixed.unplaced.has('gpu@g1'))
  assert.equal(blocked(mixed).length, 1)
  assert.ok(required(blocked(mixed)[0]).text.includes('Matched GPU'))
  assert.equal(required(caseProfile(shell, 'dual')).spec, undefined)
  for (const key of ['board', 'psu', 'gpu'] as const) required(front.modelLimits[key]).ids = ['unavailable']
  front.modelLimits.maxMemoryHeight = height - 0.1
  const restored = evaluate(index, required(decode(encode(config).split('/').at(-1))))
  assert.equal(blocked(restored).length, 3)
  for (const key of ['board', 'gpu', 'psu', 'memory']) assert.ok(restored.unplaced.has(key), key)
  assert.ok(restored.issues.some((i: { label: string }) => i.label === '内存超过机箱限高'))
  assert.deepEqual(blocked(evaluate(index, { ...config, caseProfile: 'dual' })), [])
})

test('a standalone rotated shell and a real hinged stand keep independent axes', async () => {
  const { fitToWorld } = await import('@partscope/fit/case-profiles')
  const { direct } = fixture()
  const rotated = { ...direct, revision: 'Upright', rotation: xyz(0, 0, -90) }
  const view = selectCaseProfile(rotated)
  assert.ok(view.activeProfile != null)
  assert.deepEqual(view.activeProfile.rotation, rotated.rotation)
  const example = { board: 'normal', chassis: 'solo' }
  const solo = sampleInventory([
    { id: 'solo', name: 'Upright', type: 7, chassis: rotated, rig: { example } },
    { id: 'normal', name: 'Front board', type: 0, rig: { info: { shape: 'Mini-ITX' } } },
  ])
  assert.equal(required(exampleFor(solo, 'solo')).caseProfile, 'standard')
  assert.equal(availablePlans(solo).filter((p) => 'caseSample' in p && p.caseSample).length, 1)
  const origin = fitToWorld(view).clone().multiply(profileBasis(view))
  assert.ok(Math.abs(origin.elements[0] - 1) < 1e-8)
  const { index } = fixture()
  const h = hardware(index, 'two', 'chassis').info
  required(caseProfile(h, 'tower')).worldRotation = [0, 0, 17.5]
  const c = selectCaseProfile(h, 'tower')
  assert.ok(Math.abs(fitToWorld(c).elements[0] - Math.cos((17.5 * Math.PI) / 180)) < 1e-8)
  assert.equal(profileBasis(c).elements[0], 1)
})

test('a DC-powered integrated chassis has no GPU window or internal PSU bay', () => {
  const { index } = fixture()
  const front = required(caseProfile(hardware(index, 'two', 'chassis').info, 'tower')?.spec)
  Object.assign(front, { maxGpu: 0, gpuD: 0, gpuH: 0, maxPsu: 0, power: ['DC'] })
  front.mounts = structuredClone(front.mounts)
  front.mounts.gpu = { slots: 0 }
  front.mounts.psu.external = true
  const core = { board: 'normal', chassis: 'two', caseProfile: 'tower' }
  const empty = evaluate(index, core)
  assert.ok(!empty.missing.includes('psu'))
  const wrong = evaluate(
    index,
    sanitize({
      ...core,
      psu: 'sf750',
      gpu: 'zephyr-rtx-4070-itx',
      gpus: [['g1', '5070fe', 'PEG']],
    }),
  )
  for (const k of ['psu', 'gpu', 'gpu@g1']) assert.ok(wrong.unplaced.has(k), k)
  assert.ok(wrong.fit.case != null)
  assert.equal(wrong.fit.case.gpus.length, 0)
  assert.ok(!wrong.fit.case.psu)
  assert.ok(wrong.issues.some((i: { label: string }) => i.label === '机箱使用外置直流电源'))
  assert.ok(wrong.issues.some((i: { label: string }) => i.label.includes('机箱没有独立显卡槽位')))
  assert.ok(evaluate(index, { ...core, caseProfile: 'dual' }).missing.includes('psu'))
})
