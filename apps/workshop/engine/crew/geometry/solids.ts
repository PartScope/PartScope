import type { AssemblyPart, AssemblyProject } from './types.ts'
import type { Shape as Solid } from '../four/optics.ts'
import type { GeometryHole } from './contract.ts'
import type { XY, Vector } from '../../project-types.ts'
// Pure, closed set of CAD primitives. Inputs in assembly mm (x right, y
// down, z out) are reflected into right-handed local +Y up exactly once.
import {
  Vector2,
  Vector3,
  Matrix4,
  Shape,
  Path,
  BufferGeometry,
  Float32BufferAttribute,
  ShapeUtils,
  ExtrudeGeometry,
  BoxGeometry,
  PlaneGeometry,
  SphereGeometry,
  LatheGeometry,
  CatmullRomCurve3,
  TubeGeometry,
  Euler,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { need, requireValue } from '../../util.ts'
import { projection, sourceOf } from './evidence.ts'
const rad = Math.PI / 180
const R = ([x, y, z]: Vector) => new Vector3(x, -y, z)
const V = ([x, y]: XY) => new Vector2(x, -y)
const zero: Vector = [0, 0, 0]
const axes = (s: Solid, p: AssemblyPart): Vector => s.size || [p.w, p.h, p.d]
const plus = (a: Vector, b: Vector, t: number): Vector => [a[0] + b[0] * t, a[1] + b[1] * t, a[2] + b[2] * t]
const tuple = (w: number, h: number): XY[] => [
  [-w / 2, -h / 2],
  [w / 2, -h / 2],
  [w / 2, h / 2],
  [-w / 2, h / 2],
]
const fields: Record<string, string[]> = {
  box: ['bevel'],
  plate: ['bevel', 'corner', 'outline', 'holes'],
  cylinder: ['bevel', 'holes'],
  sphere: [],
  lathe: ['outline'],
  sweep: ['path', 'radius'],
  loft: ['sections'],
  text: ['text'],
}
function simple(poly: Vector2[], title: string) {
  need(poly?.length >= 3 && Math.abs(ShapeUtils.area(poly)) > 1e-6, '轮廓不能为空或退化 ' + title)
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!,
      b = poly[(i + 1) % poly.length]!
    need(a.distanceToSquared(b) > 1e-8, '轮廓不应有重复点 ' + title)
    for (let j = i + 2; j < poly.length; j++)
      if (i || j !== poly.length - 1)
        need(!cross(a, b, poly[j]!, poly[(j + 1) % poly.length]!), '轮廓自交 ' + title)
  }
}
function cross(a: Vector2, b: Vector2, c: Vector2, d: Vector2) {
  const side = (x: Vector2, y: Vector2, z: Vector2) => (y.x - x.x) * (z.y - x.y) - (y.y - x.y) * (z.x - x.x)
  return (
    Math.max(a.x, b.x) >= Math.min(c.x, d.x) &&
    Math.max(c.x, d.x) >= Math.min(a.x, b.x) &&
    Math.max(a.y, b.y) >= Math.min(c.y, d.y) &&
    Math.max(c.y, d.y) >= Math.min(a.y, b.y) &&
    side(a, b, c) * side(a, b, d) <= 0 &&
    side(c, d, a) * side(c, d, b) <= 0
  )
}
function inside(p: Vector2, ring: Vector2[]) {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!,
      b = ring[j]!
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit
  }
  return hit
}
function shared(a: Vector2[], b: Vector2[]) {
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++)
      if (cross(a[i]!, a[(i + 1) % a.length]!, b[j]!, b[(j + 1) % b.length]!)) return true
  return false
}
function ellipse(cx: number, cy: number, rx: number, ry: number) {
  const N = Math.min(128, Math.max(36, Math.ceil(Math.max(rx, ry) * 0.8) * 4))
  return Array.from(
    { length: N },
    (_, i) =>
      new Vector2(cx + rx * Math.cos((i * 2 * Math.PI) / N), cy + ry * Math.sin((i * 2 * Math.PI) / N)),
  )
}
function rounded(cx: number, cy: number, w: number, h: number, r: number) {
  need(r * 2 <= Math.min(w, h) + 1e-5, '圆角超过板宽或板高')
  if (!r) return tuple(w, h).map(([x, y]: [number, number]) => new Vector2(cx + x, cy + y))
  const out: Vector2[] = []
  for (let i = 0; i < 4; i++) {
    const x = cx + ([0, 3].includes(i) ? 1 : -1) * (w / 2 - r),
      y = cy + (i < 2 ? 1 : -1) * (h / 2 - r)
    for (let j = 0; j <= 12; j++) {
      const f = (Math.PI * (i + j / 12)) / 2
      const v = new Vector2(x + r * Math.cos(f), y + r * Math.sin(f))
      if ((!out.length || out.at(-1)!.distanceTo(v) > 1e-6) && (!i || out[0]!.distanceTo(v) > 1e-6))
        out.push(v)
    }
  }
  return out
}
export function localMatrix(s: Solid, i = 0) {
  const v = s.repeat,
    at = plus(s.at || zero, v?.step || zero, i)
  const rot = s.rotate || zero
  const g = new Matrix4()
    .makeRotationFromEuler(new Euler(rot[0] * rad, -rot[1] * rad, -rot[2] * rad, 'XYZ'))
    .setPosition(R(at))
  if (v?.turn && i) {
    const [x, y] = v.pivot || [0, 0]
    const axis = new Matrix4().makeTranslation(x, -y, 0)
    axis
      .multiply(new Matrix4().makeRotationZ(-rad * v.turn * i))
      .multiply(new Matrix4().makeTranslation(-x, y, 0))
    g.premultiply(axis)
  }
  return g
}
function slot(doc: AssemblyProject, p: AssemblyPart, s: Solid, h: GeometryHole) {
  const [x, y] = h.xy || [0, 0]
  if (h.kind === 'zone') {
    need(!s.repeat && !(s.rotate?.[0] || s.rotate?.[1]), '按实物禁区切孔需使用未翻转的单件截面')
    const zone = requireValue(
      requireValue(doc.bom, 'Missing assembly zones').zones.find((z) => z.id === h.zone && z.kind === 'bore'),
      '缺少对应安装孔 ' + h.zone,
    )
    const t = rad * p.angle,
      dx = zone.x - p.x,
      dy = zone.y - p.y
    const a = dx * Math.cos(t) + dy * Math.sin(t)
    const b = (-dx * Math.sin(t) + dy * Math.cos(t)) * (p.side === 'back' ? -1 : 1)
    const v = new Vector3(a, -b, 0).applyMatrix4(localMatrix(s).invert())
    const r = zone.r! + (h.clearance ?? 0.08)
    return ellipse(v.x, v.y, r, r)
  }
  if (h.kind === 'polygon') return requireValue(h.outline, '缺少开孔轮廓').map(([a, b]) => V([x + a, y + b]))
  if (h.kind === 'round') {
    need(h.r, '缺少圆孔半径')
    return ellipse(x, -y, h.r, h.r)
  }
  need(h.width && h.height, '长孔需提供总长和总宽')
  return rounded(x, -y, h.width, h.height, h.r ?? Math.min(h.width, h.height) / 2)
}
function plate(doc: AssemblyProject, p: AssemblyPart, s: Solid) {
  const [w, h, d] = axes(s, p)
  const edge = s.bevel || 0
  const outer =
    s.type === 'cylinder'
      ? ellipse(0, 0, w / 2, h / 2)
      : s.outline
        ? s.outline.map(V)
        : rounded(0, 0, w, h, s.corner || 0)
  const holes = (s.holes || []).map((h) => slot(doc, p, s, h))
  need(outer.length + holes.reduce((a, r) => a + r.length, 0) <= 6800, '单轮廓过于复杂，请分件')
  simple(outer, p.id)
  const shape = new Shape(outer)
  for (const r of holes) {
    simple(r, p.id)
    need(inside(r[0]!, outer) && !shared(outer, r), '开孔与边界相交，请直接将缺口画进外轮廓 ' + p.id)
    for (const q of holes) {
      if (q === r) break
      need(!inside(r[0]!, q) && !inside(q[0]!, r) && !shared(r, q), '开孔互相覆盖 ' + p.id)
    }
    shape.holes.push(new Path(r))
  }
  const g = new ExtrudeGeometry(shape, {
    depth: d - 2 * edge,
    curveSegments: 12,
    bevelEnabled: edge > 0,
    bevelThickness: edge,
    bevelOffset: -edge,
    bevelSize: edge,
    bevelSegments: 3,
    steps: 1,
  })
  return g.translate(0, 0, -d / 2 + edge)
}
// Loft caps are triangulated in the plane carrying the largest projected
// area. The side orientation is corrected using the enclosed signed volume.
function connect(rings: Vector3[][]) {
  const n = rings[0]!.length,
    points = rings.flat(),
    faces: number[] = []
  for (let j = 1; j < rings.length; j++) {
    need(rings[j]!.length === n, '放样截面点数不一致')
    for (let i = 0; i < n; i++) {
      const a = (j - 1) * n + i,
        b = (j - 1) * n + ((i + 1) % n)
      faces.push(a, b, a + n, b, b + n, a + n)
    }
  }
  for (const k of [0, rings.length - 1]) {
    const ring = rings[k]!
    const planes = (
      [
        ['x', 'y'],
        ['y', 'z'],
        ['z', 'x'],
      ] as const
    ).map(([a, b]) => ring.map((v) => new Vector2(v[a], v[b])))
    const best = planes.sort((a, b) => Math.abs(ShapeUtils.area(b)) - Math.abs(ShapeUtils.area(a)))[0]!
    simple(best, '端面')
    const ccw = ShapeUtils.area(best) > 0,
      tri = ShapeUtils.triangulateShape(best, [])
    need(tri.length === n - 2, '截面无法封闭')
    for (const t of tri) faces.push(...(!!k === ccw ? t : t.reverse()).map((i) => k * n + i))
  }
  let volume = 0
  const v = new Vector3()
  for (let i = 0; i < faces.length; i += 3)
    volume += points[faces[i]!]!.dot(v.crossVectors(points[faces[i + 1]!]!, points[faces[i + 2]!]!))
  need(Math.abs(volume) > 0.000001, '截面没有实际体积')
  if (volume < 0) faces.reverse()
  const g = new BufferGeometry()
  g.setAttribute(
    'position',
    new Float32BufferAttribute(
      points.flatMap((v) => v.toArray()),
      3,
    ),
  )
  g.setIndex(faces)
  g.computeVertexNormals()
  return g
}
function pipe(s: Solid) {
  need(s.path, '缺少路径')
  const pts = s.path.map(R)
  need(
    pts.every((p, i) => !i || p.distanceTo(pts[i - 1]!) > 0.001),
    '路径含重合端点',
  )
  const path = new CatmullRomCurve3(pts, false, 'centripetal')
  const length = Math.max(2, (pts.length - 1) * 8)
  const g = new TubeGeometry(path, length, s.radius, 16, false)
  const pos = g.getAttribute('position')
  const rings = Array.from({ length: length + 1 }, (_, i) =>
    Array.from({ length: 16 }, (_, j) => new Vector3().fromBufferAttribute(pos, i * 17 + j)),
  )
  g.dispose()
  return connect(rings)
}
function validateText(doc: AssemblyProject, p: AssemblyPart, v: Solid) {
  const q = requireValue(v.text, '文字段需要 text 和核实过的原图框')
  need(
    p.marking && p.marking.split(/\r?\n|[|]/).some((t) => t.trim() === q.label),
    '文字与已核实的表面标记不符 ' + p.id,
  )
  need('align' in doc, 'Text geometry requires source registration')
  const source = sourceOf(doc, q.source)
  const a = projection(doc, source, q.box)
  need(doc.align[source.id]?.side === p.side || p.side === 'both', '文字证据在另一面 ' + p.id)
  need(
    Math.hypot(a.x - p.x, a.y - p.y) <= Math.hypot(p.w, p.h) / 2 &&
      a.w <= Math.hypot(p.w, p.h) + 0.05 &&
      a.h <= Math.hypot(p.w, p.h) + 0.05,
    '文字框不属于零件 ' + p.id,
  )
  need(v.size && v.at && !v.repeat && !v.finish, '文字需要独立尺寸和贴合位置，不允许推定复制')
}
export function validateSegment(doc: AssemblyProject, p: AssemblyPart, s: Solid) {
  const [w, h, d] = axes(s, p)
  const accepted = fields[s.type]
  need(accepted, '不支持的实体')
  for (const k of ['corner', 'outline', 'holes', 'bevel', 'radius', 'path', 'sections', 'text'] as const)
    need(s[k] === undefined || accepted.includes(k), s.type + ' 不使用 ' + k)
  if (s.bevel) need(s.bevel * 2 < Math.min(w, h, d), '倒角超过材料厚度 ' + p.id)
  if (s.type === 'text') validateText(doc, p, s)
  if (s.type === 'loft')
    need(s.sections && s.sections.every((v) => v.length === s.sections![0]!.length), '放样需要多个等点数截面')
  if (s.type === 'sweep') need(s.path && s.radius, '扫掠缺少中线或半径')
  if (s.type === 'lathe') need(s.outline && s.outline.every((v) => v[0] >= 0), '车削需要非负半径截面')
  if (s.repeat) {
    const a = s.repeat
    need(
      (a.turn && 360 / Math.abs(a.turn) > a.count - 1) || a.step?.some((t) => Math.abs(t) > 0.00001),
      '重复实例需使用非零步长或独立转角',
    )
  }
  const u = s.outline?.length || 0
  const holeCost = (s.holes || []).reduce((a, h) => a + (h.outline?.length || 48), 0)
  const estimate = {
    text: 4,
    plate: ((u || 60) + holeCost) * (s.bevel ? 52 : 12),
    cylinder: (128 + holeCost) * (s.bevel ? 52 : 12),
    box: s.bevel ? 900 : 36,
    sphere: 1225,
    loft: (s.sections?.length || 0) * (s.sections?.[0]?.length || 0) * 6,
    lathe: (u + 1) * 48 * 6,
    sweep: (s.path?.length || 0) * 8 * 16 * 6,
  }[s.type]
  return estimate * (s.repeat?.count || 1)
}
export function makeSolid(doc: AssemblyProject, p: AssemblyPart, s: Solid) {
  const [w, h, d] = axes(s, p)
  let g: BufferGeometry | undefined
  if (s.type === 'box') g = s.bevel ? new RoundedBoxGeometry(w, h, d, 2, s.bevel) : new BoxGeometry(w, h, d)
  if (s.type === 'plate' || s.type === 'cylinder') g = plate(doc, p, s)
  if (s.type === 'sphere') g = new SphereGeometry(1, 48, 24).scale(w / 2, h / 2, d / 2)
  if (s.type === 'lathe') {
    need(s.outline, '缺少轮廓')
    const section = s.outline.map((v) => new Vector2(...v))
    simple(section, p.id)
    if (ShapeUtils.area(section) < 0) section.reverse()
    g = new LatheGeometry([...section, section[0]!], 48).rotateX(Math.PI / 2)
  }
  if (s.type === 'loft') {
    need(s.sections, '缺少截面')
    g = connect(s.sections.map((r) => r.map(R)))
  }
  if (s.type === 'sweep') g = pipe(s)
  if (s.type === 'text') g = new PlaneGeometry(w, h)
  need(g, '无法生成此类型的几何 ' + p.id)
  if (['sweep', 'lathe', 'loft', 'plate', 'cylinder'].includes(s.type)) g = weighted(g)
  if (s.type === 'text') {
    const uv = g.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
  } else {
    const pos = g.getAttribute('position'),
      norm = g.getAttribute('normal'),
      period = s.finish?.repeat || 3
    const uv = new Float32Array(pos.count * 2)
    const a = new Vector3(),
      n = new Vector3()
    for (let i = 0; i < pos.count; i++) {
      a.fromBufferAttribute(pos, i)
      n.fromBufferAttribute(norm, i)
      const side = Math.abs(n.x) > Math.abs(n.y) ? 0 : 1
      const tall = Math.abs(n.z) < Math.abs(n.getComponent(side))
      uv[i * 2] = (tall && side === 0 ? a.y : a.x) / period
      uv[i * 2 + 1] = (tall ? a.z : a.y) / period
    }
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  }
  return g
}
// Area-weighted normals across shallow fillets. Preserve hard shading
// boundaries and ignore degenerate pole triangles on turned solids.
function weighted(g: BufferGeometry) {
  const h = g.index ? g.toNonIndexed() : g
  if (h !== g) g.dispose()
  const pos = h.getAttribute('position')
  type Contribution = { n: Vector3; f: Vector3 }
  type Vertex = { j: number; neighbors: Contribution[] }
  const links = new Map<string, Contribution[]>(),
    faces: { n: Vector3; vertex: Vertex[] }[] = []
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  const key = (j: number) => [pos.getX(j), pos.getY(j), pos.getZ(j)].map((v) => Math.round(v * 1e5)).join('/')
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i)
    b.fromBufferAttribute(pos, i + 1)
    c.fromBufferAttribute(pos, i + 2)
    const f = b.sub(a).cross(c.sub(a)).clone()
    const length = f.length()
    if (length < 1e-11) continue
    const n = f.clone().multiplyScalar(1 / length)
    const vertex: Vertex[] = []
    for (let j = i; j < i + 3; j++) {
      const address = key(j)
      if (!links.has(address)) links.set(address, [])
      const neighbors = links.get(address)!
      neighbors.push({ n, f })
      vertex.push({ j, neighbors })
    }
    faces.push({ n, vertex })
  }
  need(faces.length > 2, '没有有效几何面')
  const coords = new Float32Array(faces.length * 9),
    ns = new Float32Array(coords.length)
  let k = 0
  for (const { n, vertex } of faces)
    for (const { j, neighbors } of vertex) {
      a.set(0, 0, 0)
      for (const m of neighbors) if (n.dot(m.n) > 0.68) a.add(m.f)
      a.normalize().toArray(ns, k)
      b.fromBufferAttribute(pos, j).toArray(coords, k)
      k += 3
    }
  h.dispose()
  const out = new BufferGeometry()
  out.setAttribute('position', new Float32BufferAttribute(coords, 3))
  out.setAttribute('normal', new Float32BufferAttribute(ns, 3))
  return out
}
