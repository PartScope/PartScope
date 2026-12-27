// One-off migration of four versioned GLBs. Run from the project root with Node 24+
// and workspace dependencies installed. No stock, workshop, release, or fit file is written.
// node tools/migrate/repair-inlet.mjs --out ../../work/gold/inlet-repair
// For the later side-bracket and winding fixes, use --detail and a separate --out directory.
// Optional --id <package> [--input <matching product.glb>] for a single source.
// Each original workstation export is byte-identical to the listed package's main GLB.
// Unlisted SHA-256 digests, different layouts and pre-existing outputs fail closed.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { resolve, join } from 'node:path'
import { ShapeUtils, Vector2, Vector3, Quaternion } from 'three'
import * as Mikk from 'three/addons/libs/mikktspace.module.js'
import { validateBytes } from 'gltf-validator'

const root = fileURLToPath(new URL('../../', import.meta.url))
const profiles = {
  'formd-t1-reference': {
    folder: 'chassis/formd-t1-reference/1.0.4',
    pins: [54, 0],
    jacket: 55,
    sha: 'ddc271b0adbb6145cd4e2bc483fc27910b22b9379fd6cc7accf164da02006a7b',
  },
  'fsp-hydro-ti-pro-1000w': {
    folder: 'psu/fsp-hydro-ti-pro-1000w/1.0.0',
    pins: [5, 2],
    tangents: [139, 140],
    sha: 'd99a636546a33c07ed8dde0c0f0b971dac1dabfe3466f3fa4346bbef0b419bdb',
  },
  'greatwall-k10': {
    folder: 'psu/greatwall-k10/1.0.0',
    pins: [1, 0],
    sha: 'ed9f8ee9ee10f7b9a16099ff175ba3580e791d0d65f77346b27c0b193929ef6a',
  },
  'corsair-sf1000': {
    folder: 'psu/corsair-sf1000/1.0.0',
    pins: [20, 2],
    sha: '36d110f347c8fe309239da4ef4dfcf9ba21c0fe03a5f3ec1abc6801ac4497768',
  },
}
const hash = (b) => createHash('sha256').update(b).digest('hex')
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.00002, String([a, b]))
const range = (n) => Array.from({ length: n }, (_, i) => i)

function open(bytes) {
  const j = bytes.readUInt32LE(12),
    g = JSON.parse(bytes.subarray(20, 20 + j))
  const bin = Buffer.from(bytes.subarray(28 + j))
  assert.equal(g.buffers.length, 1)
  assert.equal(g.buffers[0].byteLength, bin.length)
  const chunks = [bin]
  const append = (array, target) => {
    const data = Buffer.from(array.buffer, array.byteOffset, array.byteLength)
    assert.equal(data.length % 4, 0)
    const bufferView =
      g.bufferViews.push({
        buffer: 0,
        byteOffset: g.buffers[0].byteLength,
        byteLength: data.length,
        target,
      }) - 1
    chunks.push(data)
    g.buffers[0].byteLength += data.length
    return bufferView
  }
  function access(i) {
    const a = g.accessors[i],
      v = g.bufferViews[a.bufferView]
    const C = { 5126: Float32Array, 5123: Uint16Array, 5121: Uint8Array, 5125: Uint32Array }[a.componentType]
    const dim = { VEC3: 3, VEC2: 2, VEC4: 4, SCALAR: 1 }[a.type]
    const base = bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0)
    const stride = v.byteStride || dim * C.BYTES_PER_ELEMENT
    return { a, C, dim, at: (i) => new C(bin.buffer, base + i * stride, dim) }
  }
  function mesh(m, s = 0) {
    const p = g.meshes[m].primitives[s],
      a = access(p.attributes.POSITION),
      n = access(p.attributes.NORMAL),
      idx = access(p.indices)
    const indices = range(idx.a.count).map((i) => idx.at(i)[0])
    const vec = (x) => (i) => new Vector3().fromArray(x.at(i))
    const set = (x, i, v) => x.at(i).set(v.toArray())
    function reindex(from, count, faces) {
      indices.splice(from * 3, count * 3, ...faces.flat())
    }
    function finish() {
      const { a, C } = idx
      a.bufferView = append(new C(indices), 34963)
      a.byteOffset = 0
      a.count = indices.length
    }
    return {
      mesh: m,
      slot: s,
      indices,
      p,
      attr: a,
      pt: vec(a),
      nd: vec(n),
      pos: (i, v) => set(a, i, v),
      normal: (i, v) => set(n, i, v),
      reindex,
      finish,
    }
  }
  const write = () => {
    const json = Buffer.from(JSON.stringify(g))
    const pj = Buffer.concat([json, Buffer.alloc((4 - (json.byteLength % 4)) % 4, 32)])
    const glb = Buffer.alloc(28 + pj.byteLength + g.buffers[0].byteLength)
    glb.write('glTF')
    glb.writeUInt32LE(2, 4)
    glb.writeUInt32LE(glb.length, 8)
    glb.writeUInt32LE(pj.length, 12)
    glb.write('JSON', 16)
    pj.copy(glb, 20)
    glb.writeUInt32LE(g.buffers[0].byteLength, 20 + pj.length)
    glb.write('BIN\x00', 24 + pj.length)
    Buffer.concat(chunks).copy(glb, 28 + pj.length)
    return glb
  }
  return { g, mesh, append, access, write }
}

