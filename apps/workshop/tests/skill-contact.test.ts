import type { ModelComponent, Triple } from '@partscope/fit/types'
import type { StagePlan } from '@partscope/renderer/studio/types'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readContactField, contactPoses } from '../tools/ps/contacts.ts'
import { socketPlans } from '../tools/ps/socket-view.ts'
import { partPlan, overviewView } from '../../web/src/features/live/LivePartView.ts'
import { packageFinish } from '../lib/surface.ts'

const tri = (x: number, y: number, z: number, s = 0.5) => [x, y, z, x + s, y, z, x, y + s, z]
const mesh = (id: string, mat: string, a: number[]) => ({
  id,
  mat,
  a,
  idx: Array.from({ length: a.length / 3 }, (_, i) => i),
})
const field = mesh('pins', 'contact', [...tri(-0.9, 0, 0), ...tri(1, 0, 0)])
const lid = mesh('cap', 'polymer', tri(-2, -2, 5, 8))
const cross = mesh('clamp', 'steel', tri(-1, 0, -1, 0.98))
const part = (id: string, explode: Triple = [0, 0, 0]): ModelComponent => ({
  id,
  center: [10, 10, 0],
  size: [5, 3, 1],
  explode,
})
const model = {
  components: [part('pins'), part('cap', [0, 0, 25]), part('sticker', [0, 0, 25]), part('clamp', [0, 0, 4])],
  skill: { explodeSpace: 'world' },
}
const spec = { owner: 'pins', material: 'contact', faces: 1, count: 2, covers: ['cap', 'sticker'] }
const poses = required(
  socketPlans(model, {
    arrays: [spec],
    def: { views: { explode: { view: 'explode', direction: [-0.3, -0.2, 1], amount: 0.9 } } },
  }),
)
test('socket: keep protective cap in the closed pose and shift attached label as one', () => {
  const { explode } = poses
  assert.deepEqual(explode.offset.cap, explode.offset.sticker)
  assert.ok(required(explode.offset.cap)[0] > 0)
  const run = readContactField([lid, field], model, spec, contactPoses(spec, explode, undefined))
  assert.equal(run.ok, true)
  assert.deepEqual(
    run.checks.map((q: { hits: number }) => q.hits),
    [0, 2, 2, 2, 2],
  )
})
test('socket: count exact first hits on the GLB and catch a frame crossing a needle only in motion', () => {
  assert.ok(poses != null)
  const run = readContactField([cross, lid, field], model, spec, contactPoses(spec, poses.explode, undefined))
  assert.equal(run.ok, false)
  assert.deepEqual(
    run.checks.map((q: { hits: number }) => q.hits),
    [0, 2, 1, 1, 1],
  )
  assert.ok(run.checks[2] != null)
  assert.equal(run.checks[2].blockers['clamp/steel'], 1)
  assert.equal(required(run.checks[2].examples[0]).ordinal, 1)
  assert.throws(() => readContactField([field], model, { ...spec, count: 3 }, []))
  assert.throws(() => readContactField([field], model, spec, [{ hidden: ['pins'] }]))
})
test('socket: keep the loading mechanism in close-up and separate the cover in the live overview', () => {
  const current = { ...model, skill: { boardPoses: poses } }
  const p = required(current.components[0])
  assert.deepEqual([...required(partPlan(current, p, 'detail').hidden)], spec.covers)
  assert.equal(required(partPlan(current, p, 'covered').hidden).size, 0)
  assert.ok(poses != null)
  assert.equal(required(partPlan(current, p, 'lift').offset?.cap)[0], required(poses.explode.offset.cap)[0])
  const plans: StagePlan[] = []
  assert.ok(overviewView({ arrange: (v) => plans.push(v) }, current, 'explode'))
  const [plan] = plans
  assert.ok(plan != null)
  assert.ok(required(plan.amount) > 0 && plan.resetMuted && plan.offset?.cap)
  assert.ok(!overviewView({ arrange: () => assert.fail('No socket plan expected') }, model, 'explode'))
})
test('stock size goes to resin grain, leaving metal and unmarked materials unchanged', () => {
  const lib = {
    apply: (m: unknown, type: string, o: { width?: number; height?: number }) => ({ type, ...o }),
  }
  const material = {
    isMeshStandardMaterial: true,
    userData: { partscopeSurface: 'mould', partscopeStockMM: [3, 4] as unknown[] },
    metalness: 0.02,
    roughness: 0.53,
  }
  const finish = packageFinish(lib, material)
  assert.ok('type' in finish)
  assert.deepEqual([finish.type, finish.width, finish.height], ['mould', 3, 4])
  const metal = { ...material, metalness: 1 }
  assert.equal(packageFinish(lib, metal), metal)
  material.userData.partscopeStockMM = [0, '4']
  const invalid = packageFinish(lib, material)
  assert.ok('width' in invalid)
  assert.equal(invalid.width, undefined)
})
