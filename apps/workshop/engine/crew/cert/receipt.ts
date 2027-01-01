import { z } from 'zod'
import { surveySchema, supplySchema } from './contract.ts'
import { verificationData } from './evidence.ts'
import type { Ledger } from './contract.ts'
import type { References } from './evidence.ts'
import type { Project, InspectedModel } from '../../project-types.ts'
import type { Library } from '../../library.ts'
import { hash, sha, need } from '../../util.ts'
import { verifyStorage } from '../../library.ts'
import { placementChecks } from '../../assembly.ts'
import { assessModel, inspectModel } from '../../glb.ts'
import { validFit, bindFit } from '../../fit-record.ts'
import { checkFit } from '../../samples/clearance.ts'
import { stockProblems, placements } from '../../stock/bindings.ts'
import { boundBoard, evidenceKey } from '../geometry/evidence.ts'
import { requireCoverage } from '../coverage.ts'
import { measuredZones } from '../review/measure.ts'
import { geometry, inventory, optics, printing } from './mesh.ts'
import { probeScene, detailProbes, apertureTests, sweepFan } from './probes.ts'
import { activeRecords, resolveReceipt } from './evidence.ts'
import { measureBoreAxes } from './frame.ts'
import { positioningPins, checkMounted, waistTest } from './locators.ts'
import { ledgerSchema, proofFormat, spec, blocked, collected } from './contract.ts'

const n = z.number(),
  s = z.string(),
  b = z.boolean(),
  vec = z.tuple([n, n, n])
