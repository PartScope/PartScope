// Read-only until write() is requested. Preserve the original binary accessor layout,
// UVs, named scene roots, materials and any embedded images during registration.
import assert from 'node:assert/strict'
import { Matrix4, Vector3, Quaternion } from 'three'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
export const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
export const round = (a) => a.map((x) => +x.toFixed(6))
export const pt = (p, m) => new Vector3(...p).applyMatrix4(m).toArray()
export class Range {
  lo = [Infinity, Infinity, Infinity]
  hi = [-Infinity, -Infinity, -Infinity]
  add(p) {
    for (let a = 0; a < 3; a++) {
      this.lo[a] = Math.min(this.lo[a], p[a])
      this.hi[a] = Math.max(this.hi[a], p[a])
    }
  }
  get center() {
    return this.hi.map((v, k) => (v + this.lo[k]) * 0.5)
  }
  get size() {
    return this.hi.map((v, k) => v - this.lo[k])
  }
  get bounds() {
    return round([...this.lo, ...this.hi])
  }
}
// Group disjoint solids by matching exact source positions, including across
// UV/material-normal seams. Never infer a weld from the distance to another part.
export function shells(part, include = () => true) {
  const { idx, pos } = part
  const root = new Int32Array(pos.count).fill(-1),
    keys = new Map()
  function find(i) {
    let k = i
    while (root[k] >= 0) k = root[k]
    while (i !== k) {
      const r = root[i]
      root[i] = k
      i = r
    }
    return k
  }
  function merge(a, b) {
    let x = find(a),
      y = find(b)
    if (x === y) return
    if (root[x] > root[y]) [x, y] = [y, x]
    root[x] += root[y]
    root[y] = x
  }
  const count = idx?.count || pos.count,
    at = (i) => (idx ? idx.arr[i] : i)
  for (let i = 0; i < pos.count; i++) {
    const key = pos.get(i).join(',')
    if (keys.has(key)) merge(i, keys.get(key))
    else keys.set(key, i)
  }
  for (let j = 0; j < count; j += 3) {
    merge(at(j), at(j + 1))
    merge(at(j), at(j + 2))
  }
  const solids = new Map()
  for (let j = 0; j < count; j += 3) {
    const k = find(at(j))
    if (!solids.has(k)) solids.set(k, { faces: [], verts: [], r: new Range() })
    solids.get(k).faces.push(j)
  }
  for (let j = 0; j < pos.count; j++) {
    const q = solids.get(find(j))
    if (q) {
      q.verts.push(j)
      q.r.add(part.point(j))
    }
  }
  return [...solids.values()].filter(include)
}
function tx(n) {
  return n.matrix
    ? new Matrix4().fromArray(n.matrix)
    : new Matrix4().compose(
        new Vector3(...(n.translation || [0, 0, 0])),
        new Quaternion(...(n.rotation || [0, 0, 0, 1])),
        new Vector3(...(n.scale || [1, 1, 1])),
      )
}
export function editing(db, id, version) {
  const m = version || db.files(id),
    e = m.entries
  const read = (k) => readFileSync(join(db.location(m), e[k]))
  const load = (k) => JSON.parse(read(k))
  const rep = e.viewer ? 'viewer' : 'catalog',
    v = load(rep),
    a = load('assembly')
  const { data, profile } = v,
    { info } = a,
    frame = info.rules.frame
  const glb = read('geometry'),
    inputSha = sha(glb),
    len = glb.readUInt32LE(12),
    doc = JSON.parse(glb.subarray(20, 20 + len))
  const bin = 28 + len
  assert.equal(glb.readUInt32LE(0), 0x46546c67)
  const nodes = new Map(doc.scenes[doc.scene || 0].nodes.map((i) => [doc.nodes[i].name, doc.nodes[i]]))
  const components = new Map(data.components.map((item) => [item.id, item]))
  const dims = data.dimensions,
    turns = frame.turns || 0
  const spin = new Matrix4().makeRotationZ((turns * Math.PI) / 2)
  const pcb = components.get(profile.pcbId) || components.get('pcb') || components.get('PCB')
  const center = pt(
    [pcb.center[0] - dims.width / 2, dims.height / 2 - pcb.center[1], pcb.center[2] + pcb.size[2] / 2],
    spin,
  )
  const O = [center[0] - info.w / 2, center[1] + info.h / 2, center[2]]
  const diag = new Matrix4().makeScale(1, -1, 1)
  const board = diag
    .clone()
    .multiply(new Matrix4().makeTranslation(...O.map((v) => -v)))
    .multiply(spin)
  const fromBoard = board.clone().invert()
  const toViewer = (xyz) => {
    const [x, y, z] = pt(xyz, fromBoard)
    return round([x + dims.width / 2, dims.height / 2 - y, z])
  }
  const deltaLocal = (d) => round(pt([d[0], -d[1], d[2] || 0], spin.clone().invert()))
  const roots = Object.create(null),
    uses = new Map(),
    views = new Map()
  function acc(i) {
    if (i == null) return null
    if (views.has(i)) return views.get(i)
    const a = doc.accessors[i],
      b = doc.bufferViews[a.bufferView]
    const Type = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[
      a.componentType
    ]
    const dims = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type]
    assert.ok(!a.sparse && Type && dims && !b.buffer && !a.normalized, 'raw, local accessor expected')
    const stride = b.byteStride ? b.byteStride / Type.BYTES_PER_ELEMENT : dims
    const arr = new Type(
      glb.buffer,
      glb.byteOffset + bin + (b.byteOffset || 0) + (a.byteOffset || 0),
      (a.count - 1) * stride + dims,
    )
    const access = {
      i,
      a,
      arr,
      count: a.count,
      dims,
      stride,
      get(j) {
        return Array.from(this.arr.subarray(j * this.stride, j * this.stride + dims))
      },
      set(j, p) {
        assert.equal(uses.get(i), 1, 'shared accessors must be split before editing')
        assert.equal(p.length, dims)
        assert.ok(p.every(Number.isFinite))
        this.arr.set(p, j * this.stride)
      },
      bounds() {
        if (!a.min && !a.max) return
        const r = new Range()
        for (let j = 0; j < a.count; j++) r.add(this.get(j))
        a.min = r.lo
        a.max = r.hi
      },
    }
    views.set(i, access)
    return access
  }
  function parts(name, node, parent) {
    const mat = parent.clone().multiply(tx(node))
    if (node.mesh != null) {
      for (let p of doc.meshes[node.mesh].primitives) {
        for (let i of [p.indices, ...Object.values(p.attributes)])
          if (i != null) uses.set(i, 1 + (uses.get(i) || 0))
        const world = board
            .clone()
            .multiply(new Matrix4().makeScale(1e3, 1e3, 1e3))
            .multiply(mat),
          inv = world.clone().invert()
        const part = {
          node,
          p,
          world,
          inv,
          i: roots[name].length,
          mat: doc.materials[p.material]?.name,
          get pos() {
            return acc(p.attributes.POSITION)
          },
          get normal() {
            return acc(p.attributes.NORMAL)
          },
          get idx() {
            return acc(p.indices)
          },
          point(k) {
            return pt(this.pos.get(k), world)
          },
          setPoint(k, out) {
            this.pos.set(k, pt(out, inv))
          },
          bounds() {
            const r = new Range()
            for (let j = 0; j < this.pos.count; j++) r.add(this.point(j))
            return r
          },
        }
        roots[name].push(part)
      }
    }
    for (let j of node.children || []) parts(name, doc.nodes[j], mat)
  }
  for (let [name, n] of nodes) {
    roots[name] = []
    parts(name, n, new Matrix4())
  }
  const blocks = [glb.subarray(bin, bin + doc.buffers[0].byteLength)]
  // Replace one referenced accessor in place; adjacent interleaved streams
  // (notably UVs) are left untouched. Longer arrays are appended, aligned.
  function replace(i, array, { shared = false, copy = false } = {}) {
    const v = acc(i),
      a = v.a,
      view = doc.bufferViews[a.bufferView]
    if (!shared) assert.equal(uses.get(i), 1)
    assert.equal(array.length % v.dims, 0)
    let A = v.arr.constructor
    if (v.dims === 1 && A !== Uint32Array && array.some((q) => q >= (A === Uint16Array ? 65535 : 255))) {
      A = Uint32Array
      a.componentType = 5125
    }
    if (copy || array.length > v.arr.length || A !== v.arr.constructor || v.stride !== v.dims) {
      v.stride = v.dims
      const bytes = Buffer.alloc(Math.ceil((array.length * A.BYTES_PER_ELEMENT) / 4) * 4)
      v.arr = new A(bytes.buffer, bytes.byteOffset, array.length)
      let off = doc.buffers[0].byteLength,
        pad = (4 - (off % 4)) % 4
      if (pad) blocks.push(Buffer.alloc(pad))
      const spec = { ...view, byteOffset: off + pad, byteLength: array.length * A.BYTES_PER_ELEMENT }
      delete spec.byteStride
      if (doc.accessors.filter((q) => q.bufferView === a.bufferView).length === 1)
        doc.bufferViews[a.bufferView] = spec
      else {
        a.bufferView = doc.bufferViews.length
        doc.bufferViews.push(spec)
      }
      a.byteOffset = 0
      blocks.push(bytes)
      doc.buffers[0].byteLength = off + pad + bytes.length
    } else v.arr = v.arr.subarray(0, array.length)
    v.count = a.count = array.length / v.dims
    v.arr.set(array)
    if (v.dims === 3) v.bounds()
    else if (a.min || a.max) {
      assert.equal(v.dims, 1)
      let l = Infinity,
        h = -Infinity
      for (let x of v.arr) {
        l = Math.min(l, x)
        h = Math.max(h, x)
      }
      a.min = [l]
      a.max = [h]
    }
  }
  function own(part, names) {
    for (const key of names) {
      const store = key === 'indices' ? part.p : part.p.attributes
      const i = store[key]
      if (i == null || uses.get(i) === 1) continue
      // Repeated exports may share just a normal or index stream. Only
      // detach the stream used by this primitive and leave its peers alone.
      const ref = acc(i),
        values = []
      for (let j = 0; j < ref.count; j++) values.push(...ref.get(j))
      const target = doc.accessors.push(structuredClone(ref.a)) - 1
      uses.set(i, uses.get(i) - 1)
      uses.set(target, 1)
      store[key] = target
      replace(target, values, { copy: true })
    }
  }
  const write = () => {
    // When rebuilding a stream, omit the old, orphaned byte range. Keep view
    // indices stable so texture and extension references remain intact.
    let output = Buffer.concat(blocks)
    if (blocks.length > 1) {
      const compact = []
      let n = 0
      for (const view of doc.bufferViews) {
        const start = view.byteOffset || 0,
          pad = (4 - (n % 4)) % 4
        if (pad) compact.push(Buffer.alloc(pad))
        compact.push(output.subarray(start, start + view.byteLength))
        view.byteOffset = n + pad
        n += pad + view.byteLength
      }
      doc.buffers[0].byteLength = n
      output = Buffer.concat(compact)
    }
    const block = Buffer.from(JSON.stringify(doc)),
      len2 = (block.length + 3) & ~3,
      header = Buffer.alloc(20 + len2, 32)
    glb.copy(header, 0, 0, 20)
    block.copy(header, 20)
    const head = Buffer.from(glb.subarray(20 + len, 28 + len))
    const size = doc.buffers[0].byteLength,
      pad = (4 - (size % 4)) % 4
    header.writeUInt32LE(28 + len2 + size + pad, 8)
    header.writeUInt32LE(len2, 12)
    head.writeUInt32LE(size + pad, 0)
    return Buffer.concat([header, head, output, Buffer.alloc(pad)])
  }
  return {
    id,
    m,
    doc,
    e,
    inputSha,
    load,
    read,
    acc,
    write,
    own,
    replace,
    v,
    a,
    info,
    rep,
    frame,
    data,
    profile,
    O,
    turns,
    spin,
    toViewer,
    deltaLocal,
    roots,
    nodes,
    components,
    uses,
  }
}
