import type { Project, Source } from '../../project-types.ts'
// The caption and URL must come from the archived article body itself.
// Names supplied in a workshop note, filenames, suggested articles and
// the order of successive image numbers do not prove a hardware model.
import type { Library } from '../../library.ts'
import { load } from 'cheerio'
import { excerpt } from '../../util.ts'
import { identityMatches } from './pages.ts'
import { publicURL } from './network.ts'
const plain = (v: string) =>
  String(v || '')
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[‐‑–—_./-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
const domain = (url: URL) => url.hostname.replace(/^www\./, '')
const paired = (a: URL, b: URL) =>
  domain(a) === domain(b) || (domain(a) === 'coolaler.com' && domain(b) === 'coolaler.com.tw')
const target = (id: Project['identity'], v: string) => identityMatches({ sku: id.sku }, v)
function identified(id: Project['identity'], title: string) {
  const t = plain(title),
    sku = plain(id.sku)
  if (!target(id, title)) return false
  if (/^(?:Z|X|B|H)\d{3,4}[A-Z]? AORUS TACHYON /.test(sku)) {
    // A TACHYON ICE, TACHYON X, or a comparison of two different
    // variants must not label a TACHYON DUO X ICE photograph.
    const tail = sku.slice(sku.indexOf('TACHYON'))
    const rest = t.split(sku).join(' ').split(tail).join(' ')
    if (/\bTACHYON\b|\b(?:Z|X|B|H)\d{3,4}[A-Z]?\s+AORUS\b/.test(rest)) return false
    if (/\bICE\s+(?:PRO|PLUS|V\d+|II|MAX|EXTREME|WIFI)\b/.test(t)) return false
  }
  return true
}
function heading(id: Project['identity'], text: string) {
  const t = plain(text),
    sku = plain(id.sku)
  if (!t) return 0
  if (sku.includes(' TACHYON ')) {
    const index = t.search(/\bTACHYON\b/)
    if (index >= 0) {
      const tail = sku.slice(sku.indexOf('TACHYON'))
      const local = t.slice(index)
      if (!local.startsWith(tail) || /[A-Z0-9]/.test(local[tail.length] || '')) return -1
      const platform = t.slice(0, index).match(/\b([A-Z]\d{3,4}[A-Z]?)\s+AORUS\s*$/)?.[1]
      if (platform && !sku.startsWith(platform + ' ')) return -1
      return 1
    }
    // A named sibling takes precedence over an earlier gallery group.
    if (/\b[A-Z]\d{3,4}[A-Z]?\s+AORUS\b/.test(t)) return -1
  }
  return target(id, text) ? 1 : 0
}
function urlOf(src: string | undefined, page: URL) {
  if (!src || /^(?:data|blob):/i.test(src)) return
  try {
    const url = publicURL(src, page.href)
    if (paired(page, url)) return url
  } catch {}
}
function parse(entry: Source, bytes: Buffer, id: Project['identity']) {
  const url = publicURL(entry.url)
  const $ = load(bytes)
  const canonical = $('link[rel=canonical]').attr('href')
  if (canonical && urlOf(canonical, url)?.href !== url.href) return
  if (!identified(id, $('title').first().text())) return
  $(
    'script,style,noscript,svg,iframe,aside,nav,footer,template,form,.related,.related-posts,.comments,.comment,.recommendations,[hidden],[aria-hidden=true]',
  ).remove()
  const targets = $('article')
    .toArray()
    .filter((e) => identified(id, $(e).find('h1').first().text()))
  if (targets.length !== 1 || !targets[0]) return
  const article = $(targets[0])
  article.find('article').remove()
  const primary = article.find('.entry-content,[itemprop=articleBody]')
  if (primary.length > 1) return
  const body = primary.length ? primary : article
  body.find('h1').remove()
  if (!target(id, excerpt(body.text()))) return
  const matches = new Map<
      string,
      { index: number; anchor: number; attribute: string | undefined; albumAnchors?: number[] }
    >(),
    invalid = new Set<string>(),
    anchors = new Map<string, number>()
  const platform = plain(id.sku).match(/^([A-Z]\d{3,4}[A-Z]?) AORUS TACHYON /)?.[1]
  const album = platform && domain(url) === 'coolaler.com' ? '/coolalercbb/' + platform + 'TACHYON/' : null
  const paths = ['data-url', 'data-original', 'data-lazy-src', 'data-src', 'src']
  let context = '',
    ordinal = 0,
    anchor = 0,
    folder = '',
    visible = false
  const visit = (node: ReturnType<typeof body.contents>[number]): void => {
    if (node.type === 'text') {
      context += (node.data || '') + ' '
      return
    }
    if (!('name' in node)) return
    if (node.name !== 'img') {
      if (/^h[2-6]$/.test(node.name)) {
        const section = heading(id, $(node).text())
        if (section) context = ''
        if (section < 0) visible = false
      }
      if ('children' in node) for (const child of node.children) visit(child)
      return
    }
    const image = $(node),
      ordinalNow = ++ordinal
    const urls = paths.map((k) => urlOf(image.attr(k), url)).filter(Boolean)
    const src = urls[0],
      section = heading(id, context),
      named = section > 0 && identified(id, context)
    context = ''
    if (!src || section < 0) {
      visible = false
      return
    }
    const directory = new URL('.', src).href
    // The review embeds CPU pictures and older-board software captures.
    // A matching article does not authorise those other albums. A return to
    // the board gallery needs explicit target captions for distinct originals.
    if (album && (domain(src) !== 'coolaler.com.tw' || new URL('.', src).pathname !== album)) return
    if (section > 0) {
      anchor = ordinalNow
      folder = directory
      visible = true
    }
    if (!visible || folder !== directory || (!album && ordinalNow - anchor > 8)) return
    const caption = [
      image.attr('alt'),
      image.attr('title'),
      image.closest('figure').find('figcaption').text(),
    ]
      .filter(Boolean)
      .join(' ')
    if (heading(id, caption) < 0 || (caption && target(id, caption) && !identified(id, caption))) {
      invalid.add(src.href)
      visible = false
      return
    }
    if (named) anchors.set(src.href, ordinalNow)
    if (!matches.has(src.href))
      matches.set(src.href, {
        index: ordinalNow,
        anchor,
        attribute: paths.find((k) => urlOf(image.attr(k), url)?.href === src.href),
      })
  }
  for (const node of body.contents().toArray()) visit(node)
  for (const u of invalid) {
    matches.delete(u)
    anchors.delete(u)
  }
  if (album)
    for (const [u, match] of matches) {
      if (!anchors.has(u) && anchors.size < 2) {
        matches.delete(u)
        continue
      }
      match.albumAnchors = [...anchors.values()].slice(0, 3)
    }
  return matches
}
export function articleLinks(lib: Library, doc: Project) {
  const parsed = new Map<string, ReturnType<typeof parse> | null>()
  return (s: Pick<Source, 'url' | 'parent' | 'role' | 'owner'> & { hash?: string }) => {
    if (doc.category !== 'board' || !s.url || s.parent || !['teardown', 'photo'].includes(s.role)) return
    let url: URL
    try {
      url = publicURL(s.url)
    } catch {
      return
    }
    const required = domain(url) === 'coolaler.com.tw' && plain(doc.identity.sku).includes(' AORUS TACHYON ')
    if (s.owner !== 'review') return required ? { refused: true } : undefined
    for (const entry of doc.sources) {
      if (
        entry.format !== 'text' ||
        entry.quarantine ||
        entry.parent ||
        !entry.extracted ||
        !entry.url ||
        entry.owner !== 'review' ||
        !['teardown', 'other'].includes(entry.role)
      )
        continue
      try {
        if (!paired(publicURL(entry.url), url)) continue
        if (!parsed.has(entry.id)) {
          const data = lib.get(entry.hash)
          parsed.set(entry.id, parse(entry, data, doc.identity) || null)
        }
        const node = parsed.get(entry.id)?.get(url.href)
        if (!node || url.href !== s.url) continue
        return {
          parent: entry.id,
          articleHash: entry.hash,
          imageHash: s.hash,
          linkage: 'review-article' as const,
          ...node,
        }
      } catch {
        parsed.set(entry.id, null)
      }
    }
    if (required) return { refused: true }
  }
}
