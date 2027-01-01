import type { StageItem } from '../../../packages/renderer/src/studio/types.ts'
import type { IndexedProduct } from '../src/platform/products.ts'
import { chassis as baseChassis, product as baseProduct, fitState, caseFit } from './fixtures/hardware.ts'
import { recipeLoop } from '@partscope/fit/recipe-loop'
import type {
  MountedChassis,
  ChassisInfo,
  AtlasScene,
  ModelComponent,
  AtlasAssembly,
} from '@partscope/fit/types'
import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, Vector3 } from 'three'
import { exampleFor, inventory } from '@partscope/fit/inventory'
import { insertAt, validLoop } from '@partscope/fit/cooling'
import { replacedFans, radiatorPose } from '@partscope/fit/liquid'
import { caseCandidate, decode, encode } from '@partscope/fit/selection'
import {
  atlasProfile,
  buildPath,
  buildRoute,
  catalogProfileId,
  catalogShellOff,
} from '../src/features/atlas/case-profile.ts'
import { caseView } from '@partscope/renderer/boards/case-view'
import { bindCasePose } from '@partscope/renderer/studio/case-pose'

test('shell share links preserve finish and mode without changing the case profile', () => {
  for (const finish of ['', 'onyx']) {
    const path = buildPath('add', 'addon', finish, null, true)
    assert.equal(path, '#build/add/addon/' + finish + '/shell/off')
    assert.deepEqual(buildRoute(...path.split('/').slice(1)), {
      area: 'build',
      id: 'add',
      tab: 'addon',
      ...(finish ? { finish } : {}),
      bare: true,
    })
    assert.equal(catalogShellOff('#addon/shell/off' + (finish ? '/finish/' + finish : '')), true)
  }
  for (const hash of ['#addon/shell', '#addon/shell/on', '#addon/shell/off/invalid', '#addon'])
    assert.equal(catalogShellOff(hash), false)
  assert.equal(buildPath('add', 'addon'), '#build/add/addon')
  assert.equal(buildRoute('add', 'addon', '', 'shell', 'on').bare, undefined)
  assert.equal(buildRoute('case', 'tower', '', 'shell', 'off').bare, undefined)
})

const fixture = () => {
  const base = baseChassis()
  const parts = new Map<string, ModelComponent>(
    ['panel', 'rear', 'front', 'tray'].map((id) => [id, { id, center: [125, 70, 5], size: [10, 30, 5] }]),
  )
  const groups: MountedChassis['groups'] = {
    open: ['panel'],
    frame: ['panel', 'rear'],
    top: ['rear', 'front'],
    bottom: [],
    front: [],
    rearBracket: [],
    power: [],
    looseCable: [],
    sideBracket: [],
    back: [],
  }
  const mounts: MountedChassis['mounts'] = {
    fans: [],
    board: { ...base.mounts.board, owner: 'tray' },
    gpu: {
      owner: 'rear',
      at: [0, 0, 0],
      slots: 2,
      rearDirect: { at: [0, 0, 0], along: [1, 0, 0], up: [0, -1, 0], frontSlots: 1 },
    },
    psu: { ...base.mounts.psu, owner: 'tray' },
  }
  const spec: MountedChassis = {
    ...base,
    layout: 'direct',
    mounts: { ...mounts, gpu: { at: [0, 0, 0], slots: 2, owner: 'front' } },
    groups: { ...groups, frame: ['panel', 'front'] },
  }
  const chassis: MountedChassis & Required<Pick<MountedChassis, 'profiles'>> = {
    ...base,
    layout: 'bkb',
    formats: ['Mini-ITX'],
    maxGpu: 200,
    groups,
    mounts,
    profiles: {
      version: 1,
      default: 'rear',
      options: [
        { id: 'rear', label: 'Rear slot', rotation: [180, 0, 0], hide: ['front'] },
        {
          id: 'front-1',
          label: 'Front slot',
          rotation: [0, 0, 0],
          hide: ['rear'],
          spec,
          moves: [{ ids: ['tray'], rotation: [0, 0, 90], translation: [3, 4, 7] }],
        },
      ],
    },
  }
  const scene: AtlasScene = {
    targets: {},
    pick: {},
    parts: [],
    views: {
      inside: { view: 'inside', hidden: groups.open },
      frame: { view: 'frame', hidden: [...groups.frame, 'extra'] },
    },
    shots: { tray: { main: { view: 'main', center: [125, 70, 5], direction: [1, 0, 0] } } },
  }
  const areas = Array.from(parts.keys(), (id) => ({ id, part: id }))
  const product: IndexedProduct & { assembly: AtlasAssembly } = {
    ...baseProduct(7, 'shell'),
    id: 'shell',
    name: 'Test shell',
    brand: 'Test',
    type: 7,
    rig: {
      name: 'Test shell',
      finishes: {
        version: 1,
        default: 'black',
        options: [
          { id: 'black', label: 'Black', swatch: '#000000', materials: {} },
          { id: 'white', label: 'White', swatch: '#ffffff', materials: {} },
        ],
      },
    },
    chassis,
    parts: areas.map(({ id }) => [id]),
    assembly: { areas, hash: 'shell', width: 200, height: 160, depth: 150 },
  }
  const read = (id: string) => caseView(chassis, id, scene, parts, { width: 200, height: 160 })
  return { chassis, product, scene, parts, read }
}

