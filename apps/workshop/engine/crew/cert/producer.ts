import type { Vector, XY, FramePart } from '../../project-types.ts'
import type { Ledger, Survey, Mapping } from './contract.ts'
import { z } from 'zod'
import { inkAtlas } from '../../production/transfer.ts'
import { inputSchema, surveySchema, plusVector } from './contract.ts'
import { at as itemAt } from '../../coordinates.ts'
// Run from the private cell root only. The host never imports this file.
// node --max-old-space-size=9200 bench/engine/crew/cert/producer.ts <id>
import fs from 'node:fs'
import { resolve, join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import * as T from 'three'
import sharp from 'sharp'
import { atomic, sha, hash, need, requireValue } from '../../util.ts'
import { requireEntry } from '../../production/entry.ts'
import { Library } from '../../library.ts'
import { beginStream, liveFrame, endStream } from '../../live.ts'
import { readHeader } from '../../glb.ts'
import { pack } from './pack.ts'
import { geometrySets } from '../../samples/mesh.ts'
import { materialBook } from '../../samples/shading.ts'
import { ledgerSchema, mapSchema, format, spec, surveyKey, supplySchema } from './contract.ts'

const read = (p: string) => fs.readFileSync(p)
const json = (p: string): unknown =>
  JSON.parse(
    read(p)
      .toString('utf8')
      .replace(/^\uFEFF/, ''),
  )
type Bore = { name?: string; x: number; y: number; lo: number; hi: number; r: number; hole?: number }
type Ink = {
  index: number | string
  x: number
  y: number
  z: number
  w: number
  h: number
  key: string
  angle: number
  back: boolean
  part: string
  method: 'film' | 'laser'
}
type Stock = { id: string; key: string; owner: string; sha256: string; validation: string; at: Vector }
type Position = Pick<T.Vector3, 'x' | 'y' | 'z'>
interface AssemblyContext {
  group: T.Group
  parts: T.Object3D[]
  W: number
  H: number
  dispose?: () => void
  settings: { printed: Ink[]; standardParts: Stock[]; bores: Bore[] }
  pins: {
    detail: { center?: Position; angles: Vector; width: number; height: number; hide?: string[] }
    p: T.Object3D
    pos: Position
  }[]
}
type LabelRecord = Omit<Ledger['stock'][number], 'angle' | 'flip'> & {
  used?: number[]
  angle?: number
  flip?: boolean
}
const property = z.string()
const printed = z.object({ kind: z.string().optional(), index: z.union([z.number(), z.string()]) })
const stockPacket = z.object({
  proof: z.object({ id: property, key: property, sha256: property, validation: property }),
  mesh: z.array(z.object({ v: property, i: property })),
})
type Packet = {
  proof: z.output<typeof stockPacket>['proof']
  digest: string
  mesh: { a: string; i: string }[]
}
const productInfo = z.looseObject({ id: property, sku: property, parts: z.array(z.array(z.unknown())) })
const assemblyModule = z.object({
  ctx: z.custom<AssemblyContext>(
    (v) => !!v && typeof v === 'object' && 'group' in v && 'parts' in v && 'settings' in v && 'pins' in v,
  ),
})
const stamp = (a: ArrayBufferView) => sha(Buffer.from(a.buffer, a.byteOffset, a.byteLength))
const isMesh = (obj: T.Object3D): obj is T.Mesh<T.BufferGeometry, T.Material | T.Material[]> =>
  'isMesh' in obj && obj.isMesh === true
const isInstanced = (obj: T.Mesh): obj is T.InstancedMesh =>
  'isInstancedMesh' in obj && obj.isInstancedMesh === true

// Preserve the actual ink, including alpha. A custom real-time shader on
// a memory package has no portable GLB equivalent. Bake only its measured
// atlas window into a registered transparency layer on the mould surface.
async function labels(ctx: AssemblyContext, book: z.output<typeof inkAtlas>, data: Buffer) {
  need(sha(data) === book.image, '丝印位图和转印表不是同一版本')
  const atlas = await sharp(data).ensureAlpha().png().toBuffer()
  const image = { width: book.width, height: book.height, toBuffer: () => atlas }
  const atlasMap = new T.Texture()
  atlasMap.image = image
  atlasMap.colorSpace = T.SRGBColorSpace
  const seen = new Set<string | number>()
  ctx.group.traverse((obj) => {
    if (!isMesh(obj) || !obj.userData.ink) return
    const tag = printed.parse(obj.userData.ink)
    if (!tag || tag.kind === 'ddr') return
    need(
      !Array.isArray(obj.material) &&
        'map' in obj.material &&
        obj.material.map instanceof T.Texture &&
        !seen.has(tag.index),
      '转印面没有纹理或重复 ' + tag.index,
    )
    obj.material.map.image = image
    obj.name = 'PSI/' + tag.index
    seen.add(tag.index)
  })
  const ink: Ledger['ink'] = []
  for (const r of ctx.settings.printed) {
    const { index, x, y, z, w, h, key, angle, back, part, method } = r
    if (method === 'laser') {
      const art = requireValue(
        book.table.find((t) => t.key === key),
        '缺少激光转印 ' + key,
      )
      const carrier = requireValue(
        ctx.parts.find((p) => p.name === part),
        '转印宿主不存在 ' + part,
      )
      const turn = angle % 180 !== 0
      const geo = new T.PlaneGeometry(turn ? h : w, turn ? w : h)
      const uv = geo.getAttribute('uv')
      for (let j = 0; j < uv.count; j++)
        uv.setXY(
          j,
          (art.x + 0.5 + uv.getX(j) * (art.w - 1)) / book.width,
          1 - (art.y + 0.5 + (1 - uv.getY(j)) * (art.h - 1)) / book.height,
        )
      const mat = new T.MeshStandardMaterial({
        map: atlasMap,
        transparent: true,
        alphaTest: 0.018,
        roughness: 0.68,
        depthWrite: false,
      })
      const film = new T.Mesh(geo, mat)
      film.name = 'PSI/' + index
      film.rotation.set(0, back ? Math.PI : 0, (-angle * Math.PI) / 180, 'YXZ')
      film.position.set(x - ctx.W / 2, ctx.H / 2 - y, z + (back ? -0.006 : 0.006))
      carrier.add(film)
      seen.add(index)
    }
    need(seen.has(index), '转印定位和实体未对应 ' + index)
    ink.push({
      index,
      part,
      at: [x, y, z + (method === 'laser' ? (back ? -0.006 : 0.006) : 0)],
      size: [w, h],
      mode: method,
    })
  }
  need(seen.size === book.placements.length && ink.length === seen.size, '缺少转印或存在重复字层')
  return ink
}
function stockLabels(ctx: AssemblyContext, packets: Map<string, Packet>) {
  const records: LabelRecord[] = ctx.settings.standardParts.map((q, j) => {
    const pk = packets.get(q.id),
      p = pk?.proof
    need(
      pk && p && p.key === q.key && p.sha256 === q.sha256 && p.validation === q.validation,
      '库件和实装版本不一致 ' + q.id,
    )
    return {
      id: q.id,
      instance: 'ps-' + j,
      key: q.key,
      owner: q.owner,
      model: q.sha256,
      packet: pk.digest,
      at: q.at,
      validation: q.validation,
    }
  })
  const serial = new Map<string, { tags: string[]; at: number }>()
  ctx.group.updateMatrixWorld(true)
  const tmp = new T.Matrix4(),
    m = new T.Matrix4()
  let n = 0
  for (const p of ctx.parts)
    p.traverse((obj) => {
      if (!isMesh(obj) || !obj.userData.stockVersion) return
      const pk = requireValue(packets.get(obj.userData.profile), '未登记的标准件网格')
      const { attributes, index } = obj.geometry
      need(attributes.position && index, 'Missing stock geometry')
      const a = stamp(attributes.position.array),
        i = stamp(index.array)
      const tags: string[] = []
      for (let j = 0; j < (isInstanced(obj) ? obj.count : 1); j++) {
        if (isInstanced(obj)) {
          obj.getMatrixAt(j, tmp)
          m.multiplyMatrices(obj.matrixWorld, tmp)
        } else m.copy(obj.matrixWorld)
        const e = m.elements
        const [x, y, z] = [e[12] + ctx.W / 2, ctx.H / 2 - e[13], e[14]]
        const matches = records.filter(
          (q) =>
            q.owner === p.name &&
            q.key === pk.proof.key &&
            Math.hypot(q.at[0] - x, q.at[1] - y, q.at[2] - z) < 0.0005,
        )
        need(matches.length === 1, '公共件实装位姿不唯一 ' + p.name + ' ' + pk.proof.id)
        const q = itemAt(matches, 0),
          flip = e[10] < 0,
          angle = (-Math.atan2(e[1], e[0]) * 180) / Math.PI
        const part = pk.mesh.findIndex((s, k) => s.a === a && s.i === i && !q.used?.includes(k))
        need(part >= 0, '替换或丢失公共件的网格 ' + q.instance)
        if (q.used)
          need(
            q.angle !== undefined && Math.abs(q.angle - angle) < 0.0001 && q.flip === flip,
            '公共件内部分离 ' + q.instance,
          )
        else {
          q.used = []
          q.angle = angle
          q.flip = flip
        }
        q.used.push(part)
        tags.push('PSC/' + q.instance + '/' + part)
      }
      obj.name = 'PSBatch/' + n++
      serial.set(obj.name, { tags, at: 0 })
    })
  for (const q of records) {
    need(q.used && q.used.length === packets.get(q.id)?.mesh.length, '公共件缺少实际分件 ' + q.instance)
    delete q.used
  }
  return {
    records,
    tag(label: string) {
      const found = serial.get(label)
      return found ? requireValue(found.tags[found.at++], '公共件重复计入') : label
    },
  }
}
function drills(raw: Bore[], mapping: Mapping, survey: Survey, origin: Vector) {
  const used = new Set<string>(),
    rows: z.input<typeof ledgerSchema>['zones'] = []
  for (const [j, b] of raw.entries()) {
    const id = b.name || 'H' + (j + 1),
      link = mapping.bores[id] || {}
    const point =
      link.point ||
      [id, 'keep-front-' + id, 'front-hole-' + j].find((p) => survey.zones.some((s) => s.id === p))
    const mark = survey.zones.find((s) => s.id === point)
    need(mark && point && !used.has(point), '安装孔需要独立标定点 cert-map.json · bores.' + id + '.point')
    used.add(point)
    // Same physical gauge as samples/passages: allow the 0.11 mm plated lip.
    const q = {
      id,
      point,
      kind: 'bore' as const,
      at: plusVector([b.x, b.y, (b.lo + b.hi) * 0.5], origin),
      r: (b.hole ?? b.r) - 0.11,
      d: b.hi - b.lo,
      reason: mark.note.slice(0, 200),
      mate: link.mate,
    }
    rows.push(q)
  }
  for (const q of mapping.zones) {
    need(q.kind !== 'bore', '请直接提取 PCB 实体孔位，不可增补假孔')
    rows.push({ ...q, at: plusVector(q.at, origin) })
  }
  return rows
}
export async function produce(id?: string) {
  const rule = spec(id),
    site = fs.realpathSync(process.cwd())
  need(
    fileURLToPath(import.meta.url) === join(site, 'bench', 'engine', 'crew', 'cert', 'producer.ts'),
    '只在工坊独立副本根目录运行',
  )
  const at = (...p: string[]) => join(site, ...p),
    module = (...p: string[]): Promise<unknown> => import(pathToFileURL(at(...p)).href)
  const input = inputSchema.parse(json(at('cell-input.json'))),
    cell = z.object({ id: property, gate: property, source: property }).parse(json(at('cell.json')))
  const survey = surveySchema.parse(json(at('survey.json'))),
    supply = supplySchema.parse(json(at('supply.json')))
  need(
    input.id === id &&
      cell.id === id &&
      input.identity.sku === rule.sku &&
      input.proof === cell.gate &&
      survey.proof === input.proof &&
      supply.proof === input.proof,
    '车间项目、版次或资料已变化',
  )
  const mapping = mapSchema.parse(fs.existsSync(at('cert-map.json')) ? json(at('cert-map.json')) : {})
  const library = fs.realpathSync(at(id, 'library'))
  need(library === at(id, 'library'), '仅使用独立工单库')
  const lib = new Library(library)
  try {
    const gate = requireValue(requireEntry(lib, id), '副本没有证据锁')
    need(!gate.pending && !gate.blocked && gate.proof === input.proof, '副本的规格或实物证据未通过验收')
  } finally {
    lib.close()
  }
  const { binary } = await import('../../samples/write.ts')
  const mod = z
    .record(z.string(), z.unknown())
    .parse(await module('station', 'src', 'parts', id + '-data.js'))
  const product = productInfo.parse(mod[id])
  need(product.id === id && product.sku === input.identity.sku, '装配 SKU 与车间不符')
  const atlas = read(at('station', 'src', 'parts', 'ink', id + '.json')),
    book = inkAtlas.parse(JSON.parse(atlas.toString('utf8')))
  const webp = read(at('station', 'public', 'assets', id + '-ink-' + book.image.slice(0, 14) + '.webp'))
  const packets = new Map<string, Packet>()
  for (const k of z.array(property).parse(mod[id + 'Stock'])) {
    need(/^[a-z0-9-]+$/.test(k), '库件名称无效')
    const data = read(at(id, 'stock', k + '.json')),
      { proof, mesh } = stockPacket.parse(JSON.parse(data.toString('utf8')))
    need(
      proof.id === k && supply.bindings.some((b) => b.key === proof.key && b.hash === proof.sha256),
      '请先检索预览并核对公共件 ' + k,
    )
    packets.set(k, {
      proof,
      digest: sha(data),
      mesh: mesh.map((s) => ({ a: sha(Buffer.from(s.v, 'base64')), i: sha(Buffer.from(s.i, 'base64')) })),
    })
  }
  const ownershipSchema = z.record(property, ledgerSchema.shape.groups.element.shape.trace)
  const { ownership } = z.object({ ownership: ownershipSchema }).parse(await module(id, 'ownership.mjs'))
  const { ctx } = assemblyModule.parse(await module(id, 'assemble.mjs'))
  try {
    const ink = await labels(ctx, book, webp),
      inventory = stockLabels(ctx, packets)
    const material = materialBook(),
      assembly = geometrySets(ctx, material)
    await material.prepare()
    const { places, center } = assembly
    const origin: [number, number, number] = [
      (input.identity.width - ctx.W) / 2 - center.x,
      (input.identity.height - ctx.H) / 2 + center.y,
      -center.z,
    ]
    const groups = places.map((q) => {
      const trace = requireValue(ownership[q.id], '未交接实物出处和作用 ' + q.id)
      const detail = (trace.part === null ? null : product.parts[trace.part])?.[2]
      const spans = q.primitives.map((p: Pick<import('../../production/types.ts').MeasuredFace, 'spans'>) =>
        p.spans.map(([a, b, c, d, t]) => [a, b, c, d, inventory.tag(t)]),
      )
      return {
        id: q.id,
        trace,
        description: detail || trace.detail,
        spans,
        explode: [q.meta.dx || 0, -(q.meta.dy || 0), q.meta.lift || 0],
      }
    })
    const stock = inventory.records.map((q) => ({ ...q, at: plusVector(q.at, origin) }))
    const locate = (v: Position) => plusVector([ctx.W / 2 + v.x, ctx.H / 2 - v.y, v.z], origin)
    const pins = ctx.pins.map(({ detail: d, p, pos }) => ({
      owner: p.name,
      at: locate(pos),
      center: locate(d.center || pos),
      width: d.width,
      height: d.height,
      angles: d.angles,
      hide: d.hide || [],
    }))
    let rotorXY: XY[], bores: Bore[]
    if (id === 'pro6000') {
      const { proMetric } = z
        .object({ proMetric: z.object({ holes: z.array(z.tuple([z.number(), z.number(), z.number()])) }) })
        .parse(await module('station', 'src', 'parts', 'pro6000-metric.js'))
      const { foil } = z
        .object({ foil: z.object({ centres: z.array(z.number()), fanY: z.number() }) })
        .parse(await module('station', 'src', 'parts', 'pro6000-foil.js'))
      const { front, rear } = z
        .object({ front: z.number(), rear: z.number() })
        .parse(await module('station', 'src', 'parts', 'pro6000-pcb.js'))
      bores = proMetric.holes.map(([x, y, r]) => ({ x, y, r, lo: rear, hi: front }))
      rotorXY = foil.centres.map((x) => [x, foil.fanY])
    } else {
      bores = ctx.settings.bores
      rotorXY = z
        .object({ drawing: z.object({ axes: z.array(z.tuple([z.number(), z.number()])) }) })
        .parse(await module('station', 'src', 'parts', 'noctua4080-drawing.js')).drawing.axes
    }
    const rotors = rotorXY.map((v, i) => ({ owner: 'axial-' + i, at: [v[0] + origin[0], v[1] + origin[1]] }))
    const zones = drills(bores, mapping, survey, origin)
    const { data: raw, triangles } = binary(
      { ...assembly, book: material, product, recipe: input.proof },
      places,
    )
    const data = pack(raw)
    console.log(
      '静态图形',
      JSON.stringify({
        bytes: data.length,
        triangles,
        vertices: places.flatMap((p) => p.primitives).reduce((a, p) => a + p.position.length / 3, 0),
      }),
    )
    readHeader(data)
    const ledger = ledgerSchema.parse({
      format,
      sku: rule.sku,
      id,
      proof: input.proof,
      rev: input.rev,
      source: cell.source,
      asset: sha(data),
      survey: surveyKey(survey),
      supply: hash(supplySchema.parse(supply)),
      origin,
      groups,
      stock,
      ink,
      atlas: sha(atlas),
      pins,
      rotors,
      zones,
      mapping,
    })
    const parts = ledger.groups.map((q, i): FramePart => {
      const { box } = itemAt(places, i),
        [x, y, z] = box.getCenter(new T.Vector3()).toArray(),
        { trace } = q
      const registered = survey.parts.find((a) => a.id === (mapping.parts[q.id]?.point || q.id))
      return {
        id: q.id,
        name: trace.name,
        kind: trace.kind,
        material: trace.material,
        hotspot: trace.part !== null,
        side: registered?.side,
        center: [input.identity.width / 2 + x, input.identity.height / 2 - y, z],
        size: box.getSize(new T.Vector3()).toArray(),
        explode: q.explode,
      }
    })
    const out = new Library(library),
      label = '静态装配候选 · 证据和实体待复验'
    let job: string | undefined
    try {
      job = beginStream(out, id, label, { resume: true }).job
      await liveFrame(out, id, job, data, { parts, label, internal: true })
      endStream(out, id, job, false, label)
    } catch (e) {
      if (job) endStream(out, id, job, true)
      throw e
    } finally {
      out.close()
    }
    atomic(at('cert', 'assembly.glb'), data)
    atomic(at('cert', 'ledger.json'), Buffer.from(JSON.stringify(ledger)))
    return {
      id,
      rev: input.rev,
      asset: ledger.asset,
      bytes: data.length,
      triangles,
      stock: stock.length,
      parts: groups.length,
      zones: zones.length,
      prints: ink.length,
      pins: pins.length,
    }
  } finally {
    ctx.dispose?.()
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(JSON.stringify(await produce(process.argv[2])))
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    console.error(e.message)
    process.exitCode = 1
  }
}