// Keep each ring's rounded corners. Translating all five or eight samples of one
// corner together avoids offsetting through the original radius and inverting it.
function cap(q, base, count, axis, offset, oldCount) {
  const u = (axis + 1) % 3,
    v = (axis + 2) % 3
  const pts = range(count).map((i) => q.pt(base + i))
  const loop = pts.map((p) => new Vector2(p.getComponent(u), p.getComponent(v)))
  const sign = q.nd(base).getComponent(axis)
  assert.equal(Math.abs(sign), 1)
  const faces = ShapeUtils.triangulateShape(loop, [])
  assert.equal(faces.length, count - 2)
  const old = q.indices.slice(offset * 3, (offset + oldCount) * 3)
  assert.ok(old.every((i) => i >= base && i < base + count))
  q.reindex(
    offset,
    oldCount,
    faces.map(([a, b, c]) => [a, sign > 0 ? b : c, sign > 0 ? c : b].map((i) => base + i)),
  )
}
function smooth(q, start, end) {
  const n = start.length
  for (let i = 0; i < n; i++) {
    const a = q.pt(start[i]),
      b = q.pt(end[i]),
      prev = q.pt(start[(i + n - 1) % n]),
      next = q.pt(start[(i + 1) % n])
    const tangent = a.clone().sub(prev).normalize().add(next.sub(a).normalize())
    const normal = tangent.cross(b.sub(a)).normalize()
    if (normal.dot(q.nd(start[i])) < 0) normal.negate()
    q.normal(start[i], normal)
    q.normal(end[i], normal)
  }
}
function inset(v, end, axis, centre, mm) {
  const p = v.clone()
  for (let d = 0; d < 3; d++) {
    if (d === axis) p.setComponent(d, end.getComponent(d))
    else
      p.setComponent(
        d,
        v.getComponent(d) - (Math.sign(v.getComponent(d) - centre.getComponent(d)) * mm) / 1000,
      )
  }
  return p
}

