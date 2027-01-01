import type { GLTF } from '@gltf-transform/core'
import { readHeader } from '../engine/glb.ts'
import { at, xyz } from './coordinates.ts'

export function packedMeshes(bytes: Buffer) {
  const { desc: g, bin } = readHeader(bytes)
  const { nodes, meshes, bufferViews, accessors } = g
  if (!nodes || !meshes || !bufferViews || !accessors) throw Error('Missing packed mesh data')
  function accessor(i?: number) {
    if (i === undefined || !accessors) throw Error('Missing geometry accessor')
    return at(accessors, i)
  }
  function read(i?: number) {
    const a = accessor(i)
    if (a.bufferView === undefined || !bufferViews) throw Error('Missing geometry buffer view')
    const v = at(bufferViews, a.bufferView)
    if (v.byteStride) throw Error('Fixture requires packed geometry')
    const start = bytes.byteOffset + bin + (v.byteOffset || 0) + (a.byteOffset || 0),
      count = a.count * (a.type === 'VEC3' ? 3 : 1)
    switch (a.componentType) {
      case 5123:
        return new Uint16Array(bytes.buffer, start, count)
      case 5125:
        return new Uint32Array(bytes.buffer, start, count)
      case 5126:
        return new Float32Array(bytes.buffer, start, count)
      default:
        throw Error('Unsupported geometry component type')
    }
  }
  function translation(node: GLTF.INode) {
    if (!node.translation) throw Error('Missing translation for ' + node.name)
    return xyz(node.translation)
  }
  return { nodes, meshes, materials: g.materials, read, accessor, translation }
}
