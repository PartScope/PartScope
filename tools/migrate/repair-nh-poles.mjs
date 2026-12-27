// Index-only candidate, never publish. Run with Node >=24.14 at project root.
// node tools/migrate/repair-nh-poles.mjs [--root <library>] [--out <candidate-root>]
// node tools/migrate/apply-inspection.mjs --root <candidate-root> nh-c14s
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve, relative, isAbsolute, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { gunzipSync } from 'node:zlib'
import { validateBytes } from 'gltf-validator'
import { libraryRoot, projectRoot, inspect } from '@partscope/store'
import { buildFitAsset, removableOwners } from '../../apps/workshop/engine/stock/fit-asset.mjs'

const id = 'nh-c14s'
const version = '1.0.4'
const inputSha = 'dc6e2b4d40113c1fffb47f9a7de5c4217bf0149d987c4cab73b4b0b20f186d90'
const sha = (b) => createHash('sha256').update(b).digest('hex')
const { values } = parseArgs({ options: { root: { type: 'string' }, out: { type: 'string' } } })
const library = resolve(values.root || libraryRoot())
const out = resolve(
  values.out || join(projectRoot, 'apps/workshop/work/gold/package-qc/g10-render/candidates'),
  id,
)
const rel = relative(library, out)
assert.ok(isAbsolute(rel) || rel.startsWith('..' + sep), 'The candidate must stay outside the registry')
const source = join(library, 'public', 'cooler', id, version)
const { manifest, product } = await inspect(source)
assert.equal(product.id, id)
assert.equal(manifest.version, version)
assert.equal(product._bundle.geometrySha256, inputSha)
const read = (entry) => readFile(join(source, manifest.entries[entry]))
const input = await read('geometry')
assert.equal(sha(input), inputSha)
const viewer = JSON.parse(await read('viewer'))
const header = (b) => JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)))
const start = 28 + input.readUInt32LE(12)
const g = header(input)
const offset = (a) => start + (g.bufferViews[a.bufferView].byteOffset || 0) + (a.byteOffset || 0)
const output = Buffer.from(input)
const writes = new Map()
const edits = []
const triangles = (model) => {
  const visit = (nodes = []) =>
    nodes.reduce((n, i) => {
      const node = model.nodes[i]
      const own = model.meshes[node.mesh]?.primitives || []
      return n + visit(node.children) + own.reduce((v, p) => v + model.accessors[p.indices].count / 3, 0)
    }, 0)
  return visit(model.scenes[model.scene || 0].nodes)
}

// All other triangles must retain their exact indices in the original order.
// Co-located vertices may have distinct UVs, normals and tangent frames. Never
// collapse or weld them. Use no distance threshold, including at the tips.
function scan(bytes, model, collect) {
  let total = 0
  for (const [mesh, m] of model.meshes.entries()) {
    for (const [primitive, p] of m.primitives.entries()) {
      assert.equal(p.mode ?? 4, 4)
      const pos = model.accessors[p.attributes.POSITION]
      const idx = model.accessors[p.indices]
      assert.ok(!pos.sparse && !idx.sparse && pos.componentType === 5126 && idx.componentType === 5123)
      const stride = model.bufferViews[pos.bufferView].byteStride || 12
      assert.ok(!model.bufferViews[idx.bufferView].byteStride)
      const base = offset(pos),
        at = offset(idx)
      const indices = new Uint16Array(bytes.buffer, bytes.byteOffset + at, idx.count)
      const v = new Float32Array(bytes.buffer, bytes.byteOffset + base, Math.floor((bytes.length - base) / 4))
      const same = (i, j) => v[i] === v[j] && v[i + 1] === v[j + 1] && v[i + 2] === v[j + 2]
      const kept = []
      let zero = 0
      for (let k = 0; k < indices.length; k += 3) {
        const a = (indices[k] * stride) / 4,
          b = (indices[k + 1] * stride) / 4,
          c = (indices[k + 2] * stride) / 4
        const x = v[b] - v[a],
          y = v[b + 1] - v[a + 1],
          z = v[b + 2] - v[a + 2]
        const u = v[c] - v[a],
          w = v[c + 1] - v[a + 1],
          h = v[c + 2] - v[a + 2]
        if (y * h === z * w && z * u === x * h && x * w === y * u) {
          assert.ok(same(a, b) || same(b, c) || same(c, a), 'Unexpected collinear triangle')
          zero++
        } else kept.push(indices[k], indices[k + 1], indices[k + 2])
      }
      total += zero
      if (!collect) {
        if (writes.has(p.indices)) assert.deepEqual(indices, writes.get(p.indices).values)
        continue
      }
      if (!zero) continue
      assert.ok([17, 35].includes(p.indices))
      const values = Uint16Array.from(kept)
      edits.push({ mesh, primitive, index: p.indices, zero, before: idx.count / 3, after: values.length / 3 })
      if (writes.has(p.indices)) assert.deepEqual(values, writes.get(p.indices).values)
      else writes.set(p.indices, { at, values, original: idx.count })
    }
  }
  return total
}

assert.equal(scan(input, g, true), 840)
assert.deepEqual(
  edits.map((e) => [e.mesh, e.zero]),
  [
    [14, 216],
    [26, 104],
    [29, 104],
    [32, 104],
    [35, 104],
    [38, 104],
    [41, 104],
  ],
)
const before = triangles(g)
assert.equal(before, viewer.data.triangles)
for (const [index, { at, values, original }] of writes) {
  const acc = g.accessors[index]
  assert.ok(!acc.min && !acc.max)
  // The six seals share one index accessor. Check every alias before
  // shortening it. Keep all subsequent data at its original byte offsets.
  const refs = g.meshes.flatMap((m) => m.primitives).filter((p) => p.indices === index)
  assert.equal(refs.length, edits.filter((e) => e.index === index).length)
  new Uint16Array(output.buffer, output.byteOffset + at, original).set(values)
  acc.count = values.length
}
const text = Buffer.from(JSON.stringify(g))
assert.equal(text.length, Buffer.from(JSON.stringify(header(input))).length)
text.copy(output, 20)
assert.deepEqual(header(output), g)
const after = triangles(g)
assert.equal(before - after, 840)
assert.equal(scan(output, header(output), false), 0)
// Reconstruct the original using just the two modified index slices and
// counts. The complete GLB must then match byte for byte, including images.
const restored = Buffer.from(output),
  h = header(restored)
for (const [index, { at, values, original }] of writes) {
  input.copy(restored, at, at, at + values.byteLength)
  h.accessors[index].count = original
}
Buffer.from(JSON.stringify(h)).copy(restored, 20)
assert.ok(restored.equals(input))
const validate = async (b) => {
  const { issues } = await validateBytes(b, { maxIssues: 0 })
  assert.equal(issues.numErrors, 0)
  return issues.numWarnings
}
const warnings = await validate(output)
assert.ok(warnings <= (await validate(input)))
const info = product.rig.info
const fit = await buildFitAsset(output, 'cooler', info, removableOwners(info), viewer.data)
assert.ok(gunzipSync(fit.asset).equals(output))
assert.equal(fit.stats.triangles, after)
const checks = {
  id,
  version,
  inputSha,
  sha256: sha(output),
  before,
  after,
  edits,
  warnings,
  fit: fit.stats,
  note: '清理六根热管封口和风扇转子中心的零面积三角形，保留原有曲面、材质、风扇转轴与安装位置。',
}
await mkdir(out, { recursive: true })
await writeFile(join(out, 'product.glb'), output)
await writeFile(join(out, 'checks.json'), JSON.stringify(checks, null, 2) + '\n')
console.log(JSON.stringify(checks))
