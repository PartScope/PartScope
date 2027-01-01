import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Document, type Accessor, type TypedArray } from '@gltf-transform/core'
import { BoxGeometry, Matrix4, Quaternion, Vector3 } from 'three'
import { componentIO } from '../tools/ps/precision.ts'
import { inspectRig } from '../tools/ps/rig-inspection.ts'

// A deliberately asymmetric card and two overlapping covers. Only an installed
// card may remove its own cover. All source GLBs use physical metres.
type Point = [number, number, number]
type Box = [string, Point, Point]
async function glb(parts: Box[]) {
  const doc = new Document()
  const scene = doc.createScene()
  const buffer = doc.createBuffer()
  const attribute = (type: ReturnType<Accessor['getType']>, array: TypedArray) =>
    doc.createAccessor().setBuffer(buffer).setType(type).setArray(array)
  for (const [id, at, size] of parts) {
    const box = new BoxGeometry(...size).scale(0.001, 0.001, 0.001)
    assert.ok(box.index != null)
    assert.ok(box.attributes.position != null)
    const prim = doc
      .createPrimitive()
      .setAttribute('POSITION', attribute('VEC3', Float32Array.from(box.attributes.position.array)))
      .setIndices(attribute('SCALAR', Uint32Array.from(box.index.array)))
    assert.ok(id != null)
    assert.ok(at != null)
    scene.addChild(
      doc
        .createNode(id)
        .setExtras({ partscopeId: id })
        .setTranslation([at[0] * 0.001, at[1] * 0.001, at[2] * 0.001])
        .setMesh(doc.createMesh().addPrimitive(prim)),
    )
  }
  return Buffer.from(await componentIO().writeBinary(doc))
}
const zero: [number, number, number] = [0, 0, 0],
  along: [number, number, number] = [1, 0, 0],
  up: [number, number, number] = [0, -1, 0]
const close = (a: number[], b: number[]) =>
  assert.ok(new Vector3(...a).distanceTo(new Vector3(...b)) < 1e-5, a + ' ≠ ' + b)
