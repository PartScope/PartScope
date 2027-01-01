import type {
  Triple,
  BoardRules,
  ModelComponent,
  ChassisInfo,
  AssemblyAssets,
  AssemblyLayout,
} from '@partscope/fit/types'
import { required } from './assertions.ts'
import {
  boardInfo,
  caseFit,
  fanMount,
  sampleCase,
  sampleEvaluation,
  sampleBoardFrame,
  sampleProduct,
  xyz,
} from './fit-fixtures.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { brotliCompressSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { Box3, BufferGeometry, Float32BufferAttribute, Group, Mesh, Quaternion, Vector3 } from 'three'
import { boardFrame, memoryEdgeTurn } from '../packages/fit/src/placement.ts'
import { memoryRotation } from '../packages/fit/src/memory-bridge.ts'
import { routingSpace } from '../packages/fit/src/routing.ts'
import { loadPlateSeat } from '../packages/fit/src/cpu-seat.ts'
import { pressureTabs } from '../packages/renderer/src/assembly/pressure-tabs.ts'
import { fanDepthLimit, railConflict } from '../packages/fit/src/attachment-limits.ts'
import { fanBounds } from '../packages/fit/src/fan-pose.ts'
import { groupFactory } from '../packages/fit/src/fan-leads.ts'
import { slotCovers } from '../packages/fit/src/expansion.ts'
import { supportSeat } from '../packages/fit/src/gpu-support.ts'
import { searchProducts } from '../apps/workshop/tools/ps-products.ts'

test('both AM5 stampings bear on the shoulders of each measured lid, below the cooler', () => {
  const b = boardInfo(),
    p = { socket: 'AM5', contactZ: -1, ihsZ: 4.764 }
  for (const size of [
    [61.9109, 69.78, 8.4342],
    [60.8945, 68.28, 8.4342],
  ] satisfies Triple[]) {
    const parts = [{ id: 'ILM', size, center: xyz(0, 0, 0) }]
    for (const [rev, z] of [
      ['v-009bf15a3f524c', 4.2685],
      ['v-29779ca24d0942', 4.38447],
    ] as const) {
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
        assert.ok(m instanceof Mesh && m.geometry instanceof BufferGeometry)
        const geometry: BufferGeometry = m.geometry
        const pos = geometry.getAttribute('position')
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
  assert.deepEqual(
    fanBounds({ ...fanMount('angled'), into: [0, d, d] }, undefined, 120, 25),
    [120, 102.530483, 102.530483],
  )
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
  const fan = (order: number, amps?: number) => ({
    owner: 'chassis',
    usage: 'fan',
    slot: String(order),
    lead: { chain: { order, family: 'row', limit: 3 }, amps },
  })
  const rows = [fan(2, 0.3), fan(1, 0.2), fan(4, 0.2)]
  const [first, last] = groupFactory(rows)
  assert.ok(first && last)
  assert.deepEqual(first.slots, ['1', '2'])
  assert.equal(first.lead.amps, 0.5)
  assert.equal(last.slot, '4')
  assert.ok(rows[1] != null)
  assert.equal(rows[1].lead.amps, 0.2)
  assert.equal(required(groupFactory([rows[1], fan(2)])[0]).lead.amps, undefined)
})
test('stand fits on its foot, but the upright must clear the card and side panel', () => {
  const c = caseFit({ gpu: { min: [0, 100, 0], max: [200, 145, 100] } })
  const s: Parameters<typeof supportSeat>[2] = {
    size: [62, 170, 47],
    magneticOnly: false,
    footprint: [62, 19],
    base: [0, 0, 0],
    pad: [-22, 90, -25],
    minHeight: 80,
    maxHeight: 150,
    column: { min: [-30, 0, -7], max: [30, 170, 8] },
    bounds: { min: [-31, 0, -35], max: [31, 170, 12] },
  }
  const h: ChassisInfo = {
    ...sampleCase(),
    layout: 'direct',
    supportSurfaces: [{ label: 'shelf', min: [100, 0, 100], max: [200, 0, 124] }],
  }
  assert.equal(supportSeat(h, c, s)?.delta, 10)
  assert.equal(supportSeat({ ...h, sideInnerZ: { positive: 117, negative: -117 } }, c, s), undefined)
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
  assert.equal(required(search()[0]).glbSha256, createHash('sha256').update('test').digest('hex'))
})

test('DDR5 seating follows the card stop and key through board rotation and slot aliases', () => {
  const pcb: ModelComponent = { id: 'PCB', center: [100, 125, -1], size: [200, 250, 2] }
  const slot: ModelComponent = { id: 'DIMM_A', center: [180, 92.3625, 8.6835], size: [7.31, 144.915, 17.391] }
  const asset = { data: { components: [pcb, slot], dimensions: { width: 200, height: 250 } } }
  const frame: BoardRules['frame'] = {}
  const info = { ...boardInfo(), w: 200, h: 250, type: 'DDR5', rules: { frame } }
  const check = (center: number[], direction: number[]) => {
    const seat = boardFrame(asset, info).memory('A')
    assert.ok(seat?.center != null)
    assert.ok(seat.center.distanceTo(new Vector3(...center)) < 1e-5)
    assert.ok(new Vector3(1, 0, 0).applyQuaternion(seat.rot).distanceTo(new Vector3(...direction)) < 1e-5)
    assert.ok(new Vector3(0, 1, 0).applyQuaternion(seat.rot).distanceTo(new Vector3(0, 0, 1)) < 1e-5)
  }
  check([80, 33, 5.1], [0, -1, 0])
  slot.size = [7.288, 145.526, 17.173]
  slot.center = [180, 91.4285, 8.6805]
  check([80, 33, 5.1], [0, -1, 0])
  frame.turns = 1
  check([-33, 80, 5.1], [1, 0, 0])
  frame.seats = { A: { at: [179, 93, 1.91], axis: [0, -1, 0] } }
  check([-32, 79, 1.91], [-1, 0, 0])
})

test('DDR5 edge polarity follows transformed contact banks unless explicitly registered', () => {
  const edge = new Group()
  const points: number[] = []
  for (let i = 0; i < 144; i++) {
    const x = i < 75 ? -63.325 + 0.85 * i : 5.525 + 0.85 * (i - 75)
    points.push(x - 0.3, 0, 0, x + 0.3, 0, 0)
  }
  const geom = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3))
  const contacts = new Mesh(geom)
  edge.add(contacts)
  edge.position.x = 3.5
  for (const turn of [0, 2]) {
    contacts.rotation.y = (turn * Math.PI) / 2
    edge.updateWorldMatrix(true, true)
    const bounds = new Box3().setFromObject(edge, true)
    assert.equal(memoryEdgeTurn(edge, bounds, { type: 'DDR5' }), turn)
    assert.equal(memoryEdgeTurn(edge, bounds, { type: 'DDR4' }), undefined)
    assert.equal(memoryEdgeTurn(edge, bounds, { type: 'DDR5', edgeTurn: 0 }), undefined)
  }
  const base = new Quaternion()
  const dimm = { type: 'DDR5', gb: 16, height: 40 }
  assert.equal(memoryRotation(base, { ...dimm, edgeTurn: 0 }, 2), base)
  const flipped = memoryRotation(base, dimm, 2)
  assert.ok(new Vector3(1, 0, 0).applyQuaternion(flipped).x < -0.999)
  assert.equal(new Vector3(0, 1, 0).applyQuaternion(flipped).y, 1)
})

