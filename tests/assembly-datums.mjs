import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { brotliCompressSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { Box3 } from 'three'
import { loadPlateSeat } from '../packages/fit/src/cpu-seat.js'
import { pressureTabs } from '../packages/renderer/src/assembly/pressure-tabs.js'
import { fanDepthLimit, railConflict } from '../packages/fit/src/attachment-limits.js'
import { fanBounds } from '../packages/fit/src/fan-pose.js'
import { groupFactory } from '../packages/fit/src/fan-leads.js'
import { slotCovers } from '../packages/fit/src/expansion.js'
import { supportSeat } from '../packages/fit/src/gpu-support.js'
import { searchProducts } from '../apps/workshop/tools/ps-products.mjs'

test('both AM5 stampings bear on the shoulders of each measured lid, below the cooler', () => {
  const b = { socket: 'AM5' },
    p = { socket: 'AM5', contactZ: -1, ihsZ: 4.764 }
  for (const size of [
    [61.9109, 69.78, 8.4342],
    [60.8945, 68.28, 8.4342],
  ]) {
    const parts = [{ id: 'ILM', size }]
    for (const [rev, z] of [
      ['v-009bf15a3f524c', 4.2685],
      ['v-29779ca24d0942', 4.38447],
    ]) {
      const spec = loadPlateSeat(b, p, rev, parts)
      assert.ok(spec)
      assert.equal(spec.z, z)
      const tabs = pressureTabs(spec)
      assert.equal(tabs.children.length, 2)
      for (const [i, m] of tabs.children.entries()) {
        const box = new Box3().setFromObject(m)
        assert.ok(box.max.z < 5.764 - 0.55)
        assert.ok((i ? box.min.x : -box.max.x) > 17.1 && (i ? box.min.x : -box.max.x) < 17.4)
        assert.ok(Math.abs(box.min.z - spec.land) < 0.001)
        const pos = m.geometry.getAttribute('position')
        assert.ok(
          Array.from({ length: pos.count }, (_, j) => j).some(
            (j) =>
              pos.getX(j) > 17.3 &&
              pos.getX(j) < 18.3 &&
              Math.abs(pos.getZ(j) - z - spec.slope * (pos.getX(j) - 17.75)) < 0.001,
          ),
        )
      }
      assert.equal(
        loadPlateSeat({ ...b, rules: { frame: { integralTabs: true } } }, p, rev, parts),
        undefined,
      )
      assert.equal(loadPlateSeat(b, { ...p, socket: 'LGA1851' }, rev, parts), undefined)
      assert.equal(loadPlateSeat(b, p, rev, []), undefined)
    }
    assert.equal(loadPlateSeat(b, p, 'unknown', parts), undefined)
  }
})
test('angled bays, shared rails, slot bands and adapter covers use installed hardware', () => {
  const d = Math.SQRT1_2
  assert.deepEqual(fanBounds({ into: [0, d, d] }, {}, 120, 25), [120, 102.530483, 102.530483])
  assert.equal(
    fanDepthLimit(
      {
        thicknessByGpuSlots: [
          { slots: 2, max: 25 },
          { slots: 3, max: 15 },
        ],
      },
      { size: [200, 120, 40.65] },
    ),
    15,
  )
  const face = { railGroup: 'side', railFace: 'a' }
  assert.equal(railConflict(face, { ...face, railFace: 'b' }), true)
  assert.equal(railConflict(face, face), false)
  const slots = [{ id: 'x', coverParts: ['panel'] }]
  assert.deepEqual(slotCovers(slots, { accessories: [{ location: 'x', place: false }] }), [])
  assert.deepEqual(slotCovers(slots, { accessories: [{ location: 'x', place: true }] }), ['panel'])
})
test('a swap breaks the factory PWM chain and unknown load stays unknown', () => {
  const fan = (order, amps) => ({
    owner: 'chassis',
    slot: String(order),
    lead: { chain: { order, family: 'row', limit: 3 }, amps },
  })
  const rows = [fan(2, 0.3), fan(1, 0.2), fan(4, 0.2)]
  const [first, last] = groupFactory(rows)
  assert.deepEqual(first.slots, ['1', '2'])
  assert.equal(first.lead.amps, 0.5)
  assert.equal(last.slot, '4')
  assert.equal(rows[1].lead.amps, 0.2)
  assert.equal(groupFactory([rows[1], fan(2)])[0].lead.amps, undefined)
})
test('stand fits on its foot, but the upright must clear the card and side panel', () => {
  const c = { gpu: { min: [0, 100, 0], max: [200, 145, 100] } }
  const s = {
    size: [62, 170, 47],
    footprint: [62, 19],
    base: [0, 0, 0],
    pad: [-22, 90, -25],
    minHeight: 80,
    maxHeight: 150,
    column: { min: [-30, 0, -7], max: [30, 170, 8] },
    bounds: { min: [-31, 0, -35], max: [31, 170, 12] },
  }
  const h = {
    layout: 'direct',
    supportSurfaces: [{ label: 'shelf', min: [100, 0, 100], max: [200, 0, 124] }],
  }
  assert.equal(supportSeat(h, c, s)?.delta, 10)
  assert.equal(supportSeat({ ...h, sideInnerZ: { positive: 117 } }, c, s), undefined)
  assert.equal(supportSeat({ ...h, supportSurfaces: [] }, c, s), undefined)
})
test('reuse search reads active revisions and compares decoded geometry', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ps-reuse-'))
  const db = new DatabaseSync(join(dir, 'index.sqlite'))
  const manifest = { category: 'fan', scope: 'public', id: 'demo', name: 'Mighty 40', version: '1.0.0' }
  db.exec('CREATE TABLE packages(id,version,data); CREATE TABLE active(id,version,state)')
  db.prepare('INSERT INTO packages VALUES(?,?,?)').run('demo', '1.0.0', JSON.stringify({ manifest }))
  db.prepare('INSERT INTO active VALUES(?,?,?)').run('demo', '1.0.0', 'enabled')
  const repo = join(dir, 'models'),
    src = join(repo, 'fan', 'demo')
  mkdirSync(src, { recursive: true })
  writeFileSync(join(src, 'model.json'), JSON.stringify(manifest))
  writeFileSync(join(src, 'product.glb.br'), brotliCompressSync(Buffer.from('test')))
  const search = () =>
    searchProducts(['mighty-40'], { library: dir, repo, workshop: dir, category: 'fan', hash: true })
  assert.deepEqual(
    search().map((r) => r.source),
    ['installed', 'repository'],
  )
  db.exec("UPDATE active SET state='disabled'")
  db.close()
  assert.equal(search().length, 1)
  assert.equal(search()[0].glbSha256, createHash('sha256').update('test').digest('hex'))
})
