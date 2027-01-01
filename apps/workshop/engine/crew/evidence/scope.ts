import type { Project, Source, Fact } from '../../project-types.ts'
// A series alias is useful to locate articles, never to establish a
// hardware revision, BOM or capacity. Retain observations for the exact
// sample while keeping a broader family result explicitly separate.
import type { Library } from '../../library.ts'
import { exactKey, need, requireValue } from '../../util.ts'
import { pagesOf } from '../../project.ts'
import { articleLinks } from './article.ts'
import { verifiedLabel } from './reading-proof.ts'
import { qvlFact, qvlRows } from './qvl.ts'
import { identityMatches, scanPage } from './pages.ts'
const clean = (t: string) =>
  String(t || '')
    .normalize('NFKC')
    .replace(/[‐‑‒–—]/g, '-')
    .toUpperCase()
const skuPattern = /(?:^|[^A-Z0-9])(F[45][-_][A-Z0-9]{7,26}[-_][A-Z0-9]{3,12})(?![-_A-Z0-9])/g
const codes = (t: string) => [
  ...new Set(Array.from(clean(t).matchAll(skuPattern), (m) => (m[1] ?? '').replaceAll('_', '-'))),
]
const suffix = (s?: string) => s?.split('-').at(-1) ?? ''
const levels = {
  qualified: '兼容性清单的同型号测试行',
  mechanical: '通用机械参考',
  batch: '同 SKU 与批次',
  sku: '同 SKU，批次未证实',
  exterior: '仅同系列外观',
  family: '仅同系列',
  unknown: '未证实对应关系',
}
const uses = {
  qualified: '限当前完整料号所在原行的已测数值。不证明厂商外形、内部物料或批次。',
  mechanical: '仅核对标准尺寸或配合基准，不作为产品外形、同版实物或内部证据。',
  batch: '允许引用这批样品的可见结构，仍需复核位置、板号和照片。',
  sku: '可核对该型号规格和照片。拆解结论只适用所见样品，不能推广到所有批次。',
  exterior: '仅供核对外观风格，不得补入本型号的视图、尺寸、颗粒、供电或内部位置。',
  family: '仅作后续检索线索，不证明当前型号的外观、参数或实装。',
  unknown: '需要带完整料号的原始页面或同版证明。',
}
const scope = (
  tier: keyof typeof levels,
  strict: boolean,
  flags: string[] = [],
  references: string[] = [],
) => ({
  tier,
  label: levels[tier],
  strict,
  eligible: tier === 'sku' || tier === 'batch',
  sampleVerified: tier === 'batch',
  limits: uses[tier],
  flags,
  mentions: references.slice(0, 12),
})
type ImageCandidate = Pick<Source, 'id' | 'url' | 'role' | 'view' | 'owner'> & {
  format: 'image'
  hash?: string
  batch?: string
  label?: string
  extracted?: never
  quarantine?: never
  parent?: never
}
type ModelIdentity = { sku: string; name?: string; batch?: string }
type Page = ReturnType<typeof scanPage>
type Grade = ReturnType<typeof scope> & {
  parent?: string
  linkage?: 'review-article' | 'same-listing'
  labelFact?: string
  item?: string
  photo?: number
  labelSource?: string
  articleHash?: string
  imageHash?: string
  index?: number
  anchor?: number
  attribute?: string
  albumAnchors?: number[]
}
const kit = (d: ModelIdentity) => codes(d.sku).find((s) => s === clean(d.sku).replaceAll('_', '-'))
const gold = /\bGOLD(?:EN)?\b|金色|ゴールド|金款|金版/
const silver = /\bSILVER\b|銀色|银色|シルバー|银版|銀版/
const royal = /TRIDENT\s*Z5\s*ROYAL|皇[家傢]戟/
const neo = /\bNEO\b/
function batchPrinted(body: string, id: ModelIdentity, batch: string) {
  const text = exactKey(body),
    value = exactKey(id.batch)
  if (value.length < 2 || value !== exactKey(batch)) return false
  const key = value.replace(/[.*+?^$()|[\]\\]/g, '\\$&')
  return new RegExp(
    '(?:batch|lot|批次|批号|批號)\\s*(?:no\\.?|number)?\\s*[:=：#-]?\\s*' + key + '(?![a-z0-9_-])',
    'i',
  ).test(text)
}
export function evidenceScope(identity: ModelIdentity, { title = '', body = '', batch = '' } = {}) {
  const code = kit(identity),
    t = clean(title),
    raw = t + ' ' + clean(body),
    lot = batchPrinted(body, identity, batch)
  if (!code) {
    const named = identityMatches(identity, body) || identityMatches(identity, title)
    const matched =
      named && (identityMatches({ sku: identity.sku }, body) || identityMatches({ sku: identity.sku }, title))
    return scope(matched ? (lot ? 'batch' : 'sku') : named ? 'family' : 'unknown', false)
  }
  const mentions = codes(raw),
    headline = codes(t),
    others = mentions.filter((s) => s !== code)
  const intended = suffix(code),
    isRoyal = /^TR5N?[GS]$/.test(intended)
  const family = isRoyal && (royal.test(raw) || mentions.some((s) => /^TR5N?[GS]$/.test(suffix(s))))
  const flags: string[] = []
  const exact = mentions.includes(code)
  const titleConflicts = headline.length && !headline.includes(code)
  const competing = others.some((s) => suffix(s) !== intended)
  const named = exact && headline.length === 1 && headline[0] === code
  let appearance = false,
    opposite = false
  if (isRoyal) {
    const isGold = intended.endsWith('G'),
      isNeo = intended.startsWith('TR5N')
    const basis = t || raw.slice(0, 190)
    opposite =
      (isGold ? silver : gold).test(basis) ||
      (isNeo ? /\bXMP\b/.test(basis) && !neo.test(basis) : neo.test(basis))
    if (opposite) flags.push('标题与目标配色或 Neo 系列不符')
    appearance = family && !opposite && (isGold ? gold : silver).test(basis) && isNeo === neo.test(basis)
  }
  if (titleConflicts) flags.push('标题指向另一料号')
  if (others.length) flags.push('页面含其他料号 ' + others.slice(0, 5).join('、'))
  if (!exact) flags.push('未见完整料号 ' + code)
  if (!lot && batch && identity.batch) flags.push('缺少对应批次原文或批次不符')
  if (exact && !opposite && !titleConflicts && (named || others.length === 0))
    return scope(lot ? 'batch' : 'sku', true, flags, mentions)
  if (!opposite && !competing && (appearance || others.some((s) => suffix(s) === intended)))
    return scope('exterior', true, flags, mentions)
  if (family || mentions.length) return scope('family', true, flags, mentions)
  return scope('unknown', true, flags, mentions)
}

