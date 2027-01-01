import type { GeometryRecipe } from './render.ts'
import type { Project, BomPart, PhysicalIndex, PartDescriptor } from '../../project-types.ts'
import type { JobContext } from '../types.ts'
import type { Library } from '../../library.ts'
import { z } from 'zod'
import { now } from '../../util.ts'
import { inserts } from '../../stock/lga.ts'
import { methodsFor, formatOf, roles, evidenced } from './methods.ts'
import { inspectInterface } from './interfaces.ts'
import { recipeOf } from './render.ts'

const key = (id: string) => 'crew/workbook/1/' + id
export const ledger = (lib: Library, id: string) =>
  journalSchema.parse(lib.cache(key(id)) ?? { revision: 0, items: {} })
const unique = <T>(rows: T[]) => [...new Set(rows)]
const target = (p: PartDescriptor) => [p.name, p.label, p.id].join(' ')
const materialFlag = (p: BomPart) =>
  /印|漆|饰|玻璃|镜面|压框|触点|导光|散热|甲|板体|PCB|主控|介质|颗粒|顶盖/.test(target(p))
function related(doc: Project, p: BomPart | null, info: WorkbookEntry[]) {
  const photos = doc.sources || []
  const wanted = unique([p?.proof, ...(info || []).flatMap((a) => a.sources || [])])
  return wanted.filter((s): s is string => !!s && photos.some((q) => q.id === s && !q.quarantine))
}
const roleName = { collect: '取证', layout: '定位', build: '建模', deliver: '实景' }
export function workPlan(
  doc: Project,
  {
    index = new Map(),
    journal = { revision: 0, items: {} },
    role,
    include = [],
    recipe,
    verbose = false,
  }: {
    role?: string
    index?: PhysicalIndex
    journal?: Workbook
    include?: string[]
    recipe?: GeometryRecipe
    verbose?: boolean
  } = {},
) {
  const parts = (doc.bom?.parts || []).filter((p) => p.physical !== false)
  const grades = journal.items || {}
  const rows = methodsFor(doc).filter((t) => !include.length || include.includes(t.key))
  const result = rows.map((t) => {
    const scope = parts.filter(t.match),
      history = grades[t.key] || {}
    const issues: { code: string; message: string; step: string; count: number; ids: string[] }[] = [],
      described = new Set<string>(),
      covered = new Set<string>()
    const note = (code: string, message: string, owners: BomPart[] = [], step = 'build') =>
      issues.push({ code, message, step, count: owners.length, ids: owners.map((p) => p.id).slice(0, 24) })
    const claimed = (step: string, code = 'observed') =>
      (history[step] || []).filter(
        (r) =>
          r.state === code &&
          (r.sources || []).some((s) => doc.sources?.some((q) => !q.quarantine && q.id === s)),
      )
    const located = scope.filter(evidenced)
    const measured = located.filter((p) => ['observed', 'verified', 'corroborated'].includes(p.level))
    const raw = scope.filter((p) => !evidenced(p))
    if (raw.length && ['organization', 'storage', 'substrate'].includes(t.key))
      note('concept', '示意或候选封装不得当成实装位置', raw, 'layout')
    if (!located.length && t.key !== 'surfaces')
      note('absent', '尚无可据实制作的分件', [], claimed('collect').length ? 'layout' : 'collect')
    if (t.key === 'substrate' || t.key === 'organization' || t.key === 'storage') {
      const sides = new Set(
        (doc.sources || [])
          .filter((s) => !s.quarantine && s.format === 'image' && s.view === 'bare')
          .map((s) => doc.align?.[s.id]?.side),
      )
      for (const s of ['front', 'back'])
        if (!sides.has(s))
          note(
            'bare-' + s,
            (s === 'front' ? '裸板正面' : '裸板背面') + '缺同版配准。局部分解图只能作辅助',
            [],
            (doc.sources || []).some((q) => q.view === 'bare' && !q.quarantine) ? 'layout' : 'collect',
          )
    }
    if (t.key === 'lettering') {
      for (const p of located) {
        if (p.marking || history.layout?.some((row) => row.reading && row.owners?.includes(p.id)))
          described.add(p.id)
        const actual = index.get(p.id)
        if (actual?.print) covered.add(p.id)
      }
      const blind = located.filter((p) => !described.has(p.id) && !covered.has(p.id))
      const blank = located.filter((p) => !covered.has(p.id))
      if (blind.length) note('read', '近照逐行读字，保留能确认的部分', blind, 'layout')
      if (blank.length) note('print', '未见独立字体层，核对顶标、方向与点位', blank)
    }
    if (t.key === 'surfaces') {
      const body = located.filter((p) => materialFlag(p) && index.has(p.id))
      const flat = body.filter(
        (p) => !index.get(p.id)?.coated && !index.get(p.id)?.polished && !index.get(p.id)?.art,
      )
      if (flat.length) note('plain', '仅有基础材质，按工艺核实高光与微表面', flat)
    }
    if (t.key === 'appearance') {
      const art = scope.filter((p) => /纹|徽|图案|logo|图标/i.test(target(p)) && !index.get(p.id)?.art)
      const glass = scope.filter(
        (p) => /镜面|玻璃|副屏|彩色屏|dashboard/i.test(target(p)) && !index.get(p.id)?.polished,
      )
      if (art.length) note('symbol', '检查复杂图案的透明留白、线宽及光学层，几何刻纹可实景对照说明', art)
      if (glass.length) note('glass', '未见低粗糙度或清漆层，核对玻璃与镜面', glass)
    }
    if (t.key === 'lighting' && !scope.some((p) => index.get(p.id)?.emissive))
      note('dark', '未检出发光材质，核实可控光区和扩散层', scope)
    let dimensions: ReturnType<typeof inspectInterface> | undefined
    if (t.key === 'interface') {
      dimensions = inspectInterface(doc, index, scope)
      for (const i of dimensions.problems)
        note(
          i.code,
          i.reason,
          scope.filter((p) => p.kind === 'socket' || /焊尾|焊脚/.test(target(p))),
        )
      const all = scope.map((p) => index.get(p.id)).filter((g) => g !== undefined)
      if (all.length && !all.some((g) => g.metal?.length || g.springSites))
        note('metal', '未检出相应的金属触点', scope)
    }
    if (t.key !== 'surfaces') {
      const missing = located.filter(
        (p) => !index.get(p.id)?.meshes || index.get(p.id)?.source === 'estimated',
      )
      if (missing.length) note('shape', '仅有标注或估算，仍缺对应的细化几何', missing)
    }
    // Agent records explain exceptions and missing evidence. They cannot turn
    // an absent mesh or a conceptual sketch into measured production geometry.
    const completed = roles.filter((step) =>
      claimed(step).some(
        (a) => step !== 'deliver' || (a.modelRevision && a.modelRevision === doc.model?.revision),
      ),
    )
    const unresolved = roles.filter((step) => (history[step] || []).some((a) => a.state !== 'observed'))
    const stage = roles.find(
      (s) => !completed.includes(s) || unresolved.includes(s) || issues.some((i) => i.step === s),
    )
    const documents = related(doc, null, Object.values(history).flat())
    const sourceIds = unique([...documents, ...scope.map((p) => p.proof).filter(Boolean)])
    const step = role || stage || 'deliver'
    const result = {
      key: t.key,
      label: t.label,
      view: t.view,
      stage,
      dimensions,
      done: completed,
      pending: unresolved,
      steps: verbose ? t.steps : undefined,
      action: t.steps[step],
      owners: scope.map((p) => p.id).slice(0, 28),
      count: scope.length,
      measured: measured.length,
      sources: sourceIds.slice(0, 16),
      issues,
      printed: t.key === 'lettering' ? covered.size : undefined,
      history: verbose ? history : undefined,
    }
    if (verbose && recipe) {
      const group = new Map(recipe.groups.map((g) => [g.owner, g.segments])),
        chosen = new Map(recipe.choices.map((c) => [c.item.owner, c.item.key]))
      const instances = scope.slice(0, 140).map((p) => ({
        id: p.id,
        name: p.name,
        side: p.side,
        proof: p.proof,
        box: p.sourceBox,
        level: p.level,
        mark: p.marking,
        library: chosen.get(p.id),
        lines: group
          .get(p.id)
          ?.filter((s) => s.type === 'text')
          .map((s) => s.text?.label),
        optical: recipe.appearance
          ?.filter((a) => a.owner === p.id)
          .map((a) => [
            a.kind,
            a.kind === 'finish' ? a.preset : a.kind === 'print' ? a.lines.map((l) => l.text) : a.source,
          ]),
        glb: index.has(p.id)
          ? (({ source, meshes, print, art, coated, polished, emissive, springSites }) => ({
              source,
              meshes,
              print,
              art,
              coated,
              polished,
              emissive,
              springSites,
            }))(index.get(p.id)!)
          : null,
      }))
      return { ...result, instances }
    }
    return result
  })
  return result
}
export function currentPlan(
  ctx: JobContext,
  { keys = [], detail = false }: { keys?: string[]; detail?: boolean } = {},
) {
  const { doc } = ctx.read()
  const journal = ledger(ctx.lib, ctx.id)
  return workPlan(doc, {
    index: ctx.currentIndex?.() || new Map(),
    journal,
    role: ctx.role,
    include: keys,
    verbose: detail,
    recipe: detail ? recipeOf(ctx.lib, ctx.id) : undefined,
  })
}
export function compactPlan(ctx: JobContext) {
  if (!ctx.id) return
  const history = ledger(ctx.lib, ctx.id).items
  return currentPlan(ctx).map((r) => ({
    task: r.key,
    label: r.label,
    work: r.action,
    subjects: r.count,
    open: r.issues.map((i) => [i.message, i.count, i.ids.slice(0, 3)]),
    handover: Object.entries(history[r.key] || {})
      .flatMap(([stage, rows]) =>
        rows.slice(-2).map((a) => [stage, a.state, a.observation, a.next, a.sources.slice(0, 3)]),
      )
      .slice(-5),
  }))
}
export const methodGuidance =
  '每次按 production 中的任务执行，先 crew_work 取本工序清单；新建型号登记后也要取。按任务 key 分批调 crew_work(detail=true) 查依据、用料、旧记录与可调用工具。任务独立，别让缺一张照片拖住其他有依据的工作。完成一批就 crew_record 按任务回写来源、局部框、所见与下一步（可一次多条）。资料不足用 missing 或 partial 交接检索范围和缺项，不猜号、不用概念分解位置冒充实装。只有实物直接支持写 observed。重用已完成工作。geometry_sets 清零只说明几何分组，不能代替印字、表面、接口和实景核对。定向意见优先，在范围内执行。'
