import { lightRig } from '../../../packages/renderer/src/studio/rgb.ts'
import { Color, type WebGLRenderer } from 'three'
import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readInstalled } from '@partscope/store'
import { MeshStandardMaterial, Texture } from 'three'
import products from '../src/platform/data.ts'
import { guideLayout, bindGuide } from '@partscope/renderer/studio/volumeLight'

const kit = products.find((p) => p.id.startsWith('rog-ddr5-rgb-6000-'))
assert.ok(kit != null)
type Diffuser = NonNullable<Parameters<typeof guideLayout>[0]>
interface Geometry {
  materials: { extras?: { partscopeDiffuser?: Diffuser } }[]
  accessors: {
    componentType: 5121 | 5123 | 5125 | 5126
    bufferView: number
    byteOffset?: number
    count: number
    min?: number[]
    max?: number[]
  }[]
  bufferViews: { byteOffset?: number; byteStride?: number }[]
  meshes: {
    primitives: { material: number; indices: number; attributes: { POSITION: number; TEXCOORD_0: number } }[]
  }[]
}
const buf = readInstalled(required(kit.modelUrl))
const end = 20 + buf.readUInt32LE(12)
const model: Geometry = JSON.parse(buf.subarray(20, end).toString('utf8'))
const index = model.materials.findIndex((m) => m.extras?.partscopeDiffuser)
const def = required(model.materials[index]?.extras?.partscopeDiffuser)
function field(k: number, i: number) {
  const a = required(model.accessors[k]),
    b = required(model.bufferViews[a.bufferView])
  const bytes = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[a.componentType]
  assert.ok(bytes && i >= 0 && i < a.count)
  const offset = end + 8 + (b.byteOffset || 0) + (a.byteOffset || 0) + i * (b.byteStride || bytes)
  return a.componentType === 5126 ? buf.readFloatLE(offset) : buf.readUIntLE(offset, bytes)
}
test('幻刃图鉴 GLB 内只有一个封闭导光体，顶面、侧面与倒角共用长度坐标', () => {
  const parts = model.meshes.flatMap((m) => m.primitives).filter((p) => p.material === index)
  assert.equal(parts.length, 1)
  const {
    indices,
    attributes: { POSITION: positions, TEXCOORD_0: uv },
  } = required(parts[0])
  const edges = new Map<string, [number, number]>(),
    count = required(model.accessors[indices]).count
  for (let i = 0; i < count; i += 3) {
    const t = [0, 1, 2].map((j) => field(indices, i + j))
    for (let j = 0; j < 3; j++) {
      const a = required(t[j]),
        b = required(t[(j + 1) % 3]),
        id = Math.min(a, b) + ':' + Math.max(a, b)
      const row: [number, number] = edges.get(id) || [0, 0]
      row[0]++
      row[1] += Math.sign(a - b)
      edges.set(id, row)
    }
  }
  for (const row of edges.values()) assert.deepEqual(row, [2, 0])
  const { min, max, count: vertices } = required(model.accessors[positions])
  assert.equal(vertices - edges.size + count / 3, 2)
  const u0 = field(uv, 0),
    u1 = Array.from({ length: vertices }, (_, i) => field(uv, i))
  assert.ok(Number.isFinite(u0) && Math.max(...u1) - Math.min(...u1) > 0.95)
  const table = new Map<number, number>()
  for (let i = 0; i < vertices; i++) {
    const x = field(positions, i)
    if (table.has(x)) assert.ok(Math.abs(required(table.get(x)) - required(u1[i])) < 0.0001)
    table.set(x, required(u1[i]))
  }
  assert.ok(table.size >= 3 && table.size < vertices)
  assert.ok(required(min?.[0]) < 0 && required(max?.[0]) > 0)
  const sorted = [...table].sort((a, b) => a[0] - b[0])
  for (let i = 1; i < sorted.length; i++)
    assert.ok(required(sorted[i])[1] + 0.0001 >= required(sorted[i - 1])[1])
})
test('八个发光分区保持实际顺序，关灯后发光为零，重新点亮不丢设置', () => {
  const c = new Map(
    def.zones
      .slice()
      .reverse()
      .map((zone, i) => [zone, i]),
  )
  const guide = guideLayout(def, c)
  assert.equal(c.size, 8)
  assert.ok(guide != null)
  assert.deepEqual(guide.indices, [7, 6, 5, 4, 3, 2, 1, 0])
  for (const spec of [
    { sigma: 0 },
    { centers: [0.5] },
    { zones: def.zones.map(() => required(def.zones[0])) },
    { colors: ['transparent'] },
  ]) {
    assert.equal(guideLayout({ ...def, ...spec }, c), undefined)
  }
  type Shader = { uniforms: Record<string, { value: unknown }>; fragmentShader: string }
  class GuideMaterial extends MeshStandardMaterial {
    override onBeforeCompile(_shader: Shader, _renderer: Partial<WebGLRenderer>) {}
  }
  const m = new GuideMaterial({ emissiveMap: new Texture(), emissiveIntensity: 1.7 })
  m.userData = { partscopeDiffuser: def }
  const update = required(bindGuide(m, c)),
    shader: Shader = { uniforms: {}, fragmentShader: '#include <emissivemap_fragment>' }
  m.onBeforeCompile(shader, {})
  const { psLamps, psCentersU } = shader.uniforms
  assert.deepEqual(required(psCentersU).value, guide.centers)
  const lamps = required(psLamps).value
  assert.ok(Array.isArray(lamps) && lamps.length === c.size)
  const colors = lamps.map((lamp: unknown) => {
    assert.ok(lamp instanceof Color)
    return lamp
  })
  assert.match(shader.fragmentShader, /vEmissiveMapUv.x/)
  const rig = lightRig()
  update(false, rig)
  assert.ok(colors.every((rgb) => rgb.getHex() === 0))
  assert.equal(m.emissiveIntensity, 0)
  update(true, {
    ...rig,
    sample(out, _key, t, _native, ix) {
      return out.setRGB(required(t), 0, required(ix) / 7)
    },
  })
  assert.equal(m.emissiveIntensity, 1.7)
  assert.equal(required(colors[0]).r, 1)
  assert.equal(required(colors[7]).r, 0)
  assert.ok(m.emissiveMap != null)
  m.emissiveMap.dispose()
  m.dispose()
})
