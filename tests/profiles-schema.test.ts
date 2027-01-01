import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { Document, NodeIO } from '@gltf-transform/core'
import { KHRMeshQuantization } from '@gltf-transform/extensions'
import { assemblySchema, checkBoardRegistration } from '@partscope/contract'
import { inspectChassis } from '@partscope/contract/chassis'
import { Delivery } from '@partscope/publisher'
import { ModelStore } from '@partscope/store'
import { bytes, read, sandbox } from './fixture.ts'

const { removableOwners, buildFitAsset } = await import('../apps/workshop/engine/stock/fit-asset.ts')
const { selectCaseProfile } = await import('@partscope/fit/case-profiles')
const zero = [0, 0, 0],
  along = [1, 0, 0],
  up = [0, -1, 0]
const names = ['panel', 'tray', 'psu', 'rear', 'screw', 'front', 'post', 'bracket', 'riser', 'host', 'rail']
const components = names.map((id) => ({ id }))
const plain = {
  version: 1,
  layout: 'direct',
  revision: 'fixture',
  size: [350, 300, 250],
  center: zero,
  formats: ['Mini-ITX'],
  power: ['SFX'],
  maxAir: 90,
  maxGpu: 290,
  gpuH: 120,
  gpuD: 40,
  maxPsu: 130,
  topRad: 0,
  fanSizes: [120],
  fanPos: 'side',
  desc: '',
  manual: 'https://example.test/document',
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
    psu: { at: zero, into: up, across: along, owner: 'psu' },
    gpu: { at: [-120, -75, 0], slots: 1, covers: [['front']] },
    fans: [
      { id: 'side', owner: 'rail', size: 120, at: zero, into: up, label: 'Side fan', reducesGpuLength: true },
    ],
  },
}
const bearingAt = [-128, -87.1, -5]
const receiver = {
  version: 1,
  profile: 'full',
  pitch: 20.32,
  out: [-1, 0, 0],
  up,
  across: [0, 0, -1],
  sheet: 1,
  windows: [
    {
      at: [-120, -42, -5],
      position: 1,
      width: 18,
      height: 100,
      radius: 1,
      cover: ['rear', 'screw'],
      guide: { min: [-124, -90, -11], max: [-122, -86, -1] },
      lock: {
        at: [-128, -86.3, -5],
        axis: up,
        radius: 2,
        deckThickness: 1,
        headRadius: 3,
        shankRadius: 1.7,
        bearingAt,
        grip: [0, 2.7],
        screws: ['screw'],
      },
    },
  ],
}
const rearDirect = {
  at: [-32, -74, -5],
  up,
  along,
  frontSlots: 1,
  frontCovers: [['front']],
  frontLowProfile: true,
  frontMaxLength: 134,
}
const back = {
  ...plain,
  layout: 'bkb',
  mounts: {
    ...plain.mounts,
    gpu: {
      at: [-120, -75, -5],
      slots: 1,
      owner: 'bracket',
      covers: [['rear', 'screw']],
      receiver,
      rearDirect,
    },
  },
}
const adapter = {
  ...plain,
  layout: 'riser',
  maxGpu: 234,
  mounts: {
    ...plain.mounts,
    board: { ...plain.mounts.board, posts: [{ id: 'post', seat: 1 }] },
    gpu: {
      ...plain.mounts.gpu,
      riser: {
        owner: 'riser',
        at: [-30, 40, -20],
        up,
        along,
        gen: 5,
        lanes: 16,
        host: { owner: 'host', at: [-30, -74, 6] },
        positions: [{ id: 'standard', label: 'Original' }],
      },
    },
  },
}
const cases = {
  ...back,
  profiles: {
    version: 1,
    default: 'back',
    options: [
      {
        id: 'back',
        label: 'Rear',
        rotation: [180, 0, 0],
        hide: ['post', 'riser', 'host'],
        url: 'https://example.test/back',
      },
      {
        id: 'front',
        label: 'Front',
        rotation: zero,
        hide: ['rear', 'screw', 'post', 'riser', 'host'],
        spec: plain,
        example: { caseProfile: 'front', board: 'thin' },
        moves: [{ ids: ['bracket'], translation: [3, 2, 1], rotation: [0, 90, 0] }],
      },
      { id: 'remote', label: 'Remote', rotation: [90, 0, 0], hide: ['rear', 'screw'], spec: adapter },
    ],
  },
}
function mutation(source: object, changes: Record<string, unknown>) {
  const copy = JSON.parse(JSON.stringify(source)) as Record<string, unknown>
  for (const [path, value] of Object.entries(changes)) {
    const parts = path.split('.')
    const key = required(parts.pop())
    const parent = parts.reduce((v, k) => v[k] as Record<string, unknown>, copy as Record<string, unknown>)
    if (value === undefined) delete parent[key]
    else parent[key] = value
  }
  return copy
}
function checked(source: unknown = cases) {
  const { body, issues } = inspectChassis(source, { components })
  assert.deepEqual(issues, [])
  assert.ok(body)
  return body
}
test('every layout receives defaults and keeps its own hardware, limits, bearings and examples', () => {
  const body = checked()
  assert.deepEqual(required(selectCaseProfile(body, 'back').mounts).gpu.rearDirect, rearDirect)
  assert.deepEqual(required(selectCaseProfile(body, 'back').mounts).gpu.receiver, receiver)
  const front = selectCaseProfile(body, 'front'),
    remote = selectCaseProfile(body, 'remote')
  assert.equal(required(front.mounts).gpu.rearDirect, undefined)
  assert.equal(required(front.mounts?.fans[0]).reducesGpuLength, true)
  assert.equal(required(front.activeProfile?.example).board, 'thin')
  assert.deepEqual(required(front.groups).back, [])
  assert.equal(required(remote.mounts?.gpu.riser?.positions[0]).firstSlot, 0)
  assert.deepEqual(required(remote.mounts?.gpu.riser?.positions[0]).offset, zero)
  assert.equal(remote.maxGpu, 234)
  assert.equal(selectCaseProfile(remote, 'back').maxGpu, 290)
  assert.ok(!Object.hasOwn(cases, 'activeProfile'))
  const owners = new Set(removableOwners(body))
  for (const owner of ['bracket', 'panel', 'front', 'rear', 'post', 'riser', 'host', 'screw'])
    assert.ok(owners.has(owner), owner)
  checked(mutation(back, { 'mounts.gpu.rearDirect.frontSlots': 0, 'mounts.gpu.rearDirect.frontCovers': [] }))
  checked(plain)
})
test('bad selectors, stale sub-layouts and broken owner references fail with their original option paths', () => {
  const path = 'profiles.options.1.'
  for (const [key, v] of Object.entries({
    'profiles.default': 'missing',
    'profiles.options.0.spec': plain,
    [path + 'id']: 'back',
    [path + 'rotation']: [1, 0, 0],
    [path + 'hide']: ['rear', 'rear'],
    [path + 'url']: 'https://private:password@example.test/',
    [path + 'example.caseProfile']: 'other',
    [path + 'moves.0.ids']: ['bracket', 'bracket'],
    [path + 'moves.0.translation']: [1, 2, Infinity],
    [path + 'spec.profiles']: cases.profiles,
    [path + 'spec.manual']: 'file:///local',
    [path + 'spec.mounts.gpu.rearDirect']: rearDirect,
    [path + 'spec.mounts.board.holes.1']: [0, 0, -2],
    [path + 'spec.mounts.fans.0.owner']: 'missing',
    [path + 'spec.mounts.fans.0.reducesGpuLenght']: true,
    [path + 'spec.mounts.gpu.slots']: 0,
    [path + 'spec.groups.open']: ['ghost'],
    'profiles.options.2.spec.mounts.gpu.riser.host.owner': 'missing',
    'profiles.options.2.spec.mounts.gpu.riser.up': along,
    'profiles.options.2.spec.mounts.gpu.riser.positions.0.firstSlot': 5,
  })) {
    const r = inspectChassis(mutation(cases, { [key]: v }), { components })
    assert.ok(
      !r.body && r.issues.some((x) => x.includes(key.split('.').slice(0, 3).join('.'))),
      key + ' ' + r.issues,
    )
  }
  for (const change of [
    { [path + 'spec']: undefined },
    { [path + 'hide']: ['bracket'] },
    { [path + 'hide']: ['front'] },
    { [path + 'id']: 'bad/path' },
    { [path + 'url']: 'http://example.test/' },
    { [path + 'moves.0.ids']: ['unknown'] },
    { 'profiles.options': Array(17).fill(cases.profiles.options[0]) },
  ])
    assert.ok(!inspectChassis(mutation(cases, change), { components }).body)
})
test('a rear mount, two sets of covers and oriented receiver hardware cannot silently fall back to direct', () => {
  const rear = 'mounts.gpu.rearDirect',
    lock = 'mounts.gpu.receiver.windows.0.lock.'
  for (const [key, v] of Object.entries({
    layout: 'direct',
    [rear]: undefined,
    [rear + '.at']: [-800, 0, 0],
    [rear + '.along']: up,
    [rear + '.frontSlots']: 2,
    [rear + '.frontCovers']: [['rear']],
    [rear + '.frontMaxLength']: 0,
    [rear + '.frontLowProfile']: 'yes',
    [lock + 'bearingAt']: undefined,
    [lock + 'axis']: along,
    [lock + 'grip']: [3, 0],
    [lock + 'screws']: ['ghost'],
    'mounts.gpu.riser': adapter.mounts.gpu.riser,
  })) {
    const r = inspectChassis(mutation(back, { [key]: v }), { components })
    assert.ok(!r.body && r.issues.length, key)
  }
  const legacy = mutation(back, {
    layout: 'direct',
    [rear]: undefined,
    'mounts.gpu.receiver.up': [0, 0, 1],
    'mounts.gpu.receiver.across': [0, -1, 0],
    [lock + 'axis']: [0, 0, 1],
    [lock + 'bearingAt']: undefined,
    [lock + 'bearingZ']: -4.2,
  })
  checked(legacy)
})
const board = {
  socket: 'AM5',
  shape: 'Mini-ITX',
  w: 170,
  h: 170,
  type: 'DDR5',
  positions: 2,
  slots: [],
  peg: 'PEG',
  pegMount: { kind: 'rear-direct', along, up },
  expansionSlots: [
    { id: 'PEG', primary: true, position: 1, mechanical: 16 },
    { id: 'AUX', position: 1, mechanical: 4, coverParts: ['lid'] },
  ],
  rules: { frame: { seats: { PEG: { at: [87, 160, -5] }, AUX: { at: [87, 160, 6] } } } },
}
test('only a registered rear primary may share its position with an independent front socket', () => {
  const info = assemblySchema.parse({ info: board, example: { caseProfile: 'front', board: 'fixture' } })
  assert.deepEqual(info.info, board)
  assert.deepEqual(info.example, { caseProfile: 'front', board: 'fixture' })
  const ids = new Set(['PEG', 'AUX', 'lid'])
  assert.deepEqual(checkBoardRegistration(board, 'PEG', ids), [])
  assert.match(checkBoardRegistration(board, 'AUX', ids).join(), /targets.peg/)
  for (const [key, v] of Object.entries({
    peg: 'AUX',
    'pegMount.kind': 'front',
    'pegMount.up': along,
    'pegMount.along': [2, 0, 0],
    'expansionSlots.0.position': 2,
    'expansionSlots.0.primary': false,
    'expansionSlots.1.position': 2,
    'expansionSlots.1.primary': true,
    'rules.frame.seats.PEG.at': [87, 160, 3],
    'rules.frame.seats.AUX.at': [0, 0, NaN],
    expansionSlots: [...board.expansionSlots, { id: 'other', position: 1, mechanical: 1 }],
  })) {
    assert.equal(assemblySchema.safeParse({ info: mutation(board, { [key]: v }) }).success, false, key)
  }
  for (const caseProfile of ['bad/id', 'constructor', '', null, 1])
    assert.equal(assemblySchema.safeParse({ info: {}, example: { caseProfile } }).success, false)
  assert.ok(assemblySchema.safeParse({ info: { peg: 'legacy' } }).success)
})

