import type { Primitive, Scene } from '@gltf-transform/core'
import { need, requireValue } from '../util.ts'

// All factory tools operate on normalized, indexed triangle meshes.
export function bodyMesh(scene: Scene) {
  return requireValue(scene.listChildren()[0]?.getMesh(), 'Missing stock mesh')
}
export function attribute(p: Primitive, semantic: string) {
  return requireValue(p.getAttribute(semantic)?.getArray(), 'Missing mesh attribute ' + semantic)
}
export function indexData(p: Primitive) {
  const data = p.getIndices()?.getArray()
  need(
    data instanceof Uint32Array || data instanceof Uint16Array || data instanceof Uint8Array,
    'Invalid mesh indices',
  )
  need(data.length % 3 === 0, 'Incomplete triangle')
  return data
}
export function makeIndices(source: ReturnType<typeof indexData>, values: number[]) {
  return source instanceof Uint32Array
    ? Uint32Array.from(values)
    : source instanceof Uint16Array
      ? Uint16Array.from(values)
      : Uint8Array.from(values)
}
export function positionData(p: Primitive) {
  const data = attribute(p, 'POSITION')
  need(data instanceof Float32Array && data.length % 3 === 0, 'Invalid vertex coordinates')
  return data
}
export function material(p: Primitive) {
  return requireValue(p.getMaterial(), 'Missing material')
}
export function surface(p: Primitive) {
  const m = material(p)
  return {
    position: positionData(p),
    index: indexData(p),
    color: m.getBaseColorFactor(),
    metal: m.getMetallicFactor(),
  }
}
export function triangle(a: ArrayLike<number>, i: number): [number, number, number] {
  const x = a[i],
    y = a[i + 1],
    z = a[i + 2]
  need(x !== undefined && y !== undefined && z !== undefined, 'Incomplete mesh triplet')
  return [x, y, z]
}
export function sample(a: ArrayLike<number>, i: number): number {
  const value = a[i]
  if (value === undefined) throw new RangeError('Missing array component ' + i)
  return value
}
export function checked<T>(value: T | undefined | null): T {
  if (value == null) throw new RangeError('Missing data element')
  return value
}
export function stockBuffer(doc: import('@gltf-transform/core').Document) {
  return requireValue(doc.getRoot().listBuffers()[0], 'Missing mesh buffer')
}
export function roundedBox([x, y, w, h]: [number, number, number, number]): [number, number, number, number] {
  return [Math.round(x), Math.round(y), Math.round(w), Math.round(h)]
}
export function axisMap(fn: (i: 0 | 1 | 2) => number): [number, number, number] {
  return [fn(0), fn(1), fn(2)]
}
