import type { GLTF } from '@gltf-transform/core'
import type { Vector } from '../project-types.ts'
import { mapVector, at as byteAt } from '../coordinates.ts'
import { sha, need } from '../util.ts'
import sharp from 'sharp'
import * as T from 'three'
export type SurfaceMaterial = T.Material &
  Partial<
    Pick<
      T.MeshStandardMaterial,
      | 'color'
      | 'map'
      | 'normalMap'
      | 'emissiveMap'
      | 'metalnessMap'
      | 'roughnessMap'
      | 'alphaMap'
      | 'roughness'
      | 'metalness'
      | 'emissive'
      | 'emissiveIntensity'
      | 'normalScale'
      | 'bumpMap'
      | 'bumpScale'
    >
  > & { isMeshBasicMaterial?: boolean; clearcoat?: number; clearcoatRoughness?: number }
interface ImageBuffer {
  raw: boolean
  width: number
  height: number
  binary: Buffer
  png?: Buffer
  type: string
  color: boolean
}
interface TextureView {
  img: string
  wrapS: 10497 | 33648 | 33071
  wrapT: 10497 | 33648 | 33071
}
export interface Finish {
  base: [number, number, number, number]
  doubleSided: boolean
  rough: number
  metal: number
  emission: Vector
  intensity: number
  clearcoat: number
  frost: number
  alpha: 'BLEND' | 'MASK' | 'OPAQUE'
  cutoff: number
  albedo?: TextureView
  led?: TextureView
  normal?: TextureView
  scale: number
  mr?: TextureView
  tex: boolean
  label: string
}
type TextureSource = { width: number; height: number } & (
  { toBuffer(type: 'image/png'): Buffer } | { data: ArrayBufferView }
)
function hasPixels(value: unknown): value is TextureSource {
  return (
    !!value &&
    typeof value === 'object' &&
    'width' in value &&
    typeof value.width === 'number' &&
    'height' in value &&
    typeof value.height === 'number' &&
    (('toBuffer' in value && typeof value.toBuffer === 'function') ||
      ('data' in value && ArrayBuffer.isView(value.data)))
  )
}
const clamp = (n: number) => Math.max(0, Math.min(1, n))
const round = (n: number) => Math.round(n * 1e5) / 1e5
const rgb = (c?: T.Color): Vector => (c ? mapVector([c.r, c.g, c.b], (v) => round(clamp(v))) : [1, 1, 1])
const wrap = (x: number) => (x === T.RepeatWrapping ? 10497 : x === T.MirroredRepeatWrapping ? 33648 : 33071)
// Texture image IDs are content based. Many IC packages share the same
// laser mark, but their local transformations and PBR surfaces stay intact.
export function materialBook() {
  const indexed = new Map<SurfaceMaterial, Finish>(),
    byKey = new Map<string, Finish>(),
    views = new Map<string, TextureView>(),
    images = new Map<string, ImageBuffer>()
  function view(t: T.Texture | null | undefined, kind: string): TextureView | undefined {
    if (!t) return
    const key = t.uuid + kind
    if (views.has(key)) return views.get(key)
    const image: unknown = t.image
    need(hasPixels(image) && image.width && image.height, '发现未载入的贴图')
    const binary =
      'toBuffer' in image
        ? image.toBuffer('image/png')
        : Buffer.from(image.data.buffer, image.data.byteOffset, image.data.byteLength)
    const img = sha(
      Buffer.concat([
        Buffer.from([image.width, image.height, kind === 'rough' ? 1 : 0, kind === 'bump' ? 2 : 0]),
        binary,
      ]),
    )
    if (!images.has(img)) {
      images.set(img, {
        raw: !('toBuffer' in image),
        width: image.width,
        height: image.height,
        binary,
        type: kind,
        color: t.colorSpace === T.SRGBColorSpace,
      })
    }
    const tex: TextureView = { img, wrapS: wrap(t.wrapS), wrapT: wrap(t.wrapT) }
    views.set(key, tex)
    return tex
  }
  function describe(m: SurfaceMaterial): Finish {
    const previous = indexed.get(m)
    if (previous) return previous
    const basic = m.isMeshBasicMaterial
    const x: Omit<Finish, 'label'> = {
      base: [...rgb(m.color), round(clamp(m.opacity))],
      doubleSided: m.side === T.DoubleSide,
      rough: round(m.roughness ?? 0.49),
      metal: round(m.metalness ?? 0.04),
      emission: basic ? rgb(m.color) : rgb(m.emissive || new T.Color(0)),
      intensity: round(basic ? 0.65 : (m.emissiveIntensity ?? 1)),
      clearcoat: round(m.clearcoat || 0),
      frost: round(m.clearcoatRoughness || 0.15),
      alpha: m.transparent ? 'BLEND' : m.alphaTest ? 'MASK' : 'OPAQUE',
      cutoff: m.alphaTest || 0.03,
      albedo: view(m.map, 'color'),
      led: view(m.emissiveMap || (basic ? m.map : null), 'color'),
      normal: m.normalMap ? view(m.normalMap, 'normal') : view(m.bumpMap, 'bump'),
      scale: round(m.normalScale?.x ?? m.bumpScale ?? 1),
      mr: view(m.roughnessMap, m.metalnessMap === m.roughnessMap ? 'packed' : 'rough'),
      tex: false,
    }
    x.tex = !!(x.albedo || x.led || x.normal || x.mr)
    const k = JSON.stringify(x)
    const result = byKey.get(k) ?? {
      ...x,
      label:
        m.name ||
        (x.alpha !== 'OPAQUE' && x.albedo
          ? 'Print'
          : basic
            ? 'Light guide'
            : x.metal > 0.55
              ? 'Metal'
              : 'Resin'),
    }
    byKey.set(k, result)
    indexed.set(m, result)
    return result
  }
  async function prepare() {
    for (const q of images.values()) {
      if (!q.raw) {
        q.png = q.binary
        continue
      }
      const { width, height } = q
      const channels = q.binary.length / width / height
      need([1, 3, 4].includes(channels), '贴图通道不受支持')
      const rgb = Buffer.alloc(width * height * 3)
      const at = (i: number) => byteAt(q.binary, ((i + width * height) % (width * height)) * channels)
      for (let i = 0; i < width * height; i++) {
        const o = i * 3,
          c = i * channels
        if (q.type === 'rough') {
          const g = byteAt(q.binary, c + (channels > 1 ? 1 : 0))
          rgb[o] = 255
          rgb[o + 1] = g
          rgb[o + 2] = 255
        } else if (q.type === 'bump') {
          const dx = (at(i - 1) - at(i + 1)) / 127,
            dy = (at(i - width) - at(i + width)) / 127
          const mult = 127 / Math.sqrt(1 + dx * dx + dy * dy)
          rgb[o] = 128 + mult * dx
          rgb[o + 1] = 128 + mult * dy
          rgb[o + 2] = 128 + mult
        } else
          for (let j = 0; j < 3; j++) {
            const v = byteAt(q.binary, c + (channels === 1 ? 0 : j))
            rgb[o + j] = q.type === 'color' && !q.color ? Math.round(255 * (v / 255) ** (1 / 2.2)) : v
          }
      }
      q.png = await sharp(rgb, { raw: { width, height, channels: 3 } })
        .png()
        .toBuffer()
    }
  }
  return { describe, prepare, images }
}

