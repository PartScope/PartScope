import type { CardInfo, Triple } from '@partscope/fit/types'
import { required } from './assertions.ts'
import { map3 } from '../packages/fit/src/axes.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { assemblySchema, categories } from '@partscope/contract'
import { Delivery } from '@partscope/publisher'
import { inspect, ModelStore } from '@partscope/store'
import { bytes, read, sandbox, triangle } from './fixture.ts'

const makePart = (id: string, kind: string, x: number, y = 20, size: Triple = [2, 2, 2]) => ({
  id,
  kind,
  center: [x, y, 0] satisfies Triple,
  size,
})
const components = [
  makePart('pcb', 'base', 47, 20, [90, 30, 1]),
  makePart('card-edge', 'contact', 38, 37, [16, 4, 1]),
  makePart('plate', 'guard', 1, 20, [2, 40, 10]),
  makePart('jack', 'port', 20),
  makePart('storage', 'socket', 36),
  makePart('core-fins', 'spreader', 51),
  makePart('pins', 'other', 61),
  makePart('disk-a', 'socket', 42),
  makePart('disk-b', 'socket', 46),
  makePart('cover', 'shell', 114, 20, [32, 35, 10]),
  makePart('rotor', 'other', 108),
  makePart('shaft', 'fastener', 108),
  makePart('cable-plug', 'socket', 96),
]
const dims = { width: 130, height: 40, depth: 10 }
const ids = components.map((c) => c.id)
const removed = ['cover', 'rotor', 'shaft', 'cable-plug']
function box({ id, center, size }: (typeof components)[number]) {
  const p: Triple = [center[0] - 65, 20 - center[1], 0]
  return { id, min: map3(p, (v, i) => v - size[i] / 2), max: map3(p, (v, i) => v + size[i] / 2) }
}
const keepouts = components.filter((c) => !removed.includes(c.id)).map(box)
const off = { ids: removed, keepouts, length: 90, note: 'The original fan and drive carrier are removed.' }
const edge = { at: [-27, -17, 0], along: [1, 0, 0], up: [0, 1, 0] }
const trial = {
  windows: [[2, 3]],
  obstacles: ['latch'],
  interference: [{ key: 'plate', id: 'latch', ranges: [[1, 2]] }],
}
const checks = { 'test-board@1.0.0': { SLOT: trial } }
const stock = {
  mechanical: 4,
  lanes: 4,
  length: 128,
  slots: 1,
  edge,
  brackets: { full: { id: 'replacement', hide: ['plate'] } },
  power: [{ id: 'pins' }],
  drives: ['disk-a', 'disk-b'].map((id) => ({
    id,
    label: id,
    formats: [2280],
    at: [0, 0, 0],
    along: [1, 0, 0],
    normal: [0, 0, 1],
  })),
  storagePorts: [{ id: 'storage' }],
  rotors: [{ ids: ['rotor', 'shaft'] }],
  boardChecks: { 'test-board@1.0.0': { SLOT: { ...trial, windows: [] } } },
}
const sceneOff = { ids: removed, length: off.length, stockLength: stock.length, note: off.note }
const id = 'small-adapter'

