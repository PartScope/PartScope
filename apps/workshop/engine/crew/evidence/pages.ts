// Link extraction is intentionally offline. Product sites frequently keep
// their original-resolution photos in srcset, data attributes or JSON-LD.
// No external stylesheets, scripts or browser actions are executed.
import { load } from 'cheerio'
import { documentText } from '../../page-text.ts'
import { excerpt, need } from '../../util.ts'
import { publicURL } from './network.ts'

const image =
  /\.(?:jpe?g|png|webp|avif|tif{1,2}|heic)(?:[?#]|$)|\/(?:image|productimages?|_next\/image|gallery|photos?|gain)\//i
const diagram = /\.(?:pdf)(?:[?#]|$)|\/(?:manuals?|documents?|specifications?|datasheets?)\//i
const board = /\.(?:zip|brd|cad|gcd|kicad_pcb|bdv|bvr|asc|csv|fz)(?:[?#]|$)|boardview|gen[._-]?cad/i
const escape = (s: string) =>
  s
    .replace(/\\u002f|\\\//gi, '/')
    .replace(/\\u0026|&amp;/gi, '&')
    .replace(/\\u003a/gi, ':')
const kindOf = (url: string, asImage: boolean) =>
  diagram.test(url) ? 'document' : board.test(url) ? 'board' : image.test(url) || asImage ? 'image' : 'page'
export function scanPage(bytes: Buffer, url: string) {
  need(bytes.length <= 12 * 1024 * 1024, '资料页超过文本上限')
  const raw = bytes.toString('utf8')
  const $ = load(raw),
    found = new Map<string, { kind: string; url: string; title: string; tag: string }>()
  const put = (input: string | undefined, title: string, asImage: boolean, tag: string) => {
    if (!input || found.size >= 1200) return
    try {
      const raw = escape(input.trim())
      if (raw.startsWith('#') || raw.startsWith('data:') || raw.startsWith('blob:')) return
      const p = publicURL(raw, url),
        href = p.href
      if (href === url) return
      const kind = kindOf(href, asImage),
        prior = found.get(href)
      if (prior && (!prior.title || (prior.kind === 'page' && kind !== 'page'))) found.delete(href)
      if (!found.has(href))
        found.set(href, {
          kind,
          url: href,
          title: excerpt(title || p.pathname.split('/').at(-1)).slice(0, 138),
          tag,
        })
    } catch {}
  }
  const title = excerpt($('title').first().text()).slice(0, 178)
  $('a,link,img,source,meta,video,[data-zoom-image],[data-full],[data-original],[style]').each((_, el) => {
    if (found.size >= 1200) return false
    const a = $(el),
      tag = el.name,
      caption = a.attr('alt') || a.attr('title') || a.attr('aria-label') || a.text()?.slice(0, 215)
    if (
      tag === 'meta' &&
      /image|thumbnail/i.test(a.attr('property') || a.attr('name') || a.attr('itemprop') || '')
    )
      put(a.attr('content'), caption, true, 'meta')
    if (tag === 'a' || (tag === 'link' && /image|alternate/i.test(a.attr('rel') || a.attr('as') || '')))
      put(a.attr('href'), caption, a.attr('as') === 'image', 'href')
    for (const [name, value] of Object.entries(el.attribs || {})) {
      if (/^(?:data-)?(?:srcset|imagesrcset|lazy-srcset)$/i.test(name)) {
        for (const src of value.split(/,\s*(?=[^,\s]+)/))
          put(src.trim().split(/\s+/)[0], caption, true, 'srcset')
      } else if (
        /^(?:src|poster|data-(?:src|lazy-src|original|origin|full|large|big|highres|zoom|zoom-image|image|href|url|lazy|original-image|hi-res-src|full-src))$/i.test(
          name,
        )
      ) {
        if (tag !== 'video' || name === 'poster')
          put(value, caption, tag === 'img' || name === 'poster' || name.includes('image'), name)
      } else if (name === 'style') {
        for (const m of value.matchAll(/url\(\s*["']?([^"'()]{1,1750})/gi)) put(m[1], caption, true, 'style')
      }
    }
  })
  $('script').each((_, el) => {
    if (found.size >= 1200) return false
    const js = escape($(el).text())
    for (const link of js.matchAll(
      /["'\x60]((?:https:\/\/|\/\/|\/|\.\.?\/)[^"'\x60<>\s\\]{3,1760})["'\x60]/gi,
    )) {
      const text = link[1]
      if (!text) continue
      if (image.test(text) || diagram.test(text) || board.test(text)) put(text, '', false, 'embedded')
    }
  })
  const body = documentText($)
  const wall =
    /^(?:access denied|just a moment|are you (?:a )?human|captcha|attention required|log ?in|sign ?in|user login|error 40[13]|forbidden|请登录|用户登录|安全验证|访问受限|認証が必要)/i
  need(
    !wall.test(title) &&
      !wall.test(body.slice(0, 60)) &&
      !/(?:unusual traffic from your computer|verify you are human|enable javascript and cookies to continue|access to this (?:page|website) has been denied|you have been blocked|登录后才(?:能|可)查看|访问本页需要登录)/i.test(
        body.slice(0, 1300),
      ),
    '页面要求验证或未开放访问，不能作为公开证据',
  )
  need(!$('form input[type="password"]').length || body.length > 900, '检测到登录表单，未取得公开资料')
  return { title, body, links: [...found.values()] }
}
export function selectLinks(
  list: ReturnType<typeof scanPage>['links'],
  {
    kind,
    query = '',
    start = 0,
    limit = 24,
  }: { kind?: string; query?: string; start?: number; limit?: number } = {},
) {
  const key = query.trim().toLowerCase()
  const hits = list.filter(
    (v) => (!kind || v.kind === kind) && (!key || (v.title + ' ' + v.url).toLowerCase().includes(key)),
  )
  const links = hits.slice(start, start + limit)
  return { total: hits.length, next: start + links.length < hits.length ? start + links.length : null, links }
}
export function snippet(text: string, query = '', max = 740) {
  const raw = excerpt(text),
    hit = raw.toLowerCase().indexOf(query.trim().toLowerCase())
  const start = Math.max(0, hit - 148)
  return { match: !!query && hit >= 0, start, text: raw.slice(start, start + max) }
}
// Preserve SKU boundaries. GE-2025-Q is not GE-2025-QX or GE-2025-Q-2.
// A generic product family name cannot establish the identity of a SKU.
export function identityMatches(identity: { sku?: string; name?: string }, text: string) {
  const tokens = (v?: string) =>
    String(v || '')
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) || []
  const sku = tokens(identity.sku),
    name = tokens(identity.name),
    raw = String(text).normalize('NFKC').toLowerCase()
  const has = (parts: string[], exact: boolean) =>
    parts.join('').length >= 3 &&
    new RegExp(
      '(?:^|[^a-z0-9])' +
        parts.join('[\\s_./‐‑–—-]*') +
        (exact ? '(?![a-z0-9]|[-_][a-z0-9])' : '(?![a-z0-9])'),
      'u',
    ).test(raw)
  if (has(sku, true)) return true
  if (!name.some((v) => /\d/.test(v)) || name.join('').length < 6) return false
  if (sku.length >= 2 && /[\d]/.test(sku.join('')) && has(sku.slice(0, -1), false)) return false
  return has(name, true)
}
