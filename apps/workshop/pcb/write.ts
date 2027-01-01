import type { GLTF } from '@gltf-transform/core'
import type { BoardDimensions, Drawing } from './solids.ts'
import type { Palette } from './surfaces.ts'
import { at } from './coordinates.ts'
type Data = Float32Array | Uint16Array | Uint32Array
type SceneData = Required<
  Pick<
    GLTF.IGLTF,
    | 'asset'
    | 'scene'
    | 'nodes'
    | 'meshes'
    | 'materials'
    | 'buffers'
    | 'bufferViews'
    | 'accessors'
    | 'images'
    | 'textures'
    | 'samplers'
    | 'extensionsUsed'
  >
> & { scenes: [{ nodes: number[] }] }

// One factory instance per board. No project shares geometry, material atlases or stock placements.
import { writeFileSync } from 'node:fs'
import { BufferGeometry, BufferAttribute, Vector3 } from 'three'
export function binaryScene(surfaces: Palette, solids: Drawing, dimensions: BoardDimensions) {
  const { swatch, textures, prep } = surfaces
  const { units, clean } = solids
  const { ww, hh, L, T, zShift } = dimensions
  function tangents(
    pos: Float32Array,
    norm: Float32Array,
    uv: Float32Array,
    index: Uint16Array | Uint32Array,
  ) {
    const geometry = new BufferGeometry()
    for (const [k, a, n] of [
      ['position', pos, 3],
      ['normal', norm, 3],
      ['uv', uv, 2],
    ] as const)
      geometry.setAttribute(k, new BufferAttribute(a, n))
    geometry.setIndex(new BufferAttribute(index, 1))
    geometry.computeTangents()
    const attr = geometry.getAttribute('tangent'),
      out = new Float32Array(4 * attr.count)
    const t = new Vector3(),
      n = new Vector3()
    for (let i = 0; i < attr.count; i++) {
      n.fromArray(norm, i * 3).normalize()
      t.fromBufferAttribute(attr, i)
      t.addScaledVector(n, -t.dot(n))
      if (!(t.lengthSq() > 1e-12) || !Number.isFinite(t.lengthSq())) {
        if (Math.abs(n.x) < 0.85) t.set(1, 0, 0)
        else t.set(0, 1, 0)
        t.addScaledVector(n, -t.dot(n))
      }
      t.normalize().toArray(out, i * 4)
      out[i * 4 + 3] = attr.getW(i) < 0 ? -1 : 1
    }
    geometry.dispose()
    return out
  }
  async function glb(list = units, draft = false) {
    clean()
    const used = new Set<string>()
    for (const o of list) for (const face of o.faces.values()) if (face.idx.length) used.add(face.m)
    if (!draft) await prep(used)
    const meta: SceneData = {
      asset: { version: '2.0', generator: 'PartScope · mechanical surface library' },
      scene: 0,
      scenes: [{ nodes: [] }],
      nodes: [],
      meshes: [],
      materials: [],
      buffers: [],
      bufferViews: [],
      accessors: [],
      images: [],
      textures: [],
      samplers: [{ wrapS: 10497, wrapT: 10497, magFilter: 9729, minFilter: 9987 }],
      extensionsUsed: [],
    }
    const binaries: Buffer[] = []
    let offset = 0,
      triangles = 0
    const refs = new Map<string, number>(),
      indices = new Map<string, number>()
    const useExtension = (k: string) => {
      if (!meta.extensionsUsed.includes(k)) meta.extensionsUsed.push(k)
    }
    function put(raw: Data | Buffer, target?: number) {
      const data = Buffer.isBuffer(raw) ? raw : Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength)
      const view =
        meta.bufferViews.push({
          buffer: 0,
          byteOffset: offset,
          byteLength: data.byteLength,
          ...(target && { target }),
        }) - 1
      binaries.push(data)
      offset += data.byteLength
      const pad = (4 - (offset % 4)) % 4
      if (pad) {
        binaries.push(Buffer.alloc(pad))
        offset += pad
      }
      return view
    }
    function accessor(data: Data, dim: 1 | 2 | 3 | 4, min?: number[], max?: number[]) {
      const type = data instanceof Uint16Array ? 5123 : data instanceof Uint32Array ? 5125 : 5126
      const count = data.length / dim
      const view = put(data, dim === 1 ? 34963 : 34962)
      return (
        meta.accessors.push({
          bufferView: view,
          componentType: type,
          count,
          type: (['', 'SCALAR', 'VEC2', 'VEC3', 'VEC4'] as const)[dim],
          ...(min && { min, max }),
        }) - 1
      )
    }
    function texture(k: string) {
      let index = indices.get(k)
      if (index === undefined) {
        const t = textures.get(k)
        if (!t) throw Error('unknown map ' + k)
        const image =
          meta.images.push({ mimeType: t[0] === 255 ? 'image/jpeg' : 'image/png', bufferView: put(t) }) - 1
        index = meta.textures.push({ source: image, sampler: 0 }) - 1
        indices.set(k, index)
      }
      return { index }
    }
    function material(k: string) {
      const ref = refs.get(k)
      if (ref !== undefined) return ref
      const base = swatch[k]
      if (!base) throw Error('Unknown material ' + k)
      const s = draft
        ? { ...base, baseMap: null, detail: null, nmap: null, orm: null, ao: null, mask: null }
        : base
      const m: GLTF.IMaterial & {
        pbrMetallicRoughness: GLTF.IMaterialPbrMetallicRoughness & { baseColorFactor: number[] }
      } = {
        name: k,
        pbrMetallicRoughness: {
          baseColorFactor: [...s.base, 1],
          metallicFactor: s.metal,
          roughnessFactor: s.rough,
        },
      }
      if (s.coat) {
        useExtension('KHR_materials_clearcoat')
        m.extensions = {
          KHR_materials_clearcoat: {
            clearcoatFactor: s.coat,
            clearcoatRoughnessFactor: Math.min(1, s.rough + 0.04),
          },
        }
      }
      if (s.iris) {
        useExtension('KHR_materials_iridescence')
        m.extensions = {
          ...m.extensions,
          KHR_materials_iridescence: {
            iridescenceFactor: s.iris,
            iridescenceIor: s.ior ?? 1.46,
            iridescenceThicknessMinimum: 105,
            iridescenceThicknessMaximum: s.nm ?? 340,
          },
        }
      }
      if (s.opacity !== undefined) {
        m.pbrMetallicRoughness.baseColorFactor[3] = s.opacity
        m.alphaMode = 'BLEND'
      }
      if (s.double) m.doubleSided = true
      if (!draft && s.illumination) m.emissiveTexture = texture(s.illumination)
      if (s.lit) {
        const peak = Math.max(1, ...s.lit)
        m.emissiveFactor = s.lit.map((t) => t / peak)
        if (peak > 1) {
          useExtension('KHR_materials_emissive_strength')
          m.extensions = { ...m.extensions, KHR_materials_emissive_strength: { emissiveStrength: peak } }
        }
      }
      if (s.baseMap) m.pbrMetallicRoughness.baseColorTexture = texture(s.baseMap)
      if (s.mask) {
        m.alphaMode = 'MASK'
        m.alphaCutoff = s.mask
      }
      if (s.detail || s.nmap)
        m.normalTexture = { ...texture(s.nmap || s.detail + '-n'), scale: s.strength ?? 1 }
      if (s.detail || s.orm)
        m.pbrMetallicRoughness.metallicRoughnessTexture = texture(s.orm || s.detail + '-r')
      if (s.ao) m.occlusionTexture = { ...texture(s.ao), strength: s.aoStrength ?? 0.65 }
      const i = meta.materials.push(m) - 1
      refs.set(k, i)
      return i
    }
    for (const part of list) {
      const primitives: GLTF.IMeshPrimitive[] = [],
        box = part.item()
      const translation: [number, number, number] = [
        (box.x - ww / 2) * 0.001,
        (hh / 2 - box.y) * 0.001,
        box.z * 0.001,
      ]
      const x = box.x - L,
        y = box.y - T,
        z = box.z - zShift
      for (const f of part.faces.values()) {
        if (!f.idx.length) continue
        const m = material(f.m),
          position = new Float32Array(f.pos.length),
          normal = new Float32Array(f.nor.length)
        const low: [number, number, number] = [Infinity, Infinity, Infinity],
          high: [number, number, number] = [-Infinity, -Infinity, -Infinity]
        for (let i = 0; i < position.length; i += 3) {
          position[i] = (at(f.pos, i) - x) * 0.001
          position[i + 1] = (y - at(f.pos, i + 1)) * 0.001
          position[i + 2] = (at(f.pos, i + 2) - z) * 0.001
          normal[i] = at(f.nor, i)
          normal[i + 1] = -at(f.nor, i + 1)
          normal[i + 2] = at(f.nor, i + 2)
          for (const j of [0, 1, 2] as const) {
            const value = at(position, i + j)
            if (value < low[j]) low[j] = value
            if (value > high[j]) high[j] = value
          }
        }
        const attrs: GLTF.IMeshPrimitive['attributes'] = {
          POSITION: accessor(position, 3, low, high),
          NORMAL: accessor(normal, 3),
        }
        const idx =
          position.length / 3 < 65535 ? new Uint16Array(f.idx.length) : new Uint32Array(f.idx.length)
        for (let i = 0; i < idx.length; i += 3) {
          idx[i] = at(f.idx, i)
          idx[i + 1] = at(f.idx, i + 2)
          idx[i + 2] = at(f.idx, i + 1)
        }
        if (f.uvUsed && !draft) {
          const uv = new Float32Array(f.uv)
          attrs.TEXCOORD_0 = accessor(uv, 2)
          if (at(meta.materials, m).normalTexture)
            attrs.TANGENT = accessor(tangents(position, normal, uv, idx), 4)
        }
        triangles += idx.length / 3
        primitives.push({ attributes: attrs, material: m, indices: accessor(idx, 1), mode: 4 })
      }
      const mesh = meta.meshes.push({ primitives }) - 1
      const node = meta.nodes.push({ translation, mesh, name: part.id, extras: { partscopeId: part.id } }) - 1
      meta.scenes[0].nodes.push(node)
    }
    const output: GLTF.IGLTF = meta
    if (!meta.extensionsUsed.length) delete output.extensionsUsed
    if (!meta.images.length) {
      delete output.images
      delete output.textures
      delete output.samplers
    }
    meta.buffers.push({ byteLength: offset })
    const json = Buffer.from(JSON.stringify(output)),
      pad = (4 - (json.length % 4)) % 4
    const header = Buffer.alloc(20),
      binHeader = Buffer.alloc(8)
    header.writeUInt32LE(0x46546c67, 0)
    header.writeUInt32LE(2, 4)
    header.writeUInt32LE(28 + json.length + pad + offset, 8)
    header.writeUInt32LE(json.length + pad, 12)
    header.writeUInt32LE(0x4e4f534a, 16)
    binHeader.writeUInt32LE(offset, 0)
    binHeader.writeUInt32LE(0x004e4942, 4)
    const bytes = Buffer.concat([header, json, Buffer.alloc(pad, 32), binHeader, ...binaries])
    const stat = {
      parts: list.length,
      primitives: meta.meshes.reduce((a, b) => a + b.primitives.length, 0),
      triangles,
      materials: used.size,
      images: indices.size,
      bytes: bytes.length,
    }
    if (!draft) {
      console.log(stat)
      writeFileSync('art/stats.json', JSON.stringify(stat, null, 2))
    }
    return bytes
  }
  return { glb }
}