function repairPins(q, axis) {
  // The shared C14 has three 200-vertex contacts before any K10-specific features.
  // Work backwards so the four replacement triangles per cap do not move earlier offsets.
  for (let pin = 2; pin >= 0; pin--) {
    const base = 200 * pin
    const begin = range(20).map((i) => base + 120 + (i < 2 ? i : i * 2))
    const end = range(20).map((i) => base + 120 + (i < 2 ? 3 - i : i * 2 + 1))
    const centre = begin.reduce((v, i) => v.add(q.pt(i)), new Vector3()).divideScalar(20)
    for (let j = 0; j < 20; j++) {
      const a = q.pt(begin[j]),
        b = q.pt(end[j])
      near(Math.abs(a.getComponent(axis) - b.getComponent(axis)) * 1000, 0.116)
      near(q.pt(base + 180 + j).distanceTo(b) * 1000, 0)
      const dest = inset(a, b, axis, centre, 0.116)
      q.pos(end[j], dest)
      q.pos(base + 180 + j, dest)
    }
    smooth(q, begin, end)
    cap(q, base + 180, 20, axis, pin * 192 + 178, 14)
  }
  q.finish()
}
function repairJacket(q) {
  // T1, station 13 inlet.mjs. Keep its 26.60 x 18.60 envelope and nominal
  // 3.76 mm taper. The far 0.11 mm bevel is the reference for the new cap.
  const end = range(32).map((i) => 2 * i),
    inner = end.map((i) => i + 1),
    start = end.map((i) => i + 65)
  for (let j = 0; j < 32; j++) {
    const a = q.pt(start[j]),
      b = q.pt(end[j] + 193),
      tip = q.pt(end[j]),
      lip = q.pt(inner[j])
    near(1000 * a.x, -4.97)
    near(1000 * b.x, -5.19)
    near(1000 * tip.x, 1.58)
    near(1000 * lip.x, 1.47)
    const neck = inset(a, lip, 0, new Vector3(), 3.76)
    const bevel = inset(b, tip, 0, new Vector3(), 3.76)
    q.pos(inner[j], neck)
    q.pos(64 + end[j], neck)
    q.pos(end[j], bevel)
    q.pos(256 + j, bevel)
  }
  smooth(q, end, inner)
  smooth(
    q,
    end.map((i) => i + 64),
    start,
  )
  cap(q, 256, 32, 0, 256, 26)
  q.finish()
}
function faceAudit(q, count) {
  let back = 0,
    degenerate = 0,
    area = 0,
    minDot = 1
  const edges = new Map()
  function key(v) {
    // Coordinates across hard-normal boundaries are exactly shared by this export.
    return v.toArray().join(',')
  }
  const bounds = [new Vector3(Infinity, Infinity, Infinity), new Vector3(-Infinity, -Infinity, -Infinity)]
  for (let i = 0; i < count * 3; i += 3) {
    const [a, b, c] = q.indices.slice(i, i + 3)
    const A = q.pt(a),
      B = q.pt(b),
      C = q.pt(c)
    const keys = [key(A), key(B), key(C)]
    for (let j = 0; j < 3; j++) {
      const x = keys[j],
        y = keys[(j + 1) % 3],
        k = x < y ? x + '/' + y : y + '/' + x
      const e = edges.get(k) || [0, 0]
      e[x < y ? 0 : 1]++
      edges.set(k, e)
    }
    for (const v of [A, B, C]) {
      bounds[0].min(v)
      bounds[1].max(v)
    }
    const f = B.sub(A).cross(C.sub(A)),
      length = f.length()
    if (!length) {
      degenerate++
      continue
    }
    f.normalize()
    const dots = [a, b, c].map((j) => f.dot(q.nd(j)))
    minDot = Math.min(minDot, ...dots)
    if (Math.max(...dots) < -0.1) {
      back++
      area += length * 500000
    }
  }
  const openEdges = [...edges.values()].filter(([x, y]) => x !== 1 || y !== 1).length
  return {
    triangles: count,
    back,
    oppositeArea: area,
    minDot,
    degenerate,
    openEdges,
    bounds: bounds.map((v) => v.toArray().map((x) => x * 1000)),
  }
}

