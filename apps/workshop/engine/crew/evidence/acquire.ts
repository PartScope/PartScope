import type { Source } from '../../project-types.ts'
import type { EvidenceContext } from './reference.ts'
import { z } from 'zod'
import { galleryTool } from './gallery.ts'
import { evidenceScope, scopeReader } from './scope.ts'
import sharp from 'sharp'
import { rasterPDF, formats } from '../../collect.ts'
import { policy } from '../../../rules/contract.ts'
import { packFormat } from '../../cadpack.ts'
import { need, requireValue, sha, Problem } from '../../util.ts'
import { publicURL, fetchPublic } from './network.ts'
import { scanPage, selectLinks, snippet, identityMatches } from './pages.ts'
import { obj, str, srcId, linkParams, pageNo, source, current, brief, picture } from './reference.ts'

const web = str(1800)
const roles = ['spec', 'manual', 'photo', 'teardown', 'drawing', 'schematic', 'other', 'board']
const validView = Object.keys(policy.views)
const photoRoles = ['photo', 'teardown', 'drawing', 'schematic', 'other']
const capture = obj({
  url: web,
  label: str(168),
  origin: str(250),
  role: z.enum(roles),
  owner: z.enum(['maker', 'review', 'community']),
  view: z.enum(validView).optional(),
  pageSource: srcId.optional(),
  confirmView: z.boolean().optional(),
  note: str(480),
  boardNo: str(104).optional(),
  revision: str(80).optional(),
  batch: str(90).optional(),
})
type Packet = Awaited<ReturnType<typeof fetchPublic>>
export type EvidenceFile = Packet &
  Awaited<ReturnType<typeof examine>> & { sha256: string; original: string; fromPreview: boolean }