const io = new NodeIO().registerExtensions([KHRMeshQuantization])
async function geometry(ids: string[], empty?: string) {
  const doc = new Document(),
    buffer = doc.createBuffer(),
    scene = doc.createScene()
  const vec = (n: number[]) =>
    doc.createAccessor().setBuffer(buffer).setType('VEC3').setArray(new Float32Array(n))
  for (const [i, id] of ids.entries()) {
    const face = doc
      .createPrimitive()
      .setAttribute('POSITION', vec([0, 0, 0, 0.001, 0, 0, 0, 0.001, 0]))
      .setAttribute('NORMAL', vec([0, 0, 1, 0, 0, 1, 0, 0, 1]))
      .setIndices(
        doc
          .createAccessor()
          .setBuffer(buffer)
          .setType('SCALAR')
          .setArray(new Uint16Array([0, 1, 2])),
      )
    const node = doc
      .createNode(id)
      .setExtras({ partscopeId: id })
      .setMesh(doc.createMesh().addPrimitive(face))
      .setTranslation([i * 0.002, 0, 0])
    if (id === empty) node.setMesh(null)
    scene.addChild(node)
  }
  return io.writeBinary(doc)
}
type Options = {
  kind?: 'chassis' | 'board'
  omitFit?: string
  emptyFit?: string
  source?: object
  rig?: object
  viewer?: object
  selected?: string
  peg?: string
}
async function delivery(
  root: string,
  {
    kind = 'chassis',
    omitFit,
    emptyFit,
    source = checked(),
    rig = source,
    viewer = source,
    selected = 'front',
    peg = 'PEG',
  }: Options = {},
) {
  const id = 'test-' + kind,
    mb = kind === 'board'
  const ids = mb ? ['PCB', 'PEG', 'AUX', 'lid'] : names
  const folder = await mkdtemp(join(root, 'pack-'))
  const out = new Delivery(folder)
  const mesh = await geometry(ids)
  const data = {
    id,
    dimensions: { width: 300, height: 300, depth: 200 },
    components: ids.map((id) => ({ id, center: zero, size: [1, 1, 1] })),
  }
  const view = {
    parts: ids.map((id) => ({ id })),
    pick: {},
    shots: {},
    targets: { ...(mb && { peg }) },
    views: {},
  }
  const info = mb ? board : rig
  const fit =
    omitFit || emptyFit
      ? gzipSync(
          await geometry(
            ids.filter((id) => id !== omitFit),
            emptyFit,
          ),
        )
      : (await buildFitAsset(mesh, kind, mb ? view : checked(), removableOwners(info), data)).asset
  await out.add('model.glb', mesh)
  await out.add('fit.glb.gz', fit)
  await out.json('viewer.json', { data, ...(mb ? { profile: view } : { scene: view, chassis: viewer }) })
  await out.add(
    'cover.png',
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2A3AAAAAASUVORK5CYII=',
      'base64',
    ),
  )
  await out.finish({
    product: {
      id,
      type: mb ? 0 : 7,
      name: 'Fixture',
      brand: 'Sample',
      tags: ['Test'],
      parts: ids.map((key) => [key, key, key]),
      specs: [['Shell', [['Units', 'mm']]]],
      ...(mb ? { profile: { targets: { peg } } } : { chassis: source }),
    },
    scope: 'public',
    adapter: 'workbench',
    order: 1,
    version: '1.0.0',
    geometry: 'model.glb',
    fit: 'fit.glb.gz',
    cover: 'cover.png',
    viewer: 'viewer.json',
    sources: { links: ['https://example.test/evidence'] },
    rig: { info, example: { caseProfile: selected, chassis: 'test-chassis', board: 'test-board' } },
  })
  return { folder, id, fit }
}
test('a published multi-layout package and a rear board keep every registration in a second reader', async (t) => {
  const { root, store, close } = await sandbox()
  const peer = new ModelStore(join(root, 'reader'))
  t.after(async () => {
    peer.close()
    await close()
  })
  for (const kind of ['chassis', 'board'] as const) {
    const { folder, id, fit } = await delivery(root, { kind })
    const glb = await io.readBinary(gunzipSync(fit))
    const owners = new Set(
      glb
        .getRoot()
        .listNodes()
        .map((n) => n.getExtras().partscopeId),
    )
    for (const owner of kind === 'board' ? ['PEG', 'AUX', 'lid'] : names) assert.ok(owners.has(owner), owner)
    await store.install(folder)
    const archive = join(root, id + '.psmodel')
    await writeFile(archive, await bytes(await store.download(id)))
    await peer.install(archive)
  }
  const site = join(root, 'snapshot')
  await peer.snapshot(site)
  assert.deepEqual(peer.catalog('static').products, store.catalog('static').products)
  type Example = { example: { caseProfile: string } }
  const [box, mb]: [Example & { info: ReturnType<typeof checked> }, Example & { info: typeof board }] =
    await Promise.all([
      read(join(site, 'test-chassis', '1.0.0'), 'assembly.json'),
      read(join(site, 'test-board', '1.0.0'), 'assembly.json'),
    ])
  assert.deepEqual(box.info, checked())
  assert.equal(box.example.caseProfile, 'front')
  assert.deepEqual(mb.info, board)
  assert.equal(mb.example.caseProfile, 'front')
  const card: { chassis: ReturnType<typeof checked> } = await read(
    join(site, 'test-chassis', '1.0.0'),
    'product.json',
  )
  assert.deepEqual(card.chassis, box.info)
  assert.equal(required(selectCaseProfile(card.chassis, 'remote').mounts?.board.posts?.[0]).id, 'post')
})
test('installation rejects a damaged alternate, a stale copy, a missing lightweight owner and an unknown example', async (t) => {
  const { root, store, close } = await sandbox()
  t.after(close)
  for (const [options, reason] of [
    [{ omitFit: 'post' }, /profiles.options.0.hide.0.*post/],
    [{ omitFit: 'front' }, /front/],
    [{ emptyFit: 'front' }, /front/],
    [{ kind: 'board', omitFit: 'AUX' }, /expansionSlots.1.id/],
    [{ kind: 'board', peg: 'AUX' }, /targets.peg/],
    [{ selected: 'retired' }, /example.caseProfile/],
    [
      { source: mutation(cases, { 'profiles.options.1.spec.mounts.fans.0.owner': 'missing' }) },
      /profiles\.options\.1\.spec\.mounts\.fans\.0\.owner.*missing/,
    ],
    [{ source: mutation(cases, { 'profiles.options.2.url': 'javascript:bad' }) }, /profiles.options.2.url/],
    [{ rig: mutation(checked(), { 'profiles.options.2.spec.maxGpu': 999 }) }, /rig.info.profiles/],
    [{ viewer: mutation(checked(), { 'profiles.default': 'front' }) }, /viewer.chassis.profiles/],
  ] as const) {
    const { folder } = await delivery(root, options)
    await assert.rejects(store.install(folder), reason)
    assert.equal(store.revision, 0)
  }
})