const note = z.string().trim().min(3).max(720)
const entry = z.strictObject({
  key: z.string().min(1).max(50),
  state: z.enum(['observed', 'partial', 'missing', 'inferred', 'not-applicable']),
  sources: z.array(z.string().max(100)).max(20).default([]),
  owners: z.array(z.string().max(140)).max(160).default([]),
  crop: z
    .tuple([
      z.number().int().nonnegative(),
      z.number().int().nonnegative(),
      z.number().int().positive(),
      z.number().int().positive(),
    ])
    .optional(),
  reading: z.string().max(240).optional(),
  observation: note,
  next: note.optional(),
  // Requested downstream action is explicit. Only used when new evidence is
  // supplied on an existing order, never on a no-op collection retry.
  handoff: z.enum(['layout', 'build']).optional(),
})
const savedEntry = entry.extend({
  at: z.string(),
  rev: z.number(),
  session: z.string().optional(),
  modelRevision: z.number().optional(),
  opened: z.array(z.string()),
})
const journalSchema = z.object({
  revision: z.number(),
  items: z.record(z.string(), z.record(z.string(), z.array(savedEntry))),
})
export type WorkbookEntry = z.output<typeof savedEntry>
export type Workbook = z.output<typeof journalSchema>
export function workbookTools(ctx: JobContext) {
  ctx.tool(
    'crew_work',
    '按已核制式与品类查任务，逐项列四步做法、资料、零件、未完成工艺。先不传 key 取摘要，指定一个 key 和 detail=true 取详细交接与 GLB 检测。',
    z.strictObject({
      key: z.string().max(60).optional(),
      detail: z.boolean().default(false),
    }),
    ({ key, detail }) => {
      const { doc } = ctx.read()
      const items = currentPlan(ctx, { keys: key ? [key] : [], detail: !!key && detail })
      return {
        step: ctx.role,
        format: formatOf(doc),
        items,
        ...(key === 'socket-bed'
          ? {
              inserts: Object.entries(inserts).map(([format, p]) => ({
                format,
                size: [p.w, p.h, p.d],
                count: p.count,
                pitch: p.pitch,
              })),
            }
          : {}),
        call: '每一项用 crew_record 记录原图、已证部分、缺口和后续操作；缺证不妨碍保留其他工作。',
      }
    },
  )
  ctx.tool(
    'crew_record',
    '将工序调查和缺口直接交接下个工位，可批量。crop 为首份原图的 [左,上,宽,高] 像素。reading 可放已核型号行。补证后有明确可执行新增工作，请写 handoff=layout 或 build 和 next。不会给订单签核。',
    z.strictObject({ items: z.array(entry).min(1).max(32) }),
    ({ items }) => {
      ctx.valid()
      const { doc, rev } = ctx.read(),
        cards = methodsFor(doc)
      const book = ledger(ctx.lib, ctx.id),
        saved: { key: string; state: 'missing' | 'inferred' | 'observed' | 'partial' | 'not-applicable' }[] =
          [],
        rejected: { key: string; message: string }[] = []
      for (const row of items) {
        const card = cards.find((c) => c.key === row.key)
        const src = row.sources.map((id) => doc.sources.find((s) => s.id === id && !s.quarantine))
        const skip = (message: string) => rejected.push({ key: row.key, message })
        if (!card) {
          skip('请用 crew_work 的任务 key')
          continue
        }
        if (
          !src.every((s) => s !== undefined) ||
          row.owners.some((id) => !doc.bom.parts.some((p) => p.id === id))
        ) {
          skip('来源或分件不在当前工程')
          continue
        }
        if (row.crop) {
          const [x, y, w, h] = row.crop,
            s = src[0]
          if (!s?.width || !s.height || x + w > s.width || y + h > s.height) {
            skip('局部框不在第一张原图范围内')
            continue
          }
        }
        const viewed = src.filter((s) => s.format === 'image' && ctx.sawPhotos.has(s.id))
        const verified = src.length > 0 && src.every((s) => s.format !== 'image' || ctx.sawPhotos.has(s.id))
        const optical = ['surfaces', 'appearance', 'lettering', 'lighting'].includes(row.key)
        const rendered = ctx.studioViews?.some(
          (v) =>
            v.hdr &&
            v.ibl &&
            (!v.ids || v.ids.some((id) => doc.bom.parts.some((p) => id === p.id && card.match(p)))),
        )
        const status =
          row.state === 'observed' &&
          (!verified ||
            (ctx.role === 'deliver' && (!ctx.sawModel || !viewed.length || (optical && !rendered))))
            ? 'partial'
            : row.state
        const savedRow = {
          ...row,
          state: status,
          at: now(),
          rev,
          session: ctx.session,
          modelRevision: doc.model?.revision,
          opened: viewed.map((s) => s.id),
        }
        const group = (book.items[row.key] ??= {})
        const ids = [...row.owners].sort().join(',')
        const prior = group[ctx.role] || []
        const previous = prior.filter(
          (a) =>
            [...a.owners].sort().join(',') !== ids ||
            (a.crop && row.crop && String(a.crop) !== String(row.crop)),
        )
        const newDetail =
          !!(row.crop || row.reading) &&
          !prior.some(
            (a) =>
              a.state === status &&
              String(a.crop) === String(row.crop) &&
              a.reading === row.reading &&
              a.sources[0] === row.sources[0] &&
              a.opened?.length,
          )
        group[ctx.role] = [...previous, savedRow].slice(-100)
        if (
          ctx.role === 'collect' &&
          row.handoff &&
          row.next &&
          viewed.length &&
          status !== 'missing' &&
          status !== 'inferred' &&
          status !== 'not-applicable' &&
          (newDetail || viewed.some((s) => !ctx.startImages?.has(s.id)))
        ) {
          ctx.nextSteps ??= new Map()
          ctx.nextSteps.set(row.key, {
            key: row.key,
            role: row.handoff,
            next: row.next,
            source: viewed[0]!.id,
          })
        }
        saved.push({ key: row.key, state: status })
      }
      if (saved.length) {
        ctx.valid()
        book.revision++
        ctx.lib.cache(key(ctx.id), book)
      }
      return { saved, rejected, revision: book.revision }
    },
  )
}
export const stageLabels = roleName
