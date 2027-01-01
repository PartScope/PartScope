import type { StockRecord } from './registry.ts'
import type { MeshGroup } from './shape.ts'
import { at } from '../coordinates.ts'
import type { StockLock, Vector } from '../project-types.ts'
// Browser packets for reviewed KiCad SMD library components. These are
// separate from author-created standard templates. Never relabel a KiCad
// model as author/CC0, infer a rating, or resize it to fit a photograph.
import type { Library } from '../library.ts'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { Ray, Vector3 } from 'three'
import { root, need, hash, sha } from '../util.ts'
import { catalog, storedModel, stockSeed } from './registry.ts'
import { arrays, meshInfo } from './shape.ts'
import { notices } from './notice.ts'

const licence = 'CC-BY-SA-4.0+KiCad'
const format = 'PartScope/mesh/1'
const stem = 'https://gitlab.com/kicad/libraries/kicad-packages3D/-/raw/'
const source = stockSeed.parse(JSON.parse(readFileSync(join(root, 'parts/registry.json'), 'utf8')))
const { digest, ...seed } = source
need(hash(seed) === digest && seed.format === 'PartScope/stock/1', '公共模型清单校验失败')
const seedModels = new Map(seed.records.map((r) => [r.key, hash(r)]))
const alias = (r: StockRecord) => r.id.replace(/^kicad\./, 'kicad-')
const round = (x: number) => +x.toFixed(6)

function nominal(r: StockRecord) {
  if (
    r.source !== 'kicad' ||
    r.origin !== 'step' ||
    r.license !== licence ||
    r.mount !== 'smd' ||
    r.images !== 0
  )
    return
  if (!/^kicad\.[a-z0-9-]{1,70}$/.test(r.id) || r.key !== r.id + '@' + r.version) return
  if (!r.credit?.trim() || !r.original || !/^[0-9a-f]{40}$/.test(r.revision)) return
  if (!r.url.startsWith(stem + r.revision + '/') || !r.url.endsWith('/' + r.footprint + '.step')) return
  // A stock seed's integrity and provenance are part of the bundled manifest.
  // A later download must have its own OID and recorded preview acceptance.
  if (seedModels.has(r.key) ? seedModels.get(r.key) !== hash(r) : !r.review?.trim() || !r.oid) return
  if (/^([RCL]|LED)_\d{4}_\d{4}Metric$/.test(r.footprint) && r.pins === 2) return { count: 2, pitch: null }
  if (!['semiconductor', 'other'].includes(r.group)) return
  const sop = /^(?:SOIC|TSSOP|MSOP)-(\d+)_.*_P([\d.]+)mm$/.exec(r.footprint)
  const short = /^SOT-23-([3568])$/.exec(r.footprint)
  const sc70 = r.footprint === 'SOT-363_SC-70-6'
  if (!sop && !short && !sc70) return
  const count = sc70 ? 6 : Number((sop || short)?.[1]),
    pitch = sc70 ? 0.65 : short ? (count === 8 ? 0.65 : 0.95) : Number(sop?.[2])
  if (count < 3 || count > 64 || pitch < 0.25 || pitch > 2.54 || !Number.isFinite(pitch)) return
  if ((r.pins != null && r.pins !== count) || (r.pitch != null && Math.abs(r.pitch - pitch) > 0.0001)) return
  return { count, pitch }
}
export function publicPackets(lib: Library) {
  return catalog(lib).flatMap((r) => {
    const fit = nominal(r)
    if (!fit) return []
    return [
      {
        id: alias(r),
        key: r.key,
        title: r.title,
        footprint: r.footprint,
        source: r.source,
        license: r.license,
        sha256: r.model,
        step: r.original,
        version: r.version,
        size: r.size,
        pins: fit.count,
        pitch: fit.pitch,
        group: r.group,
        mount: r.mount,
      },
    ]
  })
}
function pick(lib: Library, id: string, record?: string) {
  need(
    typeof id === 'string' && /^kicad-[a-z0-9-]{1,70}$/.test(id),
    '只接受 KiCad 公开封装编号',
    422,
    'PROFILE',
  )
  const named = record || id.replace(/^kicad-/, 'kicad.') + '@1.0.0'
  const r = storedModel(lib, named)
  need(
    r.original && alias(r) === id && nominal(r),
    '封装、公共来源、许可或视图复核记录缺失 ' + id,
    422,
    'FOOTPRINT',
  )
  need(
    sha(lib.get(r.original)) === r.original && sha(lib.get(r.model)) === r.model,
    'STEP 或 GLB 与库记录不一致',
    409,
    'CORRUPT',
  )
  return r
}
function texts(locks: StockLock[]) {
  need(locks.length, '没有需要署名的公共模型')
  const pages = notices(locks)
  need(pages['KICAD-LICENSE.md'] && pages['NOTICE.txt'], 'Missing component attribution', 409, 'LICENSE')
  need(sha(pages['KICAD-LICENSE.md']) === seed.license, 'KiCad 许可文本与工坊记录不一致', 409, 'LICENSE')
  const body = pages['NOTICE.txt'].toString('utf8')
  for (const r of locks)
    need(
      [r.key, r.footprint, r.credit, r.url, r.license].every((t) => body.includes(t)),
      '缺少单件署名 ' + r.key,
      409,
      'LICENSE',
    )
  return pages
}
export function publicNotices(lib: Library, ids: Iterable<string | { id: string; key?: string }>) {
  const locks = new Map<string, StockRecord>()
  for (const item of ids) {
    const r = typeof item === 'string' ? pick(lib, item) : pick(lib, item.id, item.key)
    locks.set(r.key, r)
  }
  return locks.size ? texts([...locks.values()].sort((a, b) => a.key.localeCompare(b.key, 'en'))) : {}
}

