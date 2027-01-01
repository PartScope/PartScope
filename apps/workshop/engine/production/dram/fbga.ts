import { bodyMesh, attribute, indexData, positionData, sample, material, checked, axisMap } from '../mesh.ts'
import type { GaugeReader, MemoryTestPlan, SolidBody, SolidInput, ArtworkBox } from '../types.ts'
import type { Source, XY, Vector } from '../../project-types.ts'
import type { Library } from '../../library.ts'
import { LatheGeometry, Vector2, Vector3, Ray, Matrix4 } from 'three'
import { readGLB, io } from '../../stock/shape.ts'
import { solids } from '../solids.ts'
import { need, requireValue, round } from '../../util.ts'

// SK hynix DDR5 SDRAM 16 Gb A-die Rev 1.1, x4/x8 outline p.437.
// Drawing is a bottom view. In this part the terminal pattern itself is
// symmetric, the A1 index mark on the *top* is the orientation reference.
export const fbgaKey = 'SKHynix-82FBGA-9.50x11.00-P0.80'
export const fbgaDrawing = {
  title: 'SK hynix · 16 Gb DDR5 A-die Rev. 1.1 · x4/x8 package',
  url: 'https://uttc.com.tw/wp-content/uploads/2025/12/Consumer_CP16GD5_H5CG448%EF%BC%866AGBDJXxxx_Rev.1.1_1anm.pdf',
  page: 437,
}
export async function fbga82({ printed = false } = {}) {
  const { rect, add, write, circle } = solids()
  const W = 9.5,
    H = 11.0,
    D = 0.9,
    standoff = 0.38,
    base = 0.17
  const z = -D / 2 + standoff
  rect('organic substrate', 0, 0, z + base / 2, W, H, base, 0.033, [[0.024, 0.066, 0.039], 0.12, 0.53])
  const faceZ = D / 2 - (printed ? 0 : 0.001),
    top = faceZ - z - base
  rect('mould', 0, 0, faceZ - top / 2, W - 0.065, H - 0.065, top, 0.043, [[0.016, 0.017, 0.023], 0.054, 0.62])
  if (!printed) circle('mark', -W / 2 + 0.46, -H / 2 + 0.46, D / 2 - 0.0005, 0.25, 0.001)
  // Spherical segment with a flat tangent pad on each end. Post-reflow
  // envelope and seating plane from the drawing, not a sphere hanging
  // above the board. Interfaces with the mating substrate are flat.
  const points = [new Vector2(0, -standoff / 2)]
  for (let i = 0; i <= 8; i++) {
    const h = standoff * (i / 8 - 0.5)
    points.push(new Vector2(Math.sqrt((0.525 / 2) ** 2 - h * h), h))
  }
  points.push(new Vector2(0, standoff / 2))
  for (let j = -6; j <= 6; j++)
    for (let k = -5; k <= 5; k++) {
      if (Math.abs(k) < 2 || (Math.abs(k) === 5 && Math.abs(j) !== 6)) continue
      const shape = new LatheGeometry(points, 18).rotateX(Math.PI / 2)
      add('post-reflow alloy', shape.translate(k * 0.8, j * 0.8, (standoff - D) / 2), [
        [0.54, 0.537, 0.514],
        0.9,
        0.29,
      ])
    }
  return write()
}

