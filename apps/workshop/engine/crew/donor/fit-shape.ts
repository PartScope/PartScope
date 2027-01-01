import { at, axes, mapVector, vector } from '../../coordinates.ts'
import type { Face } from '../panel/shield-fit.ts'
import type { Vector } from '../../project-types.ts'
// Reuse the complete registered board unchanged. Workers supply a separate
// static shell, never a replacement assembly or an executable host recipe.
import { z } from 'zod'
import { Document, Logger, Node } from '@gltf-transform/core'
import { copyToDocument, unpartition } from '@gltf-transform/functions'
import { Box3, Vector3 } from 'three'
import { readGLB } from '../../stock/shape.ts'
import { inspectModel } from '../../glb.ts'
import { writeAssembly } from '../geometry/build.ts'
import { tree, visit } from '../panel/shield-fit.ts'
import { hash, need, requireValue, sha, round } from '../../util.ts'
import { dataFor, match } from './model-gauge.ts'

const txt = z.string().trim()
const digest = txt.regex(/^[a-f0-9]{64}$/)
const offset = z.number().min(-68).max(68)
const part = z.strictObject({
  id: txt.regex(/^(FIT_[A-Za-z0-9_]{1,54}|tr5g-crystal|tr5g-front-gold)$/),
  name: txt.min(2).max(88),
  kind: z.enum(['spreader', 'guard', 'label', 'trim', 'light', 'fastener', 'pad']),
  side: z.enum(['front', 'back', 'top']),
  material: txt.min(2).max(50),
  source: txt.min(2).max(88),
  detail: txt.min(10).max(580),
  explode: z.tuple([offset, offset, offset]),
})
export const shellReport = z.strictObject({
  basis: digest,
  hash: digest,
  label: txt.min(3).max(90),
  final: z.boolean(),
  parts: z.array(part).min(1).max(150),
  limits: z.array(txt.min(3).max(320)).min(2).max(64),
})
export const maxBytes = 48 * 1024 ** 2
type Probe = ReturnType<typeof dataFor> & { tree?: ReturnType<typeof tree> }
interface ShellInput<P> {
  a: { bytes: Buffer; parts: P[]; receipt: { contacts: number }; metrics: { locked: number } }
  manifest: { basis: string; model: string; photos: { group: string; id: string }[]; dimensions: number[] }
}
interface Exterior {
  id: string
  name: string
  kind: string
  role: string
  material: string
  side: string
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  level: string
  physical: boolean
  proof: string
  detail: string
  explode: Vector
}
function faces(q: Probe) {
  const rows: Face[] = []
  for (const { a, index, n } of q.points)
    for (let i = 0; i < n; i += 3) {
      const vertex = (k: number) => new Vector3().fromArray(a, (index ? at(index, i + k) : i + k) * 3)
      const triangle: Face['triangle'] = [vertex(0), vertex(1), vertex(2)]
      rows.push({ triangle, box: new Box3().setFromPoints(triangle) })
    }
  return rows
}
export function crossing(left: Probe, right: Probe): Vector | null {
  if (!axes.every((i) => left.low[i] < right.high[i] - 0.0001 && right.low[i] < left.high[i] - 0.0001))
    return null
  if (left.count > right.count) return crossing(right, left)
  if (!right.tree) right.tree = tree(faces(right))
  let cut: Vector | undefined
  for (const f of faces(left)) {
    visit(right.tree, f, (at) => {
      cut ??= at
    })
    if (cut) return cut
  }
  return null
}
const v3 = (a: Vector, b: Vector, fn: (a: number, b: number) => number) =>
  mapVector(a, (x, i) => round(fn(x, b[i]), 6))
