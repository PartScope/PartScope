import type { Object3D, Material, Texture } from 'three'
import { isMesh, isTexture } from '../objects.ts'
import type { Retainer } from '@partscope/fit/types'
import {
  BufferGeometry,
  CylinderGeometry,
  DataTexture,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  RepeatWrapping,
  Vector2,
  Vector3,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const tau = 2 * Math.PI
const vec = (p: number[]) => new Vector3(...p)

// A tile contains four orthogonal yarn pairs. Alternating the crossing height
// keeps the narrow belt legible at grazing angles without painting highlights.
function weave() {
  const n = 64,
    pixels = new Uint8Array(n * n * 4)
  function height(i: number, j: number) {
    const x = (tau * i) / n,
      y = (tau * j) / n
    return 0.58 * (Math.cos(8 * x) + Math.cos(8 * y)) + 0.62 * Math.cos(4 * x) * Math.cos(4 * y)
  }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = height(x - 1, y) - height(x + 1, y),
        v = height(x, y - 1) - height(x, y + 1)
      const d = 126 / Math.hypot(u, v, 1)
      pixels.set([128 + d * u, 128 + d * v, 128 + d, 255], 4 * (y * n + x))
    }
  const tex = new DataTexture(pixels, n, n)
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.generateMipmaps = true
  tex.minFilter = LinearMipmapLinearFilter
  tex.magFilter = LinearFilter
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

// The fit solver supplies the exact inner and outer supporting polygons. A
// rounded rectangular cross section stays entirely within the tested prism.
// Keep separate vertices at UV seams, but identical normals on each side.
function ribbon({ inner, outer, axis, width, thickness, length }: Retainer) {
  const along = vec(axis),
    n = inner.length,
    reverse = Boolean(axis[0])
  const t = thickness / 2,
    b = width / 2,
    r = Math.min(t * 0.46, b * 0.12)
  const cross: { u: number; v: number; x: number; y: number; s: number }[] = []
  for (let i = 0; i < 4; i++) {
    const a = ((i + 0.5) * tau) / 4,
      edge = Math.sign(Math.cos(a)) * (t - r),
      side = Math.sign(Math.sin(a)) * (b - r)
    for (let k = 0; k <= 3; k++) {
      const phi = (tau * (i + k / 3)) / 4,
        x = Math.cos(phi),
        y = Math.sin(phi)
      cross.push({ u: edge + r * x, v: side + r * y, x, y, s: 0 })
    }
  }
  cross.push({ ...cross[0]! })
  const stride = cross.length
  let span = 0
  for (const [i, q] of cross.entries()) {
    if (i) span += Math.hypot(q.u - cross[i - 1]!.u, q.v - cross[i - 1]!.v)
    q.s = span
  }
  const pos: number[] = [],
    norm: number[] = [],
    uv: number[] = [],
    idx: number[] = [],
    colors: number[] = []
  let previous: Vector3 | undefined,
    s = 0
  for (let i = 0; i <= n; i++) {
    const a = vec(inner[i % n]!),
      delta = vec(outer[i % n]!).sub(a),
      normal = delta.clone().normalize()
    const p = a.clone().addScaledVector(delta, 0.5)
    if (previous) s += p.distanceTo(previous)
    for (let j = 0; j < stride; j++) {
      const q = cross[j]!
      const xyz = p
        .clone()
        .addScaledVector(delta, q.u / thickness)
        .addScaledVector(along, q.v)
      pos.push(...xyz.toArray())
      norm.push(...normal.clone().multiplyScalar(q.x).addScaledVector(along, q.y).toArray())
      // Folded selvedges catch a little more light than the flat nylon.
      const tint = 0.84 + 0.26 * Math.abs(q.y)
      colors.push(tint, tint, tint)
      uv.push((Math.round(length / 2) * s) / length, (Math.round(span / 2) * q.s) / span)
      if (i && j) {
        const w = i * stride + j,
          v = w - 1,
          u = w - stride,
          x = u - 1
        if (reverse) idx.push(x, v, u, u, v, w)
        else idx.push(x, u, v, u, w, v)
      }
    }
    previous = p
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(norm, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.setIndex(idx)
  geometry.computeTangents()
  return geometry
}

// Local +Z is the outside face of the clasp. The returned frame sits on
// the back tangent of the loop. The strap doubles back under a small
// stamped tongue, held by the bridge and pivot between the two cheeks.
function buckle(band: Retainer) {
  const { lock, axis, width, thickness } = band,
    d = axis[0] ? 0 : 1
  const [L, W, H] = [lock.size[1 - d]!, lock.size[d], lock.size[2]]
  const z = new Vector3(0, 0, lock.sign),
    y = vec(axis),
    x = y.clone().cross(z)
  const frame = new Matrix4().makeBasis(x, y, z).setPosition(vec(lock.at).addScaledVector(z, -H / 2))
  const chrome: BufferGeometry[] = [],
    fabric: BufferGeometry[] = []
  const body = (
    list: BufferGeometry[],
    l: number,
    w: number,
    h: number,
    x: number,
    y: number,
    z: number,
    r: number,
  ) => list.push(new RoundedBoxGeometry(l, w, h, 2, r).translate(x, y, z + h / 2))
  const cylinder = (cx: number, cz: number, r: number, h: number) =>
    chrome.push(new CylinderGeometry(r, r, h, 20).translate(cx, 0, cz).toNonIndexed())
  const wall = 0.34
  body(chrome, L, W, 0.22, 0, 0, 0, 0.085)
  for (let sign of [-1, 1]) body(chrome, L * 0.97, wall, H - 0.39, 0, (sign * (W - wall)) / 2, 0.22, 0.104)
  const pivot = 0.318 * L
  cylinder(pivot, 1.01, 0.35, W - 0.62)
  body(fabric, L * 0.706, width - 0.09, thickness, -0.111 * L, 0, 0.22, 0.106)
  body(chrome, L * 0.31, W - 2 * wall + 0.034, 0.61, -0.18 * L, 0, 0.22 + thickness, 0.116)
  body(chrome, L * 0.37, width * 0.69, 0.36, 0.05 * L, 0, 0.22 + thickness + 0.61, 0.102)
  for (let i = -1; i <= 1; i++)
    body(chrome, L * 0.032, width * 0.58, 0.13, (0.05 + i * 0.086) * L, 0, 0.22 + thickness + 0.97, 0.05)
  function finish(components: BufferGeometry[]) {
    const g = mergeGeometries(components, false)
    for (const part of components) part.dispose()
    return g.applyMatrix4(frame)
  }
  return { latch: finish(chrome), tail: finish(fabric) }
}

function release(group: Object3D) {
  const materials = new Set<Material>(),
    textures = new Set<Texture>()
  group.removeFromParent()
  group.traverse((node) => {
    if (!isMesh(node)) return
    node.geometry.dispose()
    for (const m of Array.isArray(node.material) ? node.material : [node.material]) {
      materials.add(m)
      if ('normalMap' in m && isTexture(m.normalMap)) textures.add(m.normalMap)
    }
  })
  for (const m of materials) m.dispose()
  for (const tex of textures) tex.dispose()
}

// Like flow.ts, vertices are in case millimetres under the assembly world.
// Replacing the group on an existing loom also removes stale attachment points.
export function renderRetainers(bands: Retainer[], parent: Group) {
  const existing = parent?.children.find((o) => o.userData.retainerGroup)
  if (existing) release(existing)
  const group = new Group()
  group.name = 'installed-retainers'
  group.userData.retainerGroup = true
  if (!bands?.length) return group
  const fabric = new MeshStandardMaterial({
    color: 0x434852,
    roughness: 0.8,
    metalness: 0.015,
    vertexColors: true,
    normalMap: weave(),
    normalScale: new Vector2(0.38, 0.38),
  })
  const metal = new MeshStandardMaterial({ color: 0x969da3, metalness: 0.87, roughness: 0.31 })
  const tail = new MeshStandardMaterial({ color: 0x292e34, metalness: 0.035, roughness: 0.75 })
  for (const band of bands) {
    const unit = new Group()
    unit.name = band.id
    unit.userData = { retainerId: band.id, owner: band.owner, anchor: band.anchor, lines: band.lines.slice() }
    const geometry = buckle(band)
    for (const [name, g, m] of [
      ['webbing', ribbon(band), fabric],
      ['clasp', geometry.latch, metal],
      ['tail', geometry.tail, tail],
    ] as const) {
      const mesh = new Mesh(g, m)
      mesh.name = band.id + '/' + name
      mesh.castShadow = mesh.receiveShadow = true
      unit.add(mesh)
    }
    group.add(unit)
  }
  if (parent) parent.add(group)
  return group
}