test('shell declarations reject unsafe IDs, duplicate owners, impossible bounds and malformed trials', () => {
  const valid = (shellOff: unknown) => assemblySchema.safeParse({ info: { ...stock, shellOff } })
  assert.ok(valid({ ...off, boardChecks: checks, disabledDrives: ['disk-b'] }).success)
  assert.ok(valid({ ...off, disabledDrives: [] }).success)
  const box = required(keepouts[0])
  const detail = { min: box.min, max: box.max }
  const split = (solids: unknown) => valid({ ...off, keepouts: [{ ...box, solids }] })
  const parsed = split([detail])
  assert.ok(parsed.success)
  assert.deepEqual(parsed.data.info.shellOff, { ...off, keepouts: [{ ...box, solids: [detail] }] })
  for (const value of [
    [],
    [{ ...detail, min: detail.max }],
    [{ ...detail, max: [Infinity, 1, 2] }],
    [{ ...detail, min: detail.min.map((v) => v - 0.01) }],
    Array.from({ length: 257 }, () => detail),
  ])
    assert.ok(!split(value).success)
  const drives = [{ ...stock.drives[0], shellOffTailSupport: false }]
  assert.ok(assemblySchema.safeParse({ info: { ...stock, drives, shellOff: off } }).success)
  assert.ok(!assemblySchema.safeParse({ info: { ...stock, drives } }).success)
  for (const value of [null, 0, 'false', {}]) {
    const invalid = [{ ...drives[0], shellOffTailSupport: value }]
    assert.ok(!assemblySchema.safeParse({ info: { ...stock, drives: invalid, shellOff: off } }).success)
  }
  assert.ok(
    !assemblySchema.safeParse({ info: { ...stock, lowProfileChecks: { missingRevision: {} } } }).success,
  )
  for (const v of [
    null,
    {},
    ...[
      { ids: [] },
      { ids: ['bad/path'] },
      { ids: ['constructor'] },
      { ids: ['frame', 'FRAME'] },
      { ids: ['PCB'] },
      { length: 0 },
      { length: 129 },
      { length: NaN },
      { note: ' ' },
      { hidden: [] },
      { disabledDrives: ['disk-a', 'disk-a'] },
      { disabledDrives: ['pins'] },
      { disabledDrives: 'disk-b' },
      { keepouts: [] },
      { keepouts: [keepouts[0], keepouts[0]] },
      { keepouts: [{ ...keepouts[0], min: [0, 0, 0], max: [1, 0, 2] }] },
      { keepouts: [{ ...keepouts[0], min: [0, 0, NaN] }] },
      { lowProfileChecks: { 'test-board': { SLOT: trial } } },
      { boardChecks: { 'test-board': { SLOT: trial } } },
      { boardChecks: { 'test-board@1.0.0': { SLOT: { ...trial, windows: [[1, 0]] } } } },
      {
        boardChecks: {
          'test-board@1.0.0': {
            SLOT: { ...trial, interference: [{ key: 'plate', id: 'jack', ranges: [] }] },
          },
        },
      },
    ].map((patch) => ({ ...off, ...patch })),
  ]) {
    const checked = valid(v)
    assert.ok(!checked.success && checked.error.issues[0]?.path[1] === 'shellOff', JSON.stringify(v))
  }
  assert.equal(
    assemblySchema.safeParse({ info: { ...stock, unavailable: true, shellOff: off } }).success,
    false,
  )
})

type Options = {
  shell?: unknown
  copy?: unknown
  info?: Record<string, unknown>
  noFit?: boolean
  empty?: string
  detached?: string
  missing?: string
  missingIndex?: string
  category?: 'aic' | 'gpu'
}
async function delivery(root: string, options: Options = {}) {
  const folder = await mkdtemp(join(root, 'shell-')),
    out = new Delivery(folder)
  const mesh = (fit: boolean) =>
    triangle({
      nodes: ids.map((id) => ({
        name: id,
        extras: { partscopeId: id },
        ...(id === (fit ? options.empty : options.missing) ? {} : { mesh: 0 }),
      })),
      scenes: [{ nodes: ids.flatMap((id, i) => (fit && id === options.detached ? [] : [i])) }],
    })
  const data = { id, dimensions: dims, components: components.filter((c) => c.id !== options.missingIndex) }
  const scene = {
    parts: ids.map((id) => ({ id })),
    shots: {},
    views: {},
    pick: {},
    targets: {},
    shellOff: options.copy,
  }
  await out.json('viewer.json', { scene, data })
  await out.add('model.glb', mesh(false))
  if (!options.noFit) await out.add('fit.glb.gz', gzipSync(mesh(true)))
  await out.add(
    'cover.png',
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2A3AAAAAASUVORK5CYII=',
      'base64',
    ),
  )
  const shellOff = Object.hasOwn(options, 'shell') ? options.shell : off
  await out.finish({
    product: {
      id,
      name: 'Adapter',
      brand: 'Fixture',
      type: categories.indexOf(options.category || 'aic'),
      tags: ['fixture'],
      parts: ids.map((id) => [id, id, id]),
      specs: [['Size', [['Units', 'mm']]]],
    },
    scope: 'public',
    adapter: 'workbench',
    order: 1,
    version: '1.0.0',
    geometry: 'model.glb',
    fit: options.noFit ? undefined : 'fit.glb.gz',
    cover: 'cover.png',
    viewer: 'viewer.json',
    sources: { links: ['https://example.test/evidence'] },
    rig: {
      info: {
        ...stock,
        ...options.info,
        ...(options.category === 'gpu' ? { size: [1, 1, 1], tgp: 100 } : {}),
        shellOff,
      },
    },
  })
  return folder
}

