import { sampleProject } from './project-fixtures.ts'
import { testLibrary } from './support.ts'
import type { XY } from '../engine/project-types.ts'
import { required } from './assertions.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { sha } from '../engine/util.ts'
import { rectCorners, invert, dist } from '../lib/spatial.ts'
import { sample, locate, keepouts, interference } from '../engine/crew/donor/annotation-frame.ts'
import { mappedPart } from '../engine/crew/donor/annotation-geometry.ts'
import { survey, audit, unclaimed } from '../engine/crew/donor/annotation-survey.ts'
import { blank, patch, recompute, editSchema } from '../engine/crew/donor/annotation-ops.ts'
import { annotatedImage, regionsOf } from '../engine/crew/donor/annotation-image.ts'
import { donorAnnotationResult, donorAnnotationState } from '../engine/crew/donor/annotation.ts'
import { issueDonorGrant, donorResult, donorState } from '../engine/crew/donor/index.ts'
import { target } from '../engine/crew/donor/refs.ts'

// Synthetic asymmetric high-contrast calibration chart. No photograph or
// captured positions are used here. Millimeters deliberately differ from
// the production card and the image has no association with a product.
const expected = 'aabbccddeeff1122'
const f = {
  edgeX: 70,
  top: 4.75,
  bottom: 36,
  pcbWidth: 133.35,
  left: 3.325,
  right: 136.675,
  z: 0.75,
  seatZ: 0.135,
  thickness: 1.23,
  keyX: 68.575,
}
const pxToMM = [0.1, 0, -2, 0, -0.1, 36, 0, 0, 1]
const fit = {
  pxToMM,
  mmToPX: invert(pxToMM),
  maxCheck: 0.14,
  points: ['hole', 'upper', 'lower'].flatMap((a) =>
    ['left', 'right'].map((b, i) => ({ name: a + '-' + b, px: [i, 1] })),
  ),
}
const source = { id: 'chart', width: 1410, height: 370, transform: fit, hash: 'chart' }
const basis = { frame: f, fit, source, proof: 'demo', zones: keepouts(f, source) }
const abs = (a: number | undefined, b: number) =>
  assert.ok(Math.abs(required(a) - b) < 0.0001, a + ' != ' + b)
