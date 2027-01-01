import type { EvidenceContext } from './reference.ts'
import { z } from 'zod'
import { need, round } from '../../util.ts'
import { registration } from '../../project.ts'
import { alignmentProblems } from '../../audit.ts'
import { policy } from '../../../rules/contract.ts'
import { current, obj, pair, source, srcId, original } from './reference.ts'
import { feature, measureRegions } from './optics.ts'
import { referenceFrame } from './frame.ts'
import { requireScope } from './scope.ts'

const point = obj({ px: pair.optional(), scan: feature.optional(), mm: pair, check: z.boolean() })
export function registerTools(ctx: EvidenceContext) {
  ctx.tool(
    'evidence_frame_note',
    '仅修订实际坐标原点、板面与外廓的偏移和参照范围说明。previous 逐字复制 ref_overview 的 identity.dimensionNote。front/back 为独立的已配准正背面原片编号。保留官方依据和尺寸局限。不会改变数值、已存点位或审核结论。',
    obj({
      previous: z.string().max(600),
      note: z.string().trim().min(25).max(600),
      front: srcId,
      back: srcId,
    }),
    async (p) => {
      const { doc, rev } = current(ctx)
      for (const id of [p.front, p.back]) requireScope(ctx.lib, doc, source(ctx, id), { exterior: true })
      const saved = await ctx.change('frameNote', { ...p, rev })
      const { doc: after } = current(ctx)
      need(after.identity.dimensionNote === p.note, '说明在写入后有变化，请重读原始记录')
      return { rev: saved.rev, identity: after.identity, front: p.front, back: p.back }
    },
  )
  ctx.tool(
    'evidence_register',
    '对原图或已绑定点位做平面配准。输入正视 mm 与未缩放的原始 px，或用 scan 让工坊从原图自动测孔心或边角。4 个以上基准点 check=false，另留独立实测点 check=true。先预演读取残差，commit=true 才保存合格结果。背面须左右镜像。若图像仅覆盖产品局部，须明确 localOnly=true，不能作完整正背面。',
    obj({
      source: srcId,
      side: z.enum(['front', 'back']),
      points: z.array(point).min(5).max(120),
      commit: z.boolean().optional(),
      localOnly: z.boolean().optional(),
    }),
    async (p) => {
      const s = source(ctx, p.source),
        { doc, rev } = current(ctx)
      if (s.format === 'board')
        need(doc.board.mode === 'bound' && doc.board.source === s.id, '独立参考点位不能作为当前产品装配坐标')
      if (s.format === 'image') requireScope(ctx.lib, doc, s, { exterior: true })
      if (s.format === 'image')
        need(
          !s.parent && ['front', 'back', 'bare', 'angle', 'detail'].includes(s.view),
          '需使用真实产品视图，不能拿手册图或渲染替代原片',
        )
      need(
        p.points.some((q) => q.check),
        '至少保留一个不参与拟合的独立实测检查点',
      )
      const scans = p.points.flatMap((v) => (v.scan ? [v.scan] : []))
      need(
        p.points.every((v) => Boolean(v.scan) !== Boolean(v.px)),
        '每个点请指定 px 或 scan 中的一种',
      )
      need(
        scans.every((v) => ['hole', 'tl', 'tr', 'bl', 'br'].includes(v.kind)),
        '仅孔心与两边实测交角能独立确定两个坐标，请勿用边缘中点代替',
      )
      const measured = scans.length ? await measureRegions(original(ctx, s), s, scans, ctx.signal) : []
      if (measured.some((m) => !m.ok))
        return {
          source: s.id,
          pass: false,
          committed: false,
          measured,
          issues: measured.filter((m) => !m.ok).map((m) => m.issue),
        }
      let i = 0
      const points = p.points.map(({ px, mm, check, scan }) => {
        const measurement = scan ? measured[i++] : undefined
        const position = measurement?.ok ? measurement.px : px
        need(position, 'Missing image position')
        return { px: position, mm, check }
      })
      const a = registration(doc, s, { ...p, points }),
        issues = alignmentProblems(a, doc.identity)
      if (
        s.format === 'image' &&
        points.some((q, k) =>
          points.slice(0, k).some((b) => Math.hypot(b.px[0] - q.px[0], b.px[1] - q.px[1]) < 2),
        )
      )
        issues.push('两个实测特征相距不足 2 px，请选取另一处独立特征')
      const frame = s.format === 'image' ? referenceFrame(doc, s, a) : null
      if (frame && !frame.usable && frame.areaRatio < 0.35 && !p.localOnly)
        issues.push('投影覆盖过小，仅适合作为局部参考（可传 localOnly=true 保留）')
      const detail = {
        source: s.id,
        side: p.side,
        points,
        measured,
        frame,
        pass: issues.length === 0,
        issues,
        limits: { rmsMM: policy.maxRmsMM, independentMM: policy.maxCheckMM, coverage: 0.15 },
        rms: a.rms,
        maxCheck: a.maxCheck,
        coverage: a.coverage,
        mirrored: a.mirrored,
        expected: a.expected,
        residuals: a.errors.map((v, i) => ({
          index: i,
          check: v.check,
          mm: round(v.mm, 6),
          px: round(v.px, 4),
        })),
        corners: a.corners,
        H: a.H,
        inverse: a.inverse,
        committed: false,
      }
      if (issues.length || !p.commit) return detail
      const prior = doc.align[s.id]
      if (
        prior &&
        prior.side === a.side &&
        prior.width === a.width &&
        prior.height === a.height &&
        JSON.stringify(prior.points) === JSON.stringify(a.points)
      )
        return { ...detail, committed: true, unchanged: true }
      await ctx.change('align', { rev, source: s.id, side: p.side, points })
      const after = current(ctx),
        saved = after.doc.align[s.id]
      need(saved && !alignmentProblems(saved, after.doc.identity).length, '保存后配准已变化，请核对最新记录')
      return { ...detail, committed: true, rev: after.rev }
    },
  )
}