test('a hand-authored delivery normalizes omitted defaults before the reader selects its alternate', async (t) => {
  const { root, store, close } = await sandbox()
  t.after(close)
  const { folder } = await delivery(root, { source: cases })
  await store.install(folder)
  const [card] = store.catalog('static').products
  const h = selectCaseProfile(checked(required(card).chassis), 'remote')
  assert.equal(required(h.mounts?.gpu.riser?.positions[0]).firstSlot, 0)
  assert.deepEqual(required(h.groups).sideBracket, [])
})

test('hardware whitelists apply per shell, and display tilt never weakens the fitting axes', () => {
  const rule = { ids: ['fitted-card'], label: 'Registered card' }
  const data = mutation(cases, {
    modelLimits: { gpu: rule },
    'profiles.options.0.worldRotation': [0, 0, -17.5],
    'profiles.options.1.spec.modelLimits': { maxMemoryHeight: 44, psu: rule },
  })
  const result = checked(data)
  assert.deepEqual(selectCaseProfile(result, 'back').modelLimits, { gpu: rule })
  assert.equal(required(selectCaseProfile(result, 'front').modelLimits).maxMemoryHeight, 44)
  assert.deepEqual(required(selectCaseProfile(result, 'back').activeProfile).worldRotation, [0, 0, -17.5])
  assert.deepEqual(checked({ ...plain, rotation: [0, 0, 90] }).rotation, [0, 0, 90])
  for (const [key, v] of Object.entries({
    rotation: [0, 0, 90],
    'modelLimits.gpu.ids': [],
    'modelLimits.gpu.label': ' ',
    'modelLimits.gpu.ids.0': 'a/b',
    'modelLimits.gpu.ids.1': 'fitted-card',
    'profiles.options.1.spec.modelLimits.maxMemoryHeight': 0,
    'profiles.options.0.rotation': [0, 0, -17.5],
    'profiles.options.0.worldRotation': [NaN, 0, 0],
  }))
    assert.ok(inspectChassis(mutation(data, { [key]: v }), { components }).issues.length, key)
})