test('a measured shell option survives export and reinstallation without replacing the original length or edge', async (t) => {
  const { root, store, close } = await sandbox()
  const reader = new ModelStore(join(root, 'peer'))
  t.after(async () => {
    reader.close()
    await close()
  })
  const shell = {
    ...off,
    boardChecks: checks,
    lowProfileChecks: stock.boardChecks,
    disabledDrives: ['disk-b'],
  }
  await store.install(await delivery(root, { shell, copy: sceneOff }))
  const archive = join(root, 'adapter.psmodel')
  await writeFile(archive, await bytes(await store.download(id)))
  await reader.install(archive)
  const location = reader.location(reader.files(id))
  const rig: { info: CardInfo } = await read(location, 'assembly.json')
  assert.deepEqual(rig.info, { ...stock, shellOff: shell })
  assert.deepEqual((await read(location, 'viewer.json')).scene.shellOff, sceneOff)

  const { cardInfo } = await import('@partscope/fit/expansion')
  const bare = cardInfo(rig.info, true)
  assert.equal(bare.length, shell.length)
  assert.deepEqual(bare.edge, stock.edge)
  assert.deepEqual(bare.boardChecks, checks)
  assert.deepEqual(bare.lowProfileChecks, stock.boardChecks)
  assert.deepEqual(bare.fitHidden, removed)
  assert.deepEqual(bare.rotors, [])
  assert.deepEqual(bare.drives[0], stock.drives[0])
  assert.ok(required(bare.drives[1]).disabled)
  const fullOnly = await inspect(await delivery(root, { noFit: true }))
  assert.equal(fullOnly.product.fitUrl, undefined)
  assert.deepEqual(cardInfo((fullOnly.product.rig as { info: CardInfo }).info, true).drives, stock.drives)
  const unmeasured = await inspect(await delivery(root))
  assert.equal(cardInfo((unmeasured.product.rig as { info: CardInfo }).info, true).boardChecks, undefined)
  await inspect(await delivery(root, { shell: undefined, noFit: true }))
})

test('a shell needs matching physical owners in every declared mesh and an exact viewer projection when supplied', async (t) => {
  const { root, close } = await sandbox()
  t.after(close)
  for (const [options, reason] of [
    [{ noFit: true, missing: 'shaft' }, /原始 GLB.*shaft/],
    [{ shell: { ...off, disabledDrives: ['disk-c'] } }, /disabledDrives.0/],
    [{ shell: { ...off, disabledDrives: ['disk-a', 'disk-a'] } }, /disabledDrives.1/],
    [{ info: { power: 'port' } }, /info.power/],
    [{ info: { rotors: [{ ids: ['missing'] }] } }, /rotors.0.ids/],
    [{ info: { fitHidden: ['pcb'] } }, /info.fitHidden/],
    [{ empty: 'shaft' }, /试装模型.*shaft/],
    [{ detached: 'pcb' }, /试装模型.*pcb/],
    [{ missing: 'cover' }, /原始 GLB.*cover/],
    [{ missingIndex: 'cover' }, /ids.*cover/],
    [{ missingIndex: 'pcb' }, /keepouts.*pcb/],
    [{ category: 'gpu' }, /shellOff.*扩展卡/],
    [{ shell: undefined, copy: sceneOff }, /shellOff.*扩展卡/],
    ...[
      { length: 91 },
      { ids: ['cover'] },
      { stockLength: 100 },
      { note: 'Stale' },
      { offset: [1, 2, 3] },
    ].map((patch) => [{ copy: { ...sceneOff, ...patch } }, /viewer.scene.shellOff/] as const),
  ] as const)
    await assert.rejects(inspect(await delivery(root, options)), reason)
})

