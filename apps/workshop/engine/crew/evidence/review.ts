import type { Identity, ProjectChange } from '../../project-types.ts'
import type { EvidenceContext } from './reference.ts'
import { z } from 'zod'
import { need, requireValue, excerpt, exactKey, normalize } from '../../util.ts'
import { pagesOf } from '../../project.ts'
import { compatible } from '../../audit.ts'
import { publicURL } from './network.ts'
import { identityMatches } from './pages.ts'
import { readingTools, readingPass } from './readings.ts'
import { visualReading, checkedReading } from './reading-proof.ts'
import { usableFact, requireScope, evidenceScope } from './scope.ts'
import { obj, str, srcId, pageNo, pixelBox, current, source, validBox } from './reference.ts'

const location = { source: srcId, page: pageNo.optional(), quote: str(900), box: pixelBox.optional() }
type Citation = { source: string; page?: number; quote: string; box?: number[] }
const literal = (x: string) => excerpt(x)
function verifyCitation(ctx: EvidenceContext, p: Citation) {
  const s = source(ctx, p.source),
    page = p.page || 1
  if (s.extracted) {
    const raw = pagesOf(ctx.lib, s)[page - 1]
    need(raw && literal(raw).includes(literal(p.quote)), '请复制同一页连续的原句，不得拼接、翻译或改写')
  } else if (s.format === 'image') {
    need(page === 1 && p.box, '请用 ref_image 在原图中量取确切区域并填写 box')
    validBox(p.box, s.width, s.height)
  } else throw Error('需要可提取的原文或已定位的原图')
  return s
}
function describe(p: Citation, note: string) {
  const where = p.box ? '原图框 ' + p.box.join(',') : '第 ' + (p.page || 1) + ' 页'
  return [where, note, '依据 ' + literal(p.quote)].join('。').slice(0, 600)
}
const resolve = obj({
  candidate: srcId,
  status: z.enum(['accepted', 'rejected']),
  quote: str(920).optional(),
  region: srcId.optional(),
  value: str(520),
  reason: str(540),
  level: z.enum(['observed', 'verified', 'inferred', 'corroborated']).optional(),
})
const fact = obj({
  ...location,
  field: str(110),
  value: str(520),
  batch: str(95).optional(),
  ref: str(100).optional(),
})