function footprints(g: MeshGroup, size: Vector) {
  // Isolate coplanar metal on the actual seating plane. Edges shared by
  // adjacent triangles can have separate GLB vertex indices after STEP import.
  const { p, i } = g,
    floor = -size[2] / 2,
    shapes: { l: number; r: number; t: number; b: number; faces: [Vector3, Vector3, Vector3][] }[] = []
  for (let j = 0; j < i.length; j += 3) {
    const point = (k: number) => new Vector3().fromArray(p, 3 * at(i, k))
    const face: [Vector3, Vector3, Vector3] = [point(j), point(j + 1), point(j + 2)]
    if (face.some((v) => Math.abs(v.z - floor) > 0.0011)) continue
    const xx = face.map((v) => v.x),
      yy = face.map((v) => v.y)
    const region = {
      l: Math.min(...xx),
      r: Math.max(...xx),
      t: Math.min(...yy),
      b: Math.max(...yy),
      faces: [face],
    }
    for (let k = shapes.length - 1; k >= 0; k--) {
      const test = at(shapes, k)
      if (
        region.r < test.l - 0.001 ||
        region.l > test.r + 0.001 ||
        region.t > test.b + 0.001 ||
        region.b < test.t - 0.001
      )
        continue
      shapes.splice(k, 1)
      region.l = Math.min(region.l, test.l)
      region.r = Math.max(region.r, test.r)
      region.t = Math.min(region.t, test.t)
      region.b = Math.max(region.b, test.b)
      region.faces.push(...test.faces)
      k = shapes.length
    }
    shapes.push(region)
  }
  const ray = new Ray(new Vector3(), new Vector3(0, 0, 1)),
    hit = new Vector3()
  const lands = shapes.map(({ l, r, t, b, faces }) => {
    const x = (l + r) / 2,
      y = (t + b) / 2,
      w = r - l,
      h = b - t
    need(w > 0.008 && h > 0.025 && Math.abs(x) > w / 2, '焊脚底部跨越中心或退化', 422, 'GAUGE')
    for (const [dx, dy] of [
      [0, 0],
      [0.216, 0.205],
      [-0.216, 0.205],
      [0.216, -0.205],
      [-0.216, -0.205],
    ] as const) {
      ray.origin.set(x + w * dx, y + h * dy, floor - 0.04)
      need(
        faces.some(
          (f) => ray.intersectTriangle(f[0], f[1], f[2], false, hit) && Math.abs(hit.z - floor) < 0.0011,
        ),
        '焊脚着陆面不连续',
        422,
        'GAUGE',
      )
    }
    return { x: round(x), y: round(y), w: round(w), h: round(h) }
  })
  return lands.sort((a, b) => Math.sign(a.x) - Math.sign(b.x) || a.y - b.y)
}
async function inspect(lib: Library, id: string, record?: string) {
  const r = pick(lib, id, record),
    spec = nominal(r)
  need(spec, 'Missing component dimensions')
  const bytes = lib.get(r.model),
    geometry = await meshInfo(bytes)
  need(
    geometry.triangles === r.triangles &&
      geometry.materials === r.materials &&
      !geometry.images &&
      geometry.size.every((v, j) => Math.abs(v - at(r.size, j)) < 0.0011),
    '封装尺寸或网格与锁定记录不同',
    422,
    'GAUGE',
  )
  const groups = await arrays(bytes)
  const plated = groups.filter((g) => g.style[1] > 0.72)
  need(plated.length === 1 && groups.length >= 2, '工艺不支持独立识别金属端子', 422, 'GAUGE')
  const lands = footprints(at(plated, 0), r.size)
  const left = lands.filter((p) => p.x < 0),
    right = lands.filter((p) => p.x > 0)
  need(
    lands.length === spec.count &&
      left.length === Math.ceil(spec.count / 2) &&
      right.length === Math.floor(spec.count / 2),
    '实测端子数量或方向不符',
    422,
    'GAUGE',
  )
  for (const row of [left, right])
    for (const [j, p] of row.entries()) {
      const pitch =
        spec.pitch && (spec.count === 3 || (spec.count === 5 && row === right)) ? spec.pitch * 2 : spec.pitch
      const expected = pitch ? (j - (row.length - 1) / 2) * pitch : 0
      need(
        Math.abs(p.y - expected) < 0.006 && Math.abs(p.x - at(row, 0).x) < 0.006,
        '端子不在标称节距或左右排位置',
        422,
        'GAUGE',
      )
    }
  need(Math.abs(at(left, 0).x + at(right, 0).x) < 0.006, '封装端脚跨度不对称', 422, 'GAUGE')
  const rights = texts([r]),
    documents = Object.fromEntries(Object.entries(rights).map(([name, v]) => [name, v.toString('utf8')]))
  const checks = {
    tool: 'PartScope/KiCad-seat/1',
    size: geometry.size,
    triangles: geometry.triangles,
    lands,
    pitch: spec.pitch,
    contacts: lands.length,
    rays: lands.length * 5,
    sha256: r.model,
    step: r.original,
    license: seed.license,
    notice: sha(documents['NOTICE.txt'] ?? ''),
  }
  const proof = {
    id,
    key: r.key,
    sha256: r.model,
    original: r.original,
    footprint: r.footprint,
    pins: spec.count,
    pitch: spec.pitch,
    size: r.size,
    contacts: lands.length,
    rays: checks.rays,
    validation: hash(checks),
    checks,
    sources: [{ title: r.title, url: r.url }],
  }
  return { r, proof, groups, documents }
}
export async function inspectPublicStock(lib: Library, id: string, record?: string) {
  return (await inspect(lib, id, record)).proof
}
function finish(r: StockRecord, g: MeshGroup) {
  if (g.style[1] > 0.72) return 'solder'
  if (r.group === 'inductor') return 'ferrite'
  if (r.group === 'capacitor') return 'ceramic'
  if (r.group === 'resistor') return at(g.style[0], 0) < 0.1 ? 'paint' : 'ceramic'
  if (r.group === 'led') return g.style[1] < 0.1 ? 'polymer' : 'ink'
  return at(g.style[0], 0) < 0.1 ? 'mould' : 'ink'
}
export async function exportPublicPacket(lib: Library, id: string, record?: string, out?: string) {
  const { r, proof, groups, documents } = await inspect(lib, id, record)
  const encode = (a: Float32Array | Uint32Array) =>
    Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64')
  const mesh = groups.map((g) => {
    const name = finish(r, g)
    return {
      name,
      finish: name,
      style: g.style,
      v: encode(Float32Array.from(g.p)),
      n: encode(Float32Array.from(g.n)),
      i: encode(Uint32Array.from(g.i)),
    }
  })
  const packet = {
    format,
    proof,
    mesh,
    license: r.license,
    revision: r.revision,
    source: r.source,
    credit: r.credit,
    notices: documents,
    fit: { mount: r.mount, group: r.group, datum: r.datum, lands: proof.checks.lands },
  }
  const json = JSON.stringify(packet)
  if (out) {
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, json)
  }
  return {
    id,
    source: r.model,
    hash: sha(Buffer.from(json)),
    bytes: Buffer.byteLength(json),
    groups: mesh.length,
    triangles: r.triangles,
    contacts: proof.contacts,
    license: r.license,
    key: r.key,
    validation: proof.validation,
  }
}
