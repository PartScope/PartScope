import { inputs } from '../geometry/contract.ts'
import { appearanceSchema } from './optics.ts'
import { z } from 'zod'
import type { JobContext } from '../types.ts'
import type { Project, InspectedModel } from '../../project-types.ts'
// One path for the first measured draft, agent edits and the review copy.
import type { Library } from '../../library.ts'
import { assemble } from './assembly.ts'
import { inspectModel } from '../../glb.ts'
import { beginStream, liveFrame, endStream, fromBOM } from '../../live.ts'
import { renderSheet } from '../../stock/preview.ts'
import { need, now } from '../../util.ts'
import { assess, synopsis } from './standard.ts'
import { physicalIndex } from './fitment.ts'

const cache = (id: string) => 'crew/geometry/1/' + id
export function recipeOf(lib: Library, id: string) {
  const r = draftSchema().parse(lib.cache(cache(id)) ?? {})
  return {
    schema: 'PartScope/crew-draft/1',
    zones: r.zones || [],
    choices: r.choices || [],
    groups: r.groups || [],
    appearance: r.appearance || [],
    updated: r.updated,
  }
}
export function saveRecipe(ctx: JobContext, r: GeometryRecipe) {
  ctx.valid()
  r.updated = now()
  ctx.lib.cache(cache(ctx.id), r)
  ctx.dirty = true
}
export function gaps(doc: Project) {
  const usable = doc.sources.filter((s) => !s.quarantine && s.format === 'image')
  const views = new Set(usable.map((s) => s.view)),
    warnings: { code: string; message: string }[] = []
  const add = (code: string, message: string) => warnings.push({ code, message })
  if (!views.has('back')) add('back', '缺背面实拍，未见部分不能按同版确认')
  if (!views.has('bare') && ['board', 'gpu', 'ssd', 'ram'].includes(doc.category))
    add('bare', '缺少裸板实拍，遮挡区及内部配置待核')
  const faces = new Set(Object.values(doc.align || {}).map((a) => a.side))
  if (faces.size < 2)
    add('registration', faces.size ? '按单面配准，另一面的定位待核' : '尚无可用的实拍配准，按名义包络制作')
  if (!doc.identity.basis || /估算|估计|名义|推定|未核/.test(doc.identity.dimensionNote))
    add('size', '外形含名义尺寸或估测值，详见尺寸说明')
  if (doc.board?.mode !== 'bound' && doc.category === 'board')
    add('routing', '未绑定同版点位图，不据此指定铜线和切换器位置')
  const pending = doc.facts.filter((s) => !['accepted', 'rejected'].includes(s.status))
  if (pending.length) add('facts', pending.length + ' 条规格尚待复核')
  return warnings
}
export function checkModel(doc: Project, meta: InspectedModel) {
  need(meta?.triangles > 0 && meta.meshNodes?.length, '没有可见的三角面，无法生成交付')
  const axes = ['width', 'height', 'depth'] as const
  for (const [i, k] of axes.entries()) {
    const span = meta.size[i]!,
      nominal = doc.identity[k]
    need(
      Number.isFinite(span) && span >= 0 && (!nominal || span < nominal * 10),
      '模型尺寸异常，请复核毫米单位和方向',
    )
  }
  const ratios = axes.map((k, i) => meta.size[i]! / doc.identity[k])
  need(
    ratios.some((q) => q > 0.1),
    '成品小于标称尺寸一个数量级，请核对单位',
  )
}
export async function preview(ctx: JobContext, label = '实拍定位 · 初步装配', image = false) {
  const { lib, id, signal } = ctx
  const { doc, rev } = ctx.read()
  const r = recipeOf(lib, id)
  const { width: w, height: h, depth: d } = doc.identity
  const empty = !doc.bom.parts.some((p) => p.physical !== false)
  if (empty)
    need(
      w && h && d && doc.sources.some((s) => s.format === 'image' && !s.quarantine),
      '需要外形尺寸和至少一张实物参考图',
    )
  // Never write an estimated box to the measured parts list.
  const draft: Project = empty
    ? {
        ...doc,
        bom: {
          ...doc.bom,
          parts: [
            {
              id: 'nominal-envelope',
              parent: '',
              ref: '',
              marking: '',
              detail: '',
              role: '',
              angle: 0,
              hotspot: false,
              physical: true,
              proof: '',
              explode: [0, 0, 0],
              kind: 'base',
              name: '名义外形 · 待标注',
              level: 'inferred',
              material: 'other',
              side: 'front',
              x: w / 2,
              y: h / 2,
              z: 0,
              w,
              h,
              d,
              description: '只显示包络尺寸，未确认单件轮廓。',
            },
          ],
        },
      }
    : doc
  const {
    bytes,
    parts,
    library,
    defined,
    estimated,
    warnings: items,
    auto = [],
  } = await assemble(lib, draft, { ...r, signal })
  ctx.valid()
  const meta = await inspectModel(bytes)
  checkModel(doc, meta)
  const { meshNodes, ...summary } = meta
  const { job } = beginStream(lib, id, label, { resume: true, workflow: 4 })
  try {
    const index = physicalIndex(meta, bytes)
    const standard = assess(doc, { parts, index })
    const frame = await liveFrame(lib, id, job, bytes, {
      label,
      parts,
      guard: ctx.valid,
      summary,
      standard: synopsis(standard),
    })
    ctx.valid()
    endStream(lib, id, job, false, label)
    const warnings = gaps(doc)
    if (estimated)
      warnings.unshift({ code: 'outline', message: estimated + ' 件沿用标注轮廓，尚未细化到实物级别' })
    warnings.push(...items.filter((w) => w.code !== 'estimated_shape'))
    const unresolved = parts.filter((p) => p.level === 'inferred' || p.level === 'unknown').length
    if (unresolved) warnings.push({ code: 'inference', message: unresolved + ' 件包含推定值，详见分件记录' })
    if (empty) warnings.unshift({ code: 'envelope', message: '仅名义外形，尚未定位实物零件' })
    const metrics = {
      parts: parts.length,
      auto,
      library,
      defined,
      estimated,
      triangles: meta.triangles,
      seq: frame.seq,
      level: estimated || empty || !Object.keys(doc.align).length ? 'L1' : 'L2',
      warnings,
      asset: frame.model.hash,
    }
    ctx.lastFrame = {
      ...metrics,
      standard,
      rev,
      bytes,
      meta,
      parts,
      summary: { ...summary, nodes: meshNodes.length },
    }
    ctx.lastIndex = index
    ctx.dirty = false
    ctx.event({
      type: 'frame',
      label,
      seq: frame.seq,
      parts: parts.length,
      hash: frame.model.hash,
      level: metrics.level,
    })
    return {
      ...metrics,
      standard: synopsis(standard),
      warnings: warnings.slice(0, 16),
      ...(image ? { image: await renderSheet(bytes, 'sheet', { assembly: true }) } : {}),
    }
  } catch (e) {
    try {
      endStream(lib, id, job, true, '保留上一份有效装配')
    } catch {}
    throw e
  }
}
export async function saveModel(ctx: JobContext) {
  if (!ctx.lastFrame || ctx.dirty) await preview(ctx, '公共件与实测外形 · 合装')
  need(ctx.lastFrame, 'No valid model preview')
  const { bytes, meta, summary, parts, rev, standard, ...fields } = ctx.lastFrame
  const metrics = { ...fields, standard: synopsis(standard) }

  const { lib, id } = ctx,
    { doc } = ctx.read()
  ctx.valid()
  need(!doc.approval && !doc.sandbox, '已签核模型不可覆盖')
  if (ctx.agentIssue) metrics.warnings.push(ctx.agentIssue)
  // Live frames expire independently. Always archive the GLB, but keep
  // existing comparisons when the geometry is unchanged.
  const asset = lib.put(bytes),
    components = fromBOM(parts)
  const changed = asset !== doc.model?.hash
  doc.model = {
    name: id + '.glb',
    workflow: 4,
    revision: changed ? rev + 1 : doc.model?.revision,
    hash: asset,
    data: lib.putJSON(meta),
    summary,
    bytes: bytes.length,
    components,
    assembly: { ...metrics, asset, at: now() },
  }
  if (changed) doc.comparisons = {}
  const out = lib.commit(doc, rev, '检入四步工坊装配 · ' + parts.length + ' 件')
  ctx.event({ type: 'revision', rev: out.rev, label: out.note })
  return {
    ok: true,
    metrics: { ...metrics, warnings: metrics.warnings.slice(0, 36) },
    message:
      '已装配 ' +
      parts.length +
      ' 件，公共件 ' +
      metrics.library +
      '，精细定义 ' +
      metrics.defined +
      '，基础外形 ' +
      metrics.estimated,
  }
}

function draftSchema() {
  return z.object({
    choices: z.array(z.object({ item: inputs.geometry_lock.shape.items.element })).optional(),
    groups: z.array(inputs.geometry_define.shape.groups.element).optional(),
    zones: z
      .array(
        z.object({
          id: z.string(),
          box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
          hash: z.string(),
          source: z.string().optional(),
        }),
      )
      .optional(),
    appearance: z.array(appearanceSchema).optional(),
    updated: z.string().optional(),
  })
}
export type GeometryRecipe = ReturnType<typeof recipeOf>
