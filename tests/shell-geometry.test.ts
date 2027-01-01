import { xy, xyz } from './fit-fixtures.ts'
import { required } from './assertions.ts'
import { Mesh, BatchedMesh, type Group, type Material } from 'three'
import assert from 'node:assert/strict'
import test from 'node:test'
import { triangle } from './fixture.ts'

const { readModel } = await import('../packages/renderer/src/assembly/models.ts')
const { motorSet, placeVisibility, visibleBounds } = await import('../packages/renderer/src/assembly/flow.ts')
const { drawBatches } = await import('../packages/renderer/src/assembly/batches.ts')

const moving = ['impeller', 'rotor-ring', 'shaft']
const removed = ['housing', ...moving]
const low = ['bracket-full']
const bare = [...low, ...removed]
const full = ['bracket']

// The same GLB supplies all slots. Its stationary heatsink and low-profile
// bracket stay on the board even when the blower and shell are removed.
function mesh(id: string, width: number, height: number, x: number, z: number) {
  return {
    name: id,
    extras: { partscopeId: id },
    mesh: 0,
    scale: xyz(width / 1000, height / 1000, 0.001),
    translation: xyz(x / 1000, 0, z / 1000),
  }
}
function modelURL(nodes: unknown[]) {
  const glb = triangle({ nodes, scenes: [{ nodes: nodes.map((_, i) => i) }] })
  return 'data:model/gltf-binary;base64,' + glb.toString('base64')
}
function card(proxy: 'complete' | 'merged' | 'empty' = 'complete') {
  const housing = mesh('housing', 238, 68, 0, 9)
  const gauge = mesh('gauge', 410, 170, 0, 30)
  const fixed = [
    mesh('pcb', 175, 68, 0, -5),
    mesh('bracket', 4, 79, -12, -9),
    mesh('core-plate', 58, 58, 70, 6),
    { ...gauge, extras: { ...gauge.extras, inspectOnly: true } },
    ...moving.map((id, i) => mesh(id, 12, 18, 207, i + 1)),
  ]
  const modelUrl = modelURL([...fixed, housing])
  const fitUrl =
    proxy === 'complete' ? modelUrl : modelURL(proxy === 'merged' ? fixed : [...fixed, { name: 'housing' }])
  const info = {
    shellOff: { ids: removed, length: 187, keepouts: [], boardChecks: {}, note: 'Bare board' },
    rotors: [{ ids: moving, center: xyz(213, 9, 2), axis: xyz(0, 0, 1), rpm: 750, sign: 1 }],
  }
  const data = {
    id: 'trial-card',
    components: [],
    dimensions: { width: 250, height: 79 },
    spin: moving,
    shafts: Object.fromEntries(moving.map((id) => [id, xy(338, 30.5)])),
    brackets: {
      full: {
        profile: 'full',
        replaces: 'bracket',
        hide: full,
        id: low[0],
        url: modelURL([mesh('bracket-full', 4, 120, -12, -9)]),
      },
    },
  }
  return readModel(
    {
      id: data.id,
      name: 'Trial card',
      brand: 'Test',
      type: 10,
      rig: { name: 'Trial card', info },
      data,
      modelUrl,
      fitUrl,
    },
    new AbortController().signal,
    () => {},
    { base: 'https://example.org/', compact: true },
  )
}
function close(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 0.0001, actual + ' vs ' + expected)
}
function dimensions(root: Group, width: number, height: number) {
  const box = visibleBounds(root)
  close(box.max.x - box.min.x, width)
  close(box.max.y - box.min.y, height)
  close(box.min.x, -12)
}

