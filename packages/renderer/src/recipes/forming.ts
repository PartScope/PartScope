import type { HardwareProduct } from '@partscope/fit/types'
import type { RecipeContext } from './types.ts'
import * as T from 'three'
import { inflateSync } from 'three/addons/libs/fflate.module.js'

// Local coordinates and normals from the offline solid kernel. The data is
// purely geometric. Parentage, materials, hot spots and movement stay live.
export function stockKey(o: T.Object3D) {
  return o.parent!.name + '/' + o.userData.blank
}
export function pieces(parts: T.Object3D[], each: (o: T.Mesh, name: string) => void) {
  const counts = new Map<string, number>()
  for (const p of parts)
    p.traverse((o) => {
      if (!(o instanceof T.Mesh) || !o.userData.blank) return
      const key = stockKey(o),
        n = (counts.get(key) || 0) + 1
      counts.set(key, n)
      each(o, key + '/' + n)
    })
}
export function formId(p: HardwareProduct) {
  return p.fan ? 'fan/' + p.fan.shape : p.id
}
export function cutMesh(code: string) {
  const b = inflateSync(Uint8Array.from(atob(code), (c) => c.charCodeAt(0)))
  const h = new DataView(b.buffer, b.byteOffset, b.byteLength),
    v = h.getUint32(0, true),
    n = h.getUint32(4, true),
    material = h.getInt32(8, true)
  const g = new T.BufferGeometry(),
    pos = new Float32Array(v * 3),
    norm = new Float32Array(v * 3),
    uv = new Float32Array(v * 2)
  let off = 12
  for (let k = 0; k < 3; k++)
    for (let i = 0; i < v; i++, off += 4) pos[3 * i + k] = h.getInt32(off, true) * 0.00001
  for (let k = 0; k < 3; k++)
    for (let i = 0; i < v; i++, off += 2) norm[3 * i + k] = h.getInt16(off, true) / 32767
  for (let i = 0; i < v; i++) uv.set([pos[3 * i]!, pos[3 * i + 1]!], 2 * i)
  const idx = v >= 65535 ? new Uint32Array(n) : new Uint16Array(n)
  for (let i = 0; i < n; i++) {
    idx[i] = v >= 65535 ? h.getUint32(off, true) : h.getUint16(off, true)
    off += idx.BYTES_PER_ELEMENT
  }
  if (off !== b.byteLength) throw Error('Incorrect machined part size')
  g.setAttribute('position', new T.BufferAttribute(pos, 3))
  g.setAttribute('normal', new T.BufferAttribute(norm, 3))
  g.setAttribute('uv', new T.BufferAttribute(uv, 2))
  g.setIndex(new T.BufferAttribute(idx, 1))
  if (material >= 0) g.addGroup(0, n, material)
  return g
}
export function form(context: RecipeContext) {
  const { settings, options } = context
  if (options?.asCast) return
  const edits = options?.casting
  if (!edits) return
  let count = 0
  pieces(context.pcb.parent!.children, (object, name) => {
    const code = edits[name]
    if (!code) return
    const stock = object.geometry
    object.geometry = cutMesh(code)
    stock.dispose()
    count++
  })
  settings.formed = { count, total: Object.keys(edits).length }
}