const near = (actual: number[] | undefined, expected: number[] | undefined) => {
  assert.ok(actual && expected)
  assert.equal(actual.length, expected.length)
  actual.forEach((a, i) => assert.ok(Math.abs(a - required(expected[i])) < 1e-8, actual + ' vs ' + expected))
}

test('Case choice keeps canonical part IDs, skips inactive owners and round-trips with a finish', () => {
  const { product } = fixture()
  const rear = atlasProfile(product)
  const front = atlasProfile(product, 'front-1')
  assert.ok(rear != null)
  assert.equal(rear.count, 3)
  assert.equal(rear.blocked(2), true)
  assert.ok(front != null)
  assert.equal(front.blocked(2), false)
  assert.equal(front.blocked(1), true)
  assert.equal(front.step(0, 1), 2)
  assert.equal(front.step(2, -1), 0)
  assert.equal(front.step(3, 1), 0)
  assert.equal(required(atlasProfile(product, 'invalid')).active.id, 'rear')
  assert.equal(catalogProfileId('#shell/2' + front.suffix + '/finish/white'), 'front-1')
  for (const id of ['bad%2fid', 'constructor', '__proto__', 'a'.repeat(37)]) {
    assert.equal(catalogProfileId('#shell/profile/' + id), undefined)
    assert.equal(buildRoute('add', 'shell', '', id).caseProfile, undefined)
  }
  assert.equal(buildPath('case', product.id, undefined, front), '#build/case/shell//front-1')
  for (const kind of ['case', 'add']) {
    for (const finish of [undefined, 'white']) {
      const hash = buildPath(kind, product.id, finish, front)
      const route = buildRoute(...hash.split('/').slice(1))
      assert.equal(route.finish, finish)
      assert.equal(route.caseProfile, 'front-1')
      assert.equal(route.tab, 'shell')
    }
  }
  assert.equal(buildRoute('list', 'x', '', 'front-1').caseProfile, undefined)
  assert.equal(buildPath('case', 'legacy'), '#build/case/legacy')
  assert.equal(buildPath('add', 'legacy', 'black'), '#build/add/legacy/black')
  assert.equal(atlasProfile({ chassis: baseChassis(), parts: [] }), null)
  const stale: ChassisInfo = {
    ...baseChassis(),
    profiles: { version: 1, default: 'obsolete', options: [] },
    activeProfile: { id: 'obsolete', label: 'Obsolete', rotation: [0, 0, 0], hide: [] },
  }
  assert.equal(atlasProfile({ ...product, chassis: stale }), null)
})