export function factTools(ctx: EvidenceContext) {
  const { tool } = ctx
  readingTools(ctx)
  tool(
    'evidence_dimensions',
    '写入当前 SKU 的外包络宽、高、厚 mm。source 使用来源编号，quote 原句连续，照片需给出像素框 box。note 说明每项数值、换算与估计边界。仅补充空缺的版本范围。',
    obj({
      ...location,
      width: z.number().positive().max(5000),
      height: z.number().positive().max(5000),
      depth: z.number().positive().max(5000),
      note: str(365),
      variant: str(170).optional(),
      scopeNote: str(590).optional(),
    }),
    async (p) => {
      const s = verifyCitation(ctx, p),
        { doc, rev } = current(ctx),
        d = doc.identity
      requireScope(ctx.lib, doc, s)
      // These are fill-only operations. The worker also checks rev inside
      // its write queue, before merging this patch into the current identity.
      const identity: Partial<Identity> = {}
      for (const k of ['width', 'height', 'depth'] as const) {
        if (d[k]) need(d[k] === p[k], '已登记的 ' + k + ' 与本次尺寸不同，须另交修订复核')
        else identity[k] = p[k]
      }
      if (d.basis)
        need(
          d.basis === s.id || (d.dimensionNote && d.width && d.height && d.depth),
          '新增尺寸依据与旧记录不一致，请先复核',
        )
      else identity.basis = s.id
      if (!d.dimensionNote) identity.dimensionNote = describe(p, p.note)
      if (!d.variant && p.variant) identity.variant = p.variant
      if (!d.scopeNote && p.scopeNote) identity.scopeNote = p.scopeNote
      const same = (['width', 'height', 'depth'] as const).every((k) => d[k] === p[k])
      need(same || !Object.keys(doc.align).length, '尺寸变更会使已有配准失效，请另提交修订复核')
      if (!Object.keys(identity).length) return { identity: d, unchanged: true }
      await ctx.change('identity', { identity, rev })
      return { identity: current(ctx).doc.identity }
    },
  )
  const nominate = async (p: z.output<typeof fact>) => {
    need(
      !visualReading(p) && !p.field.startsWith('实物料号 · '),
      '实拍标记与光栅图纸需使用 evidence_reading 独立转录',
    )
    const { doc } = current(ctx),
      s = source(ctx, p.source)
    if (s.board) {
      need(doc.board.mode === 'bound' && doc.board.source === p.source && p.ref, '仅允许已绑定同版点位的位号')
    } else verifyCitation(ctx, p)
    usableFact(ctx.lib, doc, s, p)
    const submitted = { ...p, page: p.page || 1, batch: p.batch || s.batch || '' }
    const same = doc.facts.find(
      (f) =>
        f.field === p.field &&
        f.value === p.value &&
        f.source === p.source &&
        f.page === submitted.page &&
        f.batch === submitted.batch &&
        (s.board ? f.ref === p.ref : f.quote === p.quote),
    )
    if (same)
      return {
        candidate: same.id,
        status: same.status,
        quote: same.quote,
        value: same.value,
        unchanged: true,
      }
    const r = await ctx.change('fact', { fact: submitted })
    const after = current(ctx),
      item =
        after.doc.facts.find((f) => f.id === r?.target) ||
        after.doc.facts.findLast((f) => f.source === s.id && f.field === p.field && f.value === p.value)
    need(item && item.status === 'candidate', '未写入规格候选')
    return { candidate: item.id, status: item.status, value: item.value, quote: item.quote, rev: after.rev }
  }
  const resolveOne = async (p: z.output<typeof resolve>, verify = readingPass(ctx)) => {
    const { doc, rev } = current(ctx),
      f = requireValue(
        doc.facts.find((q) => q.id === p.candidate),
        '本项目无此规格候选',
      )
    need(f.status === 'candidate', '此候选已处理，先重新读取结果')
    const visual = visualReading(f)
    const citation = p.quote !== undefined && literal(f.quote) === literal(p.quote)
    if (p.region) need(visual && checkedReading(doc, f).p.region === p.region, '读图区域与候选不符')
    need(
      f.value === p.value && (citation || (p.quote === undefined && (p.region || visual))),
      '复核数值或原句与候选不一致',
    )
    const s = source(ctx, f.source)
    const change: ProjectChange = { id: f.id, status: p.status, reason: p.reason }
    if (p.status === 'accepted') {
      if (s.board) {
        need(doc.board.mode === 'bound' && doc.board.source === s.id && f.ref, '点位图未绑定')
        const q = ctx.lib.board(s).parts.find((r) => r.ref === f.ref)
        need(q?.value && q.value.includes(f.value), '点位图无此位号的明示料号')
      } else verifyCitation(ctx, f)
      if (visual) {
        need(!p.level || p.level === 'observed', '区域读图只可采用 observed')
        await verify(f)
      }
      const { mechanical, qvl } = visual ? { mechanical: true } : usableFact(ctx.lib, doc, s, f)
      if (qvl)
        need(!p.level || p.level === 'observed', '兼容表仅允许按原行记录 observed，请勿提升为同批实物规格')
      if (mechanical)
        need(!p.level || p.level === 'observed', '通用板边机械基准只记为 observed，不能核实本产品')
      const official =
        !mechanical &&
        !qvl &&
        ['maker', 'measurement', 'fixture'].includes(s.owner) &&
        !s.board &&
        s.format !== 'image'
      const level = p.level || (official ? 'verified' : 'observed')
      need(level !== 'verified' || official, '仅原厂文档或实测记录可直接核实，其他来源标为 observed')
      for (const q of doc.facts.filter(
        (q) =>
          q.status === 'accepted' &&
          normalize(q.field) === normalize(f.field) &&
          exactKey(q.batch) === exactKey(f.batch),
      ))
        need(exactKey(q.value) === exactKey(f.value), '同批次字段与已采纳规格冲突，请核对真实批次和取舍')
      if (level === 'corroborated')
        need(
          doc.facts.some((q) => {
            const basis = doc.sources.find((t) => t.id === q.source)
            return (
              q.status === 'accepted' &&
              normalize(q.field) === normalize(f.field) &&
              q.batch === f.batch &&
              exactKey(q.value) === exactKey(f.value) &&
              basis?.origin &&
              s.origin &&
              basis.hash !== s.hash &&
              normalize(s.origin) !== normalize(basis.origin)
            )
          }),
          '需要另一独立来源的已采纳值才能标记多源印证',
        )
      change.level = level
    }
    await ctx.change('resolve', { ...change, rev })
    const after = current(ctx),
      saved = after.doc.facts.find((q) => q.id === f.id)
    need(saved, 'Resolved fact is missing')
    return { rev: after.rev, id: saved.id, field: saved.field, status: saved.status, level: saved.level }
  }
  tool(
    'evidence_nominate',
    '将一个规格随出处写为候选。通用接插件图纸仅可填「板边机械基准 · 具体特征」字段，值为单一原文毫米数值，不能当作产品「外形尺寸」。正文必须逐字引用连续原句，照片必须有原图 box 并说明可见事实。同版点位使用 ref 及明示器件值。现有相同项会原样返回。',
    fact,
    nominate,
  )
  tool(
    'evidence_resolve',
    '复核一条已存在的候选，重传候选原句和数值，说明取舍依据。区域盲读可直接按候选编号与读数复核。采纳前回查原文，第三方只用 observed。不得把已采纳记录改成推测。',
    resolve,
    resolveOne,
  )
  tool(
    'evidence_sheet',
    '批量处理 1～16 条规格。仅传 nominate 候选数组或仅传 resolve 复核数组。每条仍须连续原句与具体值，区域盲读复核可直接传候选编号及数值。按输入顺序返回结果，逐条写入，失败仅重试该行。',
    obj({
      nominate: z.array(fact).min(1).max(16).optional(),
      resolve: z.array(resolve).min(1).max(16).optional(),
    }),
    async (p) => {
      need(Boolean(p.nominate) !== Boolean(p.resolve), '同一次只能提名或复核，请先读回候选')
      const verify = readingPass(ctx)
      const items = p.nominate || p.resolve
      need(items, 'Missing review rows')
      type Success = Awaited<ReturnType<typeof resolveOne> | ReturnType<typeof nominate>>
      const rows: ({ index: number; ok: false; issue: string } | ({ index: number; ok: true } & Success))[] =
        []
      for (const [index, row] of items.entries()) {
        current(ctx)
        try {
          const item = 'candidate' in row ? await resolveOne(row, verify) : await nominate(row)
          rows.push({ index, ok: true, ...item })
        } catch (e) {
          ctx.signal?.throwIfAborted()
          if (
            ['STALE', 'CORRUPT', 'REVIEWED'].includes(
              String(e != null && typeof e === 'object' && 'code' in e ? e.code : undefined),
            )
          )
            throw e
          rows.push({
            index,
            ok: false,
            issue: String((e instanceof Error ? e.message : String(e)) || '未写入').slice(0, 360),
          })
        }
      }
      return {
        rows,
        written: rows.filter((q) => q.ok && !('unchanged' in q && q.unchanged)).length,
        failed: rows.filter((q) => !q.ok).length,
        rev: current(ctx).rev,
      }
    },
  )
}

