import type { Manifest } from '@partscope/contract'
import { boardInfo } from './ps/inspection-input.ts'
import type { CpuInfo, Triple, ModelData, BoardProfile } from '@partscope/fit/types'
import type { GLTF } from '@gltf-transform/core'
import { indexable } from '../../web/src/platform/products.ts'
import { readJSON } from './ps/common.ts'
import { vector as xyz } from '../engine/coordinates.ts'
interface Vertex {
  x: number
  y: number
  parent?: Vertex
}
type Triangle = [Vertex, Vertex, Vertex]
interface Island {
  vertices: Vertex[]
  faces: Triangle[]
  center: Vertex
}
// Read-only mechanical QA. Works on a trial product.json or installed CPU.
// Parse the exported GLBs, not their declared pin counts or source grids.
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { ModelStore } from '@partscope/store'
import { packagePlanes, packageTurn, seatOffset, socketCovers } from '@partscope/fit/cpu-seat'
import { Matrix4, Vector3 } from 'three'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { join, dirname, resolve } from 'node:path'
import { strict as assert } from 'node:assert'
const [target, owner, expected] = process.argv.slice(2)
if (!target || !owner || !expected || !Number.isInteger(+expected) || +expected < 1)
  throw Error('ps-contacts <CPU id | product.json> <contact group> <count>')

const round = (x: number) => +x.toFixed(5)
await MeshoptDecoder.ready
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder })

// Connect indexed or split vertices lying on the same physical contact face.
// A socket spring can touch as a ridge or as a single vertex.
async function islands(path: string, id: string, [cx, cy, plane]: Triple) {
  const doc = await io.read(path)
  const part = doc
    .getRoot()
    .listNodes()
    .find((n) => (n.getExtras()?.partscopeId || n.getName()) === id)
  assert.ok(part, 'Missing contact group ' + id)
  const nodes = new Map<string, Vertex>(),
    faces: Triangle[] = []
  const find = (v: Vertex): Vertex => (v.parent ? (v.parent = find(v.parent)) : v)
  const link = (a: Vertex, b: Vertex) => {
    const u = find(a),
      v = find(b)
    if (u !== v) v.parent = u
  }
  part.traverse((n) => {
    const world = new Matrix4().fromArray(n.getWorldMatrix())
    const vec = new Vector3()
    for (const mesh of n.getMesh()?.listPrimitives() || []) {
      const pos = mesh.getAttribute('POSITION'),
        indices = mesh.getIndices()?.getArray()
      assert.ok(pos, 'Missing POSITION')
      const points: (Vertex | undefined)[] = []
      for (let i = 0; i < pos.getCount(); i++) {
        const [x, y, z] = xyz(pos.getElement(i, []))
        vec.set(x, y, z).applyMatrix4(world).multiplyScalar(1000)
        if (Math.abs(vec.z - plane) > 0.0001) continue
        const a = round(vec.x - cx),
          b = round(vec.y - cy),
          key = a + ',' + b
        if (!nodes.has(key)) nodes.set(key, { x: a, y: b })
        points[i] = nodes.get(key)
      }
      if (!points.length) continue
      for (let i = 0; i < (indices?.length ?? pos.getCount()); i += 3) {
        const a = points[indices?.[i] ?? i],
          b = points[indices?.[i + 1] ?? i + 1],
          c = points[indices?.[i + 2] ?? i + 2]
        if (a && b) link(a, b)
        if (b && c) link(b, c)
        if (c && a) link(c, a)
        if (a && b && c && Math.abs(cross(a, b, c)) > 1e-9) faces.push([a, b, c])
      }
    }
  })
  const map = new Map<Vertex, Island>()
  for (const v of nodes.values()) {
    const r = find(v)
    const group = map.get(r) ?? { vertices: [], faces: [], center: { x: 0, y: 0 } }
    group.vertices.push(v)
    map.set(r, group)
  }
  for (const f of faces) {
    const group = map.get(find(f[0]))
    assert.ok(group)
    group.faces.push(f)
  }
  const out = Array.from(map.values())
  for (const item of out) {
    const mid = (key: 'x' | 'y') => {
      const values = item.vertices.map((v) => v[key])
      return (Math.min(...values) + Math.max(...values)) / 2
    }
    item.center = { x: mid('x'), y: mid('y') }
  }
  return out
}
function cross(a: Vertex, b: Vertex, p: Vertex) {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
}
function inside(p: Vertex, [a, b, c]: Triangle) {
  const f = cross(a, b, p),
    g = cross(b, c, p),
    h = cross(c, a, p)
  return Math.max(f, g, h) <= 1e-8 || Math.min(f, g, h) >= -1e-8
}
function test(pads: Island[], pins: Island[]) {
  // A spatial index in the board-local frame keeps validation linear.
  const key = (x: number, y: number) => Math.floor(x) + ',' + Math.floor(y)
  const bins = new Map<string, Island[]>()
  for (const pad of pads) {
    for (const k of new Set(pad.vertices.map((p) => key(p.x, p.y)))) {
      const group = bins.get(k) ?? []
      group.push(pad)
      bins.set(k, group)
    }
  }
  const hit = new Set<Island>(),
    missed: [number, number][] = []
  let maxXY = 0,
    full = 0
  for (const spring of pins) {
    const p = spring.center
    const found = bins.get(key(p.x, p.y))?.filter((pad) => pad.faces.some((f) => inside(p, f))) || []
    if (found.length !== 1 || !found[0] || hit.has(found[0])) {
      missed.push([p.x, p.y])
      continue
    }
    const pad = found[0]
    if (spring.vertices.every((t) => pad.faces.some((f) => inside(t, f)))) full++
    hit.add(pad)
    maxXY = Math.max(maxXY, Math.hypot(p.x - pad.center.x, p.y - pad.center.y))
  }
  return {
    pins: pins.length,
    oneToOne: hit.size,
    fullRidge: full,
    maxCenterOffsetMm: round(maxXY),
    missing: missed.length,
    sample: missed.slice(0, 4),
  }
}
const db = new ModelStore()
try {
  const file = (m: Manifest, k: keyof Manifest['entries']) => {
    const path = m.entries[k]
    assert.ok(path)
    return join(db.location(m), path)
  }
  const trial = target.endsWith('.json') && resolve(target)
  const t = trial ? readJSON<{ id: string; model: string; category: string }>(trial) : db.files(target)
  assert.equal(t.category, 'cpu')
  const info = readJSON<{ info: CpuInfo }>(
    'model' in t ? join(dirname(target), 'rig.json') : file(t, 'assembly'),
  ).info
  const planes = packagePlanes(info)
  assert.ok(planes, 'No contact/IHS planes')
  const pads = await islands('model' in t ? resolve(dirname(target), t.model) : file(t, 'geometry'), owner, [
    0,
    0,
    planes.contactZ,
  ])
  assert.equal(pads.length, +expected, 'Unexpected contact patch count')
  assert.ok(
    pads.every((p) => p.faces.length > 0),
    'An isolated land has no contact face',
  )
  const boards: (ReturnType<typeof test> & {
    id: string
    version: string
    seatOffsetMm: number
    rotationDegrees: number
    covers: string[]
    merged: string[]
  })[] = []
  for (const p of indexable(db.catalog().products).filter(
    (p) => p.type === 0 && p.rig?.info?.socket === info.socket,
  )) {
    const m = db.files(p.id)
    const { data, profile } = m.entries.viewer
      ? readJSON<{ data: ModelData; profile: BoardProfile }>(file(m, 'viewer'))
      : p
    assert.ok(data && profile && p.rig?.info)
    const board = p.rig.info
    assert.ok(boardInfo(board), 'Missing board dimensions or socket')
    const socket = data.components.find((c) => c.id === profile.targets.cpu)
    assert.ok(socket && data.dimensions?.width && data.dimensions?.height)
    const {
      center: [x, y, z],
      size,
    } = socket
    const offset = seatOffset(board, socket)
    const crest: Triple = [
      x - data.dimensions.width / 2,
      data.dimensions.height / 2 - y,
      z + size[2] / 2 + offset,
    ]
    const pins = await islands(file(m, 'geometry'), socket.id, crest)
    // Rotate frame-local crowns back into the package frame. Never search
    // for a best orientation here: the delivered assembly must match.
    const angle = packageTurn(board)
    if (angle) {
      const c = Math.cos(angle),
        s = Math.sin(angle)
      const inverse = ({ x, y }: Vertex) => ({ x: round(c * x + s * y), y: round(c * y - s * x) })
      for (const pin of pins) {
        pin.center = inverse(pin.center)
        pin.vertices = pin.vertices.map(inverse)
      }
    }
    const covers = socketCovers(data, profile).filter((id) => data.components.some((c) => id === c.id))
    let merged: string[] = []
    if (m.entries.fit) {
      const glb = gunzipSync(readFileSync(file(m, 'fit')))
      const { nodes }: Pick<GLTF.IGLTF, 'nodes'> = JSON.parse(
        glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)),
      )
      assert.ok(nodes)
      merged = covers.filter((id) => !nodes.some((n) => (n.extras?.partscopeId || n.name) === id))
    }
    boards.push({
      id: p.id,
      version: m.version,
      seatOffsetMm: round(offset),
      rotationDegrees: round((angle * 180) / Math.PI),
      ...test(pads, pins),
      covers,
      merged,
    })
  }
  console.log(
    JSON.stringify(
      {
        id: t.id,
        version: 'version' in t ? t.version : null,
        owner,
        socket: info.socket,
        lands: pads.length,
        planes: Object.fromEntries(Object.entries(planes).map(([k, v]) => [k, round(v)])),
        boards,
      },
      null,
      2,
    ),
  )
  if (boards.some((row) => row.oneToOne !== pads.length || row.missing || row.merged.length))
    process.exitCode = 1
} finally {
  db.close()
}
