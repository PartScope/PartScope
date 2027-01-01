import type { Node } from '@gltf-transform/core'
import type { Triple, AtlasLinkage } from '@partscope/fit/types'
import type { View } from './station.ts'
import { at, vector as xyz } from '../../engine/coordinates.ts'
export interface ContactSpec {
  owner: string
  material: string
  count: number
  faces: number
  endFaces?: number
  cellMM?: number
  covers?: string[]
  openLinkage?: string
}
interface ContactPose {
  name?: string
  amount?: number
  hidden?: string[]
  offset?: Record<string, Triple>
  expect?: number
  linkage?: AtlasLinkage
  joint?: number
}
interface ContactMesh {
  id: string
  mat: string
  a: ArrayLike<number>
  idx: ArrayLike<number>
}
type Model = Parameters<typeof explodeTimeline>[0] & { dimensions?: { width: number; height: number } }
// Orthographic visibility of a repeated contact mesh, in physical mm.
// One probe lies inside the highest upward-facing facet of *each* contact.
// Project all visible surfaces, including the loading mechanism, into a
// sparse grid. The nearest primitive must belong to that exact contact.
import { readGLB } from '../../engine/stock/shape.ts'
import { explodeTimeline } from '../../lib/motion-space.ts'
import { hingeAt } from '@partscope/renderer/studio/linkage'

const visitNames = (mesh: Node) => {
  let owner: Node | null = mesh
  while (owner && !owner.getExtras().partscopeId) owner = owner.getParentNode()
  const id = owner?.getExtras().partscopeId
  return typeof id === 'string' ? id : undefined
}
export async function contactMeshes(bytes: Buffer) {
  const { scene } = await readGLB(bytes),
    meshes: ContactMesh[] = []
  scene.traverse((n) => {
    const mesh = n.getMesh()
    if (!mesh) return
    const id = visitNames(n),
      m = n.getWorldMatrix()
    for (const primitive of mesh.listPrimitives()) {
      const material = primitive.getMaterial(),
        pos = primitive.getAttribute('POSITION')
      if (!pos || primitive.getMode() !== 4 || material?.getExtras().partscopeMark === 'sample') continue
      const mat = material?.getName() || 'unpainted'
      const idx =
        primitive.getIndices()?.getArray() ?? Uint32Array.from({ length: pos.getCount() }, (_, i) => i)
      const a = new Float64Array(pos.getCount() * 3),
        pt: Triple = [0, 0, 0]
      for (let i = 0; i < pos.getCount(); i++) {
        const [x, y, z] = pos.getElement(i, pt)
        for (let j = 0; j < 3; j++)
          a[i * 3 + j] = 1000 * (at(m, j) * x + at(m, 4 + j) * y + at(m, 8 + j) * z + at(m, 12 + j))
      }
      meshes.push({ id: id ?? '', mat, a, idx })
    }
  })
  return meshes
}