test('Atlas links select the same layout in examples, the current build and shared lists', () => {
  const { product } = fixture()
  const index = inventory([product])
  const front = atlasProfile(product, 'front-1')
  for (const finish of [undefined, 'white']) {
    const route = (action: string) =>
      buildRoute(...buildPath(action, product.id, finish, front).split('/').slice(1))
    const example = route('case')
    assert.ok(example.tab != null)
    const sample = exampleFor(index, example.tab, example.finish, example.caseProfile)
    assert.ok(sample != null)
    assert.equal(sample.chassis, product.id)
    assert.equal(sample.caseProfile, 'front-1')
    assert.equal(sample.finishes?.chassis, finish)
    const shared = buildRoute(...encode(sample).split('/').slice(1))
    assert.equal(required(decode(shared.tab)).caseProfile, 'front-1')
    const add = route('add')
    const current = { chassis: product.id, caseProfile: 'rear' }
    assert.ok(add.tab != null)
    const result = caseCandidate(index, current, add.tab, add.caseProfile)
    assert.equal(result.choice.caseProfile, 'front-1')
    assert.equal(current.caseProfile, 'rear')
  }
  assert.equal(required(exampleFor(index, product.id)).caseProfile, 'rear')
  assert.equal(exampleFor(index, product.id, undefined, 'missing'), undefined)
})

test('Case view changes markers, shots and opening groups in physical coordinates without rewriting the BOM', () => {
  const { read, scene, chassis } = fixture()
  const original = structuredClone({ scene, chassis })
  const rear = read('rear'),
    front = read('front-1')
  assert.ok(rear != null)
  assert.deepEqual(rear.pose.hidden, new Set(['front']))
  assert.ok(front != null)
  assert.deepEqual(front.pose.hidden, new Set(['rear']))
  assert.deepEqual(front.pose.alternatives, new Set(['front', 'rear']))
  assert.equal(
    front.markers.some((m) => m.owner === 'rear'),
    false,
  )
  assert.equal(
    front.markers.some((m) => m.owner === 'front'),
    true,
  )
  assert.deepEqual(required(front.def.views.frame).hidden, ['extra', 'panel', 'front'])
  const main = required(front.def.shots.tray).main
  assert.ok(main != null)
  near(main.direction, [0, 1, 0])
  near(main.up, [-1, 0, 0])
  near(main.center, [93, 51, 12])
  const moved = front.pose.moves.get('tray')
  assert.ok(moved != null)
  near(moved.center, main.center)
  near(moved.size, [30, 10, 5])
  near(required(front.markers.find((m) => m.owner === 'tray')).origin, [93, 51, 9.5])
  near(required(rear.markers.find((m) => m.owner === 'tray')).origin, [125, 70, 2.5])
  assert.deepEqual({ scene, chassis }, original)
})

