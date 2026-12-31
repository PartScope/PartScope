import assert from 'node:assert/strict'
import test from 'node:test'

// Like an installed package, this fixture carries two real mount sets and
// only data. There is no dependency on the user's library or product names.
const fit = (name: string) => import('@partscope/fit/' + name)
const {
  caseProfile,
  caseProfiles,
  profileBasis,
  profileHidden,
  profileMatrices,
  selectCaseProfile,
  changeCaseProfile,
} = await fit('case-profiles')
const { inventory, availablePlans, exampleFor } = await fit('inventory')
const { caseCandidate, evaluate, sanitize, encode, decode, replace } = await fit('selection')
const { caseMatrices, plan } = await fit('placement')
const { parkedHardware } = await fit('case-fit')

function fixture() {
  const mounts = {
    board: { at: [10, 110, 6], holes: [[10, 110, 4.4]] },
    gpu: { at: [8, 100, -3], slots: 2, covers: [['rear1'], ['rear2']] },
    fans: [],
    psu: { at: [20, 50, -25], into: [1, 0, 0], across: [0, 0, 1] },
  }
  const direct = {
    layout: 'direct',
    center: [120, 0, 0],
    size: [300, 260, 220],
    sideInnerZ: { negative: -75, positive: 100 },
    formats: ['Mini-ITX'],
    maxGpu: 192,
    gpuH: 133,
    gpuD: 45,
    maxAir: 135,
    power: ['SFX'],
    maxPsu: 140,
    fanSizes: [],
    groups: { sideBracket: [] },
    mounts,
  }
  const rear = {
    ...direct,
    layout: 'bkb',
    maxAir: 81,
    maxGpu: 204,
    gpuD: 54,
    mounts: {
      ...mounts,
      gpu: {
        ...mounts.gpu,
        rearDirect: {
          at: [97, 100, -6],
          along: [1, 0, 0],
          up: [0, -1, 0],
          frontSlots: 1,
          frontCovers: [['front1']],
          frontLowProfile: true,
          frontMaxLength: 205,
        },
      },
    },
    profiles: {
      version: 1,
      default: 'dual',
      options: [
        {
          id: 'dual',
          label: 'Two faces',
          rotation: [180, 0, 0],
          hide: ['tower-tray'],
          moves: [{ ids: ['brace'], rotation: [0, 0, 90], translation: [0, 5, 10] }],
        },
        {
          id: 'tower',
          label: 'Tower',
          rotation: [0, 0, 0],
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
    rules: { frame: { seats: { PEG: { at: [87, 162, 4] } } } },
  }
  const board = {
    ...normal,
    pegMount: { kind: 'rear-direct', along: [1, 0, 0], up: [0, -1, 0] },
    rules: { frame: { seats: { PEG: { at: [87, 10, -12] } } } },
  }
  const index = inventory([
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
  assert.equal(caseProfile(rear, 'missing').id, 'dual')
  const first = selectCaseProfile(rear)
  const second = selectCaseProfile({ ...first }, 'tower')
  assert.equal(second.layout, 'direct')
  assert.equal(second.maxAir, 135)
  assert.equal(second.mounts.gpu.rearDirect, undefined)
  assert.equal(second.activeProfile.spec, undefined)
  assert.equal(profileMatrices(second).size, 0)
  const returned = selectCaseProfile({ ...second }, 'dual')
  assert.equal(returned.layout, 'bkb')
  assert.equal(returned.maxAir, 81)
  assert.deepEqual(profileHidden(returned), new Set(['tower-tray']))
  assert.deepEqual(parkedHardware(second), new Set(['front1']))
  assert.equal(JSON.stringify(rear), saved)
  assert.deepEqual(caseProfiles({ ...rear, profiles: { ...rear.profiles, version: 99 } }), [])
  const [a] = rear.profiles.options
  assert.deepEqual(caseProfiles({ ...rear, profiles: { ...rear.profiles, options: [a, a] } }), [])
})

test('physical pose, solver settings and inverse display rotation compose exactly once', () => {
  const { index } = fixture()
  const config = { chassis: 'two', caseProfile: 'dual' }
  const result = evaluate(index, config)
  const c = result.fit.case,
    h = result.v.chassis
  const pose = plan(result, { chassis: {} }, config).plan.chassis[0]
  const physical = pose.center.clone().set(3, 0, 1)
  const located = physical.clone().applyMatrix4(profileMatrices(h).get('brace'))
  assert.ok(located.distanceTo(pose.center.clone().set(0, 8, 11)) < 1e-8)
  c.powerMount = { move: ['brace'], offset: [0, 2, 4] }
  const placed = physical.clone().applyQuaternion(pose.rot).applyMatrix4(caseMatrices(c).get('brace'))
  assert.ok(placed.distanceTo(pose.center.clone().set(0, -6, -7)) < 1e-8)
  const alreadyFitted = located
    .clone()
    .applyMatrix4(profileBasis(h))
    .applyMatrix4(caseMatrices(c, new Set(), false).get('brace'))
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
    hubOffset: [4, 0, 0],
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
  assert.equal(copy.caseProfile, 'tower')
  assert.equal(copy.finishes.chassis, 'white')
  assert.equal(copy.driveSlot, 'M2_1')
  assert.equal(copy.fans[0].slot, 'front')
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
  assert.equal(n.test.unplaced.has('board'), false)
  assert.equal(b.test.unplaced.has('board'), false)
  const explicit = caseCandidate(index, { board: 'normal' }, 'two', 'dual').choice
  assert.equal(explicit.caseProfile, 'dual')
  assert.ok(evaluate(index, explicit).unplaced.has('board'))
  const stale = evaluate(index, { ...explicit, caseProfile: 'gone' })
  assert.equal(stale.v.chassis.activeProfile.id, 'dual')
  assert.ok(stale.issues.some((i: { label: string }) => i.label === '安装模式已失效'))
})

test('distinct layout examples appear once and route to the same motherboard and card', () => {
  const { index } = fixture()
  const all = availablePlans(index).filter((p: { caseSample: boolean }) => p.caseSample)
  assert.equal(all.length, 2)
  assert.equal(exampleFor(index, 'two').board, 'rear')
  assert.equal(exampleFor(index, 'two', undefined, 'tower').board, 'normal')
  assert.equal(exampleFor(index, 'two', undefined, 'gone'), undefined)
  for (const entry of all)
    assert.deepEqual(entry.config, exampleFor(index, 'two', undefined, entry.config.caseProfile))
  assert.deepEqual(index.lookup.get('zephyr-rtx-4070-itx').info.size, [172, 123, 42])
  assert.equal(index.lookup.get('axp120-x67').info.size[2], 67)
})

test('small changes to a PSU bracket can displace a fixed shield before reaching the board', () => {
  const { index } = fixture()
  const shell = index.lookup.get('two').info
  const info = index.lookup.get('rear').info
  info.mount = {
    width: 170,
    height: 170,
    thickness: 1.6,
    holes: [[0, 0]],
    outliers: [{ id: 'shield', min: [-2, -150, 0], max: [1, 3.72, 35] }],
  }
  shell.mounts.psu = {
    at: [8, 147.09, 0],
    into: [1, 0, 0],
    across: [0, 0, 1],
    positions: [0, 2, 4].map((dy) => ({ id: 'shift' + dy, label: String(dy), offset: [0, -dy, 0] })),
  }
  const build = (dy: number) =>
    evaluate(index, { board: 'rear', chassis: 'two', psu: 'sf750', psuMount: 'shift' + dy })
  const clear = build(0)
  assert.equal(clear.fit.case.psuGap, 1.62)
  assert.equal(clear.unplaced.has('psu'), false)
  for (const [shift, depth] of [
    [2, 0.38],
    [4, 2.38],
  ] as const) {
    const blocked = build(shift)
    assert.ok(blocked.fit.case.boardPsuGap > 1)
    assert.equal(blocked.fit.case.nearestPart, 'shield')
    assert.equal(blocked.fit.case.psuOverlap, depth)
    assert.ok(blocked.unplaced.has('psu'))
    assert.ok(!blocked.unplaced.has('board'))
  }
  assert.equal(build(0).fit.case.psuOverlap, undefined)
})

test('a long socket through a tray cutout does not mask another measured close fit', () => {
  const { index } = fixture()
  const shell = index.lookup.get('two')
  const board = index.lookup.get('rear')
  board.product._bundle = { version: '1.0.0' }
  board.info.mount = {
    width: 170,
    height: 170,
    thickness: 1.6,
    holes: [[0, 0]],
    outliers: [
      { id: 'PEG', min: [0, -10, -16], max: [90, 0, -1] },
      { id: 'M2', min: [70, -100, -5.51], max: [90, -60, -1] },
    ],
  }
  shell.info.mounts.board.owner = 'tray'
  shell.info.mounts.board.trayZ = 0
  const sample = {
    source: 'partscope:rear@1.0.0',
    near: [
      { frame: 'tray', part: 'removed', gap: 0 },
      { frame: 'tray', part: 'M2', gap: 0.49 },
      { frame: 'other', part: 'PEG', gap: 0 },
    ],
  }
  shell.product.trayChecks = { 'dual/rear': sample }
  const run = () => evaluate(index, { board: 'rear', chassis: 'two' }).fit.case
  assert.equal(run().traySurface.part, 'M2')
  assert.equal(run().traySurface.gap, 0.49)
  sample.source += '-stale'
  assert.equal(run().traySurface, undefined)
})

test('a closed side panel caps the rated height from the installed IHS in the active profile', () => {
  const { direct } = fixture()
  const board = {
    w: 170,
    h: 170,
    shape: 'Mini-ITX',
    socket: 'AM5',
    mount: { outliers: [], cpu: { id: 'AM5', min: [52, -105, 0.04], max: [103, -52.5, 4.81] } },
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
              at: [86, 28, fanZ],
              into: [0, 0, -1],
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
    const cooler = { sockets: ['AM5'], height, size: [100, 100, height] }
    const rows = inventory([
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
  assert.equal(nominal.fit.case.airLimit, 133.68)
  assert.ok(nominal.unplaced.has('cooler'))
  const short = trial(110, 148.906)
  assert.equal(short.fit.airMargin, 23.68)
  assert.ok(!short.unplaced.has('cooler'))
  assert.equal(trial(135, 155).fit.airMargin, 0)
  assert.equal(trial(135, 148.906, false).fit.airMargin, 0)
  // A rear fan can project onto the IHS without limiting the CPU side.
  const rear = trial(110, 148.906, true, -35)
  assert.equal(rear.fit.case.fans.length, 1)
  assert.equal(rear.fit.case.airLimit, short.fit.case.airLimit)
  assert.equal(trial(110, 148.906, true, 136).fit.case.airLimit, 95.78)
  assert.match(JSON.stringify(trial(110, 148.906, true, null).issues), /此机箱没有独立风扇安装位/)
})

test('fixed and moving panel leads follow their owners without accumulating profile rotations', () => {
  const { rear } = fixture()
  const lead = {
    owner: 'front',
    at: [2, 3, 4],
    axis: [1, 0, 0],
    fixed: [
      [1, 3, 4],
      [2, 3, 4],
    ],
  }
  const plain = { id: 'a', label: 'A', finish: 'black', dimensions: [300, 260, 220], hide: [] }
  const next = {
    ...plain,
    id: 'b',
    frontIO: [lead, { ...lead, owner: 'brace' }, { ...lead, owner: undefined }],
  }
  const h = { ...rear, editions: { version: 1, default: 'a', options: [plain, next] } }
  const tailored = {
    ...h,
    profiles: {
      ...h.profiles,
      options: h.profiles.options.map((o) => ({ ...o, example: { caseEdition: 'b' } })),
    },
  }
  assert.equal(selectCaseProfile(tailored, 'dual').activeEdition.id, 'b')
  assert.equal(selectCaseProfile(tailored, 'dual', 'a').activeEdition.id, 'a')
  assert.equal(selectCaseProfile(tailored, 'dual', undefined, 'black').activeEdition.id, 'a')
  const rotated = selectCaseProfile(h, 'dual', 'b')
  const clean = (p: number[]) => p.map((n) => Number(n.toFixed(4)))
  assert.deepEqual(clean(rotated.frontIO[0].at), [2, -3, -4])
  assert.deepEqual(clean(rotated.frontIO[1].at), [-3, -7, -14])
  assert.deepEqual(clean(rotated.frontIO[1].axis), [0, -1, 0])
  assert.deepEqual(rotated.frontIO[1].fixed.at(-1), rotated.frontIO[1].at)
  assert.deepEqual(rotated.frontIO[2].at, lead.at)
  assert.deepEqual(selectCaseProfile(rotated, 'tower', 'b').frontIO[0].at, lead.at)
})

test('switching a case edition keeps the mount profile and restores the previous fan slots', async () => {
  const { rear } = fixture()
  const { changeCaseEdition, caseEditions } = await fit('case-profiles')
  const plain = {
    id: 'silver',
    label: 'Silver',
    finish: 'silver',
    dimensions: [280, 325, 191],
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
    mounts: { ...rear.mounts, fans: [{ id: 'front' }, { id: 'rear' }] },
    editions: { version: 1, default: 'silver', options: [plain, wood] },
  }
  const original = JSON.stringify(shell)
  const draft = { chassis: 'dual-case', caseProfile: 'dual' }
  const selected = changeCaseEdition(draft, shell, 'wood')
  const restored = decode(encode(selected).split('/').at(-1))
  assert.equal(restored.caseEdition, 'wood')
  assert.equal(restored.caseProfile, 'dual')
  assert.equal(restored.finishes.chassis, 'black')
  const one = selectCaseProfile(shell, 'dual', restored.caseEdition)
  assert.equal(one.maxGpu, shell.maxGpu - 1)
  const deeper = {
    ...shell,
    editions: { ...shell.editions, options: [plain, { ...wood, maxGpu: shell.maxGpu + 10 }] },
  }
  assert.equal(selectCaseProfile(deeper, 'dual', 'wood').maxGpu, shell.maxGpu)
  assert.deepEqual(profileHidden(one), new Set(['tower-tray', 'silver-cover']))
  assert.deepEqual(one.mounts.fans, [{ id: 'rear' }])
  const two = selectCaseProfile(one, 'dual', 'silver')
  assert.equal(two.maxGpu, shell.maxGpu)
  assert.deepEqual(two.mounts.fans, shell.mounts.fans)
  assert.deepEqual(profileHidden(two), new Set(['tower-tray', 'black-cover']))
  assert.equal(changeCaseEdition(selected, shell, 'typo'), selected)
  assert.deepEqual(caseEditions({ ...shell, editions: { ...shell.editions, options: [plain, plain] } }), [])
  assert.equal(JSON.stringify(shell), original)
})

test('a keyed layout checks the exact board, PSU, each card and the installed DIMM height', () => {
  const { index } = fixture()
  const shell = index.lookup.get('two').info
  const front = caseProfile(shell, 'tower').spec
  const config = {
    board: 'normal',
    chassis: 'two',
    caseProfile: 'tower',
    psu: 'sf750',
    memory: 'rd5',
    gpu: 'zephyr-rtx-4070-itx',
  }
  const height = index.lookup.get(config.memory).info.height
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
  const mixed = evaluate(index, { ...config, gpus: [['g1', '5070fe', 'PEG']] })
  assert.ok(mixed.unplaced.has('gpu@g1'))
  assert.equal(blocked(mixed).length, 1)
  assert.ok(blocked(mixed)[0].text.includes('Matched GPU'))
  assert.equal(caseProfile(shell, 'dual').spec, undefined)
  for (const key of ['board', 'psu', 'gpu']) front.modelLimits[key].ids = ['unavailable']
  front.modelLimits.maxMemoryHeight = height - 0.1
  const restored = evaluate(index, decode(encode(config).split('/').at(-1)))
  assert.equal(blocked(restored).length, 3)
  for (const key of ['board', 'gpu', 'psu', 'memory']) assert.ok(restored.unplaced.has(key), key)
  assert.ok(restored.issues.some((i: { label: string }) => i.label === '内存超过机箱限高'))
  assert.deepEqual(blocked(evaluate(index, { ...config, caseProfile: 'dual' })), [])
})

test('a standalone rotated shell and a real hinged stand keep independent axes', async () => {
  const { fitToWorld } = await fit('case-profiles')
  const { direct } = fixture()
  const rotated = { ...direct, revision: 'Upright', rotation: [0, 0, -90] }
  const view = selectCaseProfile(rotated)
  assert.deepEqual(view.activeProfile.rotation, rotated.rotation)
  const example = { board: 'normal', chassis: 'solo' }
  const solo = inventory([
    { id: 'solo', name: 'Upright', type: 7, chassis: rotated, rig: { example } },
    { id: 'normal', name: 'Front board', type: 0, rig: { info: { shape: 'Mini-ITX' } } },
  ])
  assert.equal(exampleFor(solo, 'solo').caseProfile, 'standard')
  assert.equal(availablePlans(solo).filter((p: { caseSample: boolean }) => p.caseSample).length, 1)
  const origin = fitToWorld(view).clone().multiply(profileBasis(view))
  assert.ok(Math.abs(origin.elements[0] - 1) < 1e-8)
  const { index } = fixture()
  const h = index.lookup.get('two').info
  caseProfile(h, 'tower').worldRotation = [0, 0, 17.5]
  const c = selectCaseProfile(h, 'tower')
  assert.ok(Math.abs(fitToWorld(c).elements[0] - Math.cos((17.5 * Math.PI) / 180)) < 1e-8)
  assert.equal(profileBasis(c).elements[0], 1)
})

test('a DC-powered integrated chassis has no GPU window or internal PSU bay', () => {
  const { index } = fixture()
  const front = caseProfile(index.lookup.get('two').info, 'tower').spec
  Object.assign(front, { maxGpu: 0, gpuD: 0, gpuH: 0, maxPsu: 0, power: ['DC'] })
  front.mounts = structuredClone(front.mounts)
  front.mounts.gpu = { slots: 0 }
  front.mounts.psu.external = true
  const core = { board: 'normal', chassis: 'two', caseProfile: 'tower' }
  const empty = evaluate(index, core)
  assert.ok(!empty.missing.includes('psu'))
  const wrong = evaluate(index, {
    ...core,
    psu: 'sf750',
    gpu: 'zephyr-rtx-4070-itx',
    gpus: [['g1', '5070fe', 'PEG']],
  })
  for (const k of ['psu', 'gpu', 'gpu@g1']) assert.ok(wrong.unplaced.has(k), k)
  assert.equal(wrong.fit.case.gpus.length, 0)
  assert.ok(!wrong.fit.case.psu)
  assert.ok(wrong.issues.some((i: { label: string }) => i.label === '机箱使用外置直流电源'))
  assert.ok(wrong.issues.some((i: { label: string }) => i.label.includes('机箱没有独立显卡槽位')))
  assert.ok(evaluate(index, { ...core, caseProfile: 'dual' }).missing.includes('psu'))
})
