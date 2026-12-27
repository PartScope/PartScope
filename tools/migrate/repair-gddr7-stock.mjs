// Bake only the reviewed public FBGA-266 index repair into a standalone file.
// No model is installed and no private standard or measured point is changed.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { join, resolve } from 'node:path'
import { ModelStore } from '@partscope/store'
const { values } = parseArgs({ options: { out: { type: 'string' } } })
assert(values.out, 'Specify --out <candidate directory>')
const output = resolve(values.out)
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const inputSha = '0078a9db0522e5034446a423b2255a1b8d2e8149714ea1233f3a115c534c5cf2'
const file = 'stock/gddr7-fbga266.json'
const db = new ModelStore()
const inputs = []
let source
try {
  for (const id of ['gpu', 'waterforce']) {
    const m = db.files(id)
    assert.equal(m.adapter, 'recipe')
    const dir = db.location(m),
      recipe = JSON.parse(readFileSync(join(dir, m.entries.geometry), 'utf8'))
    assert.equal(recipe.stock['gddr7-fbga266'], 'pkg:/' + file)
    const bytes = readFileSync(join(dir, file))
    if (sha(bytes) !== inputSha) continue
    inputs.push({ id, version: m.version })
    source = JSON.parse(bytes)
  }
} finally {
  db.close()
}
assert(source && source.proof.pins === 266 && source.mesh[0].name === 'solder')
const payload = structuredClone(source),
  mesh = payload.mesh[0]
const decode = (name, Type) => new Type(Uint8Array.from(Buffer.from(mesh[name], 'base64')).buffer)
const positions = decode('v', Float32Array),
  indices = decode('i', Uint32Array)
const corrected = [],
  live = new Set(),
  counts = Array(266).fill(0)
assert.equal(positions.length, 266 * 93 * 3)
assert.equal(indices.length, 266 * 192 * 3)
for (let i = 0; i < indices.length; i += 3) {
  const a = indices[i] * 3,
    b = indices[i + 1] * 3,
    c = indices[i + 2] * 3
  const ux = positions[b] - positions[a],
    uy = positions[b + 1] - positions[a + 1],
    uz = positions[b + 2] - positions[a + 2]
  const vx = positions[c] - positions[a],
    vy = positions[c + 1] - positions[a + 1],
    vz = positions[c + 2] - positions[a + 2]
  const pin = Math.floor(a / (3 * 93))
  assert.equal(pin, Math.floor(b / (3 * 93)))
  assert.equal(pin, Math.floor(c / (3 * 93)))
  if (uy * vz === uz * vy && uz * vx === ux * vz && ux * vy === uy * vx) {
    counts[pin]++
    continue
  }
  for (let j = i; j < i + 3; j++) {
    corrected.push(indices[j])
    live.add(indices[j])
  }
}
assert(counts.every((n) => n === 24))
const index = Uint32Array.from(corrected)
mesh.i = Buffer.from(index.buffer).toString('base64')
assert.deepEqual({ ...mesh, i: source.mesh[0].i }, source.mesh[0])
assert.deepEqual(payload.mesh.slice(1), source.mesh.slice(1))
for (const key of ['proof', 'fit', 'license', 'revision']) assert.deepEqual(payload[key], source[key])
const encoded = Buffer.from(JSON.stringify(payload)),
  sha256 = sha(encoded)
const checks = {
  inputs,
  file,
  inputSha,
  sha256,
  librarySource: payload.proof.sha256,
  sourceVertices: positions.length / 3,
  live: live.size,
  original: indices.length / 3,
  after: index.length / 3,
  balls: counts.length,
  droppedPerPole: 12,
  removed: counts.reduce((a, b) => a + b),
  note: '清理显存焊球上下极点的零面积面，保留全部焊球位置、曲面轮廓、法线、封装尺寸和接合高度。',
}
mkdirSync(join(output, 'stock'), { recursive: true })
writeFileSync(join(output, file), encoded)
writeFileSync(join(output, 'checks.json'), JSON.stringify(checks, null, 2) + '\n')
console.log(checks)