const form = (id: string, category: string, l: number, t: number, w: number, h: number) => ({
  id,
  category,
  sourceBox: [l, t, w, h] as [number, number, number, number],
})
test('layout is reflected to front XY, placed at the opposite board face and has no invented height', () => {
  const p = mappedPart(basis, form('D01', 'dram', 160, 165, 81, 92))
  abs(p.w, 8.1)
  abs(p.h, 9.2)
  abs(p.x, 118.625)
  abs(p.y, 21.1)
  assert.equal(p.side, 'back')
  assert.equal(p.z, 0.135)
  assert.equal(p.zBasis, 'seat')
  assert.equal(p.d, null)
  assert.deepEqual(p.uncertainty, { xy: 0.25, z: null, height: null })
  assert.equal(p.level, 'inferred')
  assert.equal(p.sourceHash, basis.source.hash)
  assert.deepEqual(p.sourceBox, [160, 165, 81, 92])
  const [rawX, rawY] = sample(f, fit, [p.x, p.y])
  abs(rawX, 200.5)
  abs(rawY, 211)
  assert.equal(p.proof, 'chart')
  assert.ok(dist(locate(f, fit, [rawX, rawY]), [p.x, p.y]) < 1e-5)
})
test('rotated four-corner measurements preserve width and recover the correct reflected angle', () => {
  const quad = rectCorners({ x: 800, y: 110, w: 33, h: 14, angle: 48.2 })
  const led = { id: 'LED3', category: 'led', quad }
  const p = mappedPart(basis, led)
  abs(p.w, 3.3)
  abs(p.h, 1.4)
  abs(p.angle, -48.2)
  const projection = rectCorners(p).map((pt) => sample(f, fit, pt))
  assert.ok(quad.every((q) => projection.some((t) => dist(t, q) < 0.001)))
  assert.throws(() => mappedPart(basis, { ...led, quad: [...quad].reverse() }), /顺时针/)
  assert.throws(() => mappedPart(basis, { ...led, sourceBox: [780, 91, 43, 43] }), /其中一种/)
  assert.throws(() => mappedPart(basis, { ...led, quad: [...quad.slice(0, 3), [810, 130]] }), /四角/)
})
test('non-affine plane retains position and exposes extrapolation uncertainty', () => {
  const pxToMM = [0.1, -0.002, -2, 0.006, -0.101, 31, 0.000022, 0.000033, 1]
  const camera = { ...fit, pxToMM, mmToPX: invert(pxToMM) }
  const inclined = { ...basis, fit: camera }
  for (const p of [
    [530, 106],
    [896, 237],
    [103, 160],
  ]) {
    assert.ok(dist(sample(f, camera, locate(f, camera, p)), p) < 1e-6)
  }
  const a = mappedPart(inclined, form('C1', 'capacitor', 400, 85, 13, 9))
  const b = mappedPart(inclined, form('C2', 'capacitor', 400, 215, 13, 9))
  assert.ok(a.uncertainty.xy > b.uncertainty.xy)
})
test('replay rejects an invalid identity, invisible material claims, bad footprint or out-of-board region', () => {
  const p = form('A1', 'ic', 660, 161, 35, 38)
  for (const q of [
    { name: 'unproven' },
    { d: 1 },
    { x: 100 },
    { verified: true },
    { angle: 90 },
    { material: 'gold' },
    { sourceHash: 'x' },
    { level: 'verified' },
    { package: 'land' },
    { id: 'EDGE1' },
    { id: 'D8FH1' },
    { sourceBox: [674, 2, 40, 40] },
    { sourceBox: [1308, 450, 10, 10] },
    { sourceBox: [100, 100, 0.1, 0.4] },
    { category: 'spd' },
  ])
    assert.throws(() => mappedPart(basis, { ...p, ...q }))
})
test('holes, side latches, flared key and contact strip are keepouts after reflection', () => {
  const zones = basis.zones
  assert.equal(zones.length, 8)
  for (const z of zones) {
    const part = { id: 'U1', x: z.x, y: z.y, w: 0.23, h: 0.45, angle: 38 }
    assert.ok(interference([part], zones).some((i) => i.includes(z.id)))
  }
  const left = required(zones.find((z) => z.id === 'HOLE_LEFT'))
  assert.equal(left.annulus, null)
  assert.equal(left.r, 0.75)
  assert.deepEqual(left.observed, [1, 1])
  const a = { id: 'A1', x: 70, y: 10, w: 2, h: 2, angle: 0 }
  assert.equal(interference([a, { ...a, id: 'A2', x: 71.95 }], zones).length, 1)
  assert.equal(interference([a, { ...a, id: 'A2', x: 72 }], zones).length, 0)
})
async function chart() {
  const { width: W, height: H } = basis.source
  const data = Buffer.alloc(W * H * 3, 80)
  type ChartMark = ReturnType<typeof form> | { id: string; category: string; quad: XY[] }
  const marks: ChartMark[] = []
  const draw = (p: ChartMark, gray: number) => {
    marks.push(p)
    let points: XY[]
    if ('quad' in p) points = p.quad
    else {
      const [x, y, w, h] = p.sourceBox
      points = rectCorners({ x: x + w / 2, y: y + h / 2, w, h })
    }
    const l = Math.floor(Math.min(...points.map((a) => a[0]))),
      t = Math.floor(Math.min(...points.map((a) => a[1])))
    const r = Math.ceil(Math.max(...points.map((a) => a[0]))),
      b = Math.ceil(Math.max(...points.map((a) => a[1])))
    for (let v = t; v < b; v++)
      for (let u = l; u < r; u++) {
        if (
          !points.every(([px, py], i) => {
            const [a, b] = required(points[(i + 1) % 4])
            return (a - px) * (v + 0.5 - py) - (b - py) * (u + 0.5 - px) >= 0
          })
        )
          continue
        const i = 3 * (v * W + u)
        for (let c = 0; c < 3; c++) data[i + c] = gray
      }
  }
  for (let i = 0; i < 8; i++)
    draw(form('D' + (i + 1), 'dram', 82 + i * 116 + (i >= 4 ? 264 : 0), 191, 70, 80), 40)
  draw(form('U1', 'ic', 662, 90, 25, 18), 42)
  draw(form('U2', 'pmic', 707, 113, 36, 38), 37)
  draw(form('M1', 'inductor', 630, 127, 25, 25), 163)
  draw({ id: 'L1', category: 'led', quad: rectCorners({ x: 567, y: 91, w: 27, h: 13, angle: -37 }) }, 224)
  draw(form('L2', 'led', 660, 231, 31, 15), 221)
  draw(form('P1', 'pad', 924, 98, 9, 7), 200)
  draw(form('T1', 'testpoint', 65, 75, 8, 8), 223)
  for (const [n, x] of [104, 625, 1156].entries()) draw(form('C' + n, 'passive', x, 174, 13, 7), 172)
  const bytes = await sharp(data, { raw: { width: W, height: H, channels: 3 } })
    .png()
    .toBuffer()
  const ref = { ...basis, source: { ...basis.source, hash: sha(bytes) } }
  return { specimen: await survey(ref, bytes), bytes, marks }
}
test('optical audit succeeds only after complete individually measured synthetic chart; receipt rejects tampering', async () => {
  const { specimen, bytes, marks } = await chart()
  const { next, failed } = patch(specimen, blank(), { expected, parts: marks })
  assert.deepEqual(failed, [])
  assert.deepEqual(next.issues, [])
  assert.equal(next.parts.length, marks.length)
  assert.equal(next.inventory.counts.dram, 8)
  assert.equal(unclaimed(specimen, next.parts).length, 0)
  assert.deepEqual(recompute(specimen, next), next)
  const mutations: ((layout: typeof next) => unknown)[] = [
    (v) => required(v.parts[0]).x++,
    (v) => required(v.inputs[0]?.sourceBox)[0]++,
    (v) => (v.inventory.parts = 1),
    (v) => (v.survey = 'changed'),
    (v) => (required(v.parts[0]).uncertainty.xy = 9),
  ]
  for (const mutate of mutations) {
    const stale = structuredClone(next)
    mutate(stale)
    assert.throws(() => recompute(specimen, stale))
  }
  const img = await annotatedImage(specimen, bytes, next, {
    overlay: 'measure',
    labels: true,
    crop: [345, 86, 370, 192],
    maxEdge: 780,
  })
  assert.deepEqual(img.region, [345, 86, 370, 192])
  assert.equal((await sharp(img.image).metadata()).width, 780)
  const broken = Buffer.from(bytes)
  broken[0] = required(broken[0]) ^ 1
  await assert.rejects(survey(specimen.basis, broken), /哈希/)
})
test('missed large structures, empty background, overlaps and exclusions are never silently passed', async () => {
  const { specimen, marks } = await chart()
  const { next } = patch(specimen, blank(), { expected, parts: marks })
  const q = patch(specimen, next, {
    expected,
    remove: ['U1', 'D1', 'M1', 'L1'],
    parts: [form('U3', 'ic', 1000, 56, 23, 20)],
  })
  assert.equal(q.failed.length, 1)
  assert.ok(q.next.issues.some((t) => t.includes('大封装')))
  assert.ok(q.next.issues.some((t) => t.includes('模压')))
  assert.ok(q.next.issues.some((t) => t.includes('SPD')))
  assert.ok(q.next.issues.some((t) => t.includes('旋转')))
  assert.ok(q.next.inventory.required > 0)
  const pending = regionsOf(specimen, q.next, 'pending')
  const unresolved = patch(specimen, q.next, {
    expected,
    exclusions: [{ regions: pending.map((v) => v.id), reason: 'unclear' }],
  })
  assert.ok(unresolved.next.issues.some((t) => t.includes('大块')))
  const duplicate = patch(specimen, next, { expected, parts: [{ ...required(marks[0]), id: 'D12' }] })
  assert.ok(duplicate.next.issues.some((t) => t.includes('重叠')))
  const opt = audit(specimen, next.parts, [{ region: 'R981' }])
  assert.ok(opt.issues.some((t) => t.includes('R981')))
})
test('candidate optical picks bind exact native bounds and forbid package identity or inferred arrays', async () => {
  const { specimen } = await chart()
  const region = specimen.regions.find((r) => r.box[2] === 9)
  assert.ok(region)
  const q = patch(specimen, blank(), { expected, picks: [{ category: 'pad', groups: [region.id] }] })
  assert.ok(q.next.parts[0] != null)
  assert.deepEqual(q.next.parts[0].sourceBox, region.box)
  assert.equal(q.next.parts[0].id, 'X' + region.id.slice(1))
  for (const k of ['led', 'dram', 'pmic', 'ic']) {
    const q = patch(specimen, blank(), { expected, picks: [{ category: k, groups: [region.id] }] })
    assert.equal(q.failed.length, 1)
  }
  assert.throws(() => editSchema.parse({ expected, approval: true }))
  assert.throws(() =>
    editSchema.parse({ expected, exclusions: [{ reason: 'verified', regions: [region.id] }] }),
  )
})
test('one grant remains bound to the same project, revision and job, and unverified records cannot progress', async (t) => {
  const id = 'synthetic-royal',
    lib = testLibrary(t),
    doc = sampleProject(id, target)
  const state = lib.commit(doc, 0, 'Initial donor grant fixture')
  const user = '金色版本的裸板可以用银色板的代替 把阻塞解决掉'
  assert.throws(() => issueDonorGrant(lib, id, 'job', ''), /操作员/)
  const g = issueDonorGrant(lib, id, 'job', user)
  assert.deepEqual(issueDonorGrant(lib, id, 'job', user), g)
  assert.throws(() => issueDonorGrant(lib, id, 'other', user), /另一工单/)
  assert.equal(donorState(lib, id, g).phase, 'capture')
  assert.equal((await donorResult(lib, id, g)).ok, false)
  assert.equal(donorAnnotationState(lib, id, g).phase, 'blocked')
  assert.equal((await donorAnnotationResult(lib, id, g)).ok, false)
  doc.identity.revision = '2'
  lib.commit(doc, state.rev, 'New donor revision')
  assert.equal(donorState(lib, id, g).phase, 'blocked')
  assert.equal(donorState(lib, id, { ...g, rev: 2 }).phase, 'blocked')
  assert.throws(() => issueDonorGrant(lib, id, 'job', user), /另一工单/)
})