const boardIdentity = obj({ ...location, boardNo: str(104), revision: str(80), note: str(278) })
export function boardTools(ctx: EvidenceContext) {
  const { tool } = ctx
  tool(
    'evidence_board_identity',
    '仅补录经独立原图、手册或厂商文档证明的 PCB 板号与 PCB 修订。不得将产品、手册或 BIOS 版本号当作 PCB 版本。',
    boardIdentity,
    async (p) => {
      const s = verifyCitation(ctx, p),
        { doc, rev } = current(ctx),
        d = doc.identity
      requireScope(ctx.lib, doc, s)
      need(!d.boardNo || exactKey(d.boardNo) === exactKey(p.boardNo), '已登记另一板号')
      need(!d.revision || exactKey(d.revision) === exactKey(p.revision), '已登记另一修订')
      if (s.extracted)
        need(
          literal(p.quote).includes(p.boardNo) && literal(p.quote).includes(p.revision),
          '原句必须同时列明实际板号与修订',
        )
      if (d.boardNo && d.revision) return { unchanged: true, boardNo: d.boardNo, revision: d.revision }
      const scopeNote = [d.scopeNote, 'PCB 依据 ' + s.id + ' ' + describe(p, p.note)]
        .filter(Boolean)
        .join('。')
      need(scopeNote.length <= 600, '请缩短板号依据，保留原有版本说明')
      const identity: Partial<Identity> = { scopeNote }
      if (!d.boardNo) identity.boardNo = p.boardNo
      if (!d.revision) identity.revision = p.revision
      await ctx.change('identity', { identity, rev })
      return { identity: current(ctx).doc.identity }
    },
  )
  tool(
    'evidence_board_bind',
    '绑定同板号同修订点位并写入交叉核对。proof 是独立照片、手册或图纸 source，note 写出孔、座、板号和版本对照。',
    obj({
      source: srcId,
      proof: srcId,
      note: z.string().trim().min(8).max(780),
    }),
    async (p) => {
      const s = source(ctx, p.source),
        proof = source(ctx, p.proof),
        { doc, rev } = current(ctx)
      need(
        s.board && compatible(doc.identity, s) && proof.hash !== s.hash,
        '点位与当前身份不匹配或缺独立依据',
      )
      need(doc.board.mode !== 'bound' || doc.board.source === s.id, '已经绑定其它同版资料，不能无复核替换')
      if (doc.board.mode === 'bound') return { board: doc.board, unchanged: true }
      await ctx.change('board', { mode: 'bound', ...p, rev })
      return { board: current(ctx).doc.board, counts: s.board.counts, level: s.board.level }
    },
  )
  tool(
    'evidence_board_absent',
    '确实未获同版点位时记录实际检索。checks 含所查公开网址、带完整型号或板号的搜索词及未命中原因；不保存登录链接。未获同版时只能按外观继续。',
    obj({
      checks: z
        .array(obj({ url: str(1350), query: str(160), outcome: str(150) }))
        .min(1)
        .max(4),
      limitation: z.string().trim().min(5).max(230),
    }),
    async (p) => {
      const { doc } = current(ctx)
      need(doc.board.mode !== 'bound', '已绑定点位，不得改写为缺失')
      need(
        !doc.sources.some(
          (s) => s.board && !s.board.counts.conflicting && !s.quarantine && compatible(doc.identity, s),
        ),
        '已有同版点位，须先核对该文件',
      )
      const queries = p.checks.map((q) => ({ ...q, url: publicURL(q.url).href }))
      need(
        queries.some((q) => {
          const scope = evidenceScope(doc.identity, { body: q.query })
          return (
            (scope.strict ? scope.eligible : identityMatches(doc.identity, q.query)) ||
            (doc.identity.boardNo && normalize(q.query).includes(normalize(doc.identity.boardNo)))
          )
        }),
        '至少一次检索须包含完整 SKU、产品名或已核对的板号',
      )
      const note = [
        '同版点位未取得',
        ...queries.map((q) => new URL(q.url).hostname + '「' + q.query + '」' + q.outcome),
        p.limitation,
      ].join('。')
      need(note.length <= 850, '请精简检索说明，保留型号、来源和边界')
      for (const q of queries) {
        if (current(ctx).doc.links.some((l) => l.url === q.url)) continue
        await ctx.change('addLink', {
          link: {
            title: '点位检索 · ' + q.query.slice(0, 115),
            url: q.url,
            role: 'board',
            owner: 'community',
            note: q.outcome,
          },
        })
      }
      const { rev, doc: latest } = current(ctx)
      need(
        latest.board.mode !== 'bound' &&
          !latest.sources.some(
            (s) => s.board && !s.board.counts.conflicting && !s.quarantine && compatible(latest.identity, s),
          ),
        '已获得同版本点位，不能记作缺失',
      )
      if (latest.board.note !== note) await ctx.change('board', { mode: 'absent', note, rev })
      return { board: current(ctx).doc.board, searches: queries.length }
    },
  )
}