test('memory routing covers each spreader and retains the board offset on single-sided sticks', () => {
  const info = { height: 40, gb: 16, type: 'DDR5' }
  const result = sampleEvaluation({ memory: info })
  result.fit.dimm = ['A']
  const product = sampleProduct({
    id: 'dimm',
    type: 3,
    assembly: { hash: 'sample', width: 140, height: 40, depth: 8, areas: [] },
  })
  result.rows.memory = {
    role: 'memory',
    info,
    product,
    name: product.name,
    id: product.id,
    brand: product.brand,
  }
  const rot = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)
  const memory = () => ({
    center: new Vector3(0, 0, 5),
    rot,
    shift: new Vector3(),
    ref: false,
    size: undefined,
  })
  const layout: AssemblyLayout = {
    hidden: new Set(),
    center: new Vector3(),
    plan: {},
    b: { ...sampleBoardFrame(), valid: true, w: 244, h: 305, memory },
  }
  const assets: AssemblyAssets = {
    memory: { data: { components: [{ id: 'edge', size: [140, 1, 1], center: [70, 39, -0.5] }] } },
  }
  const bounds = () => required(routingSpace(result, layout, assets).obstacles.find((q) => q.label === 'A'))
  const one = bounds()
  assert.ok(new Vector3(...one.min).distanceTo(new Vector3(-70, -4.5, 5)) < 1e-6)
  assert.ok(new Vector3(...one.max).distanceTo(new Vector3(70, 3.5, 45)) < 1e-6)
  result.v.memory = {
    ...info,
    modules: [
      { ids: ['left'], edge: [0, 0, 0] },
      { ids: ['right'], edge: [0, 0, 0] },
    ],
    length: 136,
    thickness: 6,
  }
  const kit = bounds()
  assert.ok(new Vector3(...kit.max).distanceTo(new Vector3(68, 3, 45)) < 1e-6)
})