test('a removable tail support must leave an available socket at its registered contact', async (t) => {
  const { root, close } = await sandbox()
  t.after(close)
  const disk = { ...stock.drives[0], at: [-23, 0, 0], shellOffTailSupport: false }
  const info = { drives: [disk] }
  await inspect(await delivery(root, { info }))
  for (const options of [
    { info, shell: { ...off, disabledDrives: ['disk-a'] } },
    { info: { drives: [{ ...disk, at: [0, 0, 0] }] } },
    { info: { drives: [{ ...disk, id: 'missing' }] } },
  ])
    await assert.rejects(inspect(await delivery(root, options)), /shellOffTailSupport/)
})

test('the bracket datum, fixed contacts, rotor sets and measured bare tail cannot be edited away', async (t) => {
  const { root, close } = await sandbox()
  t.after(close)
  for (const id of ['pcb', 'card-edge', 'plate', 'jack', 'pins', 'storage', 'core-fins']) {
    const shell = { ...off, ids: [...removed, id], keepouts: keepouts.filter((k) => k.id !== id) }
    await assert.rejects(inspect(await delivery(root, { shell })), new RegExp('关键分件.*' + id))
  }
  const shaft = box(required(components.find((c) => c.id === 'shaft')))
  const wrong = structuredClone(keepouts)
  required(wrong[1]).max[1] += 0.3
  for (const [patch, reason] of [
    [{ length: 89.9 }, /shellOff.length/],
    [{ ids: removed.filter((id) => id !== 'shaft'), keepouts: [...keepouts, shaft] }, /旋转组件/],
    [{ keepouts: keepouts.slice(1) }, /keepouts.*pcb/],
    [{ keepouts: wrong }, /keepouts.1.*card-edge/],
    [
      {
        lowProfileChecks: {
          'test-board@1.0.0': {
            SLOT: { ...trial, interference: [{ key: 'cover', id: 'latch', ranges: [[1, 2]] }] },
          },
        },
      },
      /lowProfileChecks.*interference.*cover/,
    ],
    [
      {
        boardChecks: {
          'test-board@1.0.0': {
            SLOT: { ...trial, interference: [{ key: 'cover', id: 'latch', ranges: [[1, 2]] }] },
          },
        },
      },
      /interference.*cover/,
    ],
  ] as const)
    await assert.rejects(inspect(await delivery(root, { shell: { ...off, ...patch } })), reason)
})

test('replacement bracket sweeps require matching owners, height and versioned travel', () => {
  const plate = {
    id: 'offset',
    profile: 'low',
    hide: ['plate'],
    replaces: 'plate',
    url: 'pkg:/offset.glb',
    mountChecks: { stock: checks, bare: checks },
  }
  const valid = (delta: object) =>
    assemblySchema.safeParse({ info: { ...stock, shellOff: off, brackets: { low: { ...plate, ...delta } } } })
      .success
  assert.ok(valid({}))
  for (const change of [
    { mountChecks: { bare: checks } },
    { mountChecks: { stock: checks, bare: { unversioned: { SLOT: trial } } } },
    { mountChecks: { stock: { 'test-board@1.0.0': { SLOT: { ...trial, windows: [[3, 2]] } } } } },
    { id: 'plate' },
    { url: '' },
    { profile: 'full' },
    { hide: ['plate', 'pcb'] },
    { replaces: 'pcb' },
  ])
    assert.equal(valid(change), false)
})