const inspected = z.looseObject({
  version: s,
  size: vec,
  center: vec,
  vertices: n,
  triangles: n,
  normalMissing: n,
  noPBR: n,
  images: n,
  validator: s,
  messages: z.array(s),
  meshNodes: z.array(
    z.object({ index: n, chain: z.array(z.object({ name: s, idx: n })), min: vec, max: vec }),
  ),
  materials: z.array(z.object({ name: s, metal: n, rough: n, normal: b, ao: b, pbr: b, base: b, unlit: b })),
})
const retained = z.object({
  ledger: ledgerSchema,
  refs: z.object({ survey: surveySchema, supply: supplySchema, verification: verificationData }),
  frame: z.object({ asset: s, rev: n, seq: n, job: s, source: s }),
  measures: z.looseObject({
    metrics: z
      .object({
        located: n,
        library: n,
        parts: n,
        sourceBoxes: n,
        zones: n,
        verifiedTriangles: n,
        samples: n,
        printed: n,
        presets: n,
        interference: n,
        surveys: n,
        remedies: n,
        bores: n,
      })
      .loose(),
    fit: z.looseObject({
      cardFrame: z.object({}).loose(),
      intersections: z.array(z.unknown()),
      passages: z.array(z.looseObject({ failed: z.array(z.unknown()) })),
    }),
    axes: z.looseObject({ count: n, rays: n, walls: s }),
    sites: z.looseObject({
      bindings: n,
      count: n,
      links: z.array(
        z.looseObject({ instance: s, owner: s, point: s, source: s, kind: s, tag: s.optional() }),
      ),
      missing: z.array(z.unknown()),
    }),
    stock: z.looseObject({ counts: z.record(s, n) }),
    print: z.looseObject({ table: s, image: s, order: s }),
    sweeps: z.array(z.looseObject({ cells: n, triangles: n })),
    interfaces: z.looseObject({ display: n, edge: n, supply: n }),
    zones: z.looseObject({ blocked: n, tested: n }),
  }),
})
function authority(doc: Project) {
  const { id, category, identity, board, sources, align, bom, facts, stock, model, profile } = doc
  need(model, 'Missing model')
  return hash({
    id,
    category,
    identity,
    board,
    sources,
    align,
    bom,
    facts,
    stock,
    profile,
    policy: [doc.dispositions, doc.exceptions, doc.zoneNote],
    proof: model.proof,
    bytes: model.bytes,
    asset: model.hash,
    meta: model.data,
    summary: model.summary,
    samples: model.stock,
  })
}
function placementLock(lib: Library, doc: Project, entries: ReturnType<typeof resolveReceipt>['entries']) {
  const got = placements(lib, doc)
  const index = new Map(got.map((r) => [r.instance, r]))
  need(index.size === got.length && got.length === entries.length, '公共件锁定实例缺失或重复')
  for (const q of entries) {
    const r = index.get(q.instance)
    need(
      r &&
        r.key === q.key &&
        r.owner === q.owner &&
        r.side === q.side &&
        r.flip === q.flip &&
        r.note === q.note &&
        Math.hypot(r.x - q.x, r.y - q.y, r.z - q.z) < 0.000002 &&
        Math.abs(((r.angle - q.angle + 540) % 360) - 180) < 0.00002,
      '方向、翻转和位置不符合绑定的库件 ' + q.instance,
    )
    index.delete(q.instance)
  }
}
function core(lib: Library, doc: Project, ledger: Ledger, refs: References, meta: InspectedModel) {
  need(
    doc.model &&
      doc.model.hash === ledger.asset &&
      doc.model.proof === ledger.proof &&
      ledger.proof === evidenceKey(doc),
    '装配与入场依据不一致',
  )
  need(!doc.factory && !doc.model.geometry && !doc.model.panel, '其他配方或车间已锁定该实体')
  need(hash(meta) === hash(lib.data(doc.model.data)), '交付模型的几何复测摘要已变化')
  activeRecords(lib, doc, refs)
  const declaration = resolveReceipt(doc, ledger, refs, meta)
  need(hash(declaration.bom) === hash(doc.bom), '实物配准、包络或禁区与当前装配清单不同')
  requireCoverage(doc, meta)
  const assessment = assessModel(doc, meta)
  need(
    !assessment.errors.length,
    assessment.errors
      .slice(0, 8)
      .map((q) => q.message)
      .join('、'),
  )
  placementLock(lib, doc, declaration.entries)
  const faults = stockProblems(lib, doc)
  need(!faults.length, '公共模型版本失效 ' + faults.slice(0, 5).join('、'))
  return declaration
}
export async function measureCard(
  lib: Library,
  doc: Project,
  ledger: Ledger,
  refs: References,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  need(doc.model, 'Missing model')
  const bytes = lib.get(doc.model.hash)
  need(sha(bytes) === ledger.asset && bytes.length === doc.model.bytes, '几何原件、字节数或版本变化')
  const meta = await inspectModel(bytes),
    declaration = core(lib, doc, ledger, refs, meta)
  const { width, height, depth } = doc.identity
  const scene = geometry(bytes, ledger, [width, height, depth], declaration.bores)
  const { model } = scene,
    bom = doc.bom
  const reader = probeScene(model, ledger)
  const axes = measureBoreAxes(reader, ledger)
  const { report, ...stock } = await inventory(lib, doc, ledger, bytes, scene)
  signal?.throwIfAborted()
  const print = await printing(lib, doc, ledger, bytes, scene)
  const locators = positioningPins(reader, ledger)
  const waist = waistTest(reader, ledger)
  const fit = {
    ...checkMounted(checkFit(model, bom), locators),
    cardFrame: declaration.frame,
    ...(waist ? { waist } : {}),
  }
  const conflicts = fit.intersections.map(([a, b, n]) => a + ' × ' + b + ' (' + n + ')')
  const bores = fit.passages
    .filter((v) => v.failed.length)
    .map((q) => q.zone + ' ' + q.failed.map((p) => p[0]).join('/'))
  need(
    !conflicts.length && !bores.length,
    '装配穿插 ' +
      conflicts.length +
      ' 处 ' +
      conflicts.slice(0, 9).join('、') +
      '。堵孔 ' +
      bores.length +
      ' 处 ' +
      bores.slice(0, 6).join('、'),
  )
  const fitted = { ...doc, model: { ...doc.model } }
  bindFit(fitted, fit)
  const positions = placementChecks(fitted, boundBoard(lib, doc), 250, declaration.frame)
  need(
    !positions.errors.length,
    positions.errors
      .slice(0, 8)
      .map((t) => t.message)
      .join('、'),
  )
  const zones = measuredZones(fitted, model.places)
  need(!zones.issues.length, zones.issues.slice(0, 8).join('、'))
  const sites = detailProbes(reader, declaration, ledger)
  collected(sites.missing)
  const interfaces = apertureTests(reader, ledger)
  need(
    new Set(ledger.rotors.map((q) => q.owner)).size === 2 &&
      ledger.rotors.every((r) => /^axial-[01]$/.test(r.owner)),
    '必须分别校验两枚叶轮',
  )
  const sweeps = ledger.rotors.map((r) => {
    signal?.throwIfAborted()
    return sweepFan(reader, r)
  })
  const metrics = {
    parts: bom.parts.length,
    zones: bom.zones.length,
    sourceBoxes: bom.parts.length,
    bores: fit.passages.length,
    surveys: refs.survey.parts.length,
    verifiedTriangles: meta.triangles,
    stockTriangles: stock.verifiedTriangles,
    library: report.instances,
    located: sites.bindings,
    samples: report.samples,
    types: stock.types,
    contacts: stock.contacts,
    printed: print.count,
    presets: ledger.pins.length,
    rays: reader.rays + zones.metrics.rays,
    rotors: sweeps.length,
    interference: fit.intersections.length,
    candidates: fit.candidates,
    materials: scene.styles,
    remedies: declaration.remedies.length,
  }
  return {
    metrics,
    physical: scene.physical,
    fit,
    print,
    stock,
    interfaces,
    zones: zones.metrics,
    sites,
    sweeps,
    axes,
  }
}
export function seal(
  doc: Project,
  ledger: Ledger,
  refs: References,
  measures: Awaited<ReturnType<typeof measureCard>>,
  frame: ReturnType<typeof import('./transfer.ts').frameCheck>,
) {
  const body = { schema: proofFormat, authority: authority(doc), frame, ledger, refs, measures }
  return { ...body, digest: hash(body) }
}
function established(lib: Library, doc: Project, bound: boolean) {
  const ref = doc.model?.cell
  need(doc.model && ref && lib.present(ref), '缺少显卡车间静态模型复验收据')
  const header = z.looseObject({ digest: s, schema: s, authority: s }).safeParse(lib.data(ref))
  need(header.success, '显卡实物、资料、库件、禁区或模型已更新')
  const { digest, ...body } = header.data
  need(
    body.schema === proofFormat && digest === hash(body) && body.authority === authority(doc),
    '显卡实物、资料、库件、禁区或模型已更新',
  )
  const receipt = retained.safeParse(body).data
  need(receipt, '交付清单的结构不一致')
  const { ledger, refs, measures, frame } = receipt
  need(hash(ledger) === hash(body.ledger), '交付清单的结构不一致')
  const rule = spec(doc.id)
  const { metrics, fit, sites, stock, print, sweeps, interfaces, zones } = measures
  const { report } = doc.model.clearance || {}
  need(
    ledger.rev > 0 &&
      frame.rev === ledger.rev &&
      frame.asset === ledger.asset &&
      frame.seq > 0 &&
      frame.job &&
      frame.source === ledger.source,
    '最终静态帧和交付核验不符',
  )
  const details = core(lib, doc, ledger, refs, inspected.parse(lib.data(doc.model.data)))
  need(
    fit.cardFrame &&
      hash(fit.cardFrame) === hash(details.frame) &&
      measures.axes?.count === details.bores.length &&
      measures.axes.rays === details.bores.length * 16 &&
      /^[a-f0-9]{64}$/.test(measures.axes.walls),
    '缺少正背面同轴配准、实测孔壁或整卡基准已过期，请重放装配复验',
  )
  const centres = new Map(details.anchors.map((q) => [q.id, q])),
    surfaces = new Map(details.details.map((q) => [q.id, q]))
  need(
    metrics.located === metrics.library &&
      sites.bindings === ledger.stock.length &&
      sites.links?.length === ledger.stock.length &&
      sites.missing?.length === 0 &&
      sites.links.every((link, i) => {
        const target = ledger.stock[i]
        const point = (link.kind === 'centre' ? centres : surfaces).get(link.point)
        return (
          !!target &&
          link.instance === target.instance &&
          link.owner === target.owner &&
          !!point &&
          point.owner === target.owner &&
          point.source === link.source &&
          (link.kind === 'centre' ||
            (link.kind === 'surface' && link.tag?.startsWith('PSC/' + target.instance + '/')))
        )
      }),
    '显卡车间收据缺少逐实例实拍定位或已过时，请在原工位重放独立装配检验',
  )
  need(
    metrics.parts === doc.bom.parts.length &&
      metrics.sourceBoxes === metrics.parts &&
      metrics.zones === doc.bom.zones.length &&
      metrics.verifiedTriangles === doc.model.summary.triangles &&
      metrics.library === doc.stock?.count &&
      metrics.samples === doc.model.stock?.samples &&
      metrics.printed === ledger.ink.length &&
      metrics.printed >= rule.print &&
      metrics.presets >= rule.focus &&
      metrics.interference === 0 &&
      details.details.length === sites.count &&
      metrics.surveys === metrics.parts + sites.count &&
      metrics.remedies === refs.survey.missing.length &&
      metrics.bores >= rule.bores,
    '收据未涵盖所有实体、实物测点和字层',
  )
  for (const [k, n] of Object.entries(rule.required)) need(stock.counts[k] === n, '收据缺少锁定件 ' + k)
  need(
    !fit.intersections.length &&
      fit.passages.length === metrics.bores &&
      fit.passages.every((v) => !v.failed.length) &&
      !zones.blocked &&
      zones.tested > 0 &&
      interfaces.display === (doc.id === 'pro6000' ? 80 : 98) &&
      interfaces.edge === 164 &&
      interfaces.supply === 16 &&
      sweeps.length === 2 &&
      sweeps.every((r) => r.cells && r.triangles),
    '接口、孔位、动态净空或干涉复验失效',
  )
  const optical = optics(lib, doc, ledger)
  need(
    print.table === optical.table && print.image === optical.book.image && print.order === optical.order,
    '光学证据或转印稿已更新',
  )
  need(lib.present(doc.model.hash), '交付 GLB 原件丢失')
  if (bound) need(report && hash(validFit(doc)) === hash(fit), '装配净空凭据已失效')
  return receipt
}
export function certIssues(lib: Library, doc: Project) {
  try {
    established(lib, doc, true)
    return []
  } catch (e) {
    return blocked(e).issues
  }
}
export async function verifyCellReceipt(lib: Library, doc: Project) {
  try {
    const row = established(lib, doc, !!doc.model?.clearance)
    need(!verifyStorage(lib, doc).length, '原始证据、标准件或装配原件发生变化')
    const result = await measureCard(lib, doc, row.ledger, row.refs)
    need(hash(result) === hash(row.measures), '复算的实物、干涉、动态净空或图形证据与收据不同')
    return { ok: true, issues: [], metrics: result.metrics, fit: result.fit }
  } catch (e) {
    return blocked(e)
  }
}
