import { at } from './coordinates.ts'
import type {
  Identity,
  NewProject,
  Project,
  Source,
  Fact,
  ProjectChange,
  SourceMeta,
  FactDraft,
  SourceLink,
  ProjectEdit,
} from './project-types.ts'
import type { Library } from './library.ts'
import {
  need,
  requireValue,
  uid,
  text,
  now,
  num,
  oneOf,
  normalize,
  sha,
  Problem,
  safeId,
  safeURL,
  excerpt,
} from './util.ts'
import { metaFromLink } from './queue.ts'
import { policy, recipes, recipeFor, rolesFor } from '../rules/contract.ts'
import { collect, describeSource, remote, rasterPDF, decodeImage } from './collect.ts'
import { validateBom, csvParts } from './assembly.ts'
import { calibrate } from '../lib/spatial.ts'
import { inspectModel } from './glb.ts'
import { bindEntries, bindOne, unbind, verifyStock } from './stock/bindings.ts'
import { setProfile } from './profile.ts'
import { bindFit } from './fit-record.ts'
import { requireCoverage } from './crew/coverage.ts'
import { requireEntry } from './production/entry.ts'
import { audit, compatible, contentDigest, reviewDigest, alignmentProblems } from './audit.ts'
import { verifyStorage } from './library.ts'
import { mismatch, parseOfficial } from './signals.ts'
import { reconcileSelection } from './inventory.ts'
import { referenceFrame } from './crew/evidence/frame.ts'

export const defaults = {
  manufacturer: '',
  name: '',
  sku: '',
  revision: '',
  boardNo: '',
  variant: '',
  batch: '',
  scopeNote: '',
  width: 0,
  height: 0,
  depth: 0,
  basis: '',
  dimensionNote: '',
}
export function identify(p: Partial<Identity> = {}): Identity {
  const d = { ...defaults }
  for (const k of Object.keys(defaults) as (keyof Identity)[]) {
    const v = p[k] ?? defaults[k]
    if (k === 'width' || k === 'height' || k === 'depth') d[k] = num(v || 0, k, 0, 5000)
    else d[k] = text(v, k, ['dimensionNote', 'scopeNote'].includes(k) ? 600 : 170, k === 'name')
  }
  return d
}
export function design(input: NewProject): Project {
  const category = oneOf(input.category, recipes, '品类')
  return {
    schema: 1,
    id: safeId(input.id || uid(category)),
    category,
    identity: identify(input.identity),
    sandbox: category === 'fixture',
    links: [],
    sources: [],
    board: { mode: 'pending', source: '', proof: '', note: '' },
    facts: [],
    align: {},
    bom: { parts: [], zones: [], exemptions: [] },
    exceptions: {},
    zoneNote: '',
    model: null,
    comparisons: {},
    approval: null,
  }
}
export function newProject(lib: Library, p: NewProject) {
  const doc = design(p)
  // Part of the durable revision, including when a worker project is
  // transferred to a workshop that has no local preview cache.
  if (!doc.sandbox) doc.entryPolicy = 1
  return lib.commit(doc, 0, '建立项目')
}
export function sourceOf(doc: Project, id?: string) {
  const s = doc.sources.find((s) => s.id === id)
  return requireValue(s, '当前项目中找不到此资料。请刷新后重试', 404)
}
export function pagesOf(lib: Library, s: Source) {
  const rows = s.extracted ? lib.data(s.extracted) : []
  need(Array.isArray(rows) && rows.every((r: unknown) => typeof r === 'string'), '文档文字数据无效')
  return rows as string[]
}
export function snapshot(lib: Library, id: string, rev?: number) {
  const r = lib.read(id, rev)
  return { ...r, audit: audit(lib, r.doc), releases: lib.listVersions(id), attempts: lib.attempts(id) }
}
export function summary(lib: Library, id: string) {
  const { doc, rev, note, at } = lib.read(id)
  const { name, sku, manufacturer, variant } = doc.identity
  return {
    id,
    rev,
    at,
    note,
    name,
    manufacturer,
    sku,
    variant,
    category: doc.category,
    cover: doc.cover,
    parts: doc.bom.parts.length,
    ...(doc.optics ? { opticalStudy: true } : {}),
    ...(doc.factory
      ? { assembly: doc.factory.receipt?.asset === doc.model?.hash && doc.model ? 'proof' : 'work' }
      : {}),
    sandbox: doc.sandbox,
    photos: doc.sources.length,
    board: doc.sources.find((s) => s.board)?.board?.counts?.references,
    hasModel: !!doc.model,
    signed: !!doc.approval && doc.approval.digest === reviewDigest(doc),
  }
}
const adoption = (s: Source) =>
  ['maker', 'measurement', 'fixture'].includes(s.owner) ? 'verified' : 'observed'