test('Shared cosmetic parts remain addressable and replace the same seat in every case view', () => {
  const { product, chassis, scene, parts } = fixture()
  const option = 'perforated'
  const inserts = {
    label: 'Side panel',
    default: 'solid',
    options: [
      { id: 'solid', label: 'Solid', ids: ['panel'] },
      { id: 'mesh', label: 'Mesh', ids: [option] },
    ],
  }
  const swap = { stock: ['panel'], chosen: [option] }
  for (const profile of chassis.profiles.options) profile.hide.push(option)
  parts.set(option, { ...required(parts.get('panel')), id: option })
  product.parts.push([option])
  product.assembly.areas.push({ id: option, part: option })
  product.assembly.inserts = inserts
  scene.shots.partA = { main: { view: 'main', hidden: [option] } }
  scene.shots.partB = { main: { view: 'main', hidden: ['panel', option] } }
  scene.shots[option] = { main: { view: 'main', hidden: ['panel'] } }
  const before = structuredClone({ product, scene })
  for (const profile of chassis.profiles.options) {
    const compact = atlasProfile(product, profile.id)
    const trial = atlasProfile(
      {
        ...product,
        detail: product.assembly.areas,
        assembly: undefined,
        data: { inserts, components: [...parts.values()] },
      },
      profile.id,
    )
    for (const preview of [compact, trial]) {
      assert.ok(preview != null)
      assert.equal(preview.inserts, inserts)
      assert.equal(preview.openSeat, false)
      assert.equal(preview.blocked(0), false)
      assert.equal(preview.blocked(4), false)
      assert.equal(preview.count, 4)
      assert.equal(preview.blocked(profile.id === 'rear' ? 2 : 1), true)
    }
    const view = (insert?: typeof swap) =>
      caseView(chassis, profile.id, scene, parts, { width: 200, height: 160 }, insert)
    const normal = view(),
      active = view(swap)
    assert.ok(normal != null)
    assert.equal(normal.pose.hidden.has(option), true)
    assert.equal(normal.pose.hidden.has('panel'), false)
    assert.ok(active != null)
    assert.equal(active.pose.hidden.has(option), false)
    assert.equal(active.pose.hidden.has('panel'), true)
    assert.deepEqual(required(required(active.def.shots.partA).main).hidden, [])
    assert.equal(required(required(required(active.def.shots.partB).main).hidden).includes(option), true)
    assert.equal(required(required(required(active.def.shots[option]).main).hidden).includes(option), false)
    assert.equal(required(required(active.def.views.inside).hidden).includes(option), true)
    assert.equal(required(required(active.def.views.frame).hidden).includes(option), true)
    assert.deepEqual(required(view()).pose.hidden, normal.pose.hidden)
  }
  assert.deepEqual({ product, scene }, before)
  // A real assembly alternative cannot be made available by a malformed insert.
  assert.ok(inserts.options[1] != null)
  inserts.options[1].ids = ['rear']
  assert.equal(required(atlasProfile(product, 'front-1')).blocked(1), true)
  assert.equal(required(atlasProfile(product)).inserts, undefined)
  inserts.options[1].ids = ['missing']
  assert.equal(required(atlasProfile(product)).inserts, undefined)
  inserts.options[1].ids = ['panel']
  assert.equal(required(atlasProfile(product)).inserts, undefined)
})

test('A shared rail kit can be previewed in each layout and is installed only with a valid cooler', () => {
  const { product, chassis, parts, scene } = fixture()
  const stock = ['long-a', 'long-b']
  const kit = ['short-a', 'short-b', 'short-lock']
  const inserts = {
    label: 'Brackets',
    default: 'air',
    options: [
      { id: 'air', label: 'Fans', ids: stock },
      { id: 'aio', label: 'Radiator', ids: kit },
    ],
  }
  product.assembly.inserts = inserts
  for (const id of [...stock, ...kit]) {
    parts.set(id, { ...required(parts.get('panel')), id })
    product.parts.push([id])
    product.assembly.areas.push({ id, part: id })
  }
  for (const option of chassis.profiles.options) {
    const spec = option.spec || chassis
    spec.groups.accessories = [...kit]
    spec.mounts.radiators = [
      {
        id: 'radiator',
        label: 'Radiator',
        size: 360,
        at: [0, 0, 0],
        into: [0, -1, 0],
        along: [1, 0, 0],
        owner: required(kit[0]),
        fanIds: [],
        hide: [...stock],
        retain: [...kit],
      },
    ]
  }
  const before = structuredClone(product)
  for (const { id } of chassis.profiles.options) {
    const layout = atlasProfile(product, id)
    assert.ok(layout != null)
    assert.equal(layout.inserts, inserts)
    assert.equal(layout.openSeat, true)
    const { spec } = layout
    const loop = recipeLoop()
    assert.ok(validLoop(loop))
    const fit = {
      ...fitState(),
      case: { ...caseFit(), loop: radiatorPose(loop, required(spec.mounts?.radiators?.[0])) },
    }
    const air = insertAt(layout.inserts)
    const aio = insertAt(layout.inserts, null, kit[1])
    assert.deepEqual(air.hidden, kit)
    assert.deepEqual(aio.hidden, stock)
    assert.ok(aio.current != null)
    const view = caseView(
      chassis,
      id,
      scene,
      parts,
      { width: 200, height: 160 },
      { stock, chosen: aio.current.ids },
    )
    assert.ok(stock.every((key) => required(view).pose.hidden.has(key)))
    assert.ok(kit.every((key) => !required(view).pose.hidden.has(key)))
    assert.deepEqual(replacedFans(spec, fitState(), new Set()), air.hidden)
    assert.deepEqual(replacedFans(spec, fit, new Set()), aio.hidden)
    assert.deepEqual(replacedFans(spec, fit, new Set(['cooler'])), air.hidden)
  }
  assert.deepEqual(product, before)
  const other = chassis.profiles.options[1]
  assert.ok(stock[0] != null)
  assert.ok(other?.spec != null)
  other.spec.groups.open.push(stock[0])
  assert.equal(required(atlasProfile(product, other.id)).openSeat, false)
  other.spec.groups.open.pop()
  const rail = required(other.spec.mounts.radiators?.[0])
  required(rail.retain).pop()
  assert.equal(required(atlasProfile(product)).inserts, undefined)
  rail.retain = kit
  assert.ok(kit[0] != null)
  other.hide.push(kit[0])
  assert.equal(required(atlasProfile(product)).inserts, undefined)
  other.hide.pop()
  required(other.spec.groups.accessories).pop()
  assert.equal(required(atlasProfile(product)).inserts, undefined)
})