// Corner pins on a rotated photo are not axis-aligned. Keep the original
// cropped photo byte content and map its measured corners onto the package.
// Never synthesize a trade mark, rotate a whole board, or distort geometry.
async function topPrint(lib: Library, src: Source, box: ArtworkBox, quad: XY[], body: SolidBody) {
  const [x, y, w, h] = box
  const points = quad.map(([a, b]): [number, number] => [a - x, b - y])
  const span = (a: number, b: number) => {
    const [x, y] = checked(points[a]),
      [u, v] = checked(points[b])
    return Math.hypot(x - u, y - v)
  }
  need(
    points.every(([a, b]) => a >= 0 && b >= 0 && a <= w && b <= h),
    '印字角点超出证据局部',
  )
  for (let i = 0; i < 4; i++) {
    const [a, b] = checked(points[i]),
      [c, d] = checked(points[(i + 1) % 4]),
      [e, f] = checked(points[(i + 2) % 4])
    // A 9.5:11 package rotated by 45° fills 49.73% of its tight AABB.
    // Allow a small photographic margin but insist on consistent winding.
    need((c - a) * (f - b) - (d - b) * (e - a) > 0.4 * w * h, '角点翻转、交叉或仅取到部分印字')
  }
  const W = (span(0, 1) + span(2, 3)) * 0.5,
    H = (span(1, 2) + span(3, 0)) * 0.5
  need(Math.abs(W / H - 9.5 / 11) < 0.075 && Math.min(W, H) >= 38, '照片角点与封装尺寸不符')
  const { imprint } = await import('../patterns.ts')
  const image = await imprint(lib, src, box, '0', { ...body, size: [w, h, body.size[2]] }, 'mould')
  const { doc, scene } = await readGLB(image)
  const printed = bodyMesh(scene)
    .listPrimitives()
    .find((g) => g.getMaterial()?.getName() === 'surface artwork')
  need(printed, 'Missing printed surface')
  const p = positionData(printed),
    tex = attribute(printed, 'TEXCOORD_0')
  for (let i = 0; i < p.length / 3; i++) {
    const u = 0.5 + (1000 * sample(p, i * 3)) / 9.435,
      v = 0.5 - (1000 * sample(p, i * 3 + 1)) / 10.935
    const weights = [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v]
    for (const k of [0, 1] as const)
      tex[2 * i + k] = weights.reduce((s, m, j) => s + m * checked(points[j])[k], 0) / (k ? h : w)
  }
  return Buffer.from(await io().writeBinary(doc))
}

export async function skPackage({ ctx, f, p, lib }: SolidInput) {
  need(
    f.kind === 'ic' && f.group === 'semiconductor' && f.mount === 'smd' && f.scope === 'common',
    '此模板限定为可复用的 FBGA',
  )
  need(f.pins === 82 && f.pitch === 0.8 && f.footprint.startsWith(fbgaKey), '请核对该版封装球位图')
  need(
    !p.dram?.lands && !p.dram?.corner && !p.mask && !p.dot && !p.substrate && !p.print && !p.band,
    '此工艺使用确定的载板尺寸与球栅',
  )
  const face = p.dram?.face
  need(!!face === p.artwork, '原始印字只能登记为本机专用工艺')
  const body = await fbga82({ printed: p.artwork })
  if (face) {
    const proof = f.evidence[face.evidence],
      src = proof && ctx.origin.get(proof.source)
    need(
      src?.hash === face.hash && proof?.box && proof.box.every((v, i) => face.box[i] === v) && face.quad,
      '局部或四个角点必须对应原始照片',
    )
    body.bytes = await topPrint(lib, src, proof.box, face.quad, body)
  }
  return body
}

// Independent reading of terminal extents, pitches, height and missing
// sites. Input consists only of conductor vertices in package-local mm.
export function measureBalls(positions: Vector[]) {
  const groups = new Map<string, { x: number[]; y: number[]; z: number[] }>(),
    rows = 'ABCDEFGHJKLMN'
  function check(ok: unknown, label: string): asserts ok {
    requireValue(ok, 'FBGA 量规 · ' + label, 422, 'GAUGE')
  }
  for (const [x, y, z] of positions) {
    const column = Math.round((x + 4) / 0.8) + 1,
      row = Math.round((y + 4.8) / 0.8)
    check(row >= 0 && row < 13 && column >= 1 && column <= 11, '球位越界')
    const name = rows.charAt(row) + column
    const q = groups.get(name) || { x: [], y: [], z: [] }
    q.x.push(x)
    q.y.push(y)
    q.z.push(z)
    groups.set(name, q)
  }
  const pins: { name: string; x: number; y: number }[] = []
  for (let row = 0; row <= 12; row++) {
    const cols = row === 0 || row === 12 ? [1, 2, 3, 4, 8, 9, 10, 11] : [2, 3, 4, 8, 9, 10]
    for (const col of cols) {
      const name = rows.charAt(row) + col,
        q = groups.get(name)
      check(q, name + ' 缺球')
      const center = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2
      const x = center(q.x),
        y = center(q.y)
      check(
        Math.abs(x - (-4 + 0.8 * (col - 1))) < 0.014 && Math.abs(y - (-4.8 + 0.8 * row)) < 0.014,
        name + ' 球位偏移',
      )
      for (const v of [q.x, q.y])
        check(Math.abs(Math.max(...v) - Math.min(...v) - 0.525) < 0.014, name + ' 焊球直径不符')
      check(
        Math.abs(Math.min(...q.z) + 0.45) < 0.009 && Math.abs(Math.max(...q.z) + 0.07) < 0.009,
        name + ' 植球高度不符',
      )
      // The rounded shoulder is wider than both seating faces.
      const end = q.x.filter((_, i) => sample(q.z, i) < -0.446 || sample(q.z, i) > -0.074)
      check(Math.abs(Math.max(...end) - Math.min(...end) - 0.362) < 0.02, name + ' 端部不符')
      pins.push({ name, x: round(x, 3), y: round(y, 3) })
    }
  }
  check(groups.size === 82, '出现多余焊球或未登记的金属部位')
  return { contacts: pins.length, pitch: 0.8, thickness: 0.9, pins, deviations: [] }
}

