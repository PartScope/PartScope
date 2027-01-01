import { sampleSolid } from './solid-fixtures.ts'
import { sampleSource } from './project-fixtures.ts'
import type { TestContext } from 'node:test'
import { required } from './assertions.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { Ray, Vector3 } from 'three'
import { readGLB, io, normalizeGLB } from '../engine/stock/shape.ts'
import { enterpriseRequest, enterpriseSolid } from '../engine/production/enterprise/index.ts'
import { tiDml } from '../engine/production/enterprise/dml.ts'

const close = (a: number, b: number, t = 0.003) =>
  assert.ok(Math.abs(a - b) < t, 'measured ' + a + ' vs ' + b)
type Triangle = [Vector3, Vector3, Vector3]
const body = async (t: TestContext, size: readonly [number, number, number], profile: unknown) => {
  const input = sampleSolid(t, 'ssd-chassis', { size: [...size] })
  input.p.enterprise = enterpriseRequest.parse(profile)
  const model = await enterpriseSolid(input)
  const { scene } = await readGLB(model.bytes)
  const index = new Map<string, Triangle[]>()
  for (const primitive of required(required(scene.listChildren()[0]).getMesh()).listPrimitives()) {
    const key = required(primitive.getMaterial()).getName(),
      pos = required(primitive.getAttribute('POSITION')).getArray(),
      idx = required(primitive.getIndices()).getArray()
    const values: Vector3[] = []
    for (let i = 0; i < required(pos).length; i += 3)
      values.push(
        new Vector3(
          required(required(pos)[i]) * 1e3 + size[0] / 2,
          size[1] / 2 - required(required(pos)[i + 1]) * 1e3,
          required(required(pos)[i + 2]) * 1e3,
        ),
      )
    const triangles: Triangle[] = []
    for (let k = 0; k < required(idx).length; k += 3)
      triangles.push([
        required(values[required(required(idx)[k])]),
        required(values[required(required(idx)[k + 1])]),
        required(values[required(required(idx)[k + 2])]),
      ])
    index.set(key, triangles)
  }
  model.size.forEach((s, i) => close(s, required(size[i])))
  return { model, index }
}
function top(index: Map<string, Triangle[]>, x: number, y: number, targets: string[] | null = null) {
  let peak = Number.NEGATIVE_INFINITY
  const ray = new Ray(new Vector3(x, y, 20), new Vector3(0, 0, -1)),
    loc = new Vector3()
  for (const [key, tris] of index) {
    if (targets && !targets.includes(key)) continue
    for (const [a, b, c] of tris) if (ray.intersectTriangle(a, b, c, false, loc)) peak = Math.max(peak, loc.z)
  }
  return peak
}
test('TI DML0010A · 检查十个端部、三指输出、中心焊盘和一脚方向', async () => {
  const { bytes } = await tiDml.make()
  const canonical = await normalizeGLB(bytes)
  const g = await tiDml.validate(canonical.bytes)
  assert.deepEqual(g.thermal, [1.1, 2.6])
  assert.deepEqual(g.common, [8, 9, 10])
  assert.equal(g.contacts, 10)
  assert.equal(g.rays, 94)
  const { doc, scene } = await readGLB(bytes)
  const m = required(scene.listChildren()[0]).getMesh()
  assert.ok(m != null)
  m.removePrimitive(
    required(m.listPrimitives().find((p) => required(p.getMaterial()).getName() === 'tin common output')),
  )
  await assert.rejects(tiDml.validate(Buffer.from(await io().writeBinary(doc))), /接触面/)
})
test('TI 的定位点不可水平翻转或降为单色', async () => {
  const { bytes } = await tiDml.make(),
    { doc } = await readGLB(bytes)
  const texture = doc.getRoot().listTextures()[0]
  assert.ok(texture != null)
  texture.setImage(await sharp(required(texture.getImage())).flop().png().toBuffer())
  await assert.rejects(tiDml.validate(Buffer.from(await io().writeBinary(doc))), /一脚标记/)
})
test('E1.S 与 E1.L 端部的孔真实穿透，台阶在低侧', async (t) => {
  for (const [size, p, centers] of [
    [
      [111.25, 33.75, 15],
      {
        profile: 'ruler-fins',
        bosses: [
          [107.4649, 30.888],
          [8.0417, 2.8024],
        ],
        finCount: 12,
        finPitch: 2.1,
      },
      [3.55, 30.05],
    ],
    [
      [311.25, 38.4, 9.5],
      {
        profile: 'ruler-flat',
        bosses: [
          [304.2124, 35.0444],
          [304.24, 4.1142],
          [186.2083, 35.1943],
          [186.2231, 4.482],
          [96.9946, 35.1022],
          [97.2974, 4.4895],
        ],
      },
      [4.1, 34.3],
    ],
  ] as const) {
    assert.ok(size != null)
    const { index } = await body(t, size, p)
    for (const y of centers) {
      for (const r of [0, 1.32]) assert.equal(top(index, 3.25 + r, y), -Infinity)
      assert.ok(Number.isFinite(top(index, 3.25 + 1.38, y, ['latch shoulder'])))
      assert.equal(top(index, 3.25 + 2.32, y, ['counterbore flange']), -Infinity)
      assert.ok(Number.isFinite(top(index, 3.25 + 2.38, y, ['counterbore flange'])))
    }
    assert.ok(p != null)
    if (p.profile === 'ruler-fins') {
      for (let i = 0; i < 12; i++) {
        const center = 16.875 + (i - 5.5) * 2.1
        assert.ok(Number.isFinite(top(index, 54, center, ['extrusion web'])))
        assert.equal(top(index, 54, center + 1.05, ['extrusion web']), -Infinity)
      }
    } else {
      for (const [x, y] of p.bosses) {
        close(top(index, x, y), 2.6555)
        close(top(index, x + 1.179, y), 4.352)
        close(top(index, x + 1.58, y), 4.75)
      }
      assert.ok(index.has('unobserved base'))
    }
  }
})
test('E3.L 窗口中有 18 个独立、露出的金属焊盘', async (t) => {
  const f = {
    profile: 'flat-e3l',
    bosses: [
      [127.6496, 67.569],
      [77.2019, 70.4243],
      [9.8019, 70.4363],
      [127.7166, 8.7272],
      [76.9687, 5.4553],
      [9.3858, 5.419],
    ],
    fingers: [4.4647, 59.1796],
    pads: 18,
    pitch: 0.635,
  }
  const { index } = await body(t, [135.2, 76, 7.5], f)
  for (let i = 0; i < 18; i++) {
    const y = 59.1796 + (i - 8.5) * 0.635
    for (const x of [2.75, 4.5, 6.18]) close(top(index, x, y), 3.44)
    if (i < 17) {
      assert.equal(top(index, 4.5, y + 0.3175, ['exposed test lands']), -Infinity)
      close(top(index, 4.5, y + 0.3175), 3.405)
    }
  }
  assert.equal(enterpriseRequest.safeParse({ ...f, pads: 17 }).success, false)
  await assert.rejects(body(t, [135.2, 76, 7.5], { ...f, fingers: [4.6, 59] }), /偏离/)
})
test('M.2 产品铭牌排除区域不会隐藏于材质文件中', async (t) => {
  const original = await sharp({ create: { width: 300, height: 100, channels: 3, background: '#c32010' } })
    .png()
    .toBuffer()
  const { lib, ctx, f, p } = sampleSolid(
    t,
    'ssd-chassis',
    {
      kind: 'label',
      size: [48, 16, 0.06],
      evidence: [
        { source: 'source', box: [10, 10, 240, 80], detail: 'whole label' },
        { source: 'source', box: [15, 19, 67, 52], detail: 'excluded area' },
      ],
    },
    {},
    { artwork: true, enterprise: { profile: 'masked-stock', windows: [1] } },
  )
  ctx.origin.set('source', sampleSource(lib.put(original), { format: 'image', width: 300, height: 100 }))
  const { doc } = await readGLB((await enterpriseSolid({ ctx, f, p, lib })).bytes)
  const textures = doc.getRoot().listTextures()
  assert.equal(textures.length, 1)
  assert.ok(textures[0] != null)
  const data = await sharp(required(textures[0].getImage())).removeAlpha().raw().toBuffer()
  const rgb = (x: number, y: number) => Array.from(data.subarray((x + 240 * y) * 3, (x + 240 * y) * 3 + 3))
  assert.deepEqual(rgb(40, 14), [195, 32, 16])
  for (let j = 0; j < 80; j++) assert.deepEqual(rgb(164, j), [32, 36, 49])
  await assert.rejects(
    enterpriseSolid({
      ctx,
      lib,
      f: {
        ...f,
        evidence: [
          required(f.evidence[0]),
          { source: 'source', box: [12, 14, 230, 72], detail: 'excluded area' },
        ],
      },
      p,
    }),
    /留出/,
  )
})
