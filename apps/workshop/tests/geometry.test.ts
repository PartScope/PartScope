import { policy } from '../rules/contract.ts'
import type { Demo } from './support.ts'
import { required } from './assertions.ts'
import type { Project, BoardMap, Source } from '../engine/project-types.ts'
import type { Library } from '../engine/library.ts'
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { clone, demo } from './support.ts'
import { project, calibrate, inCircle, overlap, bounds, rectCorners } from '../lib/spatial.ts'
import { reconcile, samePopulation } from '../lib/reconciliation.ts'
import { placementChecks, partAt, validateBom, csvParts } from '../engine/assembly.ts'
import { registration, decideBoard, edit } from '../engine/project.ts'
import { audit, alignmentProblems, compatible } from '../engine/audit.ts'
import { reconcileSelection } from '../engine/inventory.ts'
const near = (a: number | undefined, b: number, t = 1e-5) =>
  assert.ok(Math.abs(required(a) - b) < t, a + ' ≠ ' + b)
let z: Demo, base: Project, board: BoardMap, s: undefined | Source, lib: Library
before(async () => {
  z = await demo()
  base = z.doc
  lib = z.lib
  s = base.sources.find((x) => x.board)
  board = lib.board(s)
})
after(() => z?.dispose())
test('PS-04 virtual reference passes preflight but cannot ship before real reviews', () => {
  const a = z.snap().audit
  assert.deepEqual(
    a.stages.map((q) => q.count),
    [0, 0, 0, 0, 0, 0, 0, 8, 1],
  )
  assert.equal(a.ready, false)
  assert.equal(a.canSign, false)
  assert.equal(required(a.inventory).open, 0)
  assert.equal(a.metrics.parts, 18)
  assert.equal(Object.keys(required(a.mapped)).length, 18)
  assert.ok(base.model != null)
  assert.equal(base.model.summary.triangles, 48176)
  assert.equal(base.model.summary.vertices, 144528)
  assert.equal(base.model.summary.nodes, 41)
  assert.equal(base.model.summary.noPBR, 0)
  assert.equal(base.model.summary.normalMissing, 0)
})
test('planar registration accounts for perspective, reverse mirror and independent residuals', () => {
  const T = [10, 0.2, 120, 0.13, 9.8, 40, 0.0006, -0.0002, 1]
  const mm: [number, number][] = [
    [0, 0],
    [40, 0],
    [40, 20],
    [0, 20],
    [35, 6],
    [10, 6],
  ]
  const pts = mm.map((q, i) => ({ px: project(T, q), mm: q, check: i >= 4 }))
  const a = calibrate(pts, 'front', 40, 20)
  assert.ok(a.rms < 1e-5)
  assert.ok(required(a.maxCheck) < 1e-5)
  assert.equal(a.mirrored, false)
  const pt = project(a.H, project(T, [18.1, 13.8]))
  near(pt[0], 18.1)
  near(pt[1], 13.8)
  assert.throws(() => calibrate(pts.slice(0, 3)), /4/)
  assert.throws(() => calibrate([...pts, required(pts[0])]), /重复/)
  const ag = base.align[required(s).id],
    fresh = (p: Project['align'][string]['points']) =>
      registration(base, required(s), { side: 'front', points: p })
  assert.ok(ag != null)
  assert.equal(required(ag.maxCheck) < 1e-6, true)
  const faulty = clone(ag.points),
    mmLast = required(required(faulty).at(-1)).mm
  const y = required(mmLast[1])
  mmLast[1] = y + policy.maxCheckMM - 0.01
  assert.equal(alignmentProblems(fresh(faulty), base.identity).length, 0)
  mmLast[1] = y + policy.maxCheckMM + 0.01
  assert.ok(alignmentProblems(fresh(faulty), base.identity).some((x) => x.includes('检查点偏差')))
  assert.ok(
    alignmentProblems(fresh(required(ag.points).slice(0, 4)), base.identity).some((x) => x.includes('缺少')),
  )
  assert.throws(() => registration(base, required(s), { side: 'back', points: required(ag).points }), /正面/)
  const back = base.sources.find((x) => x.view === 'back'),
    b = required(base.align[required(back).id])
  assert.equal(required(b).mirrored, true)
  assert.equal(alignmentProblems(b, base.identity).length, 0)
  assert.ok(alignmentProblems({ ...b, expected: false }, base.identity).some((x) => x.includes('镜像')))
  const region = partAt(base, required(back), [(88 - 20 + 6) * 18, (10 + 5) * 18, 8 * 18, 4 * 18])
  near(region.x, 16)
  near(region.y, 12)
  assert.throws(() => partAt(base, required(back), [0, 0, 2020, 2]), /原图范围/)
})
test('a plausible name is not a substitute for matching revision and proof', () => {
  const d = clone(base)
  assert.ok(s != null)
  assert.equal(compatible(d.identity, s), true)
  d.identity.revision = 'ZZ'
  assert.equal(compatible(d.identity, s), false)
  assert.throws(() => decideBoard(d, d.board), /板号和修订/)
  assert.ok(audit(lib, d).issues.find((x) => x.code === 'edition'))
  assert.throws(() => decideBoard(clone(base), { ...base.board, proof: required(s).id }), /另一份/)
})
test('C1 moved onto H1, wrong side, duplicate designators and actual collisions are reported', () => {
  const d = clone(base),
    find = (x: string) => required(d.bom.parts.find((p) => p.id === x))
  assert.ok(d.bom.zones[0] != null)
  Object.assign(find('C1'), { x: d.bom.zones[0].x, y: d.bom.zones[0].y, side: 'back', parent: 'C2' })
  Object.assign(find('C2'), { ref: 'C1', parent: 'C1' })
  Object.assign(find('C3'), { x: find('C4').x, y: find('C4').y })
  find('J1').proof = ''
  const a = placementChecks(d, board)
  for (const code of ['keepout', 'board_distance', 'board_side', 'cycle', 'duplicate_ref', 'unproven'])
    assert.ok(
      a.errors.some((e) => e.code === code),
      code,
    )
  assert.deepEqual(required(a.warnings.find((e) => e.code === 'collision')).ids.sort(), ['C3', 'C4'])
  assert.deepEqual(required(a.errors.find((e) => e.code === 'keepout')).ids, ['C1', 'H1'])
  assert.deepEqual(placementChecks(base, board).errors, [])
  const r = { x: 2, y: 2, w: 4, h: 0.5, angle: 45 }
  assert.ok(inCircle(r, { x: 2, y: 2, r: 0.5 }, 0.01))
  assert.ok(!inCircle(r, { x: 3, y: 1, r: 0.05 }, 0.01))
  assert.ok(overlap(r, { ...r, angle: -45 }, 0.01))
  assert.ok(!overlap(r, { ...r, y: 3 }, 0.01))
  assert.ok(bounds(rectCorners(r)).w > 3)
})
test('a missing MCU or an empty footprint cannot be silently discarded', () => {
  const d = clone(base),
    proof = d.identity.basis
  d.bom.parts = d.bom.parts.filter((p) => p.id !== 'U2')
  let a = audit(lib, d)
  assert.ok(a.inventory != null)
  assert.equal(a.inventory.open, 1)
  assert.ok(a.issues.find((x) => x.code === 'unaccounted' && x.message.includes('U2')))
  assert.throws(
    () =>
      reconcileSelection(lib, d, {
        refs: ['U2'],
        kind: 'empty',
        note: '没有装配证据',
        proof: required(s).id,
      }),
    /独立/,
  )
  assert.throws(
    () => reconcileSelection(lib, clone(d), { refs: ['U2'], kind: 'hole', note: '误归类为孔位', proof }),
    /中心/,
  )
  reconcileSelection(lib, d, { refs: ['U2'], kind: 'empty', note: '测试独立判定记录', proof })
  a = audit(lib, d)
  assert.equal(required(a.inventory).open, 0)
  assert.equal(required(a.inventory).empty, 1)
  assert.ok(
    a.issues.some((x) => x.stage === 'model'),
    'unmapped GLB mesh must still fail',
  )
  d.bom.parts.push(required(base.bom.parts.find((p) => p.id === 'U2')))
  assert.ok(audit(lib, d).issues.some((x) => x.code === 'unaccounted'))
  reconcileSelection(lib, d, { refs: ['U2'], kind: 'clear' })
  assert.equal(required(audit(lib, d).inventory).part, 16)
})
test('repeat population uses verified seed dimensions and transformed coordinates; rejects unlike parts and blocked holes atomically', async () => {
  const d = clone(base)
  const target = d.bom.parts.find((p) => p.ref === 'C2')
  d.bom.parts = d.bom.parts.filter((p) => !['C2', 'C3'].includes(p.id))
  const req = {
    kind: 'repeat',
    seed: 'C1',
    refs: ['C2', 'C3'],
    proof: d.identity.basis,
    note: '校验图两列对应实装',
  }
  assert.equal(reconcile(d, board).counts.open, 2)
  assert.equal(samePopulation(board.parts[0], board.parts[1]), false)
  assert.throws(() => reconcileSelection(lib, clone(d), { ...req, seed: 'J1' }), /同面/)
  reconcileSelection(lib, d, req)
  const q = d.bom.parts.find((x) => x.id === 'C2')
  for (const key of ['x', 'y', 'w', 'h', 'z', 'angle'] as const) near(required(q)[key], required(target)[key])
  assert.ok(q != null)
  assert.equal(required(q.repeat).seed, 'C1')
  assert.equal(reconcile(d, board).counts.open, 0)
  assert.deepEqual(placementChecks(d, board).errors, [])
  q.w += 0.15
  assert.ok(placementChecks(d, board).errors.some((x) => x.code === 'repeat_shape'))
  const local = clone(base)
  local.bom.parts = local.bom.parts.filter((p) => !['C2', 'C3'].includes(p.id))
  assert.ok(target != null)
  local.bom.zones.push({ ...required(base.bom.zones[0]), x: target.x, y: target.y, r: 0.72, id: 'H5' })
  const id = 'obstruction'
  local.id = id
  lib.commit(local, 0, 'temporary test')
  await assert.rejects(edit(lib, id, 'reconcile', { ...req, rev: 1 }), /整组/)
  assert.equal(required(lib.head(id)).rev, 1)
  assert.equal(lib.read(id).doc.bom.parts.length, 16)
})
test('BOM validation catches duplicate IDs and missing numeric columns', () => {
  const d = clone(base.bom)
  d.parts.push(required(d.parts[0]))
  assert.throws(() => validateBom(d), /重复/)
  assert.throws(() => csvParts('id,name,x,y,z,w,h,d\nTest,part,,0,0,1,2,3\n'), /毫米/)
})

