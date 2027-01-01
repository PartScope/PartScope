import type { Ledger } from './contract.ts'
import type { GLTF } from '@gltf-transform/core'
import { z } from 'zod'
import { at } from '../../coordinates.ts'
import { inkAtlas, transfers, evidence as transferEvidence } from '../../production/transfer.ts'
import type { MeasuredFace } from '../../production/types.ts'
import type { Project, Vector } from '../../project-types.ts'
import type { Library } from '../../library.ts'
import sharp from 'sharp'
import { createHash } from 'node:crypto'
import { need, requireValue, sha, hash, round } from '../../util.ts'
import { readHeader } from '../../glb.ts'
import { arrays } from '../../stock/shape.ts'
import { exportStandard, standardTools } from '../../production/standards.ts'
import { exportPublicPacket } from '../../stock/public-packet.ts'
import { stockProblems, verifyStock } from '../../stock/bindings.ts'
import { spec, stop } from './contract.ts'

// This parser accepts the compiler's flat, indexed scene only. Re-read
// position, normal, UV and index arrays from the GLB. The ledger is allowed
// to suggest instance boundaries, never to provide a substitute geometry.
type Part = MeasuredFace & { normal: Float32Array; uv: Float32Array | null; material: GLTF.IMaterial }
interface Piece {
  id: string
  part: Part
  a: number
  b: number
  left: number
  right: number
}
type GeometryScene = ReturnType<typeof geometry>
export function geometry(bytes: Buffer, ledger: Ledger, size: Vector, bores: { mate?: [string, string] }[]) {
  const { desc: g, bin } = readHeader(bytes)
  const n = ledger.groups.length
  need(
    g.asset.extras?.sample === ledger.id && g.asset.extras?.source === ledger.proof,
    'GLB 的实物版本与资料不匹配',
  )
  const { nodes, meshes, bufferViews } = g,
    visible = g.scenes?.[0]?.nodes
  need(
    g.scenes?.length === 1 &&
      (g.scene ?? 0) === 0 &&
      visible?.length === n &&
      nodes?.length === n &&
      meshes?.length === n &&
      bufferViews,
    '需要唯一可见场景和逐个独立实体',
  )
  need(
    (g.extensionsUsed || []).every((k) =>
      ['KHR_materials_clearcoat', 'KHR_materials_emissive_strength'].includes(k),
    ) && !g.extensionsRequired?.length,
    '不支持隐藏变换或外部扩展',
  )
  const digest = createHash('sha256'),
    pieces = new Map<string, Piece>(),
    marks = new Map<string, Piece>(),
    styles = new Set<string>()
  function segment(attr: number | undefined, k: 'VEC2' | 'VEC3', types: number[]): Float32Array
  function segment(attr: number | undefined, k: 'SCALAR', types: number[]): Uint16Array | Uint32Array
  function segment(attr: number | undefined, k: 'VEC2' | 'VEC3' | 'SCALAR', types: number[]) {
    const a = attr === undefined ? undefined : g.accessors?.[attr]
    need(
      a?.type === k && types.includes(a.componentType) && !a.normalized && a.count > 0,
      '缺少静态顶点、法线或索引',
    )
    need(a.bufferView !== undefined && bufferViews, 'Missing vertex buffer')
    const b = at(bufferViews, a.bufferView),
      offset = bin + (b.byteOffset || 0)
    const Type =
      a.componentType === 5126 ? Float32Array : a.componentType === 5123 ? Uint16Array : Uint32Array
    const count = a.count * { VEC2: 2, VEC3: 3, SCALAR: 1 }[k]
    need(
      !b.byteStride &&
        !a.byteOffset &&
        b.byteLength === count * Type.BYTES_PER_ELEMENT &&
        offset + b.byteLength <= bytes.length,
      '装配分段范围不完整',
    )
    digest.update(bytes.subarray(offset, offset + b.byteLength))
    const start = bytes.byteOffset + offset
    if (a.componentType === 5126) return new Float32Array(bytes.buffer, start, count)
    return a.componentType === 5123
      ? new Uint16Array(bytes.buffer, start, count)
      : new Uint32Array(bytes.buffer, start, count)
  }
  const places = ledger.groups.map(({ id, spans }, j) => {
    const node = at(nodes, j),
      mesh = at(meshes, j)
    need(
      visible[j] === j &&
        node.mesh === j &&
        node.name === id &&
        node.extras?.partscopeId === id &&
        mesh.name === id &&
        !node.children?.length &&
        !node.translation &&
        !node.rotation &&
        !node.scale &&
        !node.matrix &&
        !node.weights &&
        !node.extensions &&
        !mesh.weights,
      '实体必须烘焙姿态、按组唯一且可见 ' + id,
    )
    need(mesh.primitives.length === spans.length, '实体材质分组数量不符 ' + id)
    let solids = 0
    const primitives = mesh.primitives.map((p, k) => {
      need(!p.targets && !p.extensions && (p.mode ?? 4) === 4, '出现动态或替代几何 ' + id)
      const attrs = p.attributes
      need(
        Object.keys(attrs).every((a) => ['POSITION', 'NORMAL', 'TEXCOORD_0', 'TANGENT'].includes(a)),
        '存在未验证的可见属性 ' + id,
      )
      const position = segment(attrs.POSITION, 'VEC3', [5126])
      const normal = segment(attrs.NORMAL, 'VEC3', [5126])
      const uv = attrs.TEXCOORD_0 === undefined ? null : segment(attrs.TEXCOORD_0, 'VEC2', [5126])
      const index = segment(p.indices, 'SCALAR', [5123, 5125])
      const m = requireValue(
          p.material === undefined ? undefined : g.materials?.[p.material],
          '缺少 PBR 材料 ' + id,
        ),
        base = requireValue(m.pbrMetallicRoughness, '缺少物理材料')
      const color = base.baseColorFactor || [1, 1, 1, 1],
        metal = base.metallicFactor ?? 1,
        roughness = base.roughnessFactor ?? 1
      need(
        position.length === normal.length &&
          index.length % 3 === 0 &&
          position.every(Number.isFinite) &&
          normal.every(Number.isFinite) &&
          (!uv || uv.every(Number.isFinite)),
        '顶点或法线异常 ' + id,
      )
      if ((m.alphaMode || 'OPAQUE') === 'OPAQUE') solids++
      styles.add(hash([color, metal, roughness]))
      digest.update(
        hash([
          base,
          m.alphaMode,
          m.alphaCutoff,
          m.doubleSided,
          m.normalTexture,
          m.emissiveFactor,
          m.extensions,
        ]),
      )
      const part: Part = { position, index, normal, uv, color, metal, material: m, spans: at(spans, k) }
      let i = 0,
        v = 0
      for (const [a, b, left, right, tag] of part.spans) {
        need(
          i === left &&
            v === a &&
            b > a &&
            right > left &&
            right % 3 === 0 &&
            right <= index.length &&
            b * 3 <= position.length,
          '网格证据缺项 ' + id,
        )
        for (; i < right; i++) need(at(index, i) >= a && at(index, i) < b, '三角面跨越分件 ' + id)
        v = b
        const target = tag.startsWith('PSC/') ? pieces : tag.startsWith('PSI/') ? marks : null
        if (target) {
          need(!target.has(tag), '零件或字层重复 ' + tag)
          target.set(tag, { id, part, a, b, left, right })
        }
      }
      need(v * 3 === position.length && i === index.length, '网格证据未覆盖全部实体 ' + id)
      return part
    })
    need(solids > 0, '没有可见实体表面 ' + id)
    return { id, primitives }
  })
  for (const im of g.images || []) {
    need(im.bufferView !== undefined, 'Missing embedded image')
    const v = at(bufferViews, im.bufferView),
      start = bin + (v.byteOffset || 0)
    digest.update(bytes.subarray(start, start + v.byteLength))
  }
  need(styles.size >= 4, '整卡材质缺少可区分的表面')
  return {
    model: { size, places, bores },
    pieces,
    marks,
    g,
    bin,
    physical: digest.digest('hex'),
    styles: styles.size,
  }
}
type PieceView = Pick<Piece, 'id' | 'left' | 'right'> & {
  part: {
    position: ArrayLike<number>
    index: ArrayLike<number>
    normal: ArrayLike<number>
    material: { alphaMode?: string }
  }
}
type Placement = { owner: string; at: number[]; flip: boolean; angle: number; instance: string }
type LockedArrays = { p: ArrayLike<number>; i: ArrayLike<number>; n: ArrayLike<number> }
export function verifyPiece(piece: PieceView, row: Placement, locked: LockedArrays, size: Vector) {
  const { position: P, normal: N, index: I, material: m } = piece.part
  const { p, i, n } = locked
  need(
    piece.id === row.owner && i.length === piece.right - piece.left && (m.alphaMode || 'OPAQUE') === 'OPAQUE',
    '库件所属、可见性或面数不符 ' + row.instance,
  )
  const [w, h] = size,
    [a, b, c] = row.at,
    angle = (row.angle * Math.PI) / 180
  need(a !== undefined && b !== undefined && c !== undefined, 'Missing stock placement')
  const cos = Math.cos(angle),
    sin = Math.sin(angle),
    side = row.flip ? -1 : 1
  let max = 0
  for (let k = 0; k < i.length; k++) {
    const u = at(i, k) * 3,
      v = at(I, piece.left + k) * 3
    const x = at(p, u),
      y = side * at(p, u + 1),
      z = side * at(p, u + 2)
    const dx = at(P, v) * 1000 - (a - w / 2 + x * cos + y * sin),
      dy = at(P, v + 1) * 1000 - (h / 2 - b - x * sin + y * cos),
      dz = at(P, v + 2) * 1000 - (c + z)
    max = Math.max(max, dx * dx + dy * dy + dz * dz)
    const l = Math.hypot(at(n, u), at(n, u + 1), at(n, u + 2))
    if (l > 1e-7) {
      const nx = at(n, u) / l,
        ny = (side * at(n, u + 1)) / l,
        nz = (side * at(n, u + 2)) / l
      const dot = at(N, v) * (nx * cos + ny * sin) + at(N, v + 1) * (-nx * sin + ny * cos) + at(N, v + 2) * nz
      need(Math.abs(dot - 1) < 0.01, '公共件的顶点法线已变化 ' + row.instance)
    }
  }
  need(
    max <= 0.05 ** 2,
    '库件网格、翻转、缩放或旋向已改变 ' + row.instance + ' · ' + round(Math.sqrt(max), 5) + ' mm',
  )
  return Math.sqrt(max)
}
export async function lockedGeometry(lib: Library, ledger: Ledger, scene: GeometryScene) {
  const { pieces, model } = scene,
    { stock } = ledger,
    rule = spec(ledger.id)
  type Packet = Awaited<ReturnType<typeof exportStandard>> | Awaited<ReturnType<typeof exportPublicPacket>>
  type Locked = {
    key: string
    validation: string
    result: Packet
    groups: Awaited<ReturnType<typeof arrays>>
  }
  const counts: Record<string, number> = {},
    locks = new Map<string, Locked>(),
    checked = new Set<string>()
  let maximum = 0,
    contacts = 0,
    triangles = 0
  const calls = new Map<string, (value: unknown) => unknown>()
  standardTools(
    lib,
    { allowWrite: false },
    <S extends z.ZodType>(
      name: string,
      _description: string,
      schema: S,
      run: (input: z.output<S>) => unknown,
    ) => {
      calls.set(name, (value) => run(schema.parse(value)))
    },
  )
  for (const row of stock) {
    if (!locks.has(row.id)) {
      const publicItem = row.id.startsWith('kicad-')
      const result = await (publicItem ? exportPublicPacket : exportStandard)(lib, row.id, row.key)
      const check = requireValue(calls.get('model_standard_check'), 'Missing mechanical validation')
      const { validation } = z
        .object({ validation: z.string() })
        .parse(publicItem ? result : await check({ id: row.id, key: row.key }))
      locks.set(row.id, { key: row.key, validation, result, groups: await arrays(lib.get(result.source)) })
    }
    const { key, validation, result, groups } = requireValue(locks.get(row.id), 'Missing locked geometry')
    if (
      key !== row.key ||
      result.hash !== row.packet ||
      result.source !== row.model ||
      validation !== row.validation
    )
      stop('stock', '受检公共模型、许可或装配转移包不符 ' + row.id)
    for (const [i, g] of groups.entries()) {
      const t = 'PSC/' + row.instance + '/' + i
      maximum = Math.max(
        maximum,
        verifyPiece(requireValue(pieces.get(t), '公共件缺少实装圆角、引脚或外形 ' + t), row, g, model.size),
      )
      pieces.delete(t)
      triangles += g.i.length / 3
    }
    counts[row.id] = (counts[row.id] || 0) + 1
    contacts += result.contacts || 0
    checked.add(row.instance)
  }
  need(pieces.size === 0 && checked.size === stock.length, '未关联或重复的公共件')
  for (const [id, n] of Object.entries(rule.required))
    if (counts[id] !== n) stop('stock', id + ' 应有 ' + n + ' 件，实际 ' + (counts[id] || 0))
  const dram = ledger.id === 'pro6000' ? 'gddr7-fbga266' : 'micron-d8bzf'
  const chips = stock.filter((r) => r.id === dram)
  need(chips.filter((r) => r.flip).length === (ledger.id === 'pro6000' ? 16 : 0), '显存的实际正背面朝向不符')
  need(
    ledger.pins
      .slice(14, 14 + chips.length)
      .every((p) => chips.some((r) => r.owner === p.owner && r.id === dram)),
    '显存特写与公共件位置没有一一对应',
  )
  return { counts, verifiedTriangles: triangles, maximum: round(maximum, 7), contacts, types: locks.size }
}
export async function inventory(
  lib: Library,
  doc: Project,
  ledger: Ledger,
  bytes: Buffer,
  scene: GeometryScene,
) {
  const active = stockProblems(lib, doc)
  if (active[0]) stop('stock', active[0])
  need(doc.stock && ledger.stock.length === doc.stock.count, '锁定清单与公共件实例数量不一致')
  const proof = await lockedGeometry(lib, ledger, scene)
  const report = await verifyStock(lib, doc, bytes)
  need(
    doc.model && hash(report) === hash(doc.model.stock) && report.digest === doc.stock.digest,
    '装配网格采样与库件锁定记录不符',
  )
  return { report, ...proof }
}
export function optics(lib: Library, doc: Project, ledger: Ledger) {
  const raw = lib.read('optics-' + doc.id).doc,
    source = raw.optics,
    t = source?.transfer
  need(
    source?.product === doc.id &&
      source.sku === ledger.sku &&
      source.transferSources &&
      t &&
      t.table === ledger.atlas,
    '当前工单缺少同版高清字层和光学证据',
  )
  const book = inkAtlas.parse(lib.data(t.table)),
    input = transferEvidence.parse(lib.data(source.transferSources)),
    plan = transfers.parse(lib.data(t.order))
  need(
    t.stamp === hash({ input: hash(input), order: t.order, image: t.image, table: t.table }) &&
      input.project === raw.id &&
      input.product === doc.id &&
      input.sku === doc.identity.sku &&
      hash(input.components) === book.layout &&
      input.layoutSHA256 === book.layout &&
      plan.layoutSHA256 === book.layout,
    '原始标记、重绘工单或定位版次与转印收据不符',
  )
  const captures = Object.values(input.sources)
  for (const c of captures)
    need(
      raw.sources.some(
        (s) =>
          s.hash === c.sha256 &&
          s.format === 'image' &&
          s.batch === raw.identity.batch &&
          !s.quarantine &&
          s.width === c.px[0] &&
          s.height === c.px[1],
      ),
      '丝印实物参考已变化或被隔离',
    )
  need(
    book.product === doc.id &&
      book.sku === ledger.sku &&
      book.image === t.image &&
      book.format === 'PartScope/ink-atlas/1',
    '转印图和资料登记不一致',
  )
  return { book, image: lib.get(t.image), order: t.order, table: t.table, input, plan, captures }
}
async function pixels(bytes: Buffer, w: number, h: number) {
  const { data, info } = await sharp(bytes, { limitInputPixels: 64000000 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  need(info.width === w && info.height === h && info.channels === 4, '丝印位图像素尺寸不符')
  return sha(data)
}
// Compare every texture pixel and the direction of all four UV corners.
// A matching table filename or a hidden parallel copy is insufficient.
export async function printing(
  lib: Library,
  doc: Project,
  ledger: Ledger,
  bytes: Buffer,
  scene: GeometryScene,
) {
  const { book, image, order, table, input, plan, captures } = optics(lib, doc, ledger)
  const { checkPosition } = await import('../../production/transfer.ts')
  const checked = checkPosition(input, plan)
  const placements = [...checked.placements, ...checked.boardMarks].map((p) => [
    'index' in p ? p.index : p.art,
    ...p.at,
    ...p.size,
    p.side === 'back' ? 1 : 0,
    p.angle,
    p.art,
    'kind' in p ? p.kind : 'board',
  ])
  need(hash(placements) === hash(book.placements), '工单的字位、旋转、实物或方向与转印层不符')
  for (const c of captures) need(sha(lib.get(c.sha256)) === c.sha256, '丝印原始实物损坏')
  const { g, bin, marks, model } = scene
  const markMap = new Map(book.placements.map((p) => [at(p, 0), p]))
  const windows = new Map(book.table.map((t) => [t.key, t]))
  need(
    ledger.ink.length === marks.size && marks.size === markMap.size && markMap.size >= spec(doc.id).print,
    '丝印缺项或重复',
  )
  const raw = await pixels(image, book.width, book.height)
  const verified = new Set<number>()
  for (const r of ledger.ink) {
    const tag = 'PSI/' + r.index,
      q = requireValue(marks.get(tag), '缺少实际字层 ' + tag)
    const p = requireValue(markMap.get(r.index), '缺少转印原稿 ' + tag)
    const { position: P, uv: U, index: I, material: m } = q.part
    const base = m.pbrMetallicRoughness,
      texture = base?.baseColorTexture
    need(
      q.id === r.part &&
        U &&
        base &&
        texture &&
        q.b - q.a === 4 &&
        q.right - q.left === 6 &&
        m.alphaMode === 'BLEND' &&
        (base.baseColorFactor || [1, 1, 1, 1]).every((v) => v === 1) &&
        !texture.extensions,
      '转印可见性、载体或 UV 异常 ' + tag,
    )
    const index = g.textures?.[texture.index]?.source
    need(index !== undefined, 'Missing texture image')
    if (!verified.has(index)) {
      const buffer = g.images?.[index]?.bufferView
      need(buffer !== undefined && g.bufferViews, 'Missing texture buffer')
      const v = at(g.bufferViews, buffer),
        off = bin + (v.byteOffset || 0)
      need(
        (await pixels(bytes.subarray(off, off + v.byteLength), book.width, book.height)) === raw,
        '可见字层的实际像素与登记原图不同',
      )
      verified.add(index)
    }
    const [, x, y, , , , angle, key, kind] = p,
      back = !!at(p, 5),
      a = windows.get(key)
    need(
      a &&
        Math.abs(r.at[0] - x) <= 0.5 &&
        Math.abs(r.at[1] - y) <= 0.5 &&
        r.mode === (kind === 'ddr' ? 'laser' : 'film'),
      '丝印位置与工单不符 ' + tag,
    )
    const [w, h] = angle % 180 ? [r.size[1], r.size[0]] : r.size
    need(
      w > 0 && h > 0 && w <= Math.max(p[3], p[4]) + 0.12 && h <= Math.max(p[3], p[4]) + 0.12,
      '转印越界 ' + tag,
    )
    const sideFace =
      ledger.id === 'noctua4080' && typeof r.index === 'string' && ['side-rtx', 'side-pair'].includes(r.index)
    const top = sideFace || (ledger.id === 'pro6000' && r.index === 'nvidia-edge')
    const proReverse = ledger.id === 'pro6000' && back
    const tilted = ledger.id === 'noctua4080' && r.index === 'rear-pair'
    const deg = angle - (tilted || (proReverse && r.index === 'ws-legend') ? 45 : 0)
    const ca = Math.cos((deg * Math.PI) / 180),
      sa = Math.sin((deg * Math.PI) / 180),
      corners = new Set<string>()
    for (let j = q.left; j < q.right; j++) {
      const z = at(I, j),
        u = (at(U, 2 * z) * book.width - a.x - 0.5) / (a.w - 1),
        v = (at(U, 2 * z + 1) * book.height - a.y - 0.5) / (a.h - 1)
      need(
        [u, v].every((s) => Math.abs(s) < 0.01 || Math.abs(s - 1) < 0.01),
        '字形采样越界 ' + tag,
      )
      corners.add(Math.round(u) + '/' + Math.round(v))
      const dx = (Math.round(u) - 0.5) * w,
        dy = (Math.round(v) - 0.5) * h
      const px = model.size[0] / 2 + at(P, z * 3) * 1000 - r.at[0] - ledger.origin[0]
      const py = model.size[1] / 2 - at(P, z * 3 + 1) * 1000 - r.at[1] - ledger.origin[1]
      const pz = at(P, z * 3 + 2) * 1000 - r.at[2] - ledger.origin[2]
      // The side graphics are in the folded edge's X/Z plane. The two
      // diagonal rear transfers have measured, version-specific datums.
      const ex = (back && !proReverse ? -1 : 1) * (ca * dx - sa * dy) - (tilted ? 1.36 : 0)
      const ey = top
        ? sideFace
          ? (r.index === 'side-pair' ? -0.79 : 0.015) - r.at[1]
          : 0
        : (proReverse ? -1 : 1) * (sa * dx + ca * dy) + (tilted ? 1.36 : 0)
      const ez = top ? dy + (sideFace ? r.at[1] - r.at[2] : 0) : 0
      need(Math.hypot(px - ex, py - ey, pz - ez) < 0.25, '印刷位置、镜像或阅读方向不符 ' + tag)
    }
    need(corners.size === 4, '字层缺少完整角点 ' + tag)
    marks.delete(tag)
  }
  need(!marks.size, '存在未登记字层')
  return { count: ledger.ink.length, order, table, image: book.image, rgba: raw }
}