const base: Triple = [0, 0, 0]
const round = (x: number) => Math.round(x * 10000) / 10000
export function readContactField(
  meshes: ContactMesh[],
  model: Model,
  spec: ContactSpec,
  poses: ContactPose[],
) {
  const { owner, material, count, faces, endFaces = 0 } = spec
  const candidates = meshes.filter((q) => q.id === owner && q.mat === material)
  const motions = explodeTimeline(model),
    pitch = Number(spec.cellMM || 1)
  if (
    !(pitch >= 0.1 && pitch <= 10) ||
    !Number.isInteger(faces) ||
    faces < 1 ||
    !Number.isInteger(count) ||
    count < 1 ||
    !motions.at(owner)
  )
    throw Error('触点定义需要分件、重复数量与单件三角面数')
  if (
    !Number.isInteger(endFaces) ||
    endFaces < 0 ||
    !candidates.length ||
    candidates.some((q) => q.idx.length % (3 * faces)) ||
    candidates.reduce((s, q) => s + q.idx.length, 0) !== 3 * (faces * count + endFaces)
  )
    throw Error(owner + ' 的重复触点数或独立面数不匹配，检查模型与分件定义')
  const probes: Triple[] = [],
    starts = new Map<ContactMesh, number>()
  for (const q of candidates) {
    const { a, idx } = q
    starts.set(q, probes.length)
    for (let k = 0; k < idx.length && probes.length < count; k += faces * 3) {
      let chosen: Triple | undefined
      for (let t = k; t < k + faces * 3; t += 3) {
        const i = at(idx, t) * 3,
          j = at(idx, t + 1) * 3,
          l = at(idx, t + 2) * 3
        const area =
          (at(a, j) - at(a, i)) * (at(a, l + 1) - at(a, i + 1)) -
          (at(a, j + 1) - at(a, i + 1)) * (at(a, l) - at(a, i))
        if (area < 1e-7) continue
        const z = (at(a, i + 2) + at(a, j + 2) + at(a, l + 2)) / 3
        if (!chosen || z > chosen[2])
          chosen = [(at(a, i) + at(a, j) + at(a, l)) / 3, (at(a, i + 1) + at(a, j + 1) + at(a, l + 1)) / 3, z]
      }
      if (!chosen) throw Error(owner + ' 第 ' + (probes.length + 1) + ' 触点无可见顶面')
      probes.push(chosen)
    }
  }
  const cell = (x: number) => Math.floor(x / pitch),
    grid = new Map<number, Map<number, number[]>>()
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  for (const [k, [u, v]] of probes.entries()) {
    const x = cell(u),
      y = cell(v)
    const row = grid.get(y) ?? new Map<number, number[]>()
    grid.set(y, row)
    const bin = row.get(x) ?? []
    bin.push(k)
    row.set(x, bin)
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  function solve({
    name,
    amount = 0,
    hidden = [],
    offset = {},
    expect = count,
    linkage,
    joint,
  }: ContactPose) {
    const skip = new Set(hidden)
    if (skip.has(owner)) throw Error('不能隐藏待检查的触点')
    if (linkage?.tracks?.[owner]) throw Error('针床不应随压框翻转')
    const move = (id: string) =>
      (motions.at(id, amount) || base).map((t, i) => t + (i === 1 ? -1 : 1) * (offset[id]?.[i] || 0))
    const bed = move(owner),
      first: string[] = [],
      top = new Float64Array(count).fill(-Infinity)
    const match = new Uint8Array(count)
    for (const q of meshes) {
      const { idx, id, mat } = q
      if (skip.has(id)) continue
      let a = q.a
      const track = linkage?.tracks?.[id]
      if (track) {
        // Studio applies the same joint about the PCB pin, after translation.
        // Both probes and triangles here are centred GLB mm (Y up).
        const { width: w, height: h } = model.dimensions || {}
        if (!w || !h || !(w > 0 && h > 0)) throw Error('缺少压框转轴参照的板宽高')
        if (joint === undefined) throw Error('Missing hinge position')
        const turn = hingeAt(track, joint),
          rotated = new Float64Array(a.length)
        for (let k = 0; k < a.length; k += 3) {
          const [x, y, z] = turn([at(a, k) + w / 2, h / 2 - at(a, k + 1), at(a, k + 2)])
          rotated.set([x - w / 2, h / 2 - y, z], k)
        }
        a = rotated
      }
      const [dx, dy, dz] = xyz(move(id).map((v, i) => v - at(bed, i)))
      const start = starts.get(q),
        label = id + '/' + mat
      for (let i = 0; i < idx.length; i += 3) {
        const f = 3 * at(idx, i),
          g = 3 * at(idx, i + 1),
          h = 3 * at(idx, i + 2)
        const ax = at(a, f) + dx,
          bx = at(a, g) + dx,
          cx = at(a, h) + dx
        const left = Math.max(x0, cell(Math.min(ax, bx, cx))),
          right = Math.min(x1, cell(Math.max(ax, bx, cx)))
        if (left > right) continue
        const ay = at(a, f + 1) + dy,
          by = at(a, g + 1) + dy,
          cy = at(a, h + 1) + dy
        const low = Math.max(y0, cell(Math.min(ay, by, cy))),
          high = Math.min(y1, cell(Math.max(ay, by, cy)))
        if (low > high) continue
        const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
        if (Math.abs(det) < 1e-12) continue
        for (let y = low; y <= high; y++) {
          const row = grid.get(y)
          if (!row) continue
          for (let x = left; x <= right; x++) {
            const cells = row.get(x)
            if (!cells) continue
            for (const k of cells) {
              const [u, v] = at(probes, k)
              const s = ((u - ax) * (cy - ay) - (cx - ax) * (v - ay)) / det
              if (s < 0 || s > 1) continue
              const t = ((bx - ax) * (v - ay) - (u - ax) * (by - ay)) / det
              if (t < 0 || s + t > 1) continue
              const z = at(a, f + 2) * (1 - s - t) + at(a, g + 2) * s + at(a, h + 2) * t + dz
              if (z > at(top, k)) {
                top[k] = z
                first[k] = label
                match[k] = start !== undefined && start + Math.floor(i / (3 * faces)) === k ? 1 : 0
              }
            }
          }
        }
      }
    }
    const hits = match.reduce((n, v) => n + v, 0),
      blockers: Record<string, number> = {},
      examples: { ordinal: number; owner: string; pointMM: number[]; aboveMM: number }[] = []
    for (let k = 0; k < count; k++)
      if (!match[k]) {
        const label = first[k] || 'missing'
        blockers[label] = (blockers[label] || 0) + 1
        if (hits !== expect && examples.length < 8)
          examples.push({
            ordinal: k + 1,
            owner: label,
            pointMM: at(probes, k).map(round),
            aboveMM: round(at(top, k) - at(probes, k)[2]),
          })
      }
    return { name, amount, hits, expect, blockers, examples, ok: hits === expect }
  }
  const checks = poses.map(solve)
  const result: {
    owner: string
    count: number
    material: string
    checks: typeof checks
    ok: boolean
    latchedWithoutCap?: { hits: number; blockers: Record<string, number> }
  } = { owner, count, material, checks, ok: checks.every((q) => q.ok) }
  const opened = poses.find((p) => p.name === 'open' && p.linkage)
  if (opened) {
    const { hits, blockers } = solve({ hidden: opened.hidden })
    result.latchedWithoutCap = { hits, blockers }
  }
  return result
}

export function contactPoses(spec: ContactSpec, view?: View, detail?: View): ContactPose[] {
  const hidden = spec.covers || []
  const open: ContactPose = { name: 'open', hidden }
  if (spec.openLinkage) {
    if (detail?.joint !== 1 || !detail.linkage?.tracks?.[spec.openLinkage])
      throw Error('缺少可在特写中翻开的压框')
    Object.assign(open, { linkage: detail.linkage, joint: detail.joint })
  }
  return [
    ...(hidden.length ? [{ name: 'closed', expect: 0 }] : []),
    open,
    { name: 'half', hidden, amount: 0.5 },
    { name: 'full', hidden, amount: 1 },
    ...(view ? [{ name: 'overview', amount: view.amount, offset: view.offset, hidden: view.hidden }] : []),
  ]
}
