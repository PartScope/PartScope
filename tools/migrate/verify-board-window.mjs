// An unchanged rear aperture can have new neighbours after a board revision.
// Re-run the whole board against the named wall. Require the exact same
// contact surfaces, not just the same component names or bounding boxes.
import { fixture, scanMeshes } from '../../apps/workshop/tools/ps/fixture.mjs'
import { boardFrame } from '../../packages/fit/src/placement.js'
import { boardOrigin } from '@partscope/fit/case-fit'
import { Matrix4, Vector3 } from 'three'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const read = (f) => JSON.parse(readFileSync(f, 'utf8'))

function surfaceDigest(part) {
  const h = createHash('sha256')
  for (const { m, g } of part.meshes) {
    h.update(JSON.stringify([m.elements, g.attributes.position.count, g.index?.count]))
    h.update(g.attributes.position.array)
    if (g.index) h.update(g.index.array)
  }
  return h.digest('hex')
}

export async function reviewWindow(source, housing, prior, current, { frame, contact, references = [] }) {
  assert.equal(housing.category, 'chassis')
  assert.equal(prior.category, 'board')
  assert.equal(current.category, 'board')
  assert.equal(current.id, prior.id)
  assert.ok(frame && Array.isArray(contact) && contact.length)
  const h = read(source(housing, 'assembly')).info
  const rear = (await fixture(readFileSync(source(housing, 'geometry')))).filter((p) => p.id === frame)
  assert.equal(rear.length, 1, frame)
  async function probe(model) {
    const info = read(source(model, 'assembly')).info
    const b = boardFrame(read(source(model, model.entries.viewer ? 'viewer' : 'catalog')), info)
    const origin = new Vector3(...boardOrigin(h, info))
    const pose = new Matrix4().compose(origin.add(new Vector3(b.w / 2, -b.h / 2, 0)).add(b.origin), b.q, b.s)
    const board = await fixture(readFileSync(source(model, 'geometry')), pose)
    const surfaces = {}
    for (const key of [...contact, ...references]) {
      const part = board.find((p) => p.id === key)
      assert.ok(part && part.meshes.length, key)
      surfaces[key] = surfaceDigest(part)
    }
    const hits = scanMeshes(rear, board).sort((a, b) => a.part.localeCompare(b.part))
    assert.deepEqual(
      hits.map((h) => h.part),
      [...contact].sort((a, b) => a.localeCompare(b)),
      frame,
    )
    return { surfaces, hits }
  }
  const original = await probe(prior)
  const updated = await probe(current)
  assert.deepEqual(updated, original, 'Updated board/window contact requires manual review')
  return {
    frame,
    housing: housing.id,
    board: current.id,
    from: prior.version,
    to: current.version,
    wall: surfaceDigest(rear[0]),
    ...updated,
  }
}
