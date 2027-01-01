import { sampleProject } from './project-fixtures.ts'
import type { Project, Component, Vector } from '../engine/project-types.ts'
import { required } from './assertions.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { resolve } from 'node:path'
import { root, sha } from '../engine/util.ts'
import { assessModel, inspectModel } from '../engine/glb.ts'
import { mounting, riser, seatingFor } from '../engine/mounted.ts'
import { checkMatingProfile, coverCanLift } from '../engine/crew/panel/mate.ts'
import { measurePanel, checkStructure, panelGaugeVersion } from '../engine/crew/panel/gauges.ts'
import { coverage } from '../engine/crew/coverage.ts'

const id = 'edition-20',
  identity = { width: 290.43, height: 311.75, depth: 53.73 }
const part = (id: string, parent: string, center: Vector, size: Vector): Component => ({
  id,
  parent,
  center,
  size,
  physical: true,
  kind: 'base',
  label: id,
  explode: [0, 0, 0],
})
function fixture() {
  return [
    part('PCB', '', [147.75, 158.9, -20.56], [277, 305, 1.79]),
    part('DIMM2', 'PCB', [253.19, 93.705, -11.8895], [11.47, 145.9, 15.575]),
    part('DIMM2_CARD', 'DIMM2', [253.19, 93.505, 10.585], [1.602, 129.13, 44.08]),
    ...riser.members.slice(1).map((k, i) => part(k, 'DIMM2_CARD', [252 + i * 0.2, 93.5, 21], [4, 50, 18])),
  ]
}
test('only a complete, upright, correctly parented assembly may extend above the host', () => {
  const p = fixture(),
    q = mounting(id, p)
  assert.ok(q != null)
  assert.equal(q.pose, 'mounted')
  assert.equal(q.dx, 0)
  assert.equal(required(mounting(id, p.slice(0, 2))).pose, 'empty')
  assert.equal(mounting('other', p), undefined)
  assert.equal(seatingFor('tachyon-ice'), null)
  const reject = (change: (parts: Component[]) => void) => {
    const a = fixture()
    change(a)
    assert.equal(required(mounting(id, a)).pose, 'loose')
  }
  reject((a) => a.pop())
  reject((a) => (required(a[2]).center[0] += 0.26))
  reject((a) => (required(a[2]).center[1] += 8.16))
  reject((a) => (required(a[2]).center[2] += 3))
  reject((a) => (required(a[1]).center[0] = required(a[2]).center[0] = 96.87))
  reject((a) => (required(a[2]).size = [44.08, 129.13, 1.602]))
  reject((a) => (required(a.at(-1)).physical = false))
  reject((a) => (required(a.at(-1)).parent = 'PCB'))
  reject((a) => (required(a.at(-1)).center[0] = 96.87))
  reject((a) => (required(a.at(-1)).size[2] = 92))
  const ids = p.map((q) => q.id),
    board = sampleProject(id, 'Riser', 'board')
  assert.deepEqual(required(required(coverage(board, ids.slice(0, -1))).steps.at(-1)).missing, [
    'DIMM2_HINGE',
  ])
  assert(required(required(coverage(board, ids)).steps.at(-1)).count === 9)
})
test('shipping pose, double rotation and hidden mounted card are rejected even if the GLB is upright', () => {
  const native = (): {
    hidden: string[]
    offset: Record<string, Vector>
    linkage?: { tracks: Record<string, { pin: Vector }> }
  } => ({ hidden: [], offset: {} })
  const profile = {
    views: { normal: native(), front: native() },
    shots: { DIMM2: { main: native() }, DIMM2_CARD: { main: native() } },
  }
  checkMatingProfile(id, profile)
  for (const p of [
    profile.views.normal,
    profile.views.front,
    profile.shots.DIMM2.main,
    profile.shots.DIMM2_CARD.main,
  ]) {
    p.hidden = ['DIMM2_SINK_1']
    assert.throws(() => checkMatingProfile(id, profile), /隐藏/)
    p.hidden = []
    p.offset.DIMM2_CARD = [-156.32, 8.16, 0]
    assert.throws(() => checkMatingProfile(id, profile), /重定位/)
    p.offset = {}
    p.linkage = { tracks: { DIMM2_CARD: { pin: [1, 2, 3] } } }
    assert.throws(() => checkMatingProfile(id, profile), /二次旋转/)
    delete p.linkage
  }
  Reflect.deleteProperty(profile.shots, 'DIMM2')
  assert.throws(() => checkMatingProfile(id, profile), /缺少/)
})
test('service passages admit only documented removable lids above the fastener, never the actual mounting hole', () => {
  const tryAt = (windowId: string, k: string, z: number) =>
    coverCanLift({ id: windowId }, k, [
      [1, 2, 42],
      [1, 2, 44],
      [2, 4, z],
    ])
  assert(tryAt('ATX1-bore', 'IO_LID', 40))
  assert(tryAt('ATX2-tool', 'TOP_RAIL', 16))
  assert(tryAt('M2_1-2280', 'M2_VC', 6))
  assert(!tryAt('ATX1-bore', 'TOP_RAIL', 35))
  assert(!tryAt('ATX2-post', 'TOP_RAIL', 26))
  assert(!tryAt('ATX2-bore', 'TOP_RAIL', 0.5))
  assert(!tryAt('ATX1-tool', 'IO_COVER', 12))
  assert(!tryAt('M2_2-2242', 'M2_VC', 6))
  assert(!tryAt('ATX3-bore', 'MAGNETIC_5', 42))
  assert.equal(
    panelGaugeVersion('tachyon-ice'),
    'b1d470cd08d0cb8d92dedfba7e788e21bd9466c1d8f7b6428faf400922d5f943',
  )
})
const archive = resolve(root, '../qa/edition-r251/art')
const optional = {
  skip: fs.existsSync(resolve(archive, 'installed.glb')) ? false : 'No local historical production frames',
}
function doc(v: string): Project {
  const board = sampleProject(id, 'Riser', 'board')
  Object.assign(board.identity, identity)
  const bom: unknown = JSON.parse(fs.readFileSync(resolve(archive, v + 'bom.json'), 'utf8'))
  assert.ok(bom && typeof bom === 'object' && 'parts' in bom && Array.isArray(bom.parts))
  board.bom = bom as Project['bom']
  return board
}
test(
  'unchanged r251 production frame fails on seating, while the worker’s installed geometry registers both rows and notches',
  optional,
  async () => {
    const bad = fs.readFileSync(resolve(archive, 'model.glb'))
    assert.equal(sha(bad), 'eef4bbe1fc25e82bb1deb752a28a7446964885a9009d19200cf3faf56a5bd5c7')
    assert.throws(() => checkStructure(doc(''), bad), /平放/)
    const bytes = fs.readFileSync(resolve(archive, 'installed.glb')),
      trial = doc('installed-')
    assert.equal(sha(bytes), 'ffef204ba57806f2527119db6c240f7e7849ea84018483e4fe19e165c782a939')
    const measured = measurePanel(trial, bytes)
    assert.equal(measured.mountingHoles, 9)
    assert.ok(measured.mount != null)
    assert.deepEqual(measured.mount.contacts.rows, [126, 126])
    assert.equal(measured.mount.contacts.axisX, 253.19)
    assert.equal(measured.mount.hostHeight, 53.73)
    assert.equal(measured.mount.installedHeight, 74.7804)
    assert.equal(measured.mount.keys.length, 2)
    assert.ok(measured.covers != null)
    assert.equal(measured.covers.length, 3)
    assert.deepEqual(measured.mount.travel.conflicts, [])
    const mesh = await inspectModel(bytes)
    assert.deepEqual(assessModel(trial, mesh).errors, [])
    const board = mesh.meshNodes.find((p) => required(p.chain.at(-1)).name === 'PCB')
    required(board).min[0] += 1.8
    required(board).max[0] += 1.8
    assert(assessModel(trial, mesh).errors.some((e) => e.code === 'center'))
  },
)