export async function verify82(bytes: Buffer) {
  const { scene, root } = await readGLB(bytes)
  const parts = scene.listChildren()
  need(
    root.listNodes().length === 1 &&
      parts.length === 1 &&
      parts[0]?.getMesh() &&
      new Matrix4().fromArray(parts[0].getWorldMatrix()).equals(new Matrix4()),
    '需要标准化的独立封装',
  )
  const points: Vector[] = [],
    mesh: { v: Float32Array; idx: ReturnType<typeof indexData> }[] = []
  for (const p of bodyMesh(scene).listPrimitives()) {
    if (material(p).getMetallicFactor() < 0.52) continue
    const values = positionData(p)
    for (const k of new Set(indexData(p))) points.push(axisMap((j) => sample(values, k * 3 + j) * 1000))
    mesh.push({ v: values, idx: indexData(p) })
  }
  const metrics = measureBalls(points)
  const ray = new Ray(),
    a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    hit = new Vector3()
  ray.direction.set(0, 0, 1)
  let rays = 0
  function cast(x: number, y: number) {
    ray.origin.set(x, y, -1)
    let z = Infinity
    rays++
    for (const { v, idx } of mesh)
      for (let j = 0; j < idx.length; j += 3) {
        const q = sample(idx, j) * 3
        if (Math.abs(sample(v, q) * 1000 - x) > 0.215 || Math.abs(sample(v, q + 1) * 1000 - y) > 0.215)
          continue
        a.fromArray(v, q).multiplyScalar(1000)
        b.fromArray(v, sample(idx, j + 1) * 3).multiplyScalar(1000)
        c.fromArray(v, sample(idx, j + 2) * 3).multiplyScalar(1000)
        if (ray.intersectTriangle(a, b, c, false, hit)) z = Math.min(z, hit.z)
      }
    return z
  }
  for (const pin of metrics.pins) {
    need(Math.abs(cast(pin.x + 0.021, pin.y + 0.03) + 0.45) < 0.008, pin.name + ' 焊球落座面不连续')
    need(Number.isFinite(cast(pin.x - 0.235, pin.y - 0.009)), pin.name + ' 焊球球冠不完整')
    need(!Number.isFinite(cast(pin.x + 0.4, pin.y)), pin.name + ' 相邻焊球有桥接')
  }
  return { ...metrics, rays }
}

export function mounted82(io: GaugeReader, plan: MemoryTestPlan, offset: number) {
  const families = new Set(plan.families?.filter((t) => t.footprint.startsWith(fbgaKey)).map((t) => t.id))
  const result: { id: string; balls: number }[] = []
  for (const part of plan.parts || []) {
    if (!families.has(part.family)) continue
    const sign = part.side === 'front' ? 1 : -1,
      a = (Number(part.angle) * Math.PI) / 180,
      c = Math.cos(a),
      s = Math.sin(a)
    const z0 = part.z ?? sign * (plan.thickness / 2 + 0.45 + (part.lift || 0))
    const points: Vector[] = []
    for (const q of io.heaps) {
      if (q.owner !== part.id || !q.conductor) continue
      for (const j of new Set(q.index)) {
        const p = q.position
        const x = sample(p, j * 3) * 1000 + plan.size[0] / 2 - part.x,
          y = plan.size[1] / 2 - sample(p, j * 3 + 1) * 1000 - part.y
        const z = sample(p, j * 3 + 2) * 1000 + offset - z0
        points.push([x * c + y * s, sign * (y * c - x * s), sign * z])
      }
    }
    const { contacts } = measureBalls(points)
    result.push({ id: part.id, balls: contacts })
  }
  return result
}
