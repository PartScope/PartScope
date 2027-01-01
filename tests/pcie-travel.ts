import type {
  Pair,
  Triple,
  SlotSeat,
  RearReceiver,
  ContactProfile,
  ModelComponent,
} from '@partscope/fit/types'
import { required } from './assertions.ts'
import { sampleEvaluation, xyz } from './fit-fixtures.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { sweepKernel, travel, clearWindows } from '../tools/geometry/pcie-travel.ts'
import { cardConflict, cardTrial, slotWarning } from '../packages/fit/src/expansion.ts'
import { pairedSeats } from '../apps/workshop/tools/ps/gpu-seats.ts'
import {
  insertionDepth,
  plateRegistration,
  plateRegistrationAt,
  standardPlate,
} from '../packages/fit/src/pcie.ts'
import { caseMatrices } from '../packages/fit/src/placement.ts'
import { boardFit } from '../apps/workshop/engine/stock/board-fit.ts'
const v = (...p: Triple) => new T.Vector3(...p)
const near = (a: number | undefined, b: number, eps = 0.00001) =>
  assert.ok(a != null && Math.abs(a - b) < eps, a + ' vs ' + b)

test('continuous seat sweep resolves a thin obstruction between legal depths', () => {
  const body = (z: number, t: number) => {
    const geo = new T.BoxGeometry(2, 2, t).translate(0, 0, z)
    geo.computeBoundingBox()
    return { tree: new MeshBVH(geo, { indirect: true }), box: required(geo.boundingBox) }
  }
  const obstacle = body(0.413, 0.012),
    card = body(0, 0.03)
  const result = travel(card, obstacle, new T.Matrix4(), 0, 1)
  assert.equal(result.length, 1)
  assert.ok(result[0] != null)
  near(result[0][0], 0.392)
  near(result[0][1], 0.434)
  const windows = clearWindows([0, 1], [{ ranges: result }])
  assert.equal(windows.length, 2)
  assert.ok(windows[0] != null)
  near(windows[0][1], 0.392)
  assert.ok(windows[1] != null)
  near(windows[1][0], 0.434)
  assert.deepEqual(travel(card, obstacle, new T.Matrix4().makeTranslation(0, 3, 0), 0, 1), [])
})
test('the moving projection must intersect the fixed triangle, including on oblique surfaces', () => {
  const sweep = sweepKernel(),
    out: number[] = []
  const a = new T.Triangle(v(0, 0, 0), v(2, 0, 0), v(0, 2, 0))
  const b = new T.Triangle(v(0.5, 0, 1), v(1.5, 0, 2), v(0.5, 0.5, 1))
  assert.ok(sweep(a, b, 0, 3, out))
  assert.deepEqual(out, [1, 2])
  assert.ok(sweep(b, a, -3, 0.25, out))
  assert.deepEqual(out, [-2, -1])
  const c = new T.Triangle(v(1.2, 1.2, 0), v(2, 1.2, 0), v(1.2, 2, 0))
  assert.equal(sweep(a, c, -1, 1, out), false)
})
const tip: [number, number, number] = [0, 0, 0],
  plate = standardPlate(tip)
const receiver = (): RearReceiver => ({
  sheet: 0.835,
  version: 1,
  profile: 'full',
  pitch: 20.32,
  out: [-1, 0, 0],
  across: [0, -1, 0],
  up: [0, 0, 1],
  windows: [0, 1, 2, 3].map((i): RearReceiver['windows'][number] => ({
    at: [0, -i * 20.32, 0],
    width: 18,
    height: 110,
    radius: 1,
    guide: { min: [-1, -i * 20.32 - 9, 0], max: [1, -i * 20.32 + 9, 110] },
    position: i + 1,
    lock: {
      at: [-7.03, -(162.26 + i * 20.32 + 0.315), 108.885],
      axis: [0, 0, 1],
      shankRadius: 1.74,
      radius: 2,
      headRadius: 3,
      deckThickness: 1,
      bearingZ: 109.72,
    },
    cover: ['window' + i, 'screw' + i],
  })),
})
const engagement = (range: Pair): NonNullable<SlotSeat['engagement']> => ({
  range,
  pcbZ: 0,
  floor: [],
  peak: [],
  finger: [],
  count: 0,
  springPrimitive: 0,
})
const seat = () => ({ at: xyz(87.1, 182.58, 4.173), axis: xyz(1, 0, 0), engagement: engagement([3.4, 5.2]) })
const claim = (s: SlotSeat, p?: ContactProfile, r = receiver()) =>
  required(plateRegistration(r, 1, [0, 0, 0], s, tip, plate, p))
