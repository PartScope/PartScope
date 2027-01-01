import type { GLTF } from '@gltf-transform/core'
// Repeated packages often have identical normals and triangle indices.
// Share only byte-identical binary ranges. Positions, winding, material,
// vertex precision, UVs and triangle counts remain exactly as authored.
import { sha, need } from '../../util.ts'
const word = (n: number) => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n)
  return b
}
export function pack(bytes: Buffer) {
  const start = 28 + bytes.readUInt32LE(12),
    g: GLTF.IGLTF = JSON.parse(bytes.toString('utf8', 20, start - 8))
  need(
    g.bufferViews &&
      g.buffers?.length === 1 &&
      g.buffers[0] &&
      g.buffers[0].byteLength + start === bytes.length,
    '需要自包含静态 GLB',
  )
  const cache = new Map<string, { data: Buffer; offset: number }>(),
    parts: Buffer[] = []
  let offset = 0
  for (const v of g.bufferViews) {
    const pos = start + (v.byteOffset || 0)
    need(v.buffer === 0 && pos >= start && pos + v.byteLength <= bytes.length, '无效的图形范围')
    const b = bytes.subarray(pos, pos + v.byteLength)
    const key = sha(b),
      old = cache.get(key)
    if (old) {
      need(old.data.equals(b), '缓存的数据不一致')
      v.byteOffset = old.offset
      continue
    }
    cache.set(key, { data: b, offset })
    v.byteOffset = offset
    parts.push(b)
    offset += b.byteLength
    if (offset % 4) {
      parts.push(Buffer.alloc(4 - (offset % 4)))
      offset += 4 - (offset % 4)
    }
  }
  if (offset === g.buffers[0].byteLength) return bytes
  g.buffers[0].byteLength = offset
  let json = Buffer.from(JSON.stringify(g))
  if (json.length % 4) json = Buffer.concat([json, Buffer.alloc(4 - (json.length % 4), 32)])
  return Buffer.concat([
    bytes.subarray(0, 8),
    word(28 + json.length + offset),
    word(json.length),
    Buffer.from('JSON'),
    json,
    word(offset),
    Buffer.from('BIN\0'),
    ...parts,
  ])
}
