import type { GLTF } from '@gltf-transform/core'
import { at } from '../../engine/coordinates.ts'
import { readJSON } from './common.ts'
interface MarkEntry {
  id: string
  note?: string
  ink?: string
  side?: string
  proof?: string
  raw?: string
  parts?: string[]
  marks?: { label: string; method: string; rect: [number, number, number, number]; minHoles: number }[]
}
// Mark evidence stays in the workshop. Match the decoded alpha, not PNG
// bytes: an exporter may change compression or the colour of laser etching.
import { resolve } from 'node:path'
import sharp from 'sharp'
import { localMedia } from '../../engine/package-plates.ts'
import { readHeader } from '../../engine/glb.ts'

export function contourStats(alpha: Buffer, width: number, height: number) {
  // Count enclosed transparent components. Ignore pinholes from antialiasing.
  const pixels = width * height
  const seen = new Uint8Array(pixels),
    queue = new Uint32Array(pixels)
  let holes = 0,
    area = 0,
    peak = 0
  for (const a of alpha) peak = Math.max(peak, a)
  const opaque = (i: number) => at(alpha, i) > peak * 0.45
  for (let i = 0; i < pixels; i++) {
    if (opaque(i)) {
      area++
      continue
    }
    if (seen[i]) continue
    let head = 0,
      tail = 0,
      border = false
    const push = (n: number) => {
      if (!seen[n] && !opaque(n)) {
        queue[tail++] = n
        seen[n] = 1
      }
    }
    push(i)
    while (head < tail) {
      const n = at(queue, head++),
        x = n % width
      if (x === 0 || x === width - 1 || n < width || n >= pixels - width) border = true
      if (x > 0) push(n - 1)
      if (x < width - 1) push(n + 1)
      if (n >= width) push(n - width)
      if (n < pixels - width) push(n + width)
    }
    if (!border && tail >= Math.max(4, pixels * 0.00001)) holes++
  }
  return { holes, area }
}

function texturesByOwner(g: GLTF.IGLTF) {
  const map = new Map<string, Set<number>>()
  const visited = new Set<number>()
  const walk = (i: number, parent?: string) => {
    if (visited.has(i)) return
    visited.add(i)
    const node = at(g.nodes || [], i),
      id = node.extras?.partscopeId,
      owner = (typeof id === 'string' && id) || parent
    if (owner && node.mesh != null) {
      const textures = map.get(owner) ?? new Set<number>()
      map.set(owner, textures)
      for (const primitive of at(g.meshes || [], node.mesh).primitives) {
        if (primitive.material == null) continue
        const material = g.materials?.[primitive.material]
        const index = material?.pbrMetallicRoughness?.baseColorTexture?.index
        const tex = index == null ? undefined : g.textures?.[index]
        if (tex?.source != null && ['BLEND', 'MASK'].includes(material?.alphaMode ?? ''))
          textures.add(tex.source)
      }
    }
    for (const child of node.children || []) walk(child, owner)
  }
  for (const n of at(g.scenes || [], g.scene || 0).nodes || []) walk(n)
  return map
}

const decode = (image: Buffer | string) => sharp(image, { limitInputPixels: 32000000, failOn: 'error' })
export async function auditMarks(dir: string, bytes: Buffer, findings: string[]) {
  let spec: { packages: MarkEntry[] }
  try {
    spec = readJSON(resolve(dir, 'packages.json'))
  } catch {
    return []
  } // Existing package reader reports malformed files.
  const records: { id: string; label: string; holes: number; area: number; width: number; height: number }[] =
    []
  let binding: { g: GLTF.IGLTF; bin: number; owners: ReturnType<typeof texturesByOwner> } | undefined
  for (const q of Array.isArray(spec?.packages) ? spec.packages : []) {
    const fail = (msg: string) => findings.push(String(q?.id) + ' · ' + msg)
    if (
      /(?:厂标|商标|徽标|logo|字标).{0,10}(?:简写为|用文字代替|用字母代替)|(?:mark|logo) (?:replaced by|abbreviated (?:as|to)) /i.test(
        q?.note || '',
      )
    ) {
      fail('标志被简写或用普通文字代替，请按同版轮廓重建')
    }
    if (q?.marks === undefined) continue
    if (
      !Array.isArray(q.parts) ||
      !Array.isArray(q.marks) ||
      !q.marks.length ||
      !q.parts?.length ||
      !q.ink ||
      !q.side ||
      !q.proof ||
      !q.raw
    ) {
      fail('图形标志须附参考、透明层、上模和侧光对照')
      continue
    }
    try {
      const original = decode(localMedia(dir, q.ink))
      const { width, height, hasAlpha } = await original.metadata()
      if (!hasAlpha) throw Error('标志缺少透明层')
      for (const m of q.marks) {
        if (
          !m?.label?.trim() ||
          !['vector', 'traced'].includes(m.method) ||
          !Array.isArray(m.rect) ||
          m.rect.length !== 4 ||
          !m.rect.every(Number.isSafeInteger) ||
          !Number.isInteger(m.minHoles) ||
          m.minHoles < 0
        )
          throw Error('待核标志轮廓来源、像素矩形和最少内孔数')
        const [left, top, w, h] = m.rect
        if (
          left < 0 ||
          top < 0 ||
          w <= 0 ||
          h <= 0 ||
          left + w > width ||
          top + h > height ||
          w * h > 8000000
        )
          throw Error('标志像素矩形无效')
        const crop = await original
          .clone()
          .extract({ left, top, width: w, height: h })
          .extractChannel('alpha')
          .raw()
          .toBuffer()
        const { holes, area } = contourStats(crop, w, h)
        if (!area || area === w * h || holes < m.minHoles)
          fail(m.label + ' 标志轮廓或镂空不符，检测到 ' + holes + ' 个内孔')
        records.push({ id: q.id, label: m.label, holes, area, width: w, height: h })
      }
      if (!binding) {
        const { desc, bin } = readHeader(bytes)
        binding = { g: desc, bin, owners: texturesByOwner(desc) }
      }
      const { g, bin, owners } = binding
      const src = await original.extractChannel('alpha').raw().toBuffer()
      const matches = new Map<number, boolean>()
      for (const owner of q.parts) {
        let ok = false
        for (const i of owners.get(owner) || []) {
          if (!matches.has(i)) {
            const index = at(g.images || [], i).bufferView
            if (index == null) throw Error('Missing embedded image')
            const view = at(g.bufferViews || [], index),
              start = bin + (view.byteOffset || 0)
            const image = decode(bytes.subarray(start, start + view.byteLength))
            const meta = await image.metadata()
            matches.set(
              i,
              meta.hasAlpha &&
                meta.width === width &&
                meta.height === height &&
                src.equals(await image.extractChannel('alpha').raw().toBuffer()),
            )
          }
          if (matches.get(i)) {
            ok = true
            break
          }
        }
        if (!ok) fail(owner + ' 未绑定与对照一致的标志透明层')
      }
    } catch (caughtReason) {
      const error = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      fail('标志校验失败 · ' + error.message)
    }
  }
  return records
}
