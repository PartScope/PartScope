import type { GeometryInputs, GeometryItem } from '../geometry/contract.ts'
import type { GeometryRecipe } from './render.ts'
import type { Project, AutoMatch } from '../../project-types.ts'
import type { JobContext } from '../types.ts'
import { z } from 'zod'
import { need } from '../../util.ts'
import { catalog, compatibleSize } from '../../stock/registry.ts'
import { toolsFor } from '../../stock/tools.ts'
import { inputs } from '../geometry/contract.ts'
import { labels } from '../geometry/index.ts'
import { photo, scan, projection, sourceOf, sites, annotate, disposition } from '../geometry/evidence.ts'
import { candidates } from '../geometry/stock.ts'
import { recipeOf, saveRecipe, preview, gaps } from './render.ts'
import { boreSamples } from './bores.ts'
import { currentPlan } from './workbook.ts'
import { opticalTools } from './optics.ts'

export function snapshot(ctx: JobContext) {
  if (!ctx.id) return { query: ctx.order.query, action: '先用 crew_identify 登记本次要采集的型号' }
  const { doc, rev } = ctx.read()
  const { identity, bom, align, category } = doc
  const photos = doc.sources.filter((s) => s.format === 'image' && !s.quarantine)
  const r = recipeOf(ctx.lib, ctx.id)
  return {
    rev,
    identity,
    category,
    views: [...new Set(photos.map((q) => q.view))],
    sources: doc.sources.length,
    originals: photos.length,
    accepted: doc.facts.filter((f) => f.status === 'accepted').length,
    registrations: Object.entries(align).map(([source, a]) => ({ source, side: a.side, rms: a.rms })),
    parts: bom.parts.length,
    zones: bom.zones.length,
    choices: r.choices.length,
    groups: r.groups.length,
    missing: gaps(doc),
    lastModel: doc.model?.assembly?.level,
  }
}
function sets(ctx: JobContext) {
  const { tool } = ctx
  tool(
    'geometry_sets',
    '按类型和尺寸统计尚未细化的实物。每组提供编号、形状范围与已用公件，方便 geometry_define 的 also 和公共件批量绑定。',
    z.strictObject({
      kind: z.string().max(32).optional(),
      remaining: z.boolean().default(true),
      offset: z.number().int().min(0).default(0),
      limit: z.number().int().min(1).max(160).default(70),
    }),
    (p) => {
      const { doc } = ctx.read(),
        r = recipeOf(ctx.lib, ctx.id)
      const used = new Set([
        ...r.groups.filter((g) => g.segments?.some((s) => s.type !== 'text')).map((g) => g.owner),
        ...r.choices.filter((q) => q.item.mode === 'library').map((q) => q.item.owner),
        ...(ctx.lastFrame?.auto || doc.model?.assembly?.auto || []).map((q) => q.owner),
      ])
      const counts: Record<string, number> = {},
        sub = new Map<
          string,
          { kind: string; name?: string; side: string; material: string; roundedMM: number[]; ids: string[] }
        >()
      for (const t of doc.bom.parts) {
        if (t.physical === false || (p.remaining && used.has(t.id))) continue
        counts[t.kind] = (counts[t.kind] || 0) + 1
        if (p.kind && p.kind !== t.kind) continue
        const dims = [t.w, t.h, t.d].map((n) => Math.round(n * 10) / 10)
        const name = t.name
          .replace(/\s+\d+$/u, '')
          .split(' · ')
          .at(-1)
        const key = JSON.stringify([name, t.kind, t.side, t.material, ...dims])
        if (!sub.has(key))
          sub.set(key, { kind: t.kind, name, side: t.side, material: t.material, roundedMM: dims, ids: [] })
        sub.get(key)!.ids.push(t.id)
      }
      return {
        counts,
        total: sub.size,
        next: p.offset + p.limit < sub.size ? p.offset + p.limit : null,
        items: [...sub.values()]
          .sort((a, b) => b.ids.length - a.ids.length)
          .slice(p.offset, p.offset + p.limit),
        openWork: currentPlan(ctx)
          .filter((t) => !t.done.includes(ctx.role) || t.issues.length)
          .map((t) => ({
            key: t.key,
            label: t.label,
            tasks: t.issues.map((i) => [i.code, i.count, ...i.ids.slice(0, 3)]),
          })),
        note: 'total 是几何分组数，清零后仍须按 crew_work 检查接口、印刷、材料与实景。',
      }
    },
  )
}