test('inactive PSU hardware stays out of the catalogue pose and parts list in each layout', () => {
  const { chassis, product, read } = fixture()
  const other = chassis.profiles.options[1]
  const spare = 'spacer'
  product.parts.push([spare])
  product.assembly.areas.push({ id: spare, part: spare })
  assert.ok(chassis.profiles.options[0] != null)
  chassis.profiles.options[0].hide.push(spare)
  assert.ok(other?.spec != null)
  other.spec.mounts.psu = {
    ...other.spec.mounts.psu,
    owner: 'tray',
    positions: [
      { id: 'flush', offset: [0, 0, 0], label: 'Flush' },
      { id: 'raised', offset: [0, 5, 0], label: 'Raised', show: [spare] },
    ],
  }
  for (const key of ['rear', other.id, 'rear']) {
    const view = atlasProfile(product, key)
    assert.ok(view != null)
    assert.equal(view.hidden.has(spare), true)
    assert.equal(required(read(key)).pose.hidden.has(spare), true)
    assert.equal(view.hidden.has('tray'), false)
  }
  assert.deepEqual(other.hide, ['rear'])
})

test('Owner transforms are reversible under a rotated parent, after explosion, and across a worker clone', () => {
  const { read } = fixture()
  const rear = structuredClone(required(read('rear')).pose)
  const front = structuredClone(required(read('front-1')).pose)
  const shell = new Group(),
    tray = new Group(),
    post = new Group()
  shell.rotation.y = Math.PI / 2
  shell.add(tray)
  tray.position.set(-0.005, 0.01, 0.025)
  tray.add(post)
  post.position.x = 0.02
  const location = (node: Group) => node.getWorldPosition(new Vector3()).toArray()
  const home = location(tray),
    fixed = location(post)
  const nodes: [string, Group][] = [
    ['tray', tray],
    ['post', post],
  ]
  const items = new Map<string, StageItem>(
    nodes.map(([id, node]) => [id, { node, base: node.getWorldPosition(new Vector3()) }]),
  )
  const change = bindCasePose(items)
  for (let i = 0; i < 5; i++) {
    change(rear)
    near(location(tray), home)
    near(location(post), fixed)
    tray.position.y += 0.09
    change(front)
    near(location(tray), [-0.007, 0.029, 0.012])
    near(location(post), fixed)
    near(required(items.get('tray')).base.toArray(), location(tray))
    near(new Vector3(1, 0, 0).applyQuaternion(required(items.get('tray')?.caseTurn)).toArray(), [0, 1, 0])
    tray.position.x -= 0.08
  }
  change(rear)
  near(location(tray), home)
  assert.equal(required(items.get('tray')).caseBounds, undefined)
  assert.equal(required(items.get('tray')).caseTurn, null)
})