test('edition I/O uses only its own harness and validates the retained endpoint', () => {
  const lead = {
    type: 'typeE',
    at: zero,
    axis: up,
    source: 'https://example.test/manual',
    fixed: [up, zero],
    hide: ['screw'],
  }
  const make = (id: string) => ({
    id,
    sku: id,
    label: id,
    base: 'stand',
    front: 'flat',
    finish: 'black',
    url: lead.source,
    hide: [],
    dimensions: [210, 330, 160],
  })
  const options = [
    { ...make('multi'), frontIO: [lead] },
    { ...make('single'), frontIO: [] },
  ]
  const source = { ...plain, frontIO: [lead], editions: { version: 1, default: 'multi', options } }
  const first = selectCaseProfile(checked(source))
  assert.deepEqual(first.frontIO, [lead])
  assert.deepEqual(selectCaseProfile(first, undefined, 'single').frontIO, [])
  const path = 'editions.options.0.frontIO.0.'
  for (const [key, v] of Object.entries({ pins: 2, fixed: [zero, up], hide: ['absent'] }))
    assert.ok(inspectChassis(mutation(source, { [path + key]: v }), { components }).issues.length, key)
})

test('a frame with three poses, two control locations and three card mounts retains all eighteen combinations', () => {
  const options = Array.from({ length: 18 }, (_, i) => ({
    id: 'layout-' + i,
    label: 'Placement ' + i,
    rotation: zero,
    worldRotation: [0, 0, [0, 12, 90][i % 3]],
    hide: [],
    ...(i ? { spec: plain } : {}),
  }))
  const result = checked({ ...plain, profiles: { version: 1, default: 'layout-0', options } })
  assert.equal(required(selectCaseProfile(result, 'layout-17').activeProfile).id, 'layout-17')
})