type MaterialDocument = Required<Pick<GLTF.IGLTF, 'materials' | 'samplers' | 'textures' | 'images'>>
export function materialEncoder(
  book: ReturnType<typeof materialBook>,
  g: MaterialDocument,
  put: (data: Buffer) => number,
  addExt: (q: GLTF.IMaterial, k: string, info: Record<string, number>) => void,
  draft = false,
) {
  const emitted = new Map<Finish, number>(),
    samplers = new Map<string, number>(),
    maps = new Map<string, number>(),
    images = new Map<string, number>()
  function texture(t?: TextureView) {
    if (!t || draft) return
    const k = JSON.stringify(t),
      s = [t.wrapS, t.wrapT].join('/')
    if (!samplers.has(s))
      samplers.set(
        s,
        g.samplers.push({ magFilter: 9729, minFilter: 9987, wrapS: t.wrapS, wrapT: t.wrapT }) - 1,
      )
    const png = book.images.get(t.img)?.png
    need(png, 'Missing texture pixels')
    if (!images.has(t.img))
      images.set(t.img, g.images.push({ mimeType: 'image/png', bufferView: put(png) }) - 1)
    if (!maps.has(k))
      maps.set(k, g.textures.push({ source: images.get(t.img), sampler: samplers.get(s) }) - 1)
    const index = maps.get(k)
    need(index != null, 'Missing texture index')
    return { index }
  }
  return function material(x: Finish) {
    const existing = emitted.get(x)
    if (existing != null) return existing
    const pbr = {
      baseColorFactor: x.base,
      metallicFactor: x.metal,
      roughnessFactor: x.rough,
      baseColorTexture: texture(x.albedo),
      metallicRoughnessTexture: texture(x.mr),
    }
    const q: GLTF.IMaterial = { name: x.label, pbrMetallicRoughness: pbr, doubleSided: x.doubleSided }
    if (x.alpha !== 'OPAQUE') {
      q.alphaMode = x.alpha
      if (x.alpha === 'MASK') q.alphaCutoff = x.cutoff
    }
    const normal = texture(x.normal)
    if (normal) q.normalTexture = { ...normal, scale: x.scale }
    if (x.emission.some((n) => n > 0)) {
      q.emissiveFactor = mapVector(x.emission, (n) => n * Math.min(1, x.intensity))
      q.emissiveTexture = texture(x.led)
      if (x.intensity > 1) addExt(q, 'KHR_materials_emissive_strength', { emissiveStrength: x.intensity })
    }
    if (x.clearcoat)
      addExt(q, 'KHR_materials_clearcoat', {
        clearcoatFactor: x.clearcoat,
        clearcoatRoughnessFactor: x.frost,
      })
    const index = g.materials.push(q) - 1
    emitted.set(x, index)
    return index
  }
}
