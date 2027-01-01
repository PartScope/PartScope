import type { DonorPlan, DonorOriginal, DonorStock } from './model-plan.ts'
import { mapVector, at } from '../../coordinates.ts'
// The target replay and this purpose-limited overlay are separate scenes
// until the final independent preview. No placement is sent to project.edit.
import { Document, Logger, Node } from '@gltf-transform/core'
import { copyToDocument, unpartition } from '@gltf-transform/functions'
import { need, requireValue, hash } from '../../util.ts'
import { readGLB } from '../../stock/shape.ts'
import { renderSheet } from '../../stock/preview.ts'
import { inspectModel } from '../../glb.ts'
import { build, writeAssembly } from '../geometry/build.ts'
import { donorPlan } from './model-plan.ts'
import { gaugeDonor } from './model-gauge.ts'

async function layer(plan: DonorPlan, signal?: AbortSignal) {
  const {
    frame: {
      size: [width, height, depth],
    },
    raw,
    locks,
    rows,
    models,
  } = plan
  const doc = {
    identity: { width, height, depth },
    bom: { parts: raw, zones: [], exemptions: [] },
    stock: { locks, placements: 'in-memory-reference-cells' },
  }
  const lib = {
    data: (key: string) => requireValue(key === doc.stock.placements && rows, '参照定位锁不一致'),
    get: (k: string) => Buffer.from(requireValue(models.get(k), '参照模型文件缺失')),
  }
  return build(lib, doc, plan, raw, signal)
}
async function join(original: Buffer, overlay: Buffer, plan: DonorPlan) {
  const out = new Document().setLogger(new Logger(Logger.Verbosity.ERROR))
  const root = out.getRoot(),
    scene = out.createScene('PartScope layout reference')
  root.setDefaultScene(scene)
  const replacement = new Set(plan.raw.map((p) => p.id))
  const added = new Map<string, Node>()
  for (const [isOverlay, buffer] of [
    [false, original],
    [true, overlay],
  ] as const) {
    const source = await readGLB(buffer)
    for (const ext of source.root.listExtensionsUsed())
      out.createExtension(ext.constructor as new (doc: Document) => typeof ext).setRequired(ext.isRequired())
    const nodes = source.scene.listChildren().filter((n) => isOverlay || !replacement.has(n.getName()))
    const copies = copyToDocument(out, source.doc, nodes)
    for (const node of nodes) {
      const id = node.getName(),
        copy = copies.get(node)
      need(copy instanceof Node && !added.has(id) && replacement.has(id) === isOverlay, '节点归属冲突 ' + id)
      added.set(id, copy)
    }
  }
  scene.setExtras({
    schema: 'PartScope/donor-scene/1',
    partial: true,
    scope: 'inferred-layout-only',
    level: 'inferred',
    annotation: plan.ref.annotation,
    stock: plan.ref.stock,
    hash: plan.ref.hash,
    source: plan.ref.id,
  })
  for (const p of plan.parts) {
    const n = requireValue(added.get(p.id), '实体未装配 ' + p.id)
    if (replacement.has(p.id)) n.setExtras({ ...n.getExtras(), source: p.source, level: 'inferred' })
    scene.addChild(n)
  }
  await out.transform(unpartition())
  const bytes = await writeAssembly(out)
  need(bytes.length < 96 * 1024 * 1024, '参照帧超出预览容量')
  return bytes
}

export async function composeDonor(
  original: DonorOriginal,
  stock: DonorStock,
  gap = 16,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  const plan = donorPlan(original.bp, stock, gap)
  const extra = await layer(plan, signal)
  signal?.throwIfAborted()
  const bytes = await join(original.bytes, extra, plan)
  const summary = await inspectModel(bytes)
  signal?.throwIfAborted()
  const report = await gaugeDonor(bytes, original, plan, signal)
  const receipt = {
    ...report,
    scope: 'inferred-layout-only',
    proof: hash(report),
    sources: [plan.ref.id],
    partsDigest: hash(plan.parts),
    bytes: bytes.length,
    triangles: summary.triangles,
  }
  return { bytes, parts: plan.parts, receipt }
}

export type DonorAssembly = Awaited<ReturnType<typeof composeDonor>>
export async function donorPicture(
  assembly: { parts: { id: string; explode: number[] }[]; bytes: Buffer },
  view = 'back',
) {
  if (view === 'back' || view === 'front')
    return renderSheet(assembly.bytes, view === 'back' ? 'bottom' : 'top', { assembly: true })
  need(view === 'explode', '参照工位只提供正面、背面和分离预览')
  const { doc, scene } = await readGLB(assembly.bytes),
    items = new Map(assembly.parts.map((p) => [p.id, p]))
  for (const node of scene.listChildren()) {
    const t = node.getTranslation(),
      offset = requireValue(items.get(node.getName()), 'Missing component').explode
    node.setTranslation(mapVector(t, (v, i) => v + at(offset, i) * (i === 1 ? -0.001 : 0.001)))
  }
  const spread = await writeAssembly(doc)
  return renderSheet(spread, 'rear', { assembly: true })
}