// A public marketplace may expose only its first photo in static HTML.
// The original-CDN path binds the other photos to the same item. This
// alone does not identify a SKU, prove a shared batch or document a PCB.
const listing = /^https:\/\/jp\.mercari\.com\/(?:en\/)?item\/(m[0-9]{9,14})\/?$/
const originalPhoto =
  /^https:\/\/static\.mercdn\.net\/item\/detail\/orig\/photos\/(m[0-9]{9,14})_([1-9][0-9]?)\.jpg(?:\?[0-9]{1,15})?$/
const outside = new Set(['front', 'back', 'side', 'angle', 'detail'])
function linkedListing(
  lib: Library,
  doc: Project,
  s: Source | ImageCandidate,
  page: (s: Source) => Page | null,
  verify: (s: Source) => boolean,
): Grade | undefined {
  const code = kit(doc.identity),
    entry = originalPhoto.exec(s.url || '')
  if (
    !entry ||
    !code ||
    !/^TR5N?[GS]$/.test(suffix(code)) ||
    s.role !== 'photo' ||
    s.owner !== 'community' ||
    s.parent ||
    !outside.has(s.view) ||
    s.batch
  )
    return
  const [, item, ordinal] = entry
  if (!item || !ordinal) return
  const sources = doc.sources.filter((q) => !q.quarantine && !q.parent)
  const parent = sources.find((q) => {
    if (q.format !== 'text' || q.owner !== 'community' || !q.extracted || listing.exec(q.url)?.[1] !== item)
      return false
    const p = page(q)
    if (!p || !royal.test(clean(p.title)) || !/\bG\.?\s*SKILL\b/.test(clean(p.title))) return false
    const raw = clean(p.title + ' ' + p.body)
    if (
      codes(raw).some((n) => n !== code) ||
      evidenceScope(doc.identity, p).flags.some((f) => f.startsWith('标题与目标'))
    )
      return false
    const rate = code.match(/^F5-(\d{4,5})J/)?.[1]
    if (rate && [...raw.matchAll(/DDR5[\s-]*(\d{4,5})\b/g)].some((m) => m[1] !== rate)) return false
    return p.links.some((link) => {
      const first = originalPhoto.exec(link.url)
      return link.kind === 'image' && link.tag === 'meta' && first?.[1] === item && first[2] === '1'
    })
  })
  if (!parent) return
  for (const witness of sources) {
    if (
      witness.format !== 'image' ||
      !['photo', 'other'].includes(witness.role) ||
      witness.owner !== 'community' ||
      witness.hash === s.hash ||
      !['back', 'front', 'detail', 'other'].includes(witness.view)
    )
      continue
    const anchor = originalPhoto.exec(witness.url)
    if (anchor?.[1] !== item || anchor[2] === ordinal) continue
    const labelFact = verifiedLabel(lib, doc, witness)
    if (!labelFact || !verify(witness) || !verify(parent)) continue
    return {
      ...scope('sku', true, ['同一公开商品编号和已独立复读的料号，仅关联外观原图']),
      linkage: 'same-listing',
      parent: parent.id,
      item,
      photo: Number(ordinal),
      labelSource: witness.id,
      labelFact,
      limits: '同一商品图集的外观参考。不能证明批次、板号、内部、拆解、尺寸或其它规格。',
    }
  }
}