export async function fitShell<P extends { id: string; w: number; h: number }>(
  { a, manifest }: ShellInput<P>,
  skin: Buffer,
  m: unknown,
) {
  const dimensions = vector(manifest.dimensions)
  const r = shellReport.parse(m)
  need(r.basis === manifest.basis && sha(skin) === r.hash, '外观帧与清单的版本不同')
  const summary = await inspectModel(skin)
  need(summary.triangles <= 1100000 && skin.length <= maxBytes, '单帧外观几何超过可复验大小')
  const raw = await readGLB(a.bytes),
    src = await readGLB(skin)
  const index = (arr: Node[]) => new Map(arr.map((n) => [n.getName(), n]))
  const originals = index(raw.scene.listChildren()),
    nodes = index(src.scene.listChildren())
  need(
    nodes.size === r.parts.length &&
      nodes.size === src.root.listNodes().length &&
      new Set(r.parts.map((p) => p.id)).size === nodes.size,
    '整条外观件必须全部为可识别的单层装配节点',
  )
  const output = new Document().setLogger(new Logger(Logger.Verbosity.ERROR))
  const root = output.getRoot(),
    scene = output.createScene('PartScope · approved donor layout with inferred exterior')
  root.setDefaultScene(scene)
  const keep = a.parts.filter((p) => !nodes.has(p.id)),
    parts: (P | Exterior)[] = [...keep]
  const front = originals.has('tr5g-front-gold') && a.parts.find((p) => p.id === 'tr5g-front-gold')
  need(
    front && originals.has('EDGE') && originals.has('DNR_PCB') && a.receipt.contacts === 288,
    '缺少已检验的裸板或卡边',
  )
  const kept = new Map(keep.map((p) => [p.id, dataFor(originals.get(p.id), dimensions)]))
  const cuts: string[] = [],
    fitted: Probe[] = [],
    target = new Set(manifest.photos.filter((q) => q.group === 'target').map((q) => q.id))
  for (const q of r.parts) {
    need(target.has(q.source), '金色外观每件需关联目标产品照片 ' + q.id)
    const node = requireValue(nodes.get(q.id), '缺少外观节点 ' + q.id)
    need(
      !originals.has(q.id) || ['tr5g-crystal', 'tr5g-front-gold'].includes(q.id),
      '不得替换已锁定的原始装配件',
    )
    const obj = dataFor(node, dimensions)
    const [x, y, z] = v3(obj.low, obj.high, (a, b) => (a + b) / 2),
      [w, h, d] = v3(obj.low, obj.high, (a, b) => b - a)
    need(
      [x, y, z, w, h, d].every(Number.isFinite) &&
        Math.min(w, h, d) > 0.0005 &&
        obj.low[0] >= -0.06 &&
        obj.high[0] <= dimensions[0] + 0.06 &&
        obj.low[1] >= -0.2 &&
        obj.high[1] <= dimensions[1] - 3.95 &&
        obj.low[2] >= -dimensions[2] / 2 - 0.18 &&
        obj.high[2] <= dimensions[2] / 2 + 0.18,
      '外观越过板耳、总高、厚度或插接保留区 ' + q.id + ' ' + JSON.stringify([obj.low, obj.high]),
    )
    need(
      node
        .getMesh()
        ?.listPrimitives()
        .every((p) => p.getMaterial() && p.getAttribute('NORMAL')),
      '需可着色的表面和法线 ' + q.id,
    )
    if (q.kind === 'spreader') {
      need(
        w > front.w * 0.92 && h > front.h * 0.8 && d > 0.2 && obj.count > 70,
        '需有厚度及实物轮廓的装甲 ' + q.id,
      )
      if (q.side === 'back') need(obj.high[2] < -0.55 && q.explode[2] < -4, '背壳必须向背侧分离')
    }
    if (q.id === 'tr5g-front-gold')
      need(
        q.side === 'front' && q.kind === 'spreader' && z > 0 && q.explode[2] > 4,
        '正面装甲必须按原方向分离',
      )
    if (q.id === 'tr5g-crystal')
      need(q.kind === 'guard' && obj.count > 60 && w > 40 && h > 1, '需保留实体切面导光件')
    for (const item of [...kept.values(), ...fitted]) {
      const cut = crossing(obj, item)
      if (cut) cuts.push(q.id + ' / ' + item.id + ' @ ' + cut.join(','))
    }
    fitted.push(obj)
    parts.push({
      id: q.id,
      name: q.name,
      kind: q.kind,
      role: 'exterior-' + q.kind,
      material: q.material,
      side: q.side,
      x,
      y,
      z,
      w,
      h,
      d,
      level: 'inferred',
      physical: true,
      proof: q.source,
      detail: q.detail,
      explode: q.explode,
    })
    node.setExtras({ partscopeId: q.id, level: 'inferred', source: q.source })
  }
  need(!cuts.length, '外壳实体相交 ' + cuts.slice(0, 6).join('；'))
  if (r.final)
    need(
      r.parts.some((q) => q.side === 'back' && q.kind === 'spreader') &&
        r.parts.some((q) => q.side === 'back' && q.kind === 'label'),
      '最终合装需有后壳和实拍可见的背面标贴',
    )
  for (const [file, list] of [
    [raw, keep.map((p) => requireValue(originals.get(p.id), 'Missing baseline part'))],
    [src, [...nodes.values()]],
  ] as const) {
    for (const ext of file.root.listExtensionsUsed())
      output
        .createExtension(ext.constructor as new (doc: Document) => typeof ext)
        .setRequired(ext.isRequired())
    const copies = copyToDocument(output, file.doc, [...list])
    for (const node of list) {
      const copy = copies.get(node)
      need(copy instanceof Node, 'Missing shell node')
      scene.addChild(copy)
    }
  }
  scene.setExtras({
    scope: 'inferred-layout-only',
    partial: true,
    level: 'inferred',
    base: manifest.model,
    basis: r.basis,
  })
  await output.transform(unpartition())
  const bytes = await writeAssembly(output)
  const full = await inspectModel(bytes)
  const dst = await readGLB(bytes),
    all = index(dst.scene.listChildren())
  need(all.size === parts.length, '合成后实体数量和清单不符')
  for (const p of keep) match(all.get(p.id), originals.get(p.id))
  for (const node of nodes.values()) match(all.get(node.getName()), node)
  const receipt = {
    base: manifest.model,
    asset: sha(bytes),
    shell: r.hash,
    parts: parts.length,
    kept: keep.length,
    fitted: fitted.length,
    contacts: a.receipt.contacts,
    locks: a.metrics.locked,
    triangles: full.triangles,
    conflicts: cuts,
    limits: r.limits,
    manifest: hash(r),
  }
  return { parts, bytes, receipt, report: r }
}