function addTangents(doc, mesh) {
  const { g, access, append } = doc
  const q = doc.mesh(mesh),
    p = q.p,
    mat = g.materials[p.material]
  assert.equal(mat.name, mesh === 139 ? 'mould-so16' : 'mould-so8')
  assert.ok(mat.normalTexture && !('TANGENT' in p.attributes))
  const expanded = (k) => {
    const src = access(p.attributes[k])
    return new Float32Array(q.indices.flatMap((i) => Array.from(src.at(i))))
  }
  const normal = expanded('NORMAL')
  const t = Mikk.generateTangents(expanded('POSITION'), normal, expanded('TEXCOORD_0'))
  const seen = new Set(),
    data = new Float32Array(q.attr.a.count * 4)
  let maxDot = 0,
    maxNorm = 0
  for (const [j, i] of q.indices.entries()) {
    // glTF uses the opposite tangent handedness from MikkTSpace.
    t[j * 4 + 3] *= -1
    const tt = t.subarray(j * 4, j * 4 + 4)
    if (seen.has(i)) assert.ok(tt.every((v, h) => Math.abs(v - data[4 * i + h]) < 1e-6))
    const dot = tt[0] * normal[3 * j] + tt[1] * normal[3 * j + 1] + tt[2] * normal[3 * j + 2]
    maxDot = Math.max(maxDot, Math.abs(dot))
    maxNorm = Math.max(maxNorm, Math.abs(Math.hypot(tt[0], tt[1], tt[2]) - 1))
    assert.equal(Math.abs(tt[3]), 1)
    data.set(tt, i * 4)
    seen.add(i)
  }
  assert.equal(q.attr.a.count, seen.size)
  assert.ok(maxDot < 1e-5 && maxNorm < 1e-5)
  const bufferView = append(data, 34962)
  p.attributes.TANGENT =
    g.accessors.push({ bufferView, componentType: 5126, count: seen.size, type: 'VEC4' }) - 1
  return { mesh, material: mat.name, vertices: seen.size, maxDot, maxNorm }
}

export async function repairInlet(id, input) {
  assert.ok(Object.hasOwn(profiles, id), 'Unknown inlet profile')
  const profile = profiles[id],
    inputSha = hash(input)
  assert.equal(inputSha, profile.sha, 'Source GLB differs from pinned edition')
  const doc = open(input)
  const before = { pins: faceAudit(doc.mesh(...profile.pins), 576) }
  assert.equal(before.pins.back, 48)
  repairPins(doc.mesh(...profile.pins), profile.jacket ? 0 : 2)
  if (profile.jacket) {
    before.jacket = faceAudit(doc.mesh(profile.jacket), 312)
    assert.equal(before.jacket.back, 84)
    repairJacket(doc.mesh(profile.jacket))
  }
  const tangents = []
  if (profile.tangents) {
    await Mikk.ready
    for (const m of profile.tangents) tangents.push(addTangents(doc, m))
  }
  const bytes = doc.write()
  const read = open(bytes)
  const after = { pins: faceAudit(read.mesh(...profile.pins), 588) }
  if (profile.jacket) after.jacket = faceAudit(read.mesh(profile.jacket), 316)
  for (const [name, stat] of Object.entries(after)) {
    assert.deepEqual(stat.bounds, before[name].bounds)
    assert.equal(stat.back + stat.degenerate + stat.openEdges, 0, JSON.stringify(stat))
    assert.ok(stat.minDot > 0.9, JSON.stringify(stat))
  }
  return validateCandidate(id, profile, inputSha, bytes, before, after, tangents)
}

async function validateCandidate(id, profile, inputSha, bytes, before, after, tangents) {
  const { issues, info } = await validateBytes(new Uint8Array(bytes), { maxIssues: 1024 })
  assert.equal(
    issues.numErrors + issues.numWarnings,
    0,
    JSON.stringify(issues.messages.filter((m) => m.severity < 2)),
  )
  const report = {
    id,
    source: profile.folder,
    note:
      profile.note ||
      (profile.jacket
        ? '修正电源入口包胶和三针端面的反折与缺口。安装位置和外形尺寸保持不变。'
        : profile.tangents
          ? '修正电源三针入口端面的反折与缺口，补齐两种芯片封装的法线贴图切线。'
          : '修正电源三针入口端面的反折与缺口。针距、针长和安装位置保持不变。'),
    inputSha,
    sha256: hash(bytes),
    before,
    after,
    tangents,
    validation: {
      errors: issues.numErrors,
      warnings: issues.numWarnings,
      infos: issues.numInfos,
      triangles: info.totalTriangleCount,
      vertices: info.totalVertexCount,
    },
  }
  return { bytes, report }
}

