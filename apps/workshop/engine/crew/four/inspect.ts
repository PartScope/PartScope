import type { PhysicalIndex } from '../../project-types.ts'
import type { JobContext } from '../types.ts'
import { z } from 'zod'
import { need } from '../../util.ts'
import { renderSheet } from '../../stock/preview.ts'
import { projectStandard, reviewAngle, viewsFor, instructions, synopsis } from './standard.ts'
import { physicalIndex } from './fitment.ts'
import { workbookTools, currentPlan } from './workbook.ts'
import { studioTools } from './studio.ts'

export function currentAudit(ctx: JobContext) {
  const { doc } = ctx.read()
  const audit = ctx.lastFrame?.standard || projectStandard(ctx.lib, doc, ctx.record)
  need(audit, 'Missing project audit')
  return audit
}
export function inspectionTools(ctx: JobContext) {
  ctx.examined = new Set()
  let loaded: string,
    original: PhysicalIndex = new Map()
  ctx.currentIndex = () => {
    if (ctx.lastIndex) return ctx.lastIndex
    const { model: m } = ctx.read().doc
    if (!m?.data || !m.hash) return new Map()
    if (loaded !== m.data) {
      try {
        original = physicalIndex(ctx.lib.data(m.data), ctx.lib.get(m.hash))
      } catch {
        original = new Map()
      }
      loaded = m.data
    }
    return original
  }
  workbookTools(ctx)
  studioTools(ctx)
  ctx.tool(
    'crew_checklist',
    '按已核规格输出预期结构、标注、实际 GLB、待核工序、插合端子和缺失视角。每次补件后重新查；统计不能替代逐项实拍。',
    z.strictObject({
      key: z.string().max(80).optional(),
      openOnly: z.boolean().default(false),
    }),
    ({ key, openOnly }) => {
      const { doc } = ctx.read(),
        s = currentAudit(ctx)
      const selected = (v: (typeof s.rows)[number]) =>
        (!key || key === v.key) && (!openOnly || v.state !== 'compared')
      return {
        ...synopsis(s),
        references: s.references,
        views: s.views,
        rows: s.rows.filter(selected),
        production: currentPlan(ctx).map((r) => ({
          key: r.key,
          todo: r.action,
          issues: r.issues.map((i) => [i.code, i.count]),
        })),
        unpreviewedChanges: !!ctx.dirty,
        revision: doc.model?.revision,
        note: '口径固定于品类与已核规格。检查项只排查缺件；金属片候选数不是电气通断证明。未核实的器件保持缺口，已确认的位置和端子必须落成独立实体。',
      }
    },
  )
  if (ctx.role === 'collect') return
  ctx.tool(
    'crew_examine',
    '对当前真实 GLB 做高分辨率正交拆罩复核。view 取 crew_checklist.views 的 id。可选分件 ids 或方向 angle 做局部检查，局部不代替整视角。修改后先 geometry_push。',
    z.strictObject({
      view: z.enum(['top', 'bottom', 'inside', 'underside', 'io', 'io-back', 'edge', 'socket', 'vrm', 'pch']),
      angle: z
        .enum(['top', 'bottom', 'front', 'left', 'side', 'north', 'hero', 'inboard', 'rear'])
        .optional(),
      ids: z.array(z.string().min(1).max(140)).min(1).max(180).optional(),
    }),
    async ({ view, angle, ids }) => {
      const { doc } = ctx.read(),
        model = doc.model
      const bytes = ctx.lastFrame?.bytes || (model?.hash && ctx.lib.get(model.hash))
      need(bytes, '当前还没有可查看的三维预览。')
      const parts = ctx.lastFrame?.parts || model?.components
      const scope = reviewAngle(doc, view, parts)
      const only = ids || scope.only
      if (!only.length) return { view, missing: true, reason: scope.absent }
      const image = await renderSheet(bytes, angle || scope.mode, { assembly: true, detail: true, only })
      if (!ids && !angle && !ctx.dirty) ctx.examined.add(view)
      ctx.sawModel = true
      const audit = currentAudit(ctx)
      return {
        image,
        view,
        mode: angle || scope.mode,
        count: only.length,
        ids: only.slice(0, 40),
        unpreviewedChanges: !!ctx.dirty,
        checks: audit.rows.filter((r) => r.view === view).map(({ key, reason }) => ({ key, reason })),
        remaining: viewsFor(doc.category)
          .filter((v) => !ctx.examined.has(v.id))
          .map((v) => v.id),
      }
    },
  )
}
export function brief(ctx: JobContext) {
  if (!ctx.id) return
  const { doc } = ctx.read(),
    s = currentAudit(ctx)
  return {
    scope: instructions(doc),
    progress: synopsis(s),
    defects: s.rows
      .filter((r) => ['missing', 'draft', 'mismatch'].includes(r.state))
      .map((r) => [r.key, r.reason]),
    missingSources: s.references.filter((v) => !v.has).map((v) => v.label),
  }
}
export const guidance = {
  collect:
    '先查 crew_checklist，按品类建立独立的目标清单。归档目标 SKU 的正反面、裸板双面、遮挡处拆解、接口插合面与厂商手册。裸板仅拆一处时注明具体区域，不能代表整板。把插座制式、内存槽、板载 M.2、SATA、PCIe 扩展槽、网络与 MCIO 数量、桥片级联、主控及存储颗粒数写成可复核规格。通用连接器图纸单列作制式参考，绝不能当成同版布局。每个缺口换一组检索词仍没有证据就连同检索范围留给复核。前 28 次检索内务必归档，不耗尽限额。',
  layout:
    '先按 crew_checklist 核查实物清单缺口。各面裸板分别配准，与外罩基准统一。独立标注芯片组、CPU 供电功率级、电感、电容及挡板后的插座笼体；SSD 板体区别于露板舌，主控与每颗介质分开；内存两面与灯珠分开。只依据可追溯证据增量补件，已知类别写明用途，未核实单独记录。在交接中逐项给出零件 ID、依据与缺口。',
  build:
    '必须检查 crew_checklist 中的实际 GLB。对照每种连接器标准，核对针床、键槽、双排弹片、舌片和板端焊脚；外壳、丝印或焊脚不能代替插合端子。保护盖与散热器下要有实物依据的芯片和供电。geometry_push 后用 crew_examine 查看针床、供电、板边、接口内侧和裸板双面。先修已证的实体漏件。工具报告的是疑点，遇误报必须以实际网格和照片解释。',
  deliver:
    '先看 crew_checklist，按其 views 逐张调用 crew_examine，配合 ref_image 打开同一部位实物。重点拆罩看内部两面、针床、CPU 供电、芯片组、I/O 两侧和板边端子。对照完成后在 review_record.checked 逐项注明 key、view、source 与具体所见。只有接触结构真实存在、无确定缺件且同版来源能证明时才算对照完成。总览不能代替局部。没有原件、实体或视图的区域单列，不能写整板通过。能按实拍直接补正的缺件用对应实体或最近的已定位父件提出 fixes。',
}