test('display-only racks and DC-powered cases describe their real interfaces', () => {
  const doc = {
    ...plain,
    openFrame: true,
    formats: ['YTX'],
    maxGpu: 0,
    gpuD: 0,
    gpuH: 0,
    maxPsu: 0,
    power: ['DC'],
    mounts: { ...plain.mounts, gpu: { slots: 0 }, psu: { ...plain.mounts.psu, external: true } },
  }
  const parsed = checked(doc)
  assert.deepEqual(parsed.mounts, doc.mounts)
  assert.ok(checked(doc).openFrame)
  for (const edit of [
    { maxGpu: 25 },
    { power: ['SFX'] },
    { maxPsu: 30 },
    { 'mounts.psu.external': false },
    { 'mounts.gpu.at': [0, 0, 0] },
    { 'mounts.gpu.slots': 1 },
    { 'mounts.psu.owner': 'unknown' },
  ]) {
    assert.ok(inspectChassis(mutation(doc, edit), { components }).issues.length > 0, JSON.stringify(edit))
  }
  const mounted = checked({
    ...plain,
    modelLimits: { cooler: { ids: ['coupled-block'], label: 'Factory block' } },
  })
  assert.deepEqual(mounted.modelLimits, { cooler: { ids: ['coupled-block'], label: 'Factory block' } })
})
