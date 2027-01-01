import type { Triple } from '@partscope/fit/types'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { registerStandoffs, postInstructions } from '../packages/fit/src/board-posts.ts'
import { boardOrigin } from '@partscope/fit/case-fit'
import { caseMatrices } from '@partscope/fit/placement'
import { installSparePosts, removeSparePosts } from '../packages/renderer/src/assembly/board-posts.ts'

const tray = {
  at: [4, 2, 1],
  holes: [
    [4, 2, -3],
    [6, 2, -3],
    [10, 4, -3],
    [6, 10, -3],
  ],
  posts: [
    { id: 'a', seat: 1 },
    { id: 'b', seat: 2 },
  ],
  postTemplate: 'a',
} satisfies Parameters<typeof registerStandoffs>[0] & { at: Triple }
const solve = (holes: number[][], t: Parameters<typeof registerStandoffs>[0] = tray) =>
  required(registerStandoffs(t, { holes }, tray.at))
function placed(value: ReturnType<typeof solve>) {
  assert.ok('copies' in value)
  return value
}

test('board registration uses measured bearing face and normal post fallback', () => {
  const b = { mount: { thickness: 2.054, compactThickness: 1.965 } }
  const origin = (mount?: Parameters<typeof boardOrigin>[1], postProfile?: string) =>
    boardOrigin({ mounts: { board: { ...tray, postProfile } } }, mount)
  assert.deepEqual(origin(b), [4, 2, -3 + 2.054])
  assert.deepEqual(origin(b, 'compact'), [4, 2, -3 + 1.965])
  assert.deepEqual(origin({ mount: { thickness: 1.5 } }, 'compact'), [4, 2, -1.5])
  assert.deepEqual(origin(), tray.at)
})
test('board without a central bore never gets a post under that area', () => {
  const unneeded = placed(solve([[0, 0]]))
  assert.ok(unneeded != null)
  assert.deepEqual(unneeded.hidden, ['b'])
  assert.deepEqual(unneeded.points, [tray.holes[0]])
  const shift = placed(
    solve([
      [0, 0],
      [6, 2],
    ]),
  )
  assert.ok(shift != null)
  assert.equal(shift.ok, true)
  assert.deepEqual(shift.moves, [{ ids: ['b'], from: 2, to: 3, translation: [4, 2, 0] }])
  assert.deepEqual(shift.seats, [1, 3])
  assert.match(postInstructions(shift), /2→3/)
  const frame = caseMatrices({ posts: shift })
  assert.deepEqual(
    new T.Vector3(...required(tray.holes[1])).applyMatrix4(required(frame.get('b'))).toArray(),
    tray.holes[2],
  )
  assert.equal(caseMatrices({ posts: shift }, new Set(['board'])).size, 0)
})
test('new supports are only inferred from an explicit spare template', () => {
  const h: [number, number][] = [
    [0, 0],
    [2, 0],
    [6, 2],
  ]
  const full = placed(solve(h))
  assert.ok(full != null)
  assert.deepEqual(full.copies, [{ id: 'a', to: 3, translation: [6, 2, 0] }])
  assert.match(postInstructions(full), /核对备件/)
  const few = placed(solve(h, { ...tray, postTemplate: undefined }))
  assert.ok(few != null)
  assert.equal(few.ok, false)
  assert.deepEqual(few.missing, [3])
  const legacy = solve(h, { ...tray, posts: null })
  assert.ok(legacy != null)
  assert.equal(legacy.ok, true)
  assert.equal('moves' in legacy ? legacy.moves : undefined, undefined)
})
test('no steals, duplicate hits or blind snapping across missing holes', () => {
  assert.equal(
    solve([
      [0, 0],
      [0, 0],
    ]).ok,
    false,
  )
  const bad = placed(
    solve([
      [0.6, 0],
      [0, 0],
    ]),
  )
  assert.ok(bad != null)
  assert.equal(bad.ok, false)
  assert.deepEqual(bad.seats, [1])
  assert.equal(solve([[0.5, 0]]).ok, true)
  const duplicate = solve([[0, 0]], { ...tray, posts: [...tray.posts, required(tray.posts[0])] })
  assert.equal('invalid' in duplicate && duplicate.invalid, true)
})
test('extra support follows the case basis, releases its own instance and can be remounted', () => {
  const p = placed(
    solve([
      [2, 0],
      [6, 2],
      [2, 8],
    ]),
  )
  const parent = new T.Group(),
    child = new T.Group()
  parent.rotation.x = 1.1
  parent.position.set(-21, 15, 3)
  parent.add(child)
  child.position.set(0, 12, 3)
  const mesh = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), 1)
  child.add(mesh)
  parent.updateMatrixWorld()
  const original = child.matrixWorld.clone()
  const kit = { parts: new Map([['a', child]]) }
  let removals = 0
  for (let j = 0; j < 3; j++) {
    const nodes = installSparePosts(kit, p)
    assert.equal(nodes.length, 1)
    const node = required(nodes[0])
    assert.ok(p != null)
    assert.ok(
      node
        .getWorldPosition(new T.Vector3())
        .sub(child.getWorldPosition(new T.Vector3()))
        .distanceTo(new T.Vector3(...required(p.copies[0]).translation)) < 1e-6,
    )
    const copy = node.children[0]
    assert.ok(copy instanceof T.InstancedMesh)
    assert.equal(copy.geometry, mesh.geometry)
    copy.addEventListener('dispose', () => removals++)
    removeSparePosts(nodes)
    assert.equal(parent.children.length, 1)
    assert.ok(original.equals(child.matrixWorld))
  }
  assert.equal(removals, 3)
  child.visible = false
  assert.deepEqual(installSparePosts(kit, p), [])
})