import { traceAnchor, buildTrace, surface } from '../lib/tracing.ts'
test('3D traces project both faces and via locations with no fabricated copper or depth', () => {
  const a = z.snap().audit,
    q = traceAnchor(base, a)
  assert.ok(q)
  const t = buildTrace(board, q, 'DATA_0', base)
  assert.ok(t != null)
  assert.equal(t.refs, 4)
  assert.equal(t.lines.length, 9)
  assert.equal(t.vias.length, 1)
  assert.equal(t.pads.length, 12)
  for (const pad of t.pads) near(pad.at[2], pad.side === 'back' ? -3.9 : -2.3)
  assert.ok(t.vias[0] != null)
  near(t.vias[0].front[0], t.vias[0].back[0])
  assert.deepEqual(t.layers.sort(), ['B.Cu', 'F.Cu'])
  assert.equal(surface('In3.Cu'), 'projected')
  const blank = buildTrace({ ...board, routes: [], vias: [] }, q, t.name, base)
  assert.ok(blank != null)
  assert.equal(blank.projection, false)
  assert.equal(blank.lines.length, 0)
  assert.equal(blank.pads.length, 12)
  const unbound = clone(base)
  unbound.board.mode = 'pending'
  assert.equal(traceAnchor(unbound, a), null)
  assert.equal(
    traceAnchor(base, {
      ...a,
      issues: [{ stage: 'model', code: 'missing', message: 'missing model', target: '', ids: [] }],
    }),
    null,
  )
})
test('all drawn fixture segment ends meet a matching pad, via or another segment of that net', () => {
  const pts = new Map<string, number>(),
    key = (net: string, layer: string, x: number, y: number) =>
      [net, layer, x.toFixed(4), y.toFixed(4)].join('|')
  const add = (k: string) => pts.set(k, (pts.get(k) || 0) + 1)
  for (const p of board.parts)
    for (const pad of p.pins) add(key(pad.net, p.side === 'front' ? 'F.Cu' : 'B.Cu', pad.x, pad.y))
  for (const v of board.vias) for (const layer of ['F.Cu', 'B.Cu']) add(key(v.net, layer, v.x, v.y))
  const ends = board.routes.flatMap((r) => r.points.map(([x, y]) => key(r.net, r.layer, x, y)))
  ends.forEach(add)
  assert.deepEqual(
    ends.filter((k) => (pts.get(k) ?? 0) < 2),
    [],
  )
})