const normQuote = (s: string) => excerpt(s).normalize('NFKC')
export function makeFact(lib: Library, doc: Project, f: FactDraft, method = 'manual', agent?: Fact['agent']) {
  const s = sourceOf(doc, f.source)
  need(!s.quarantine, '这份资料正在隔离，请先核对来源')
  const fact: Fact = {
    id: uid('f'),
    field: text(f.field, '字段', 110, true),
    value: text(f.value, '数值', 520, true),
    source: s.id,
    quote: text(f.quote, '原文或位置说明', 920, true),
    page: num(f.page || 1, '页码', 1, s.pages || 1),
    level: oneOf(f.level || adoption(s), policy.levels, '证据等级'),
    batch: text(f.batch || s.batch, '批次', 95),
    status: 'candidate',
    reason: '',
    method,
    created: now(),
  }
  need(Number.isInteger(fact.page), '页码需为整数')
  if (s.extracted) {
    const raw = requireValue(pagesOf(lib, s)[fact.page - 1], '页码不在资料范围内')
    need(normQuote(raw).includes(normQuote(fact.quote)), '无法回查原文，请从该页复制连续原句')
  } else if (s.format === 'board') {
    const b = lib.board(s),
      ref = text(f.ref || f.quote, '位号', 100, true)
    const p = b.parts.find((p) => p.ref === ref)
    need(p, '位号不存在，请核对大小写和面别')
    fact.ref = ref
    fact.quote = ref + ' · ' + (p.value || '缺少料号') + ' · ' + p.footprint
    fact.level = 'observed'
    need(p.value && p.value.includes(fact.value), '点位图只支持记录该位号明示的器件值')
  } else if (s.format === 'image' && f.box) {
    const box = f.box
    need(s.width && s.height, '原图尺寸缺失')
    need(Array.isArray(box) && box.length === 4 && box.every(Number.isFinite), '候选区域在原图范围外')
    const x = at(box, 0),
      y = at(box, 1),
      w = at(box, 2),
      h = at(box, 3)
    need(
      x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= s.width + 0.01 && y + h <= s.height + 0.01,
      '候选区域在原图范围外',
    )
    fact.box = box
  }
  if (s.format === 'report') fact.batch = s.batch
  if (agent) fact.agent = agent
  return fact
}
export function appendFacts(
  lib: Library,
  doc: Project,
  records: FactDraft[],
  method = 'manual',
  agent?: Fact['agent'],
) {
  need(Array.isArray(records) && records.length <= 140, '单次候选最多 140 条')
  let count = 0
  for (const f of records) {
    const fact = makeFact(lib, doc, f, method, agent)
    if (
      !doc.facts.some(
        (g) =>
          g.field === fact.field &&
          g.value === fact.value &&
          g.source === fact.source &&
          g.page === fact.page &&
          g.batch === fact.batch &&
          g.quote === fact.quote,
      )
    ) {
      doc.facts.push(fact)
      count++
    }
  }
  need(doc.facts.length <= 5000, '单个项目已超过 5000 条规格')
  return count
}
export function localCandidates(lib: Library, doc: Project, s: Source) {
  if (s.quarantine) return []
  if (s.format === 'report')
    return Object.entries(s.fields ?? {}).map(([field, value]) => ({
      field,
      value,
      source: s.id,
      quote: field + ' = ' + value,
    }))
  if (!s.extracted) return []
  const fields: string[] = recipeFor(doc.category)
    .facts.slice()
    .map(String)
    .concat([
      '型号',
      '料号',
      '版本',
      '板号',
      'PCB',
      '主控',
      '闪存',
      '显存',
      '重量',
      'USB4',
      '接口',
      '尺寸',
      '连接器',
      '外形尺寸',
      '内存',
      '芯片组',
      '供电',
      '容量',
    ])
  const exact = new Set(fields.map(normalize))
  const pageList = pagesOf(lib, s)
  const records = parseOfficial(doc, s, pageList)
  for (const [i, page] of pageList.entries()) {
    for (const line of page.split(/\r?\n|[|；]/)) {
      const m = line.trim().match(/^([^\t=:：]{1,30})\s*[:：=\t]\s*(.{1,190})$/u)
      if (!m || !exact.has(normalize(m[1]))) continue
      const field = fields.find((k) => normalize(k) === normalize(m[1]))
      if (!field || !m[2]) continue
      records.push({ field, value: m[2], source: s.id, quote: line, page: i + 1 })
      if (records.length >= 80) return records
    }
  }
  return records
}
export async function attach(lib: Library, doc: Project, bytes: Buffer, meta: SourceMeta) {
  const s = await collect(lib, bytes, meta)
  need(doc.sandbox || s.owner !== 'fixture', '真实产品不能使用夹具资料')
  const old = doc.sources.find((v) => v.id === s.id)
  if (old) {
    need(old.hash === s.hash, '资料指纹前缀冲突，请另存后重试')
    return { s: old, duplicate: true, added: 0 }
  }
  need(doc.sources.length < 600, '单个项目资料超过 600 份，请拆分版本')
  doc.sources.push(s)
  if (s.extracted) s.quarantine = mismatch(doc, s, pagesOf(lib, s))
  const candidates = localCandidates(lib, doc, s)
  const added = appendFacts(lib, doc, candidates, s.format === 'report' ? 'report' : 'local')
  return { s, duplicate: false, added }
}
export function registration(doc: Project, s: Source, input: ProjectChange) {
  const { width, height } = doc.identity
  need(width > 0 && height > 0, '请先填写产品正视长宽')
  need(['image', 'board'].includes(s.format), '选择原图或点位文件进行标定')
  const side = oneOf(input.side, ['front', 'back'], '面别')
  if (s.format === 'image' && ['front', 'back'].includes(s.view))
    need(s.view === side, '面别与原图视角不符，请检查资料信息')
  if (s.format === 'board') need(side === 'front', '点位文件采用正视公共坐标，请保持正面配准')
  need(Array.isArray(input.points) && input.points.length <= 120, '定位点格式无效')
  const b = s.board?.bounds
  const points = input.points.map((p) => {
    need(
      Array.isArray(p?.px) && p.px.length === 2 && Array.isArray(p.mm) && p.mm.length === 2,
      '每个点都需要原始位置与毫米坐标',
    )
    return {
      px: [
        num(p.px[0], '原始 X', b?.left ?? 0, b?.right ?? s.width),
        num(p.px[1], '原始 Y', b?.top ?? 0, b?.bottom ?? s.height),
      ],
      mm: [num(p.mm[0], 'X', 0, width), num(p.mm[1], 'Y', 0, height)],
      check: p.check === true,
    }
  })
  let a: ReturnType<typeof calibrate>
  try {
    a = calibrate(points, side, width, height)
  } catch (err) {
    throw new Problem(err instanceof Error ? err.message : String(err))
  }
  return { ...a, side, width, height, points, hash: s.hash }
}
export function decideBoard(doc: Project, p: ProjectChange) {
  const mode = oneOf(p.mode, ['pending', 'bound', 'absent'], '点位判断')
  const decision = { mode, source: '', proof: '', note: text(p.note, '比对说明', 850, mode !== 'pending') }
  if (mode === 'bound') {
    const s = sourceOf(doc, p.source),
      photo = sourceOf(doc, p.proof)
    need(s.board && compatible(doc.identity, s), '项目与文件的板号和修订必须分别一致。可保持为独立参考。')
    need(
      s.id !== photo.id && photo.format !== 'board' && photo.format !== 'report' && s.hash !== photo.hash,
      '请用另一份照片、图纸或手册核对同一版次',
    )
    need(decision.note.length >= 4, '写明板号、定位孔或接口的交叉核对结果')
    need(!s.board.counts.conflicting, '请先处理冲突网络')
    decision.source = s.id
    decision.proof = photo.id
  }
  doc.board = decision
}
function cleanLink(p: Partial<SourceLink>) {
  const r = {
    id: uid('l'),
    title: text(p.title, '线索名称', 150, true),
    url: safeURL(p.url),
    note: text(p.note, '线索说明', 550),
    role: oneOf(p.role || 'other', policy.roles, '用途'),
    owner: oneOf(p.owner || 'community', policy.owners, '来源类型'),
    view: oneOf(p.view || 'other', policy.views, '视角'),
    boardNo: text(p.boardNo, '板号', 110),
    revision: text(p.revision, '修订', 85),
  }
  need(r.url, '请填写线索网址')
  return r
}
function droppedSource(doc: Project, id: string) {
  sourceOf(doc, id)
  const busy =
    doc.identity.basis === id ||
    doc.board.source === id ||
    doc.board.proof === id ||
    Object.values(doc.exceptions).some((e) => e.proof === id) ||
    doc.facts.some((f) => f.source === id && f.status !== 'rejected') ||
    [...doc.bom.parts, ...doc.bom.zones, ...doc.bom.exemptions].some((p) => p.proof === id) ||
    doc.sources.some((s) => s.parent?.source === id) ||
    doc.bom.parts.some((p) => p.repeat?.proof === id) ||
    (doc.dispositions || []).some((e) => e.board === id || e.proof === id)
  need(!busy, '资料还被尺寸、规格、点位、零件或衍生页引用，请先解除引用或撤下候选')
  doc.sources = doc.sources.filter((s) => s.id !== id)
  doc.facts = doc.facts.filter((f) => f.source !== id)
  delete doc.align[id]
}
export async function edit(
  lib: Library,
  id: string,
  op: string,
  p: ProjectChange = {},
  bytes?: Buffer,
  author?: Fact['agent'],
): Promise<ProjectEdit> {
  if (op !== 'fetch' || !p.link) return editDocument(lib, id, op, p, bytes, author)
  const link = lib.read(id).doc.links.find((v) => v.id === p.link)
  need(link, '找不到资料链接')
  try {
    const r = await editDocument(lib, id, op, p, bytes)
    lib.attempt(id, link.url, 'saved', 'message' in r ? r.message : r.note)
    return r
  } catch (e) {
    if (!(e instanceof Problem) || e.code !== 'STALE')
      lib.attempt(id, link.url, 'failed', e instanceof Problem ? e.message : '无法解析或保存资料')
    throw e
  }
}
async function editDocument(
  lib: Library,
  id: string,
  op: string,
  p: ProjectChange = {},
  bytes?: Buffer,
  author?: Fact['agent'],
) {
  const rev = p.rev
  need(typeof rev === 'number', '缺少项目修订号')
  lib.compare(id, rev)
  const entry = ['bom', 'bomCsv', 'model'].includes(op) ? requireEntry(lib, id) : null
  if (op === 'restore') return lib.restore(id, rev, num(p.from, '历史修订', 1, rev))
  const { doc } = lib.read(id)
  let note = '',
    message = '',
    target = ''
  switch (op) {
    case 'frameNote': {
      need(!doc.approval && !doc.sandbox && doc.identity.basis, '需有未签核的实际尺寸依据')
      need(p.previous === doc.identity.dimensionNote, '坐标说明已变化，请重新读取', 409, 'STALE')
      const detail = text(p.note, '坐标原点说明', 600, true)
      need(detail.length >= 25 && detail !== p.previous, '请写明坐标原点、参照范围及尺寸局限')
      const seen = new Set<string>()
      for (const side of ['front', 'back'] as const) {
        const s = sourceOf(doc, p[side]),
          a = doc.align[s.id]
        need(
          !s.quarantine &&
            !s.parent &&
            s.format === 'image' &&
            ['photo', 'teardown'].includes(s.role) &&
            !seen.has(s.hash),
          '需要两张独立的正面与背面实物原片',
        )
        need(
          a?.side === side &&
            a.hash === s.hash &&
            a.mirrored === (side === 'back') &&
            !alignmentProblems(a, doc.identity).length &&
            referenceFrame(doc, s, a).usable,
          '需要当前合格的正面和镜像背面配准',
        )
        seen.add(s.hash)
      }
      doc.identity.dimensionNote = detail
      note = '校正坐标原点及参照范围说明 · ' + p.front + ' / ' + p.back
      break
    }
    case 'identity': {
      const ident = identify({ ...doc.identity, ...p.identity })
      if (ident.basis) sourceOf(doc, ident.basis)
      doc.identity = ident
      note = '更新型号、批次或产品尺寸'
      for (const s of doc.sources) if (s.extracted) s.quarantine = mismatch(doc, s, pagesOf(lib, s))
      break
    }
    case 'addLink': {
      need(p.link && typeof p.link === 'object', '缺少资料链接')
      const link = cleanLink(p.link)
      need(!doc.links.some((v) => v.url === link.url), '已存有这条线索')
      doc.links.push(link)
      note = '记录资料线索'
      break
    }
    case 'dropLink':
      doc.links = doc.links.filter((l) => l.id !== p.id)
      note = '移除资料线索'
      break
    case 'source':
    case 'fetch':
    case 'page': {
      let meta: SourceMeta = { ...p.meta, parent: undefined }
      if (op === 'page') {
        const parent = sourceOf(doc, p.source)
        need(parent.format === 'pdf', '请先选取 PDF')
        const page = num(p.page, '页码', 1, parent.pages)
        bytes = await rasterPDF(lib.get(parent.hash), page)
        meta = {
          filename: 'p' + page + '.png',
          label: parent.label.slice(0, 150) + ' · 第 ' + page + ' 页',
          role: 'drawing',
          view: 'drawing',
          origin: parent.origin,
          url: parent.url,
          owner: parent.owner,
          terms: parent.terms,
          parent: { source: parent.id, page },
        }
      }
      if (op === 'fetch') {
        const link = p.link
          ? requireValue(
              doc.links.find((l) => l.id === p.link),
              '找不到资料链接',
            )
          : null
        if (link) meta = metaFromLink(link, meta)
        need(meta.url, '缺少公开资料链接')
        const result = await remote(meta.url)
        bytes = result.bytes
        if (link?.expected)
          need(sha(bytes) === link.expected, '附件内容已变化，核对新版来源后再导入', 409, 'CHANGED')
        meta.filename = meta.filename || result.name
      }
      need(bytes, '缺少资料内容')
      const { s, duplicate, added } = await attach(lib, doc, bytes, meta)
      target = s.id
      note = '归档 ' + s.label
      message = duplicate
        ? '原件已存在，已定位到现有条目'
        : added
          ? '资料入库，另有 ' + added + ' 条规格待核对'
          : '资料已入库'
      break
    }
    case 'sourceInfo': {
      const s = sourceOf(doc, p.source)
      const next = describeSource(s, p.meta)
      if (next.extracted) next.quarantine = mismatch(doc, next, pagesOf(lib, next))
      need(doc.sandbox || next.owner !== 'fixture', '真实产品不能使用夹具资料')
      need(s.format !== 'report' || s.batch === next.batch, '报告批次固定，变更时请重导原件')
      doc.sources[doc.sources.indexOf(s)] = next
      if (s.view !== next.view) delete doc.align[s.id]
      note = '更新来源 ' + next.label
      target = s.id
      break
    }
    case 'reparse': {
      const s = sourceOf(doc, p.source)
      need(s.format === 'board', '请选择点位文件')
      const next = await collect(lib, lib.get(s.hash), { ...s, filename: 'archive.cad' })
      if (next.data !== s.data) {
        s.data = next.data
        s.board = next.board
        if (!doc.sandbox) {
          delete doc.align[s.id]
          if (doc.board.source === s.id)
            doc.board = { mode: 'pending', source: '', proof: '', note: '读取规则已更新，重新核对配准' }
        }
      }
      note = '按最新规则重新解析点位文件'
      break
    }
    case 'dropSource':
      droppedSource(doc, requireValue(p.source, '缺少资料编号'))
      note = '移除未使用的资料'
      break
    case 'scan': {
      const s = sourceOf(doc, p.source)
      if (s.extracted) s.quarantine = mismatch(doc, s, pagesOf(lib, s))
      const added = appendFacts(
        lib,
        doc,
        localCandidates(lib, doc, s),
        s.format === 'report' ? 'report' : 'local',
      )
      note = '重新检查资料 · ' + s.label
      message = s.quarantine ? '已隔离，' + s.quarantine : '新增 ' + added + ' 条候选。已有记录不重复写入。'
      break
    }
    case 'board':
      decideBoard(doc, p)
      note = '更新点位图匹配状态'
      break
    case 'reconcile':
      note = reconcileSelection(lib, doc, p)
      break
    case 'fact': {
      need(p.fact, '缺少候选规格')
      need(appendFacts(lib, doc, [p.fact], author ? 'ai' : 'manual', author), '该候选已经存在')
      note = '补充候选规格 ' + p.fact.field
      target = requireValue(doc.facts.at(-1), '缺少候选规格').id
      break
    }
    case 'resolve': {
      const f = requireValue(
        doc.facts.find((f) => f.id === p.id),
        '找不到待核对规格',
      )
      const s = sourceOf(doc, f.source)
      f.status = oneOf(p.status, ['candidate', 'accepted', 'rejected'], '处理结果')
      f.level = oneOf(p.level || f.level, policy.levels, '证据等级')
      f.reason = text(
        p.reason,
        '采纳或取舍依据',
        600,
        f.status === 'rejected' || (f.level === 'inferred' && f.status === 'accepted'),
      )
      if (f.status === 'accepted') {
        need(f.level !== 'unknown', '请先确定依据，未知项保留为候选')
        if (s.board)
          need(
            doc.board.mode === 'bound' && doc.board.source === s.id && f.level !== 'verified',
            '独立参考的点位项不能采纳为该型号的实装结论',
          )
        if (f.level === 'verified')
          need(
            ['maker', 'fixture', 'measurement'].includes(s.owner),
            '请核对证据等级。厂商或实测才可作为直接验证。',
          )
      }
      note = { accepted: '采纳', candidate: '重新核对', rejected: '撤下候选' }[f.status] + ' · ' + f.field
      target = f.id
      break
    }
    case 'align': {
      const s = sourceOf(doc, p.source)
      doc.align[s.id] = registration(doc, s, p)
      const why = alignmentProblems(doc.align[s.id], doc.identity)
      message = why.length ? '已保存配准，需修正。' + why[0] : '标定通过，含独立检查点'
      note = '标定 ' + s.label
      break
    }
    case 'dropAlign':
      delete doc.align[requireValue(p.source, '缺少资料编号')]
      note = '取消配准'
      break
    case 'bom':
    case 'bomCsv': {
      const bom =
        op === 'bom'
          ? p.bom
          : {
              ...doc.bom,
              parts: [...doc.bom.parts, ...csvParts(requireValue(bytes, '缺少 CSV 文件').toString('utf8'))],
            }
      doc.bom = validateBom(bom)
      if (p.zoneNote !== undefined) doc.zoneNote = text(p.zoneNote, '禁放说明', 500)
      if (p.exceptions !== undefined)
        doc.exceptions = Object.fromEntries(
          Object.entries(p.exceptions).map(([k, x]) => {
            oneOf(k, policy.parts, '类别')
            return [k, { reason: text(x.reason, '不适用理由', 480, true), proof: sourceOf(doc, x.proof).id }]
          }),
        )
      note = '更新零件清单与禁放区'
      break
    }
    case 'stockBind':
      bindOne(lib, doc, p)
      note = '绑定公共模型 ' + p.owner
      break
    case 'stockUnbind':
      unbind(lib, doc, p)
      note = '解除公共件关联 ' + p.owner
      break
    case 'stockBatch': {
      need((p.expected || '') === (doc.stock?.digest || ''), '模型锁定清单已更新，请重新读取', 409, 'STALE')
      need(p.entries, '缺少条目')
      bindEntries(lib, doc, p.entries)
      note = '核对公共件装配 · ' + p.entries.length + ' 个实例'
      break
    }
    case 'profile':
      setProfile(lib, doc, requireValue(bytes, '缺少定义文件'))
      note = '校验并关联 BoardUX 交互定义'
      break
    case 'model': {
      need(Buffer.isBuffer(bytes), '请选择 GLB 文件')
      const meta = await inspectModel(bytes)
      requireCoverage(doc, meta)
      const { meshNodes, ...summary } = meta
      doc.model = {
        hash: lib.put(bytes),
        data: lib.putJSON(meta),
        name: text(p.filename || 'candidate.glb', '模型名称', 190),
        bytes: bytes.length,
        summary: { ...summary, nodes: meshNodes.length },
      }
      if (entry) doc.model.proof = entry.proof
      if (doc.stock) doc.model.stock = await verifyStock(lib, doc, bytes)
      need(!(p.geometry && p.cell), '一个模型不能关联两种独立装配收据')
      if (p.cell) {
        need(
          typeof p.cell === 'string' && /^[a-f0-9]{64}$/.test(p.cell) && lib.present(p.cell),
          '装配收据不存在',
        )
        doc.model.cell = p.cell
        const { verifyCellReceipt } = await import('./crew/cert/index.ts')
        const check = await verifyCellReceipt(lib, doc)
        need(check.ok && check.fit, check.issues?.[0] || '未能独立复算显卡装配', 409, 'CELL_REJECTED')
        bindFit(doc, check.fit)
      }
      if (p.geometry) {
        need(
          typeof p.geometry === 'string' && /^[a-f0-9]{64}$/.test(p.geometry) && lib.present(p.geometry),
          '几何检验记录不存在',
        )
        doc.model.geometry = p.geometry
        const { verifyGeometryReceipt } = await import('./crew/geometry/receipt.ts')
        const check = await verifyGeometryReceipt(lib, doc)
        need(check.ok && check.fit, check.issues?.[0] || '未能独立复算装配收据', 409, 'GEOMETRY_REJECTED')
        bindFit(doc, check.fit)
      }
      note = '检入模型 ' + doc.model.name
      break
    }
    case 'compare': {
      const view = oneOf(p.view, policy.comparisons, '核对视角')
      const s = sourceOf(doc, p.source)
      need(
        doc.model && s.format === 'image' && s.view === rolesFor(view),
        '请选择当前视角对应的实物参考及模型',
      )
      need(Math.max(s.width ?? 0, s.height ?? 0) >= policy.viewMinPx, '参考图分辨率低于验收最低值')
      need(p.digest === contentDigest(doc), '资料或模型已经变化。刷新画面后重新检查。', 409, 'STALE')
      const out = await decodeImage(requireValue(bytes, '缺少图像'))
      need(
        Math.max(out.width, out.height) >= 850 && Math.min(out.width, out.height) >= 360,
        '核对图分辨率不足，请使用独立渲染窗口',
      )
      const { default: sharp } = await import('sharp')
      const stat = await sharp(out.data).stats()
      need(
        stat.channels.slice(0, 3).some((c) => c.stdev > 3),
        '画面接近纯色，请确认已加载模型',
      )
      doc.comparisons[view] = {
        image: lib.put(out.data),
        source: s.id,
        by: text(p.by, '核对人', 90, true),
        note: text(p.note, '核对结论', 730, true),
        digest: p.digest,
        at: now(),
      }
      note = '通过对照 · ' + policy.comparisons[view]
      break
    }
    case 'sign': {
      const a = audit(lib, doc)
      need(a.canSign, '请先处理验收问题。' + (a.issues[0]?.message || ''))
      need(!verifyStorage(lib, doc).length, '存在缺失或变更的原件，请先恢复')
      need(p.digest === a.stamp, '资料已经改变，请重新核对内容', 409, 'STALE')
      if (doc.facts.some((f) => f.status === 'accepted' && f.quote?.startsWith('区域盲读记录/1 '))) {
        const { verifyReadings } = await import('./crew/evidence/readings.ts')
        const check = await verifyReadings(lib, doc)
        need(check.ok, check.issues[0] || '独立读图复验未通过')
        lib.compare(id, rev)
      }
      const checklist = Object.keys(policy.reviews)
      need(
        checklist.every((k) => p.checklist?.[k] === true),
        '请逐项确认后再签核',
      )
      doc.approval = {
        digest: a.stamp,
        ruleDigest: a.ruleDigest,
        checklist,
        by: text(p.by, '签核人', 90, true),
        note: text(p.note, '验收说明', 800, true),
        at: now(),
      }
      note = '签核版本 · ' + doc.approval.by
      break
    }
    default:
      throw new Problem('不支持的操作', 404)
  }
  const updated = lib.commit(doc, rev, note)
  return { ...updated, message: message || note, target }
}
