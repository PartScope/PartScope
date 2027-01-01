import { indexData, positionData, triangle, material, checked } from './mesh.ts'
import type { Vector } from '../project-types.ts'
import type { Document, Mesh, Primitive, TypedArray } from '@gltf-transform/core'
import { need } from '../util.ts'

// Dimensions in mm on the card-edge datum. Figures 15–17 of PCI Express
// M.2 r1.0. The opening in the solder mask reaches the root of each bank.
// Actual 990 PRO reference: median 2.060 / 2.548 at ~0.051 mm per pixel.
// Physically partition the two flat faces, including the key notches. A
// painted strip in the photograph would disappear when its print is redrawn.
export function exposeM2(doc: Document, mesh: Mesh, face: Primitive, w: number, side: string) {
  const normal = side === 'front' ? 1 : -1
  const x = Math.fround((w / 2 - (normal > 0 ? 2 : 2.5)) * 0.001)
  const attr = face.getAttribute('POSITION'),
    index = face.getIndices()
  need(attr && index, 'Missing board vertices')
  const v = positionData(face),
    idx = indexData(face)
  const board: number[] = [],
    edge: number[] = []
  function clip(points: Vector[], sign: number, dst: number[]) {
    const out: Vector[] = []
    for (let j = 0; j < 3; j++) {
      const a = checked(points[j]),
        b = checked(points[(j + 1) % 3])
      if (sign * (a[0] - x) >= 0) out.push(a)
      if ((a[0] - x) * (b[0] - x) < 0) {
        const t = (x - a[0]) / (b[0] - a[0])
        out.push([x, a[1] + (b[1] - a[1]) * t, a[2]])
      }
    }
    for (let j = 2; j < out.length; j++) {
      const a = checked(out[0]),
        b = checked(out[j - 1]),
        c = checked(out[j])
      const area = (a[0] - c[0]) * (b[1] - c[1]) - (a[1] - c[1]) * (b[0] - c[0])
      if (Math.abs(area) > 1e-16) dst.push(...a, ...b, ...c)
    }
  }
  const point = (i: number) => triangle(v, i * 3)
  for (let k = 0; k < idx.length; k += 3) {
    const p = triangle(idx, k).map(point)
    clip(p, -1, board)
    clip(p, 1, edge)
  }
  need(board.length > 0 && edge.length > 0, 'M.2 基材与阻焊分界不完整')
  const buffer = attr.getBuffer()
  const make = (type: 'VEC3' | 'SCALAR', array: TypedArray) =>
    doc.createAccessor().setBuffer(buffer).setType(type).setArray(array)
  const write = (p: Primitive, coords: number[]) => {
    const norms = new Float32Array(coords.length)
    for (let i = 2; i < norms.length; i += 3) norms[i] = normal
    p.setAttribute('POSITION', make('VEC3', Float32Array.from(coords)))
      .setAttribute('NORMAL', make('VEC3', norms))
      .setIndices(
        make(
          'SCALAR',
          Uint32Array.from({ length: coords.length / 3 }, (_, j) => j),
        ),
      )
  }
  const old = [attr, index, face.getAttribute('NORMAL')]
  write(face, board)
  // The moduleCard generator allocates private vertex streams per face.
  for (const a of old) if (a && !a.listParents().some((t) => t !== doc.getRoot())) a.dispose()
  const raw = doc
    .createMaterial('FR4')
    .setBaseColorFactor([0.2159, 0.094, 0.027, 1])
    .setMetallicFactor(0)
    .setRoughnessFactor(0.485)
  const opening = doc.createPrimitive().setMaterial(raw)
  write(opening, edge)
  mesh.addPrimitive(opening)
  const bevel = mesh.listPrimitives().find((p) => p.getMaterial()?.getName() === 'edge chamfer')
  need(bevel, '板边缺少导入斜面')
  material(bevel).setMetallicFactor(0).setRoughnessFactor(0.607).setBaseColorFactor([0.502, 0.372, 0.134, 1])
}
