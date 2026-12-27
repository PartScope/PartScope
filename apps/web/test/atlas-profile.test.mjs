import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, Vector3 } from 'three'
import { exampleFor, inventory } from '@partscope/fit/inventory'
import { caseCandidate, decode, encode } from '@partscope/fit/selection'
import {
  atlasProfile,
  buildPath,
  buildRoute,
  catalogProfileId,
  catalogShellOff,
} from '../src/features/atlas/case-profile.js'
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
  const parts = new Map(
    ['panel', 'rear', 'front', 'tray'].map((id) => [id, { id, center: [125, 70, 5], size: [10, 30, 5] }]),
  )
  const groups = {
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
  const mounts = {
    board: { owner: 'tray' },
    gpu: {
      owner: 'rear',
      at: [0, 0, 0],
      slots: 2,
      rearDirect: { at: [0, 0, 0], along: [1, 0, 0], up: [0, -1, 0], frontSlots: 1 },
    },
    psu: { owner: 'tray' },
  }
  const spec = {
    layout: 'direct',
    mounts: { ...mounts, gpu: { owner: 'front' } },
    groups: { ...groups, frame: ['panel', 'front'] },
  }
  const chassis = {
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
  const scene = {
    views: { inside: { hidden: groups.open }, frame: { hidden: [...groups.frame, 'extra'] } },
    shots: { tray: { main: { center: [125, 70, 5], direction: [1, 0, 0] } } },
  }
  const areas = Array.from(parts.keys(), (id) => ({ id, part: id }))
  const product = {
    id: 'shell',
    name: 'Test shell',
    brand: 'Test',
    type: 7,
    rig: { finishes: { version: 1, default: 'black', options: [{ id: 'black' }, { id: 'white' }] } },
    chassis,
    parts: areas.map(({ id }) => [id]),
    assembly: { areas },
  }
  const read = (id) => caseView(chassis, id, scene, parts, { width: 200, height: 160 })
  return { chassis, product, scene, parts, read }
}

const near = (actual, expected) => {
  assert.equal(actual.length, expected.length)
  actual.forEach((a, i) => assert.ok(Math.abs(a - expected[i]) < 1e-8, actual + ' vs ' + expected))
}

test('Case choice keeps canonical part IDs, skips inactive owners and round-trips with a finish', () => {
  const { product } = fixture()
  const rear = atlasProfile(product)
  const front = atlasProfile(product, 'front-1')
  assert.equal(rear.count, 3)
  assert.equal(rear.blocked(2), true)
  assert.equal(front.blocked(2), false)
  assert.equal(front.blocked(1), true)
  assert.equal(front.step(0, 1), 2)
  assert.equal(front.step(2, -1), 0)
  assert.equal(front.step(3, 1), 0)
  assert.equal(atlasProfile(product, 'invalid').active.id, 'rear')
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
  assert.equal(atlasProfile({ chassis: { layout: 'direct' } }), null)
  const stale = { profiles: { version: 1, options: [] }, activeProfile: { id: 'obsolete' } }
  assert.equal(atlasProfile({ ...product, chassis: stale }), null)
})

test('Atlas links select the same layout in examples, the current build and shared lists', () => {
  const { product } = fixture()
  const index = inventory([product])
  const front = atlasProfile(product, 'front-1')
  for (const finish of [undefined, 'white']) {
    const route = (action) => buildRoute(...buildPath(action, product.id, finish, front).split('/').slice(1))
    const example = route('case')
    const sample = exampleFor(index, example.tab, example.finish, example.caseProfile)
    assert.equal(sample.chassis, product.id)
    assert.equal(sample.caseProfile, 'front-1')
    assert.equal(sample.finishes?.chassis, finish)
    const shared = buildRoute(...encode(sample).split('/').slice(1))
    assert.equal(decode(shared.tab).caseProfile, 'front-1')
    const add = route('add')
    const current = { chassis: product.id, caseProfile: 'rear' }
    const result = caseCandidate(index, current, add.tab, add.caseProfile)
    assert.equal(result.choice.caseProfile, 'front-1')
    assert.equal(current.caseProfile, 'rear')
  }
  assert.equal(exampleFor(index, product.id).caseProfile, 'rear')
  assert.equal(exampleFor(index, product.id, undefined, 'missing'), undefined)
})

test('Case view changes markers, shots and opening groups in physical coordinates without rewriting the BOM', () => {
  const { read, scene, chassis } = fixture()
  const original = structuredClone({ scene, chassis })
  const rear = read('rear'),
    front = read('front-1')
  assert.deepEqual(rear.pose.hidden, new Set(['front']))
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
  assert.deepEqual(front.def.views.frame.hidden, ['extra', 'panel', 'front'])
  const main = front.def.shots.tray.main
  near(main.direction, [0, 1, 0])
  near(main.up, [-1, 0, 0])
  near(main.center, [93, 51, 12])
  const moved = front.pose.moves.get('tray')
  near(moved.center, main.center)
  near(moved.size, [30, 10, 5])
  near(front.markers.find((m) => m.owner === 'tray').origin, [93, 51, 9.5])
  near(rear.markers.find((m) => m.owner === 'tray').origin, [125, 70, 2.5])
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
  parts.set(option, { ...parts.get('panel'), id: option })
  product.parts.push([option])
  product.assembly.areas.push({ id: option, part: option })
  product.assembly.inserts = inserts
  scene.shots.partA = { main: { hidden: [option] } }
  scene.shots.partB = { main: { hidden: ['panel', option] } }
  scene.shots[option] = { main: { hidden: ['panel'] } }
  const before = structuredClone({ product, scene })
  for (const profile of chassis.profiles.options) {
    const compact = atlasProfile(product, profile.id)
    const trial = atlasProfile(
      { ...product, detail: product.assembly.areas, assembly: undefined, data: { inserts } },
      profile.id,
    )
    for (const preview of [compact, trial]) {
      assert.equal(preview.inserts, inserts)
      assert.equal(preview.blocked(0), false)
      assert.equal(preview.blocked(4), false)
      assert.equal(preview.count, 4)
      assert.equal(preview.blocked(profile.id === 'rear' ? 2 : 1), true)
    }
    const view = (insert) => caseView(chassis, profile.id, scene, parts, { width: 200, height: 160 }, insert)
    const normal = view(),
      active = view(swap)
    assert.equal(normal.pose.hidden.has(option), true)
    assert.equal(normal.pose.hidden.has('panel'), false)
    assert.equal(active.pose.hidden.has(option), false)
    assert.equal(active.pose.hidden.has('panel'), true)
    assert.deepEqual(active.def.shots.partA.main.hidden, [])
    assert.equal(active.def.shots.partB.main.hidden.includes(option), true)
    assert.equal(active.def.shots[option].main.hidden.includes(option), false)
    assert.equal(active.def.views.inside.hidden.includes(option), true)
    assert.equal(active.def.views.frame.hidden.includes(option), true)
    assert.deepEqual(view().pose.hidden, normal.pose.hidden)
  }
  assert.deepEqual({ product, scene }, before)
  // A real assembly alternative cannot be made available by a malformed insert.
  inserts.options[1].ids = ['rear']
  assert.equal(atlasProfile(product, 'front-1').blocked(1), true)
  assert.equal(atlasProfile(product).inserts, undefined)
  inserts.options[1].ids = ['missing']
  assert.equal(atlasProfile(product).inserts, undefined)
  inserts.options[1].ids = ['panel']
  assert.equal(atlasProfile(product).inserts, undefined)
})

test('Owner transforms are reversible under a rotated parent, after explosion, and across a worker clone', () => {
  const { read } = fixture()
  const rear = structuredClone(read('rear').pose)
  const front = structuredClone(read('front-1').pose)
  const shell = new Group(),
    tray = new Group(),
    post = new Group()
  shell.rotation.y = Math.PI / 2
  shell.add(tray)
  tray.position.set(-0.005, 0.01, 0.025)
  tray.add(post)
  post.position.x = 0.02
  const location = (node) => node.getWorldPosition(new Vector3()).toArray()
  const home = location(tray),
    fixed = location(post)
  const items = new Map(
    [
      ['tray', tray],
      ['post', post],
    ].map(([id, node]) => [id, { node, base: node.getWorldPosition(new Vector3()) }]),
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
    near(items.get('tray').base.toArray(), location(tray))
    near(new Vector3(1, 0, 0).applyQuaternion(items.get('tray').caseTurn).toArray(), [0, 1, 0])
    tray.position.x -= 0.08
  }
  change(rear)
  near(location(tray), home)
  assert.equal(items.get('tray').caseBounds, undefined)
  assert.equal(items.get('tray').caseTurn, null)
})