const detailProfiles = {
  'formd-t1-reference': {
    folder: 'chassis/formd-t1-reference/1.0.5',
    sha: 'e61b170c167ceee3cd3a98d7a31c483c4c07f47c0f65d38c4e114f1ff937a1da',
    note: '修正侧支架后端两处折弯的倒角反折，补齐端面缺口。安装孔、支架外形尺寸与拆装位置保持不变。',
    pieces: [{ name: 'side-bracket', mesh: 49, expectedBack: 16 }],
  },
  'fsp-hydro-ti-pro-1000w': {
    folder: 'psu/fsp-hydro-ti-pro-1000w/1.0.1',
    sha: '8100b48f64f72e78c8872ffaf8ca151b29a18b67d9efd96bfe76d66bde738acc',
    note: '修正差模电感及低压绕组出线处的反折和局部自相交。绕组线径、出线端点及外部接口保持不变。',
    pieces: [
      {
        name: 'low-wind',
        mesh: 159,
        expectedBack: 2,
        tails: [
          [3024, 0.7],
          [3120, 0.24],
          [6096, 0.7],
          [6192, 0.24],
        ],
      },
      {
        name: 'dm-choke',
        mesh: 322,
        expectedBack: 3,
        tails: [
          [2304, 0.5],
          [2400, 0.5],
        ],
      },
    ],
  },
}
function dressFold(q, offset, base, bevelMm) {
  // The 8.58 mm bridge consists of two 22-vertex bevel pairs at each side,
  // two 22-vertex sidewall loops and front/back caps with 20 unique corners.
  const frac = bevelMm / 0.063,
    capMoved = new Map()
  for (let j = 0; j < 22; j++) {
    for (const [a, b, c] of [
      [base, base + 1, base + 44],
      [base + 89, base + 88, base + 45],
    ]) {
      const i = a + j * 2,
        k = b + j * 2,
        p = c + j * 2
      const end = q.pt(i),
        side = q.pt(k)
      near(Math.abs(end.y - side.y) * 1000, 0.063)
      near(side.distanceTo(q.pt(p)) * 1000, 0)
      const rim = side.clone().lerp(end, frac)
      rim.y = end.y
      const wall = side.clone()
      wall.y = end.y + (side.y - end.y) * frac
      capMoved.set(end.toArray().join(','), rim)
      q.pos(i, rim)
      q.pos(k, wall)
      q.pos(p, wall)
    }
  }
  assert.equal(capMoved.size, 40)
  for (let i = base + 132; i < base + 172; i++) {
    const dest = capMoved.get(q.pt(i).toArray().join(','))
    assert.ok(dest)
    q.pos(i, dest)
  }
  cap(q, base + 152, 20, 1, offset + 136, 16)
  cap(q, base + 132, 20, 1, offset + 120, 16)
}
function repairFold(q, bevel) {
  for (const [off, v] of [
    [8552, 8444],
    [7960, 7832],
  ])
    dressFold(q, off, v, bevel)
  q.finish()
}