test('one cached card can retain its shell and full bracket while another runs bare', async (t) => {
  const asset = await card()
  t.after(asset.dispose)
  const first = asset.group
  assert.equal(asset.reduced, true)
  placeVisibility(first, [...bare, 'gauge'])
  dimensions(first, 187, 79)
  assert.equal(motorSet(first, []), 0)
  assert.ok(required(first.getObjectByName('core-plate')).visible)
  for (const id of moving) {
    assert.equal(required(first.getObjectByName(id)).visible, false)
    assert.equal(required(first.getObjectByName('mount.' + id)).visible, false)
  }

  const second = first.clone(true)
  placeVisibility(second, full)
  dimensions(second, 250, 120)
  const motors: Parameters<typeof motorSet>[1] = []
  assert.equal(motorSet(second, motors), 1)
  assert.equal(motors.length, 3)
  assert.ok(motors.every((m) => m.rate > 0 && m.rate === motors[0]?.rate))
  assert.equal(required(second.getObjectByName('gauge')).visible, false)
  assert.equal(required(first.getObjectByName('bracket')).visible, true)
  assert.equal(required(second.getObjectByName('bracket')).visible, false)
  dimensions(first, 187, 79)

  const batch = drawBatches([{ node: first }, { node: second }], motors)
  assert.ok(batch.saved > 0)
  const hits: Parameters<typeof batch.pick>[1] = []
  batch.pick(first, hits)
  assert.deepEqual(hits.map((node) => node.name).sort(), ['bracket', 'core-plate', 'pcb'])
  dimensions(first, 187, 79)
  dimensions(second, 250, 120)
  batch.dispose()
  assert.equal(motorSet(first, []), 0)
  assert.equal(motorSet(second, []), 1)
  placeVisibility(first, low)
  placeVisibility(
    second,
    bare.map((id) => id.toUpperCase()),
  )
  dimensions(first, 250, 79)
  dimensions(second, 187, 79)
  assert.equal(motorSet(first, []), 1)
  assert.equal(motorSet(second, []), 0)
  placeVisibility(second)
  assert.equal(motorSet(second, []), 1)
  assert.equal(required(second.getObjectByName('gauge')).visible, false)
})

test('a pivot with no visible rotor geometry is excluded from slow rotation', async (t) => {
  const asset = await card()
  t.after(asset.dispose)
  for (const id of moving) required(asset.group.getObjectByName(id)).visible = false
  const motors: Parameters<typeof motorSet>[1] = []
  assert.equal(motorSet(asset.group, motors), 0)
  assert.equal(motors.length, 0)
  required(asset.group.getObjectByName('impeller')).visible = true
  assert.equal(motorSet(asset.group, motors), 1)
  assert.equal(motors.length, 1)
})

test('multi-draw retains mounted transforms and excludes the alternate bracket from bounds', async (t) => {
  const asset = await card()
  t.after(asset.dispose)
  const root = asset.group
  const pcb = root.getObjectByName('pcb')
  assert.ok(pcb instanceof Mesh && !Array.isArray(pcb.material))
  const material: Material = pcb.material
  material.onBeforeCompile = () => {}
  material.customProgramCacheKey = () => 'appearance/1-etched'
  placeVisibility(root, low)
  dimensions(root, 250, 79)
  const motors: Parameters<typeof motorSet>[1] = []
  assert.equal(motorSet(root, motors), 1)
  const batch = drawBatches([{ node: root }], motors, { multi: true })
  const batched = root.children.at(-1)
  assert.ok(batched instanceof BatchedMesh)
  assert.equal(batched.isBatchedMesh, true)
  dimensions(root, 250, 79)
  batch.dispose()
  placeVisibility(root, bare)
  dimensions(root, 187, 79)
})

test('compact cards fall back when removable geometry was merged or only its name survived', async (t) => {
  for (const proxy of ['merged', 'empty'] as const) {
    const asset = await card(proxy)
    t.after(asset.dispose)
    assert.equal(asset.reduced, false)
    placeVisibility(asset.group, bare)
    dimensions(asset.group, 187, 79)
    placeVisibility(asset.group, low)
    dimensions(asset.group, 250, 79)
  }
})
