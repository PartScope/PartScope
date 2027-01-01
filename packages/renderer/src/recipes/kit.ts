import type { RecipeContext, RecipePaint, PrintDrawing, RecipeDetail } from './types.ts'
import type { Pair, Triple } from '@partscope/fit/types'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

// Mechanical drawing frame. All dimensions (including Z and exploded offsets)
// in mm. Positions are XY centres from the top left, Z is the bottom face.
export const TAU = 2 * Math.PI
export const sizes: Record<'cpu' | 'fan' | 'gpu', Pair> = {
  cpu: [40, 40],
  fan: [120, 120],
  gpu: [357.6, 149.3],
}
export function kit({
  finish: surface,
  id,
  W,
  H,
  add,
  part,
  block,
  pcb,
  pin,
  pins,
  meshes,
  textures,
  settings,
  load,
  options,
  product,
}: RecipeContext) {
  const mat = (color: T.ColorRepresentation, metalness = 0.08, roughness = 0.48) =>
    new T.MeshStandardMaterial({ color, metalness, roughness })
  const steel = surface('steel'),
    chrome = surface('polished'),
    tin = surface('solder')
  const gold = surface('goldPin'),
    copper = surface('copper'),
    mask = surface('mask'),
    edge = surface('fr4Cut', '#78654b')
  const encap = surface('mould'),
    rubber = surface('rubber'),
    alu = surface('anodized', '#36383d'),
    black = surface('connector')
  const ceramic = surface('ceramic'),
    ink = surface('ink')
  const box = (
    p: T.Group,
    m: RecipePaint | RecipePaint[],
    x: number,
    y: number,
    z: number,
    a: number,
    b: number,
    h: number,
    r = 0.035,
  ) => block(p, x - a / 2, y - b / 2, a, b, z, h, m, Math.min(r, a * 0.44, b * 0.44))
  const cylinder = (
    p: T.Group,
    m: RecipePaint | RecipePaint[],
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    n = 64,
  ) => {
    const mesh = add(p, new T.CylinderGeometry(r, r, h, n), m, x, y, z + h / 2)
    mesh.rotation.x = Math.PI / 2
    return mesh
  }
  function path(points: Pair[]): T.Shape
  function path(points: Pair[], s: T.Path): T.Path
  function path(points: Pair[], s: T.Path = new T.Shape()) {
    points.forEach(([x, y]: [number, number], i) => s[i ? 'lineTo' : 'moveTo'](x, -y))
    s.closePath()
    return s
  }
  function bore(s: T.Shape, x: number, y: number, r: number) {
    const h = new T.Path()
    h.absarc(x, -y, r, 0, TAU, true)
    s.holes.push(h)
    return h
  }
  function rect(x: number, y: number, w: number, h: number, r?: number): T.Shape
  function rect(x: number, y: number, w: number, h: number, r: number, s: T.Path): T.Path
  function rect(x: number, y: number, w: number, h: number, r = 0, s: T.Path = new T.Shape()) {
    const a = x - w / 2,
      b = x + w / 2,
      c = -y - h / 2,
      d = -y + h / 2
    s.moveTo(a + r, c)
    s.lineTo(b - r, c)
    s.quadraticCurveTo(b, c, b, c + r)
    s.lineTo(b, d - r)
    s.quadraticCurveTo(b, d, b - r, d)
    s.lineTo(a + r, d)
    s.quadraticCurveTo(a, d, a, d - r)
    s.lineTo(a, c + r)
    s.quadraticCurveTo(a, c, a + r, c)
    s.closePath()
    return s
  }
  const slot = (s: T.Shape, x: number, y: number, w: number, h: number, r = 0) =>
    s.holes.push(rect(x, y, w, h, r, new T.Path()))
  function slab(
    p: T.Group,
    m: RecipePaint | RecipePaint[],
    s: T.Shape,
    z: number,
    h: number,
    r = 0.03,
    x = 0,
    y = 0,
  ) {
    r = Math.min(h * 0.43, r)
    const geo = new T.ExtrudeGeometry(s, {
      depth: h - r * 2,
      curveSegments: 22,
      bevelEnabled: r > 0,
      bevelSize: r,
      bevelThickness: r,
      bevelSegments: 3,
    })
    return add(p, geo, m, x, y, z + r)
  }
  function ring(
    p: T.Group,
    m: RecipePaint | RecipePaint[],
    x: number,
    y: number,
    z: number,
    inner: number,
    outer: number,
    h: number,
    r = 0.024,
  ) {
    const s = new T.Shape()
    s.absarc(0, 0, outer, 0, TAU, false)
    bore(s, 0, 0, inner)
    return slab(p, m, s, z, h, Math.min(r, (outer - inner) * 0.32), x, y)
  }
  function tube(
    p: T.Group,
    m: RecipePaint | RecipePaint[],
    points: Triple[],
    r: number,
    n = 30,
    closed = false,
  ) {
    const c = new T.CatmullRomCurve3(
      points.map(([x, y, z]) => new T.Vector3(x, -y, z)),
      closed,
    )
    return add(p, new T.TubeGeometry(c, n, r, 12, closed), m, 0, 0, 0)
  }
  const batches = new Map<string, { p: T.Group; m: T.Material; shape: string; mats: T.Matrix4[] }>()
  const row = (
    p: T.Group,
    m: T.Material,
    x: number,
    y: number,
    z: number,
    a: number,
    b: number,
    h: number,
    shape = 'bevel',
    az = 0,
    ax = 0,
    ay = 0,
  ) => {
    const k = p.id + '-' + m.id + shape
    if (!batches.has(k)) batches.set(k, { p, m, shape, mats: [] })
    batches
      .get(k)!
      .mats.push(
        new T.Matrix4().compose(
          new T.Vector3(x - W / 2, H / 2 - y, z + h / 2),
          new T.Quaternion().setFromEuler(new T.Euler(ax, ay, az, 'ZXY')),
          new T.Vector3(a, b, h),
        ),
      )
  }
  // Batch repeated stamped or lathed sections without reducing them to boxes.
  function instances(
    p: T.Group,
    m: T.Material | T.Material[],
    geometry: T.BufferGeometry,
    transforms: T.Matrix4[],
    name = 'instances',
  ) {
    const q = new T.InstancedMesh(geometry, m, transforms.length)
    transforms.forEach((v, i) => q.setMatrixAt(i, v))
    q.name = name
    p.add(q)
    meshes.push(q)
    return q
  }
  function finish() {
    for (const { p, m, shape, mats } of batches.values()) {
      const g =
        shape === 'ball'
          ? new T.SphereGeometry(0.5, 10, 7)
          : shape === 'round'
            ? new T.CylinderGeometry(0.5, 0.5, 1, 24).rotateX(Math.PI / 2)
            : shape === 'box'
              ? new T.BoxGeometry()
              : new RoundedBoxGeometry(1, 1, 1, 1, 0.14)
      instances(p, m, g, mats, m.name || shape)
    }
  }
  function cap(p: T.Group, x: number, y: number, z: number, w = 0.85, h = 0.43, m = ceramic, back = false) {
    const t = 0.62 * Math.min(w, h),
      zz = back ? z - t : z
    row(p, m, x, y, zz, w, h, t)
    for (const d of [-1, 1])
      row(
        p,
        steel,
        x + (w > h ? d * 0.39 * w : 0),
        y + (w > h ? 0 : d * 0.39 * h),
        back ? zz - t * 0.04 : zz,
        w > h ? w * 0.24 : w * 1.07,
        w > h ? h * 1.07 : h * 0.24,
        t * 1.04,
      )
  }
  function screw(p: T.Group, x: number, y: number, z: number, r = 1.5, back = false, m = steel) {
    const dz = r * 0.37,
      s = new T.Shape()
    s.absarc(0, 0, r, 0, TAU, false)
    const cross: [number, number][] = [
      [-0.14, -0.6],
      [0.14, -0.6],
      [0.14, -0.14],
      [0.6, -0.14],
      [0.6, 0.14],
      [0.14, 0.14],
      [0.14, 0.6],
      [-0.14, 0.6],
      [-0.14, 0.14],
      [-0.6, 0.14],
      [-0.6, -0.14],
      [-0.14, -0.14],
    ]
    s.holes.push(
      path(
        cross.map(([u, v]: [number, number]): [number, number] => [r * u, r * v]),
        new T.Path(),
      ),
    )
    cylinder(p, rubber, x, y, back ? z - dz * 0.35 : z, r * 1.09, dz * 0.35)
    slab(p, m, s, back ? z - dz * 1.28 : z + dz * 0.28, dz, r * 0.052, x, y).rotation.z = 0.24
  }
  // A print occupies only its physical label or silkscreen area. No pasted
  // product faces. Detail and structure survive the unprinted material mode.
  function print(
    p: T.Group,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    draw: PrintDrawing,
    back = false,
    ppm = 24,
  ) {
    const c = options?.createCanvas?.() || document.createElement('canvas'),
      k = Math.min(ppm, 3584 / w, 2048 / h)
    c.width = Math.ceil(w * k)
    c.height = Math.ceil(h * k)
    const g = c.getContext('2d')
    if (!g) throw Error('2D canvas context unavailable')
    g.scale(c.width / w, c.height / h)
    const text = (
      s: string,
      tx: number,
      ty: number,
      size: number,
      color: string | CanvasGradient = '#ddd',
      limit = w * 0.96,
      weight: string | number = 'bold',
      align: CanvasTextAlign = 'center',
    ) => {
      g.fillStyle = color
      g.font = weight + ' ' + size + 'px Arial'
      g.textBaseline = 'middle'
      g.textAlign = align
      g.fillText(s, tx, ty, limit)
    }
    const line = (x: number, y: number, a: number, b: number, c: string) => {
      g.fillStyle = c
      g.fillRect(x, y, a, b)
    }
    draw(text, line, g)
    const map = new T.CanvasTexture(c)
    map.colorSpace = T.SRGBColorSpace
    map.anisotropy = 12
    textures.push(map)
    const m = new T.MeshStandardMaterial({
      map,
      roughness: 0.56,
      transparent: true,
      depthWrite: false,
      alphaTest: 0.025,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
    const q: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial> = add(p, new T.PlaneGeometry(w, h), m, x, y, z)
    if (back) q.rotation.y = Math.PI
    return q
  }
  const mark = (
    p: T.Group,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    s: string,
    size: number,
    c: string,
    back = false,
  ) => print(p, x, y, z, w, h, (t) => t(s, w / 2, h / 2, size, c), back, 42)
  function focus(
    p: T.Group,
    x: number,
    y: number,
    z: number,
    side: number,
    dy: number,
    width: number,
    height: number,
    angles: Triple,
    hide: string[] = [],
    extra: Partial<Omit<RecipeDetail, 'center'>> & { center?: Triple } = {},
  ) {
    pin(p, x, y, z, side, dy)
    const center = extra.center
    pins.at(-1)!.detail = {
      width,
      height,
      angles,
      hide,
      ...extra,
      center: center && new T.Vector3(center[0] - W / 2, H / 2 - center[1], center[2]),
    }
  }
  function chip(
    p: T.Group,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    label: string[],
    material = encap,
  ) {
    box(p, mask, x, y, z, w - 0.24, h - 0.24, 0.14, 0.05)
    box(p, material, x, y, z + 0.14, w, h, d - 0.14, 0.115)
    row(p, rubber, x - w * 0.39, y - h * 0.38, z + d, 0.43, 0.43, 0.018, 'round')
    if (label)
      print(
        p,
        x,
        y,
        z + d + 0.009,
        w * 0.91,
        h * 0.75,
        (t) =>
          label.forEach((s, i) =>
            t(s, w * 0.455, h * (0.3 + i * 0.17), Math.min(1.3, w * 0.102), i ? '#919499' : '#adb0b3'),
          ),
        false,
        52,
      )
    for (const sign of [-1, 1])
      for (let i = 0; i < Math.floor(w / 0.82) - 1; i++)
        row(p, tin, x - w / 2 + 0.95 + i * 0.82, y + sign * (h / 2 - 0.19), z, 0.26, 0.26, 0.16, 'round')
  }
  function bearing(p: T.Group, x: number, y: number, z: number, r: number) {
    cylinder(p, alu, x, y, z, r, 0.42 * r)
    ring(p, steel, x, y, z + 0.38 * r, r * 0.43, r * 0.87, 0.32 * r)
    ring(p, copper, x, y, z + 0.4 * r, r * 0.24, r * 0.425, 0.38 * r)
    cylinder(p, chrome, x, y, z + 0.38 * r, 0.228 * r, 0.79 * r)
  }
  settings.mm = true
  return {
    product,
    standard: options.standard ?? {},
    workshop: !!options.workshop,
    surface,
    id,
    W,
    H,
    pcb,
    textures,
    add,
    part,
    mat,
    load,
    box,
    cylinder,
    path,
    bore,
    rect,
    slot,
    slab,
    ring,
    tube,
    row,
    instances,
    cap,
    screw,
    print,
    mark,
    focus,
    chip,
    bearing,
    finish,
    settings,
    steel,
    chrome,
    tin,
    gold,
    copper,
    mask,
    edge,
    encap,
    rubber,
    alu,
    black,
    ceramic,
    ink,
  }
}