// Preserve the endpoints and wire gauge. At the inside of a tight bend the
// original discrete Frenet frame turned more sharply than the adjacent chords.
// Smooth only the affected three sections and place each hexagonal ring in
// its chord-bisector plane. Reduced smoothing at the return avoids creating
// new contacts where the free end merges into the winding.
function adjustLead(q, off, gain, width = 3) {
  const rows = range(9).map((i) =>
    range(6).map((j) => q.indices[off * 3 + Math.min(7, i) * 36 + j * 6 + (i === 8 ? 1 : 0)]),
  )
  assert.equal(new Set(rows.flat()).size, 54)
  const centres = rows.map((row) => row.reduce((v, i) => v.add(q.pt(i)), new Vector3()).divideScalar(6))
  const next = centres.map((v, i) =>
    i >= (q.mesh === 322 ? 2 : 1) && i <= width
      ? v.clone().lerp(centres[i - 1].clone().lerp(centres[i + 1], 0.5), gain)
      : v,
  )
  for (let i = 1; i <= width; i++) {
    const row = rows[i]
    const from = q.nd(row[0]).cross(q.nd(row[1])).normalize()
    const to = next[i + 1].clone().sub(next[i]).normalize()
    if (i > 0)
      to.add(
        next[i]
          .clone()
          .sub(next[i - 1])
          .normalize(),
      ).normalize()
    if (from.dot(to) < 0) from.negate()
    const rot = new Quaternion().setFromUnitVectors(from, to)
    for (const k of row) {
      const n = q.nd(k).applyQuaternion(rot).normalize()
      const r = q.pt(k).distanceTo(centres[i])
      near(r * 1000, q.mesh === 322 ? 0.568 : 0.64)
      q.normal(k, n)
      q.pos(k, next[i].clone().addScaledVector(n, r))
    }
  }
}

function checkPiece(doc, { mesh }) {
  const q = doc.mesh(mesh)
  return faceAudit(q, q.indices.length / 3)
}
export async function repairDetails(id, input) {
  const profile = detailProfiles[id],
    inputSha = hash(input)
  assert.ok(profile, 'Unknown detail profile')
  assert.equal(inputSha, profile.sha, 'Source GLB differs from pinned edition')
  const doc = open(input),
    before = {},
    after = {}
  for (const part of profile.pieces) {
    before[part.name] = checkPiece(doc, part)
    assert.equal(before[part.name].back, part.expectedBack)
    const q = doc.mesh(part.mesh)
    if (part.tails) {
      for (const [off, amount] of part.tails) adjustLead(q, off, amount)
    } else {
      assert.equal(before[part.name].openEdges, 16)
      repairFold(q, 0.03)
    }
  }
  const bytes = doc.write(),
    read = open(bytes)
  for (const part of profile.pieces) {
    const original = before[part.name],
      stat = checkPiece(read, part)
    after[part.name] = stat
    assert.deepEqual(stat.bounds, original.bounds)
    assert.equal(stat.back + stat.degenerate, 0)
    assert.equal(stat.openEdges, part.tails ? original.openEdges : 0)
    assert.equal(stat.triangles, original.triangles + (part.tails ? 0 : 8))
    assert.ok(stat.minDot > (part.tails ? 0.45 : 0.9))
  }
  return validateCandidate(id, profile, inputSha, bytes, before, after, [])
}

async function main() {
  const { values } = parseArgs({
    options: {
      detail: { type: 'boolean' },
      id: { type: 'string' },
      input: { type: 'string' },
      out: { type: 'string' },
    },
  })
  assert.ok(values.out, 'Specify --out <new scratch directory>')
  if (values.input) assert.ok(values.id, '--input also requires --id')
  const out = resolve(values.out)
  for (const folder of ['library', 'apps', 'packages', 'tools']) {
    const target = join(root, folder)
    assert.ok(
      out !== target && !out.startsWith(target + '/') && !out.startsWith(target + '\\'),
      'Use a scratch output folder',
    )
  }
  const list = values.detail ? detailProfiles : profiles
  const apply = values.detail ? repairDetails : repairInlet
  const ids = values.id ? [values.id] : Object.keys(list)
  for (const id of ids) {
    assert.ok(Object.hasOwn(list, id))
    const file = values.input || join(root, 'library/public', list[id].folder, 'product.glb')
    const dir = join(out, id)
    assert.ok(!existsSync(dir), 'Destination already exists: ' + dir)
    const { bytes, report } = await apply(id, readFileSync(file))
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'product.glb'), bytes, { flag: 'wx' })
    writeFileSync(join(dir, 'checks.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' })
    console.log(id, report.sha256, report.validation)
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main()