// Cached per tool invocation only. Do not retain project bytes across
// orders or transfer a positive decision from one SKU to another.
export function scopeReader(lib: Library, doc: Project) {
  const records = new Map<string, Grade>(),
    links = new Map<string, Page | null>(),
    verified = new Map<string, boolean>(),
    code = kit(doc.identity),
    strict = !!code
  const article = articleLinks(lib, doc)
  function verify(s: Source | ImageCandidate) {
    if (!verified.has(s.id)) {
      let valid = false
      try {
        valid = !!s.hash && lib.present(s.hash)
      } catch {}
      verified.set(s.id, valid)
    }
    return verified.get(s.id) ?? false
  }
  const read = (s: Source | ImageCandidate): Grade => {
    if (!s || s.quarantine) return scope('unknown', strict)
    const cached = records.get(s.id)
    if (cached) return cached
    let result: Grade | undefined
    if (s.extracted) {
      const pages = pagesOf(lib, s)
      // A product name in a user-entered label does not prove the source.
      const title = page(s)?.title || ''
      result = evidenceScope(doc.identity, { title, body: pages.join('\n'), batch: s.batch })
      if (strict && (result.eligible || s.role === 'other') && qvlRows(lib, doc, s).length)
        result = scope('qualified', true, ['已查到该料号的测试行，仅按原列采纳 observed'], [code])
    } else if (s.format === 'image') {
      const label = verifiedLabel(lib, doc, s)
      if (label && ['photo', 'other'].includes(s.role) && [...outside, 'other'].includes(s.view) && !s.parent)
        result = { ...scope('sku', strict, ['实拍料号已独立复读，仅适用本张原图']), labelFact: label }
      if (
        !result &&
        doc.facts.some(
          (f) => f.source === s.id && f.status !== 'rejected' && f.field.startsWith('实物料号 · '),
        )
      )
        result = scope('unknown', true, ['同图料号尚未全部核准、记录冲突或视角超出外观范围'])
      const parent = s.parent?.source && doc.sources.find((q) => q.id === s.parent?.source)
      if (parent && parent.extracted) result = { ...read(parent), parent: parent.id }
      if (!result && s.url && !strict) {
        const proof = article(s)
        if (proof?.refused || (proof && s.id !== s.hash && !verify(s)))
          result = scope('unknown', true, ['须有同站、同型号的已归档评测正文直链与相符实物原件'])
        else if (proof && verify(s)) {
          const partial = /局部|partial/i.test(s.label || '')
          result = {
            ...scope('sku', true, ['原始评测标题、正文和对应照片直链均已核对']),
            ...proof,
            limits:
              (partial ? '仅局部拆盖。' : '') +
              '仅采用该实物照片中直接可见的结构，不能据此推断被遮挡器件、走线或量产批次。',
          }
        }
      }
      if (!result && s.url && strict) {
        const owners = originalPhoto.test(s.url)
          ? []
          : doc.sources.filter(
              (q) =>
                q.format === 'text' &&
                !q.quarantine &&
                q.extracted &&
                q.url &&
                !listing.test(q.url) &&
                page(q)?.links.some((l) => l.kind === 'image' && l.url === s.url),
            )
        const select = (p: Source) => {
          const parent = read(p),
            link = requireValue(
              page(p)?.links.find((l) => l.url === s.url),
              'Missing gallery link',
            )
          const caption = (link.title + ' ' + new URL(s.url).pathname).replace(/[_+]/g, ' ')
          const hint = evidenceScope(doc.identity, { title: caption })
          const conflict =
            hint.mentions.some((k) => k !== kit(doc.identity)) ||
            hint.flags.some((f) => f.startsWith('标题与目标'))
          if (conflict)
            return {
              ...scope('family', true, ['图集中此图片的标识与目标不符', ...hint.flags], hint.mentions),
              parent: p.id,
            }
          return { ...parent, parent: p.id }
        }
        const choices = owners.map(select)
        result = choices.find((q) => q.eligible) || linkedListing(lib, doc, s, page, verify) || choices[0]
      }
    }
    if (
      !result?.eligible &&
      ['drawing', 'schematic'].includes(s.role) &&
      !result?.mentions?.length &&
      (!result || result.tier === 'unknown')
    )
      result = scope('mechanical', true)
    result ||= scope('unknown', strict, strict ? ['未找到含此原图直链的产品档案'] : [])
    records.set(s.id, result)
    return result
  }
  function page(s: Source) {
    if (s.format !== 'text' || !s.url || !strict) return null
    if (!links.has(s.id)) {
      let parsed: Page | null = null
      try {
        parsed = scanPage(lib.get(s.hash), s.url)
      } catch {}
      links.set(s.id, parsed)
    }
    return links.get(s.id) ?? null
  }
  return read
}
export function requireScope(lib: Library, doc: Project, s: Source, { exterior = false } = {}) {
  const grade = scopeReader(lib, doc)(s)
  need(exterior || grade.linkage !== 'same-listing', grade.limits)
  need(
    !grade.strict || grade.eligible,
    s.label + ' · ' + grade.label + '。' + grade.flags.join('。') + '。' + grade.limits,
  )
  return grade
}
export const mechanicalField = (s: string) => /^板边机械基准(?:$|[·\s（(])/u.test(s)
export function datumMM(value: string) {
  const m = String(value)
    .normalize('NFKC')
    .trim()
    .match(/^(\d{1,4}(?:\.\d{1,6})?)\s*(?:mm|毫米)$/i)
  return requireValue(
    m && Number(m[1]) > 0 && Number(m[1]) <= 5000 && Number(m[1]),
    '板边机械基准请填单项数值及 mm，例如 133.35 mm',
  )
}
export function usableFact(
  lib: Library,
  doc: Project,
  s: Source,
  f: Pick<Fact, 'quote' | 'value' | 'field'> & { page?: number },
) {
  if (mechanicalField(f.field)) {
    const reference = scopeReader(lib, doc)(s)
    need(
      !s.parent && ['drawing', 'schematic', 'manual', 'spec'].includes(s.role) && s.extracted,
      '板边机械基准应来自带原文的公开图纸、标准或手册',
    )
    need(
      !reference.strict || reference.tier === 'mechanical' || reference.eligible,
      '同系列或相似产品不能充当通用机械标准，请提供接插件图纸',
    )
    const mm = datumMM(f.value)
    const found =
      String(f.quote)
        .normalize('NFKC')
        .replace(/(\d),(\d)/g, '$1.$2')
        .match(/\d+(?:\.\d+)?/g) || []
    need(
      found.some((t) => Number(t) === mm),
      '原文未列出该毫米数值，请保留图纸标称值',
    )
    return { mechanical: true }
  }
  if (!s.board) {
    if (qvlFact(lib, doc, s, f)) return { qvl: true }
    requireScope(lib, doc, s)
    const target = kit(doc.identity)
    if (target)
      need(
        codes(f.quote).every((q) => q === target),
        '引文包含其他套装料号，请按本 SKU 单独核验',
      )
  }
  return { mechanical: false }
}