export function shapeTools(ctx: JobContext) {
  sets(ctx)
  const { tool, lib, id, role, signal } = ctx
  if (role === 'build' || role === 'deliver')
    tool(
      'geometry_bores',
      '检查最近一次 geometry_push 或已存 GLB 的孔内表面。按 zones 孔编号、owners 实体编号筛选，返回命中的实际节点和毫米坐标，仅供定位。',
      z.strictObject({
        zones: z.array(z.string()).max(100).optional(),
        owners: z.array(z.string()).max(100).optional(),
      }),
      async (p) => {
        const { doc } = ctx.read()
        const bytes = ctx.lastFrame?.bytes || (doc.model?.hash && lib.get(doc.model.hash))
        need(bytes, '请先用 geometry_push 保存模型预览')
        return { ...(await boreSamples(doc, bytes, { ...p, signal })), unpreviewedChanges: !!ctx.dirty }
      },
    )
  const shape = <K extends keyof GeometryInputs>(
    name: K,
    fn: (
      doc: Project,
      p: Omit<GeometryInputs[K], 'expected'>,
      recipe: GeometryRecipe,
      rev: number,
    ) => unknown,
  ) => {
    const type: z.ZodObject = inputs[name]
    tool(
      name,
      name === 'geometry_state'
        ? '查看工单、已有测点、禁区、元件绑定和几何分组，按 ids 或 offset/limit 分页，limit 最大 120，recipe=true 时返回分件定义。'
        : name === 'geometry_push'
          ? '将已有标注、公共件和自制几何一起推送为工坊三维预览，返回正反面与侧面图。未细化的元件沿用灰模。'
          : labels[name],
      'expected' in type.shape ? type.omit({ expected: true }) : type,
      async (p) => {
        ctx.valid()
        const { doc, rev } = ctx.read()
        return fn(doc, p as Omit<GeometryInputs[K], 'expected'>, recipeOf(lib, id), rev)
      },
    )
  }
  shape('geometry_state', (doc, p, r) => {
    const wanted = new Set(p.ids || [])
    const rows = <T extends { id: string }>(a: T[]) =>
      a.filter((x) => !wanted.size || wanted.has(x.id)).slice(p.offset, p.offset + p.limit)
    const parts = rows(doc.bom.parts),
      ids = new Set(parts.map((q) => q.id))
    const chosen = new Map<string, GeometryItem | (AutoMatch & { mode: 'library'; automatic: true })>(
      r.choices.map((q) => [q.item.owner, q.item]),
    )
    for (const a of ctx.lastFrame?.auto || doc.model?.assembly?.auto || [])
      if (!chosen.has(a.owner)) chosen.set(a.owner, { mode: 'library', ...a, automatic: true })
    const groups = new Map(r.groups.map((g) => [g.owner, g]))
    return {
      ...snapshot(ctx),
      entries: parts.map((q) => ({ ...q, choice: chosen.get(q.id), defined: groups.has(q.id) })),
      zones: rows(doc.bom.zones),
      groups: p.recipe ? r.groups.filter((g) => ids.has(g.owner)) : undefined,
      appearance: p.recipe ? r.appearance.filter((g) => ids.has(g.owner)) : undefined,
      next: p.offset + p.limit < doc.bom.parts.length ? p.offset + p.limit : null,
    }
  })
  shape('geometry_photo', (doc, p) => photo(lib, doc, p))
  shape('geometry_project', (doc, p) => {
    const s = sourceOf(doc, p.source)
    return { source: p.source, boxes: p.boxes.map((box) => projection(doc, s, box)) }
  })
  if (role === 'layout') {
    shape('geometry_scan', (doc, p) => scan(lib, doc, p, signal))
    shape('geometry_sites', (doc, p) => sites(lib, doc, p))
    shape('geometry_reconcile', (doc, p) => ctx.change('reconcile', disposition(lib, doc, p)))
    shape('geometry_annotate', async (doc, p, r, rev) => {
      const updated = annotate(lib, doc, r, p)
      await ctx.change('bom', { ...updated, rev })
      if (p.remove.length) {
        const removed = new Set(p.remove)
        r.choices = r.choices.filter((q) => !removed.has(q.item.owner))
        r.groups = r.groups.filter((q) => !removed.has(q.owner))
        r.appearance = r.appearance.filter((q) => !removed.has(q.owner))
      }
      saveRecipe(ctx, r)
      return {
        saved: p.parts.length,
        zones: p.zones.length,
        removed: p.remove.length,
        current: snapshot(ctx),
      }
    })
    return
  }
  if (role !== 'build') return
  opticalTools(ctx)
  const stock = toolsFor(lib, {
    session: ctx.session,
    project: id,
    signal,
    allowRemote: true,
    allowWrite: true,
    allowAdd: true,
    allowCheckin: false,
    workflow: 4,
  })
  for (const d of stock.declarations) ctx.add(d, (p) => stock.reply(p))
  shape('geometry_candidates', (doc, p) => candidates(lib, doc, p))
  shape('geometry_lock', (doc, p, r) => {
    const members = new Map(doc.bom.parts.map((q) => [q.id, q]))
    const inventory = new Map(catalog(lib).map((q) => [q.key, q]))
    const choices = new Map(r.choices.map((q) => [q.item.owner, q]))
    const warnings: { owner: string; message: string }[] = [],
      saved: string[] = []
    for (const item of p.items) {
      const { owner, key, turn = 0, mode, pins, pitch } = item,
        part = members.get(owner)
      const add = (message: string) => warnings.push({ owner, message })
      if (!part) {
        add('找不到对应标注，已保留其他选择')
        continue
      }
      if (mode === 'library') {
        const match = ctx.lastFrame?.auto?.find((a) => a.owner === owner && a.key === key)
        if (match?.flip !== undefined && item.flip === undefined && turn === match.turn)
          item.flip = match.flip
        const asset = key ? inventory.get(key) : undefined
        if (!asset || ['private', 'needs-review'].includes(asset.license)) {
          add('公共件未入库或未确认分发许可')
          continue
        }
        if ((pins && asset.pins !== pins) || (pitch && Math.abs((asset.pitch || 0) - pitch) > 0.01)) {
          add('针数或节距不同，未绑定')
          continue
        }
        if (!compatibleSize(part, asset, turn).ok) {
          const dims = turn % 180 ? [asset.size[1], asset.size[0], asset.size[2]] : asset.size
          if (
            dims.some(
              (v: number, i: number) => Math.abs(v! - [part.w, part.h, part.d][i]!) > Math.min(2.5, 0.2 * v!),
            )
          ) {
            add('包络差异较大，已保留原标注和其他选择')
            continue
          }
          add('包络略有差异，按公共件原比例装配')
        }
      }
      choices.set(owner, { item })
      saved.push(owner)
    }
    saveRecipe(ctx, { ...r, choices: [...choices.values()] })
    return { saved, count: choices.size, warnings }
  })
  shape('geometry_define', (doc, q, r) => {
    const members = new Set(doc.bom.parts.map((p) => p.id))
    const groups = new Map(r.groups.map((g) => [g.owner, g]))
    for (const id of q.remove) groups.delete(id)
    const saved: string[] = [],
      skipped: string[] = []
    for (const { also, ...g } of q.groups) {
      for (const owner of new Set([g.owner, ...(also || [])])) {
        if (!members.has(owner)) {
          skipped.push(owner)
          continue
        }
        groups.set(owner, { ...g, owner })
        saved.push(owner)
      }
    }
    saveRecipe(ctx, { ...r, groups: [...groups.values()] })
    return { saved, count: groups.size, skipped }
  })
  shape('geometry_push', async (doc, p) => preview(ctx, p.label, true))
}