const item = <T>(id: string, type: number, info: T) => ({
  id,
  type,
  name: id,
  brand: 'Fixture',
  rig: { info },
  modelUrl: id,
})
const parts: Box[] = [
  ['tray', [0, 0, 85], [80, 120, 2]],
  ['side', [7, 63.26, -22], [20, 20, 2]],
  ['back', [7, 72.26, 12], [20, 8, 2]],
  ['moving', [1, 2, 3], [2, 2, 2]],
  ['inactive', [11, 63.26, -15], [2, 2, 2]],
  ['one', [11, 63.26, -15], [2, 2, 2]],
  ['two', [11, 72.26, 6], [2, 2, 2]],
  ['front', [150, 0, 0], [1, 1, 1]],
  ['psu-stop', [70, -30, -62], [2, 2, 2]],
  ['socket', [-13, 45, -12], [3, 3, 3]],
  ['host', [-13, -62.26, 5], [1, 1, 1]],
]
async function inputs() {
  const base = {
    version: 1,
    layout: 'direct',
    revision: 'fixture',
    center: zero,
    size: [400, 330, 310],
    formats: ['Mini-ITX'],
    maxAir: 115,
    maxGpu: 260,
    gpuH: 120,
    gpuD: 60,
    power: ['SFX'],
    maxPsu: 130,
    fanSizes: [],
    fanPos: '无',
    topRad: 0,
    desc: '测试',
    manual: 'https://example.test/',
    groups: { open: ['side'], back: ['back'], frame: ['side', 'back'], sideBracket: [], looseCable: [] },
    mounts: {
      board: {
        at: [-100, 100, 0],
        owner: 'tray',
        holes: [
          [-90, 90, -2],
          [50, 90, -2],
          [-90, -60, -2],
          [50, -60, -2],
        ],
        io: { min: [-104, -55, 0], max: [-101, 95, 40] },
      },
      gpu: { at: [-95, -60, 5], slots: 2, covers: [['one'], ['two']] },
      psu: { at: [70, 60, 60], into: up, across: along },
      fans: [],
    },
  }
  const rear = structuredClone(base)
  rear.layout = 'bkb'
  rear.mounts.gpu.at = [-95, -62.26, -4]
  Object.assign(rear.mounts.gpu, {
    rearDirect: { at: [-13, -62.26, -5], along, up, frontSlots: 1, frontCovers: [['front']] },
  })
  const flipped = structuredClone(base)
  Object.assign(flipped.mounts, {
    fans: [{ id: 'extra', label: 'Extra', owner: 'tray', at: zero, size: 80, into: up }],
  })
  Object.assign(flipped, { fanSizes: [80] })
  const riser = structuredClone(base)
  riser.layout = 'riser'
  riser.mounts.gpu.at = [-95, 45, -9]
  Object.assign(riser.mounts.gpu, {
    riser: {
      owner: 'socket',
      at: [-13, 45, -12],
      along,
      up,
      gen: 4,
      lanes: 16,
      face: 'pegTip',
      host: { owner: 'host', at: [-13, -62.26, 5] },
      positions: [{ id: 'normal', label: '原位', firstSlot: 0, offset: zero }],
    },
  })
  const shell = {
    ...base,
    profiles: {
      version: 1,
      default: 'original',
      options: [
        { id: 'original', label: '原位', rotation: zero, hide: ['socket', 'host'] },
        {
          id: 'flipped',
          label: '翻转',
          rotation: [180, 0, 0],
          spec: flipped,
          hide: ['inactive', 'socket', 'host'],
          moves: [{ ids: ['moving'], rotation: [0, 0, 90], translation: [13, 62.26, -18] }],
        },
        {
          id: 'rear',
          label: '背插',
          rotation: [180, 0, 0],
          spec: rear,
          hide: ['inactive', 'socket', 'host'],
        },
        { id: 'cable', label: '转接', rotation: zero, spec: riser, hide: ['inactive'] },
      ],
    },
  }
  const main = item('main', 0, {
    shape: 'Mini-ITX',
    w: 170,
    h: 170,
    peg: 'PEG',
    gen: 5,
    mount: {
      thickness: 2,
      width: 170,
      height: 170,
      holes: [
        [10, -10],
        [150, -10],
        [10, -160],
        [150, -160],
      ],
      peg: { id: 'PEG' },
      outliers: [],
    },
    rules: { frame: { seats: { PEG: { at: [87, 162.26, 5], axis: along } } } },
  })
  const data = {
    dimensions: { width: 170, height: 170 },
    components: [
      { id: 'PCB', center: [85, 85, -1], size: [170, 170, 2] },
      { id: 'PEG', center: [87, 162.26, 6], size: [91, 8, 12] },
    ],
  }
  const board = { ...main, data, profile: { targets: { peg: 'PEG' } } }
  const back = structuredClone(board)
  back.id = 'reverse'
  Object.assign(back.rig.info, { pegMount: { kind: 'rear-direct', along, up } })
  back.rig.info.rules.frame.seats.PEG.at[2] = -5
  const gpu = item('card', 2, { size: [100, 50, 20], slots: 2, gen: 5, edge: { tip: [-13, -10, -1] } })
  const supply = item('supply', 6, { size: [60, 40, 80], factor: 'SFX', watts: 650, bodyCenter: zero })
  const models: Record<string, Uint8Array> = {
    main: await glb([['PCB', [0, 0, -1], [170, 170, 2]]]),
    card: await glb([['frame', [7, 0, 0], [8, 6, 4]]]),
    supply: await glb([['body', zero, [4, 4, 4]]]),
  }
  return {
    row: { ...item('test-case', 7, {}), chassis: shell },
    products: [board, back, gpu, supply],
    bytes: await glb(parts),
    components: parts.map(([id]) => ({ id })),
    read: (url: string) => required(models[url]),
  }
}
const config = { board: 'main', gpu: 'card', psu: 'supply' }
test('CLI measures direct GPU contacts with the active profile and transformed supports', async () => {
  const base = await inputs()
  const flipped = await inspectRig({
    ...base,
    source: { configuration: { ...config, caseProfile: 'flipped' } },
  })
  assert.equal(flipped.caseProfile, 'flipped')
  assert.ok(flipped.cases.includes('extra'))
  assert.deepEqual(flipped.unplaced, [])
  assert.ok(['inactive', 'one', 'two'].every((k) => flipped.hidden.includes(k)))
  assert.ok(flipped.gpu != null)
  assert.deepEqual(
    flipped.gpu.frameContacts.map((c) => c.frame),
    ['moving'],
  )
  close(flipped.gpu.at, [-13, -62.26, 5])
  assert.ok(flipped.gpu.panelWithin30mm != null)
  assert.equal(flipped.gpu.panelWithin30mm.gap, 3)
  assert.equal(flipped.gpu.panelWithin30mm.frame, 'side')
  assert.deepEqual(
    required(flipped.psu).frameContacts.map((c) => c.frame),
    ['psu-stop'],
  )
  assert.deepEqual(required(flipped.gpu.supply).contacts, [])
  const original = await inspectRig({ ...base, source: config })
  assert.equal(original.caseProfile, 'original')
  assert.ok(!original.cases.includes('extra'))
  assert.ok(original.gpu != null)
  assert.deepEqual(original.gpu.frameContacts, [])
  assert.ok(new Matrix4().fromArray(original.physicalToFit).equals(new Matrix4()))
  Reflect.deleteProperty(base.row.chassis, 'profiles')
  const single = await inspectRig({ ...base, source: config })
  assert.equal(single.caseProfile, undefined)
  assert.ok(single.gpu != null)
  close(single.gpu.at, original.gpu.at)
  assert.deepEqual(single.gpu.quaternion, original.gpu.quaternion)
})
test('CLI keeps the rear connector distinct from a riser and rejects a mismatched motherboard', async () => {
  const base = await inputs()
  const rear = await inspectRig({ ...base, source: { ...config, board: 'reverse', caseProfile: 'rear' } })
  assert.equal(rear.layoutType, 'bkb')
  assert.ok(rear.layout != null)
  assert.equal(rear.layout.riser, undefined)
  assert.ok(rear.gpu != null)
  close(rear.gpu.at, [-13, -62.26, -5])
  const axis = new Vector3(0, 1, 0).applyQuaternion(new Quaternion(...rear.gpu.quaternion))
  close(axis.toArray(), up)
  assert.ok(rear.gpu.panelWithin30mm != null)
  assert.equal(rear.gpu.panelWithin30mm.frame, 'back')
  assert.equal(rear.gpu.panelWithin30mm.gap, 3)
  assert.ok(!rear.hidden.includes('front'))
  const mismatch = await inspectRig({ ...base, source: { ...config, caseProfile: 'rear' } })
  assert.ok(mismatch.unplaced.includes('gpu'))
  assert.equal(mismatch.gpu, undefined)
  assert.ok(!mismatch.hidden.includes('one'))
  const cable = await inspectRig({ ...base, source: { ...config, caseProfile: 'cable' } })
  assert.equal(cable.layoutType, 'riser')
  assert.ok(cable.layout?.riser != null)
  assert.equal(cable.layout.riser.hostError, 0)
  assert.ok(cable.gpu != null)
  close(cable.gpu.at, [-13, 45, -12])
  assert.deepEqual(cable.gpu.boardContacts, [])
})