test('card-side surveys intersect both meshes and bind the exact board, slot and seat datum', () => {
  const boardKey = 'host@1.0.6'
  const boardSha256 = 'c'.repeat(64)
  const source = (digit: string, windows: number[][]) => ({
    sha256: digit.repeat(64),
    boards: { [boardKey]: { primary: { nominal: 4.173, range: [3.4, 5.2], windows, obstacles: [] } } },
  })
  const full = source('a', [
    [3.5, 3.9],
    [4.1, 4.95],
  ])
  const light = source('b', [[3.7, 4.8]])
  const anchor = { boards: { [boardKey]: { sha256: boardSha256 } } }
  const witness = required(pairedSeats(full, light, anchor).boards[boardKey])
  const profile = { ...required(witness.slots.primary), boardSha256: witness.sha256 }
  assert.deepEqual(profile.windows, [
    [3.7, 3.9],
    [4.1, 4.8],
  ])
  const info = { boardChecks: { [boardKey]: { primary: profile } } }
  const s = { id: 'primary', position: 1, mechanical: 16, seat: { at: seat().at, axis: xyz(1, 0, 0) } }
  const state = { ...sampleEvaluation().fit.expansion, boardKey, boardSha256 }
  assert.equal(cardTrial(s, info, state), profile)
  assert.ok(claim(s.seat, profile).seated)
  assert.equal(claim({ ...s.seat, engagement: engagement([4, 5.2]) }, profile).seated, false)
  assert.equal(cardTrial(s, info, { ...state, boardSha256: 'd'.repeat(64) }), undefined)
  assert.equal(cardTrial(s, info, { ...state, boardKey: 'host@1.0.7' }), undefined)
  assert.equal(cardTrial({ ...s, id: 'secondary' }, info, state), undefined)
  assert.equal(cardTrial({ ...s, seat: { ...s.seat, at: [87.1, 182.58, 4.25] } }, info, state), undefined)
  const blocked = required(
    required(pairedSeats(full, source('b', []), anchor).boards[boardKey]).slots.primary,
  )
  assert.deepEqual(insertionDepth(null, 4.173, { ...blocked, boardSha256 }), { blocked: true })
  assert.throws(() => pairedSeats(full, source('b', [[4.1, 3.8]]), anchor))
})
test('a second-slot GPU seats on the deck within measured travel and retains the corresponding screws', () => {
  const reg = claim(seat(), { windows: [[3.56, 4.95]] })
  assert.ok(reg != null)
  assert.ok(reg.proven && reg.seated)
  assert.equal(reg.depth, 3.85)
  assert.equal(reg.lift, -0.323)
  assert.deepEqual(
    reg.locks.flatMap((x) => x.screws),
    ['screw1', 'screw2'],
  )
  assert.deepEqual(reg.at, [87.1, -182.58, 3.85])
  for (const lock of reg.locks) {
    near(lock.below, 0)
    near(lock.above, 0)
    near(lock.clearance, 0.53)
  }
})
test('an old release, a rigid obstruction or an out-of-range slot cannot be forced into alignment', () => {
  const run = { windows: [[3.96, 4.7]], interference: [{ key: 'lock', id: 'lock', ranges: [[3.4, 3.96]] }] }
  const blocked = claim(seat(), run)
  assert.ok(blocked != null)
  assert.ok(blocked.limited)
  assert.deepEqual(blocked.obstacles, ['lock'])
  assert.equal(blocked.seated, false)
  assert.equal(Math.abs(blocked.lift), 0)
  const bare = claim(seat())
  assert.ok(bare != null)
  assert.ok(!bare.proven && !bare.seated)
  const cut = seat()
  cut.engagement.range = [3.97, 5.1]
  assert.ok(claim(cut, { windows: [[3.4, 4.7]] }).limited)
  assert.equal(claim(seat(), { windows: [] }).seated, false)
  const shifted = receiver()
  assert.ok(shifted.windows[1] != null)
  shifted.windows[1].lock.at[0] -= 1
  assert.ok(!claim(seat(), { windows: [[3.5, 4.2]] }, shifted).seated)
  const inconsistent = receiver()
  assert.ok(inconsistent.windows[1] != null)
  inconsistent.windows[1].lock.at[2] += 0.3
  assert.ok(!claim(seat(), { windows: [[3.5, 4.2]] }, inconsistent).seated)
})
test('a usable insertion interval does not imply that the chassis flange can be locked', () => {
  const s = seat(),
    profile = {
      windows: [
        [3.4, 3.61],
        [4.45, 5.05],
      ],
      obstacles: ['latch'],
    }
  const q = insertionDepth(s.engagement, s.at[2], profile)
  assert.ok(q != null)
  near(q.depth, 4.5)
  near(q.lift, 0.327)
  const reg = claim(s, profile)
  assert.ok(reg != null)
  near(reg.depth, 4.5)
  assert.ok(!reg.seated && reg.proven && reg.limited)
  assert.ok(reg.locks.every((lock) => !lock.seated))
  const slot = { id: 'E1', mechanical: 16, position: 1, seat: s }
  const state = { ...sampleEvaluation().fit.expansion, boardKey: 'board@1', occupied: [], capacity: 4 }
  const card = { mechanical: 4, boardChecks: { 'board@1': { E1: profile } } }
  assert.equal(cardConflict(slot, card, state), undefined)
  assert.match(slotWarning(slot, card, state), /可调整/)
  assert.equal(slotWarning(slot, card, state, false), '')
  profile.windows = []
  assert.match(required(cardConflict(slot, card, state)), /latch/)
  const next = { ...state, boardKey: 'board@2' }
  assert.equal(cardConflict(slot, card, next), undefined)
  assert.equal(slotWarning(slot, card, next), '')
  assert.equal(required(insertionDepth(s.engagement, 4.05, { windows: [[0, 2]] })).blocked, true)
  assert.equal(insertionDepth(s.engagement, 4.05, { windows: undefined }), undefined)
  near(required(insertionDepth(s.engagement, 4.05, { windows: [[4.1, 4.12]] })).depth, 4.11)
})
test('a riser clamps a thicker folded metal ear along its own up vector, without accumulating moves', () => {
  const r = receiver()
  r.up = [0, -1, 0]
  r.across = [0, 0, -1]
  const axes: [Triple, Triple, Triple] = [[1, 0, 0], r.up, r.across]
  for (const [i, w] of r.windows.entries()) {
    w.lock = {
      at: [-7.03, -105.035, -(i * 20.32 + 0.315)],
      axis: r.up,
      bearingAt: [-7.03, -105.635, -(i * 20.32 + 0.315)],
      grip: [0, 2.7],
      shankRadius: 1.74,
      radius: 2,
      headRadius: 3,
      deckThickness: 1,
      screws: ['screw' + i],
    }
  }
  const solve = () =>
    plateRegistrationAt(r, 1, [87.1, 0, -20.32], axes, tip, plate, { range: [-0.005, 0.16] })
  const gpu = solve()
  assert.ok(gpu != null)
  assert.equal(gpu.seated, true)
  const fit = {
    rearLocks: { gpu },
    riser: { moves: [{ ids: ['screw1', 'screw2'], translation: xyz(0, 0, -20.32) }] },
  }
  for (let j = 0; j < 2; j++) {
    const map = caseMatrices(fit)
    assert.ok(!map.has('screw0'))
    const actual = v(0, 0, 0).applyMatrix4(required(map.get('screw1')))
    near(actual.y, -0.235)
    near(actual.z, -20.32)
  }
  assert.ok(r.windows[2] != null)
  r.windows[2].lock.grip = [0, 0.6]
  assert.ok(!required(solve()).seated)
})
test('a ninety-degree factory board transforms holes, header dimensions and the CPU together', () => {
  const data: { components: ModelComponent[] } = {
    components: [
      { id: 'PCB', center: [152, 122, 0], size: [304, 244, 1.7] },
      { id: 'socket', center: [170, 124, 7], size: [46, 56, 12] },
    ],
  }
  const b = boardFit(
    data,
    { targets: { cpu: 'socket' }, mounts: [{ origin: [20, 15, 0] }] },
    { w: 244, h: 304, rules: { frame: { turns: 1 } } },
  )
  assert.ok(b != null)
  assert.deepEqual(b.holes, [[15, -284]])
  assert.ok(b.cpu)
  assert.deepEqual(b.cpu.min, [96, -157, 0.15])
  assert.deepEqual(b.cpu.max, [152, -111, 12.15])
})
