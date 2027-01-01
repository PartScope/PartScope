import type { CaptureRequest, EvidenceFile } from './acquire.ts'
import type { EvidenceContext } from './reference.ts'
// One bounded image sheet per active role. Selection is by local sheet ID
// and index, never by a caller-supplied replacement source or an image URL
// returned from outside this project's HTTPS reader.
import sharp from 'sharp'
import { createCanvas } from '@napi-rs/canvas'
import { z } from 'zod'
import { scopeReader } from './scope.ts'
import { uid, need } from '../../util.ts'
import { policy } from '../../../rules/contract.ts'
import { current, source, original, obj, str, srcId, picture } from './reference.ts'
import { identityMatches, scanPage } from './pages.ts'
import { publicURL } from './network.ts'
const boxW = 438,
  boxH = 284
const max = 8
const picks = obj({
  number: z.number().int().min(1).max(max),
  view: z.enum(['front', 'back', 'bare', 'side', 'angle', 'detail']),
  label: str(158),
  note: str(352),
  origin: str(180),
  owner: z.enum(['maker', 'review', 'community']),
})
const scheme = obj({
  source: srcId.optional(),
  urls: z.array(str(1800)).min(1).max(max).optional(),
  sheet: str(80).optional(),
  save: z.array(picks).min(1).max(max).optional(),
})
function selectCandidates(ctx: EvidenceContext, key?: string) {
  if (!key) return []
  const s = source(ctx, key)
  need(s.format === 'text' && s.url, '请指定已归档的公开图集网页')
  const { links } = scanPage(original(ctx, s), publicURL(s.url).href)
  const { identity } = current(ctx).doc
  const rank = (v: (typeof links)[number]) =>
    Number(identityMatches(identity, v.title)) * 220 +
    (/href|zoom|original|full|high|large/.test(v.tag) ? 84 : 0) +
    (/gallery|product|original|full|large|\/hires|\/r[12]\d{3}/i.test(v.url) ? 44 : 0) -
    (/thumb|_s\.|small|icon|logo|sitewide|share\./i.test(v.url) ? 133 : 0)
  return links
    .filter((v) => v.kind === 'image' && !/\.svg(?:[?#]|$)/i.test(v.url))
    .sort((a, b) => rank(b) - rank(a))
    .map((v) => v.url)
}
function label(number: number, summary: string) {
  const c = createCanvas(boxW, 26),
    g = c.getContext('2d')
  g.fillStyle = '#18303b'
  g.fillRect(0, 0, boxW, 26)
  g.font = 'bold 16px Arial'
  g.fillStyle = '#d0ecf5'
  g.fillText('#' + number + '   ' + summary, 10, 19)
  return c.toBuffer('image/png')
}
type GallerySummary = {
  number: number
  url: string
  usable: boolean
  size?: [number, number]
  sha256?: string
  archived?: string
  issue?: string
  retry?: string
}
type GalleryItem = { summary: GallerySummary; raw?: EvidenceFile }
type RequestFile = (url: string, limit: number, signal: AbortSignal) => Promise<EvidenceFile>
type Archive = (
  request: CaptureRequest,
  file: EvidenceFile,
) => Promise<{ source: { id: string; view: string }; duplicate: boolean; quarantine?: string }>
export function galleryTool(ctx: EvidenceContext, requestFile: RequestFile, archive: Archive) {
  let active: { items: GalleryItem[]; sheet: string; page?: string } | undefined
  ctx.tool(
    'evidence_gallery',
    '一次筛查最多 8 个 HTTPS 大图。先传已归档图集 source 或 urls，返回编号、原始像素和总览。再单次传 sheet 和 save 数组，按 number、view、owner 等一次归档合格原片。仅保留本轮最近一张总览，不能用缩略图、错误版本或局部图冒充裸板。',
    scheme,
    async (p) => {
      const { doc } = current(ctx)
      if (p.sheet || p.save) {
        need(
          p.save?.length && active && active.sheet === p.sheet && !p.urls && !p.source,
          '请选择最近一次的有效图片总览',
        )
        const { items, page } = active
        const keys = new Set<number>()
        for (const q of p.save) {
          const target = items[q.number - 1]
          need(
            target?.raw && target.summary.usable && !keys.has(q.number),
            '图片重复、无效或原片长边不足 ' + policy.viewMinPx + ' px',
          )
          keys.add(q.number)
        }
        const itemsSaved: {
          number: number
          id: string
          view: string
          duplicate: boolean
          quarantine?: string
        }[] = []
        for (const q of p.save) {
          const { number, ...meta } = q
          const raw = items[number - 1]?.raw
          need(raw, 'No gallery original')
          const item = await archive(
            { ...meta, role: q.view === 'bare' ? 'teardown' : 'photo', pageSource: page },
            raw,
          )
          itemsSaved.push({
            number,
            id: item.source.id,
            view: item.source.view,
            duplicate: item.duplicate,
            quarantine: item.quarantine,
          })
        }
        active = undefined
        return { saved: itemsSaved, rev: current(ctx).rev }
      }
      active = undefined
      const allowed = selectCandidates(ctx, p.source)
      const existing = new Map(doc.sources.map((s) => [s.hash, s.id]))
      const urls = p.urls
        ? p.urls.map((v) => publicURL(v).href)
        : allowed.filter((url) => !doc.sources.some((s) => s.url === url)).slice(0, max)
      need(urls.length && urls.length === new Set(urls).size, '请提供大图直链或带待查图片的公开页面')
      if (p.source) {
        const grade = scopeReader(ctx.lib, doc)
        need(
          urls.every((url) => {
            if (allowed.includes(url)) return true
            // This validates an already supplied direct URL, never generates
            // siblings. Archive revalidates the actual hash, role and view.
            const match = grade({
              id: url,
              url,
              format: 'image',
              role: 'photo',
              owner: 'community',
              view: 'detail',
            })
            return match.linkage === 'same-listing' && match.parent === p.source
          }),
          '图片与指定图集不一致，请核对页面出处',
        )
      }
      const items: GalleryItem[] = [],
        layers: { input: Buffer; left: number; top: number }[] = []
      let leftBudget = 48 * 1024 ** 2
      const controller = AbortSignal.timeout(85000)
      for (const [i, url] of urls.entries()) {
        const number = i + 1,
          x = (i % 2) * boxW,
          y = Math.floor(i / 2) * boxH
        current(ctx)
        const summary: GallerySummary = { number, url, usable: false }
        let keep: EvidenceFile | undefined
        try {
          need(leftBudget > 0 && !controller.aborted, '已到单次总览限额，请缩减候选')
          const raw = await requestFile(
            url,
            urls.length === 1 ? leftBudget : Math.min(leftBudget, 24 * 1024 ** 2),
            controller,
          )
          leftBudget -= raw.bytes.length
          need(raw.type === 'image' && leftBudget >= 0, '来源不是有效原片或已到候选总限额')
          const thumb = await picture(raw.bytes, { maxEdge: 424 })
          const [w, h] = thumb.size
          Object.assign(summary, {
            size: [w, h],
            url: raw.url,
            sha256: raw.sha256,
            archived: existing.get(raw.sha256),
            usable: Math.max(w, h) >= policy.viewMinPx && !items.some((v) => v.summary.sha256 === raw.sha256),
          })
          if (summary.usable) keep = raw
          const { data, info } = await sharp(thumb.image)
            .resize(boxW - 8, boxH - 34, { fit: 'inside', withoutEnlargement: true })
            .png()
            .toBuffer({ resolveWithObject: true })
          layers.push({
            input: data,
            left: x + Math.floor((boxW - info.width) / 2),
            top: y + 28 + Math.floor((boxH - 28 - info.height) / 2),
          })
        } catch (caughtReason) {
          const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

          ctx.signal?.throwIfAborted()
          summary.issue = String(e.message || '该图片不可用').slice(0, 170)
          if (/超出大小|大小限制|超出限制|限额/.test(summary.issue))
            summary.retry = '单独使用 evidence_explore 核查该图，不要在合图时舍弃高精原件。'
        }
        layers.push({
          input: label(
            number,
            summary.size
              ? summary.size.join(' x ') +
                  (summary.archived ? '  archived' : summary.usable ? '' : '  skipped')
              : 'unavailable',
          ),
          left: x,
          top: y,
        })
        items.push({ summary, raw: keep })
      }
      current(ctx)
      const candidates = items.map((q) => q.summary)
      const sheet = uid('sheet')
      const image = await sharp({
        create: {
          width: 2 * boxW,
          height: Math.ceil(items.length / 2) * boxH,
          channels: 3,
          background: '#c4d0d4',
        },
      })
        .composite(layers)
        .png()
        .toBuffer()
      active = { items, sheet, page: p.source }
      return { sheet, candidates, image }
    },
  )
}
