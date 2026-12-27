import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { registerStandoffs, postInstructions } from '../packages/fit/src/board-posts.js'
import { boardOrigin } from '@partscope/fit/case-fit'
import { caseMatrices } from '@partscope/fit/placement'
import { installSparePosts, removeSparePosts } from '../packages/renderer/src/assembly/board-posts.js'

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
}
const solve = (holes, t = tray) => registerStandoffs(t, { holes }, tray.at)

test('board registration uses measured bearing face and normal post fallback', () => {
  const b = { mount: { thickness: 2.054, compactThickness: 1.965 } }
  const origin = (mount, postProfile) => boardOrigin({ mounts: { board: { ...tray, postProfile } } }, mount)
  assert.deepEqual(origin(b), [4, 2, -3 + 2.054])
  assert.deepEqual(origin(b, 'compact'), [4, 2, -3 + 1.965])
  assert.deepEqual(origin({ mount: { thickness: 1.5 } }, 'compact'), [4, 2, -1.5])
  assert.deepEqual(origin(), tray.at)
})
test('board without a central bore never gets a post under that area', () => {
  const unneeded = solve([[0, 0]])
  assert.deepEqual(unneeded.hidden, ['b'])
  assert.deepEqual(unneeded.points, [tray.holes[0]])
  const shift = solve([
    [0, 0],
    [6, 2],
  ])
  assert.equal(shift.ok, true)
  assert.deepEqual(shift.moves, [{ ids: ['b'], from: 2, to: 3, translation: [4, 2, 0] }])
  assert.deepEqual(shift.seats, [1, 3])
  assert.match(postInstructions(shift), /2→3/)
  const frame = caseMatrices({ posts: shift })
  assert.deepEqual(new T.Vector3(...tray.holes[1]).applyMatrix4(frame.get('b')).toArray(), tray.holes[2])
  assert.equal(caseMatrices({ posts: shift }, new Set(['board'])).size, 0)
})
test('new supports are only inferred from an explicit spare template', () => {
  const h = [
    [0, 0],
    [2, 0],
    [6, 2],
  ]
  const full = solve(h)
  assert.deepEqual(full.copies, [{ id: 'a', to: 3, translation: [6, 2, 0] }])
  assert.match(postInstructions(full), /核对备件/)
  const few = solve(h, { ...tray, postTemplate: undefined })
  assert.equal(few.ok, false)
  assert.deepEqual(few.missing, [3])
  const legacy = solve(h, { ...tray, posts: null })
  assert.equal(legacy.ok, true)
  assert.equal(legacy.moves, undefined)
})
test('no steals, duplicate hits or blind snapping across missing holes', () => {
  assert.equal(
    solve([
      [0, 0],
      [0, 0],
    ]).ok,
    false,
  )
  const bad = solve([
    [0.6, 0],
    [0, 0],
  ])
  assert.equal(bad.ok, false)
  assert.deepEqual(bad.seats, [1])
  assert.equal(solve([[0.5, 0]]).ok, true)
  assert.equal(solve([[0, 0]], { ...tray, posts: [...tray.posts, tray.posts[0]] }).invalid, true)
})
test('extra support follows the case basis, releases its own instance and can be remounted', () => {
  const p = solve([
    [2, 0],
    [6, 2],
    [2, 8],
  ])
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
    const node = nodes[0]
    assert.ok(
      node
        .getWorldPosition(new T.Vector3())
        .sub(child.getWorldPosition(new T.Vector3()))
        .distanceTo(new T.Vector3(...p.copies[0].translation)) < 1e-6,
    )
    assert.equal(node.children[0].geometry, mesh.geometry)
    node.children[0].addEventListener('dispose', () => removals++)
    removeSparePosts(nodes)
    assert.equal(parent.children.length, 1)
    assert.ok(original.equals(child.matrixWorld))
  }
  assert.equal(removals, 3)
  child.visible = false
  assert.deepEqual(installSparePosts(kit, p), [])
})