export type CaptureRequest = Omit<z.output<typeof capture>, 'url'>
type Snapshot = { ends: number; packet: Packet }
function classify({ bytes, mime, url }: Packet) {
  const head = bytes.subarray(0, 700).toString('utf8').trimStart()
  if (packFormat(bytes) || head.startsWith('$HEADER') || head.startsWith('(kicad_pcb')) return 'board'
  if (head.startsWith('%PDF-')) return 'pdf'
  if (/<(?:!doctype\s+html|html|table|body|head)\b/i.test(head) || /html/.test(mime)) return 'html'
  if (/\.(?:cad|gcd|brd|kicad_pcb|bdv|bvr|asc|fz)$/i.test(new URL(url).pathname)) return 'board'
  if (/^text\/|json|xml/i.test(mime) || /\.(?:md|txt|csv|tsv|json|xml)$/i.test(new URL(url).pathname))
    return 'text'
  return 'image'
}
async function examine(packet: Packet) {
  const { url, bytes } = packet
  const type = classify(packet)
  need(type === 'image' || !packet.mime.startsWith('image/'), '资源内容与图片声明不一致')
  if (type === 'html') {
    const page = scanPage(bytes, url)
    return { type, filename: 'page.html', page }
  }
  if (type === 'image') {
    let info: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>
    try {
      info = await sharp(bytes, { limitInputPixels: 60000000, animated: false }).metadata()
    } catch {
      throw new Problem('未识别为可用原图、公开文档或可读点位资料')
    }
    need(formats.includes(info?.format) && info.width >= 16 && info.height >= 16, '只支持可解码的原始产品图')
    return { type, filename: 'photo.' + info.format }
  }
  if (type === 'board') return { type, filename: packFormat(bytes) ? 'layout.zip' : 'layout.cad' }
  return { type, filename: type === 'pdf' ? 'manual.pdf' : 'document.txt' }
}
function expirePreview(reference: WeakRef<Map<string, Snapshot>>, url: string, until: number) {
  const active = reference.deref()
  if (active?.get(url)?.ends === until) active.delete(url)
}
export function collectTools(ctx: EvidenceContext, request = fetchPublic) {
  const { tool, role } = ctx
  if (['teardown', 'collect'].includes(role))
    tool(
      'evidence_partial',
      '独立读过 ref_image 后，纠正错误归在 detail 的局部拆解实拍。必须能看见拆下护板后的真实内部或裸露 PCB，原片仍单独归档，列明可见范围和绝不可据此制作的部位。',
      obj({
        source: srcId,
        area: z.tuple([z.int().nonnegative(), z.int().nonnegative(), z.int().positive(), z.int().positive()]),
        visible: z.string().trim().min(24).max(186),
        unknown: z.string().trim().min(20).max(180),
      }),
      async (p) => {
        const { doc, rev } = current(ctx),
          s = source(ctx, p.source)
        need(
          s.format === 'image' &&
            !s.parent &&
            !s.quarantine &&
            ['photo', 'teardown'].includes(s.role) &&
            s.view === 'detail' &&
            s.width &&
            s.height &&
            Math.max(s.width, s.height) >= policy.viewMinPx &&
            !doc.align[s.id] &&
            ctx.inspectedSources?.get(s.id) === s.hash,
          '仅可归类本轮已查阅、未配准的实拍细节原片',
        )
        const grade = scopeReader(ctx.lib, doc),
          usable = (q: Source) => !grade(q).strict || grade(q).eligible
        need(
          usable(s) &&
            doc.sources.some(
              (q) =>
                q.id !== s.id &&
                q.view === 'detail' &&
                q.format === 'image' &&
                !q.parent &&
                !q.quarantine &&
                ['photo', 'teardown'].includes(q.role) &&
                Math.max(q.width ?? 0, q.height ?? 0) >= policy.viewMinPx &&
                usable(q),
            ),
          '需另有可核对的独立细节视角及本料号证据',
        )
        const [x, y, w, h] = p.area
        need(w >= 60 && h >= 60 && x + w <= s.width && y + h <= s.height, '请标出原图像素范围')
        const label = '局部拆解 · ' + s.label.slice(0, 170)
        const note =
          '局部可见区域 [' +
          p.area.join(',') +
          '] ' +
          p.visible +
          '。不可据图确认 ' +
          p.unknown +
          '。' +
          (s.note || '').slice(0, 300)
        await ctx.change('sourceInfo', {
          source: s.id,
          rev,
          meta: { view: 'bare', role: 'teardown', label, note },
        })
        const saved = source(ctx, s.id)
        need(saved.id === s.id && saved.view === 'bare', '原件发生变化')
        return { source: brief(saved), limit: note, partial: true }
      },
    )
  // Reuse the exact bytes held by the on-screen photo preview.
  const snapshots = new Map<string, Snapshot>()
  const keepFor = 180000,
    maximum = 48 * 1024 ** 2
  const alive = new WeakRef(snapshots)
  ctx.signal?.addEventListener('abort', () => alive.deref()?.clear(), { once: true })
  function remember(raw: EvidenceFile) {
    const now = Date.now(),
      url = raw.original
    snapshots.delete(url)
    for (const [k, v] of snapshots) if (v.ends <= now) snapshots.delete(k)
    if (raw.bytes.length > maximum) return
    const stored = { url: raw.url, chain: [...raw.chain], mime: raw.mime, bytes: Buffer.from(raw.bytes) }
    let n = stored.bytes.length
    for (const v of snapshots.values()) n += v.packet.bytes.length
    while (n > maximum || snapshots.size >= 4) {
      const entry = snapshots.entries().next().value
      if (!entry) break
      const [first, item] = entry
      n -= item.packet.bytes.length
      snapshots.delete(first)
    }
    snapshots.set(url, { ends: now + keepFor, packet: stored })
    setTimeout(() => expirePreview(alive, url, now + keepFor), keepFor).unref()
  }
  const requestFile = async (raw: string, limit?: number, deadline?: AbortSignal, reuse = false) => {
    current(ctx)
    const url = publicURL(raw).href
    const signal = deadline && ctx.signal ? AbortSignal.any([deadline, ctx.signal]) : deadline || ctx.signal
    const saved = reuse && snapshots.get(url)
    if (saved && saved.ends <= Date.now()) snapshots.delete(url)
    const fromPreview = !!(saved && saved.ends > Date.now())
    const packet = fromPreview ? saved.packet : await request(url, { signal, limit })
    current(ctx)
    need(
      packet.chain?.length &&
        packet.chain[0] === url &&
        packet.chain.at(-1) === packet.url &&
        packet.chain.every((href) => publicURL(href).href === href),
      '预览原始网址或公开跳转链不一致',
    )
    const digest = sha(packet.bytes)

    const info = await examine(packet)
    return { ...packet, ...info, sha256: digest, original: url, fromPreview }
  }
  tool(
    'evidence_explore',
    '检查公开 HTTPS 产品页、手册、论文或图片，枚举图集与原图地址，确认标题与产品编号。仅读取，不入库。query 筛选链接，find 查询正文。',
    obj({
      url: web,
      ...linkParams,
      find: str(163).optional(),
      page: pageNo.optional(),
    }),
    async ({ url, find = '', page = 1, ...filters }) => {
      const canonical = publicURL(url).href
      snapshots.delete(canonical)
      const raw = await requestFile(canonical)
      const meta = { url: raw.url, chain: raw.chain, type: raw.type, bytes: raw.bytes.length }
      const { identity } = current(ctx).doc
      let detail = {}
      if (raw.page) {
        const { body, title, links } = raw.page
        const scope = evidenceScope(identity, { title, body })
        detail = {
          title,
          scope,
          skuOrName: scope.strict ? scope.eligible : identityMatches(identity, body),
          excerpt: snippet(body, find),
          ...selectLinks(links, filters),
        }
      } else if (raw.type === 'text') detail = { excerpt: snippet(raw.bytes.toString('utf8'), find) }
      else if (raw.type === 'image' || raw.type === 'pdf') {
        const bytes = raw.type === 'pdf' ? await rasterPDF(raw.bytes, page) : raw.bytes
        detail = await picture(bytes, { maxEdge: 1060 })
      }
      current(ctx)
      remember(raw)
      return { ...meta, ...detail, snapshotSeconds: snapshots.has(canonical) ? keepFor / 1000 : 0 }
    },
  )
  const archive = async (p: CaptureRequest, raw: EvidenceFile) => {
    const board = p.role === 'board'
    need(!board || role === 'boardview' || role === 'collect', '点位文件只能由点位工序处理')
    const cited = p.pageSource && source(ctx, p.pageSource)
    if (cited) need(cited.extracted && cited.url, '请指明本项目已归档的公开图集页')
    const { doc, rev: beforeVersion } = current(ctx)
    const existing = doc.sources.find((s) => s.hash === raw.sha256)
    if (existing && p.confirmView) {
      const proof = scopeReader(ctx.lib, doc)(existing)
      need(
        ['facts', 'teardown', 'official', 'collect'].includes(role) &&
          p.owner === existing.owner &&
          p.role === 'photo' &&
          !existing.quarantine &&
          existing.url === raw.original &&
          existing.format === 'image' &&
          !existing.parent &&
          ['other', 'photo'].includes(existing.role) &&
          existing.view === 'other' &&
          !doc.align[existing.id] &&
          p.view &&
          ['front', 'back', 'detail', 'angle', 'side'].includes(p.view) &&
          proof.labelFact &&
          !proof.linkage,
        '仅可给已独立核准料号的本张未分类原图补充外观视角',
      )
      await ctx.change('sourceInfo', {
        source: existing.id,
        meta: { role: 'photo', view: p.view },
        rev: beforeVersion,
      })
      const after = current(ctx),
        saved = source(ctx, existing.id)
      return {
        source: brief(saved),
        scope: scopeReader(ctx.lib, after.doc)(saved),
        duplicate: true,
        rev: after.rev,
        confirmed: true,
      }
    }
    need(!p.confirmView, '未匹配到同一已归档的原件和料号记录')
    if (existing)
      return {
        source: brief(existing),
        scope: scopeReader(ctx.lib, doc)(existing),
        duplicate: true,
        unchanged: true,
        quarantine: existing.quarantine,
      }
    need(raw.type !== 'board' || board, '点位资料请交给点位角色')
    need(!board || raw.type === 'board' || raw.type === 'text', '需要公开明文点位或受支持的单文件压缩包')
    if (board) need(p.boardNo && p.revision, '点位文件需先核实板号与修订')
    if (raw.type === 'image') {
      const rating = scopeReader(ctx.lib, doc)
      if (p.view && !['other', 'drawing'].includes(p.view)) {
        const pending = {
          format: 'image' as const,
          url: raw.original,
          id: raw.sha256,
          hash: raw.sha256,
          role: p.role,
          view: p.view,
          owner: p.owner,
          batch: p.batch,
        }
        const match = rating(pending)
        const provenance =
          !cited ||
          (match.linkage === 'same-listing'
            ? match.parent === cited.id
            : rating(cited).eligible && match.parent === cited.id)
        need(
          !match.strict || (match.eligible && provenance),
          '当前图像缺少同一完整 SKU 的原始图集链路。' +
            match.label +
            '。' +
            match.flags.join('。') +
            '。可改为 other 保留检索线索。',
        )
      }
      need(photoRoles.includes(p.role) && p.view, '必须给出真实照片视角与相符用途')
      if (p.view === 'bare')
        need(['photo', 'teardown'].includes(p.role), '拆解必须是实拍，原理图不能代替拆解照片')
    } else {
      need(
        p.role !== 'photo' && (!p.view || ['other', 'drawing'].includes(p.view)),
        '网页、PDF 与点位资料不能冒充产品实拍',
      )
    }
    const note = [
      p.note,
      cited ? '图集来源 ' + cited.id : '',
      raw.original !== raw.url
        ? '经 HTTPS 跳转，原站 ' + new URL(raw.original).hostname + '，资源域 ' + new URL(raw.url).hostname
        : '',
    ]
      .filter(Boolean)
      .join('。')
    const meta = {
      label: p.label,
      origin: p.origin,
      role: p.role,
      owner: p.owner,
      view: p.view || 'other',
      url: raw.type === 'image' ? raw.original : raw.url,
      note,
      terms: '仅供当前工坊内部核对，原文件不随展示包分发。',
      filename: raw.filename,
      boardNo: p.boardNo,
      revision: p.revision,
      batch: p.batch,
    }
    const before = doc.facts.length
    const edited = await ctx.change('source', { meta }, raw.bytes)
    const { doc: after, rev } = current(ctx)
    const saved =
      (edited?.target && after.sources.find((s) => s.id === edited.target)) ||
      after.sources.find((s) => s.hash === raw.sha256)
    need(saved, '归档编号未返回，请用 ref_overview 查看工单')
    const scope = scopeReader(ctx.lib, after)(saved)
    return {
      source: brief(saved),
      scope,
      rev,
      duplicate: false,
      quarantine: saved.quarantine,
      chain: raw.chain,
      addedCandidates: after.facts.slice(before).filter((f) => f.source === saved.id).length,
      skuOrName: raw.page
        ? scope.strict
          ? scope.eligible
          : identityMatches(after.identity, raw.page.body)
        : undefined,
    }
  }
  if (['official', 'teardown', 'collect'].includes(role)) galleryTool(ctx, requestFile, archive)
  tool(
    'evidence_capture',
    '下载并追加到当前工单。role 是用途，owner 按实际来源填写。图像必须如实选 view，拆解不足标明局部和盲区。可传已归档的图集 pageSource。已独立核准料号的未分类照片，仅可用同一原件传 confirmView 补充外观方向。手册填写 manual，论文用 drawing、teardown 或 other。',
    capture,
    async (p) => {
      need(p.role !== 'board' || role === 'boardview' || role === 'collect', '点位文件只能由点位工序处理')
      const raw = await requestFile(p.url, undefined, undefined, true)
      const result = await archive(p, raw)
      snapshots.delete(raw.original)
      return { ...result, fromPreview: raw.fromPreview }
    },
  )
  tool(
    'evidence_drawing',
    '从本项目已归档 PDF 另存一页为图纸，保留原页出处。不作为实拍原图使用。',
    obj({ source: srcId, page: pageNo }),
    async (p) => {
      const s = source(ctx, p.source)
      need(s.format === 'pdf' && (s.pages ?? 0) >= p.page, '需要已有手册和有效页码')
      const prior = current(ctx).doc.sources.find(
        (q) => q.parent?.source === s.id && q.parent.page === p.page,
      )
      if (prior) return { source: brief(prior), duplicate: true }
      const edited = await ctx.change('page', p)
      const found = current(ctx).doc.sources.find(
        (q) => q.id === edited?.target || (q.parent?.source === s.id && q.parent.page === p.page),
      )
      return { source: brief(requireValue(found, '未取得手册页的档案编号')) }
    },
  )
}
