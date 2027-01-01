import { sampleSolid } from './solid-fixtures.ts'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readGLB } from '../engine/stock/shape.ts'
import { dramSolid } from '../engine/production/dram/index.ts'
import { rtq5132 } from '../engine/production/dram/devices.ts'
import { interfacePad, shell, windowRail } from '../engine/production/dram/krrb.ts'

// Use the resulting GLB, not the design request, to probe along Z. A
// projected triangle with no area cannot occlude a perpendicular ray.
async function profile(asset: { bytes: Buffer }, material?: string) {
  const { scene } = await readGLB(asset.bytes)
  const triangles: {
    bounds: [number, number, number, number]
    at: (x: number, y: number) => number | null
  }[] = []
  for (const p of required(required(scene.listChildren()[0]).getMesh()).listPrimitives()) {
    if (material && required(p.getMaterial()).getName() !== material) continue
    const a = required(p.getAttribute('POSITION')).getArray(),
      ix = required(p.getIndices()).getArray()
    const pt = (i?: number): [number, number, number] => [
      required(required(a)[required(i) * 3]) * 1000,
      -required(required(a)[required(i) * 3 + 1]) * 1000,
      required(required(a)[required(i) * 3 + 2]) * 1000,
    ]
    for (let j = 0; j < required(ix).length; j += 3) {
      assert.ok(ix != null)
      const [x, y, z] = pt(ix[j]),
        [u, v, h] = pt(ix[j + 1]),
        [l, k, d] = pt(ix[j + 2])
      const det = (v - k) * (x - l) + (l - u) * (y - k)
      if (Math.abs(det) < 1e-8) continue
      const bounds: [number, number, number, number] = [
        Math.min(x, u, l),
        Math.max(x, u, l),
        Math.min(y, v, k),
        Math.max(y, v, k),
      ]
      triangles.push({
        bounds,
        at: (s: number, t: number) => {
          const i = ((v - k) * (s - l) + (l - u) * (t - k)) / det
          const b = ((k - y) * (s - l) + (x - l) * (t - k)) / det
          const w = 1 - b - i
          return i >= -1e-6 && b >= -1e-6 && w >= -1e-6 ? i * z + b * h + w * d : null
        },
      })
    }
  }
  assert(triangles.length)
  return (x: number, y: number) => {
    const z: number[] = []
    for (const {
      bounds: [l, r, t, b],
      at,
    } of triangles) {
      if (x < l || x > r || y < t || y > b) continue
      const height = at(x, y)
      if (height !== null) z.push(height)
    }
    return { present: z.length > 0, front: Math.max(...z), back: Math.min(...z) }
  }
}
const nearly = (a: number, b: number, t = 0.006) => assert(Math.abs(a - b) < t, a + ' differs from ' + b)
test('SoarBlade 9401 · CNC slots are below the surface and only the opened front has inner channels', async () => {
  const f = await shell(),
    b = await shell(true)
  assert.deepEqual(
    f.size.map((n) => +n.toFixed(3)),
    [127.1, 35.9, 2],
  )
  assert.deepEqual(f.size, b.size)
  const front = await profile(f),
    back = await profile(b)
  for (const inspect of [front, back]) {
    nearly(inspect(10, 2.4).front, 1)
    nearly(inspect(-23.065, 0.235).front, 0.66)
    nearly(inspect(41.455, -5.915).front, 0.66)
    nearly(inspect(48.63, 1.015).front, 0.66)
    nearly(inspect(53.655, 9.51).front, 0.66)
    assert(!inspect(0, -16.5).present)
  }
  nearly(front(4.12, -6.66).back, -0.715)
  nearly(back(4.12, -6.66).back, -1)
})
test('SoarBlade · two diffuser shoulders occupy opposite openings, not the metal or PCB', async () => {
  const d = await windowRail()
  const plate = await profile(await shell()),
    rail = await profile(d)
  const center = required(d.size[1]) / 2
  let shoulders = 0,
    feet = 0
  for (let x = -62.8; x < 63; x += 1.42)
    for (let y = 0.22; y < 11.36; y += 0.384) {
      const a = rail(x, y - center)
      if (a.front > 2.38) {
        shoulders++
        assert(!plate(x, y - 17.95).present, 'front window clips at ' + x + ', ' + y)
      }
      if (a.back < -2.38) assert(!plate(-x, y - 17.95).present, 'back window clips at ' + x + ', ' + y)
      if (y > 10.75 && a.present) feet++
    }
  assert(shoulders > 350 && feet > 4)
  const { scene } = await readGLB(d.bytes)
  for (const p of required(required(scene.listChildren()[0]).getMesh()).listPrimitives()) {
    assert.equal(required(p.getMaterial()).getName(), 'opal diffuser')
    const v = required(p.getAttribute('POSITION')).getArray()
    for (let j = 0; j < required(v).length; j += 3)
      if (center - required(required(v)[j + 1]) * 1000 >= 10.75)
        assert(Math.abs(required(required(v)[j + 2]) * 1000) > 0.636)
  }
})
test('SoarBlade · front thermal sheet bridges the DRAM row but clears the regulator contact patch', async () => {
  const dram = await profile(await interfacePad(false)),
    power = await profile(await interfacePad(true))
  for (const x of [9.3, 20.6, 31.9, 43.4, 89.7, 101.1, 112.4, 123.7]) {
    const s = dram(x - 65.505, 30.1 - 26.60506)
    nearly(s.front + 1.9925, 2.38)
    nearly(s.back + 1.9925, 0.635 + 0.97)
  }
  for (const [x, y, t] of [
    [69.294, 19.391, 0.75],
    [64.303, 17.33, 1.12],
    [64.282, 21.403, 1.12],
    [73.945, 17.985, 1.04],
  ] as const) {
    assert.ok(x != null)
    assert.ok(y != null)
    const s = power(x - 66.73504, y - 21.4846)
    assert(!dram(x - 65.505, y - 26.60506).present)
    nearly(s.front + 1.8825, 2.38)
    assert.ok(t != null)
    nearly(s.back + 1.8825, 0.635 + t)
  }
})
test('Richtek DSQ5132-07 §18 · split rails, contact count and clipped corner for terminal one', async () => {
  const q = await rtq5132()
  const ray = await profile(q, 'nickel')
  assert.deepEqual(q.size, [3.3, 4.3, 0.75])
  let count = 0
  for (const sign of [-1, 1]) {
    for (const y of [-1.72, -1.35, -0.95, -0.55, 0, 0.55, 0.95, 1.35, 1.72]) {
      assert(ray(1.255 * sign, y).present)
      count++
    }
    for (const x of [-0.8, -0.4, 0, 0.4, 0.8]) {
      assert(ray(x, 1.82 * sign).present)
      count++
    }
    assert(ray(0.323 * sign, 0).present)
    assert(!ray(0.315 * sign, 0.5).present)
  }
  assert.equal(count, 28)
  assert(!ray(0, 0).present)
  assert(!ray(-1.13, -1.685).present)
  assert(ray(1.13, -1.685).present)
  assert(ray(-1.13, 1.685).present)
})
test('SoarBlade · wrong SKU, unregistered branding and unmatched power package fail closed', async (t) => {
  const args = sampleSolid(
    t,
    'd5-krrb-shell',
    { material: 'aluminium', kind: 'spreader', group: 'chassis', evidence: [] },
    { size: [133.35, 42], assemblyDatum: 'envelope', sku: 'another-revision' },
    { artwork: true },
  )
  await assert.rejects(dramSolid(args), /KRRB/)
  args.ctx.plan.sku = 'K5.01.FL05ED9401'
  await assert.rejects(dramSolid(args), /未遮挡标志/)
  await assert.rejects(
    dramSolid({
      ...args,
      p: { ...args.p, artwork: false, design: 'd5-rtq5132' },
      f: {
        ...args.f,
        scope: 'common',
        group: 'semiconductor',
        mount: 'smd',
        kind: 'power',
        pitch: 0.4,
        pins: 28,
        mpn: 'P8911',
        evidence: [],
      },
    }),
    /RTQ5132/,
  )
})
