import type { Vector, Identity, BillOfMaterials, BomPart } from '../../project-types.ts'
type Triangle = [Vector3, Vector3, Vector3]
export interface Face {
  box: Box3
  triangle: Triangle
}
type FaceTree = { box: Box3; faces: Face[] } | { box: Box3; left: FaceTree; right: FaceTree }
type Coordinates = Pick<Identity, 'width' | 'height'>
type ViewType = Float32ArrayConstructor | Uint16ArrayConstructor | Uint32ArrayConstructor
// Isolated board geometry. A port insertion gauge does not test the
// inside lip against hardware installed behind the PCB. Use the actual
// translated indexed triangles. Coordinates and output are in millimetres.
import { Box3, Plane, Vector3 } from 'three'
import { readHeader } from '../../glb.ts'
import { need, requireValue } from '../../util.ts'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const epsilon = 0.0001
const point = (a: Vector3, b: Vector3, t: number) => a.clone().lerp(b, t)
function cut(tri: Vector3[], plane: Plane): [Vector3, Vector3] | undefined {
  const d = tri.map((p) => plane.distanceToPoint(p))
  // Coplanar contact and contact along one edge are allowed. Do not
  // inflate either surface by a halo or accept AABB overlap as a clash.
  if (Math.min(...d) >= -epsilon || Math.max(...d) <= epsilon) return
  const segment: Vector3[] = []
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3
    if (d[i]! > 0 !== d[j]! > 0) segment.push(point(tri[i]!, tri[j]!, d[i]! / (d[i]! - d[j]!)))
  }
  if (segment.length === 2) return [segment[0]!, segment[1]!]
}
export function throughFace(a: Vector3[], b: Vector3[]): Vector | undefined {
  need(a.length === 3 && b.length === 3, 'Expected two triangles')
  const onA = cut(a, new Plane().setFromCoplanarPoints(b[0]!, b[1]!, b[2]!))
  if (!onA) return
  const onB = cut(b, new Plane().setFromCoplanarPoints(a[0]!, a[1]!, a[2]!))
  if (!onB) return
  const delta = onA[1].clone().sub(onA[0]),
    length = delta.length()
  if (length <= epsilon) return
  const x = onB[0].sub(onA[0]).dot(delta) / length,
    y = onB[1].sub(onA[0]).dot(delta) / length
  const lo = Math.max(0, Math.min(x, y)),
    hi = Math.min(length, Math.max(x, y))
  if (hi - lo > epsilon) {
    const p = point(onA[0], onA[1], (lo + hi) / (2 * length))
    return [+p.x.toFixed(5), +p.y.toFixed(5), +p.z.toFixed(5)]
  }
}
export function tree(faces: Face[]): FaceTree {
  const box = new Box3()
  for (const f of faces) box.union(f.box)
  if (faces.length < 12) return { box, faces }
  const d = box.getSize(new Vector3()).toArray(),
    axis = (['x', 'y', 'z'] as const)[d.indexOf(Math.max(...d))]!
  faces.sort((a, b) => a.box.max[axis] + a.box.min[axis] - b.box.max[axis] - b.box.min[axis])
  const mid = faces.length >> 1
  return { box, left: tree(faces.slice(0, mid)), right: tree(faces.slice(mid)) }
}
export function visit(t: FaceTree, f: Face, add: (point: Vector) => void): void {
  if (!t.box.intersectsBox(f.box)) return
  if ('faces' in t) {
    for (const a of t.faces) {
      if (!a.box.intersectsBox(f.box)) continue
      const at = throughFace(a.triangle, f.triangle)
      if (at) add(at)
    }
  } else {
    visit(t.left, f, add)
    visit(t.right, f, add)
  }
}
export function meshProbe(bytes: Buffer, { width = 0, height = 0 }: Partial<Coordinates> = {}) {
  const { desc: g, bin } = readHeader(bytes)
  const buffer = bytes.buffer
  need(buffer instanceof ArrayBuffer, 'Expected a local panel buffer')
  need(g.nodes && g.accessors && g.meshes && g.bufferViews, 'Missing mesh data')
  const { accessors, bufferViews, meshes } = g
  const nodes = new Map(
    g.nodes.map((n) => [(typeof n.extras?.partscopeId === 'string' && n.extras.partscopeId) || n.name, n]),
  )
  const read = (index: number, type: ViewType, dim: number) => {
    const a = accessors[index]
    need(a && a.bufferView != null, 'Missing accessor')
    const v = requireValue(bufferViews[a.bufferView], 'Missing buffer view')
    need(
      !v.byteStride &&
        a.count % 1 === 0 &&
        a.count * dim * type.BYTES_PER_ELEMENT + (a.byteOffset || 0) <= v.byteLength,
      '挡板复测要求连续三角网格',
    )
    return new type(buffer, bytes.byteOffset + bin + (v.byteOffset || 0) + (a.byteOffset || 0), a.count * dim)
  }
  function faces(part: BomPart, volume: Box3 | null, fn: (face: Face) => void) {
    const n = requireValue(nodes.get(part.id), '装配网格缺件 ' + part.id)
    need(
      n.translation?.length === 3 && !n.matrix && !n.rotation && !n.scale && !n.children?.length,
      '挡板检查要求单层静态装配',
    )
    const [x = 0, y = 0, z = 0] = n.translation
    need(n.mesh !== undefined, 'Missing mesh')
    for (const prim of requireValue(meshes[n.mesh], 'Missing mesh').primitives) {
      const k = prim.attributes.POSITION,
        idx = prim.indices
      need(
        k !== undefined &&
          idx !== undefined &&
          accessors[k]?.componentType === 5126 &&
          accessors[idx] &&
          [5123, 5125].includes(accessors[idx].componentType),
        '挡板检查要求带索引的三角网格',
      )
      const p = read(k, Float32Array, 3),
        ix = read(idx, accessors[idx].componentType === 5123 ? Uint16Array : Uint32Array, 1)
      const vertices: Vector3[] = []
      const get = (i: number) =>
        (vertices[i] ??= new Vector3(
          width * 0.5 + (x + p[i * 3]!) * 1000,
          height * 0.5 - (y + p[i * 3 + 1]!) * 1000,
          (z + p[i * 3 + 2]!) * 1000,
        ))
      for (let i = 0; i < ix.length; i += 3) {
        const triangle: Triangle = [get(ix[i]!), get(ix[i + 1]!), get(ix[i + 2]!)]
        const box = new Box3().setFromPoints(triangle)
        if (!volume || volume.intersectsBox(box)) fn({ box, triangle })
      }
    }
  }
  return faces
}
export function shieldFit(
  bytes: Buffer,
  bom: Pick<BillOfMaterials, 'parts'>,
  identity: Partial<Coordinates> = {},
) {
  const plate = bom.parts.find(
    (p) => p.physical !== false && (p.id === 'IO_SHIELD' || p.role === 'io-shield'),
  )
  if (!plate) return
  const faces = meshProbe(bytes, identity)
  const sheet: Face[] = []
  faces(plate, null, (f) => sheet.push(f))
  need(sheet.length, '没有可供核查的挡板表面')
  const surface = tree(sheet),
    conflicts: { part: string; crossings: number; samples: Vector[] }[] = []
  const hardware = bom.parts.filter(
    (p) =>
      p.physical !== false && p.id !== plate.id && (p.kind === 'fastener' || /SCREWS?|RETAINERS?/.test(p.id)),
  )
  for (const part of hardware) {
    const samples: Vector[] = []
    let crossings = 0
    faces(part, surface.box, (f) =>
      visit(surface, f, (at) => {
        if (++crossings <= 4) samples.push(at)
      }),
    )
    if (crossings) conflicts.push({ part: part.id, crossings, samples })
  }
  return {
    method: 'shield-fastener-surface/1',
    cover: plate.id,
    unit: 'mm',
    hardware: hardware.length,
    conflicts,
  }
}
export function requireShieldFit(
  bytes: Buffer,
  bom: BillOfMaterials,
  identity?: Partial<import('../../project-types.ts').Identity>,
) {
  const check = shieldFit(bytes, bom, identity)
  const hit = check?.conflicts[0]
  if (hit && check)
    need(
      false,
      '后窗挡板 ' +
        check.cover +
        ' 与紧固件 ' +
        hit.part +
        ' 表面相交，示例坐标 ' +
        hit.samples[0]!.join(', ') +
        ' mm，请核对实装净空和折边',
    )
  return check
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] || 'panel')
  const data: BillOfMaterials = JSON.parse(readFileSync(resolve(dir, 'bom.json'), 'utf8'))
  const bytes = readFileSync(resolve(dir, 'model.glb'))
  const { identity }: { identity: Coordinates } = JSON.parse(readFileSync('cell-input.json', 'utf8'))
  const result = shieldFit(bytes, data, identity)
  console.log(JSON.stringify(result || { skipped: '无独立后窗挡板' }))
  if (result?.conflicts.length) process.exitCode = 1
}
