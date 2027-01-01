export interface ComparePayload {
  id: string
  items: unknown[]
}
export interface EvidenceImage {
  hash: string
  station: boolean
  page: string
  url: string
  title: string
  finding: string
  limit: string
  at: string
  size: [number, number] | null
  rank: number
  image: string
  caption: string
}
type RawImage = { hash: string } & Partial<
  Record<'station' | 'page' | 'url' | 'title' | 'finding' | 'limit' | 'at' | 'size', unknown>
>
function isImage(v: unknown): v is RawImage {
  return !!v && typeof v === 'object' && 'hash' in v && typeof v.hash === 'string' && sha.test(v.hash)
}
function isSize(v: unknown): v is [number, number] {
  return (
    Array.isArray(v) &&
    v.length === 2 &&
    v.every((n: unknown) => typeof n === 'number' && Number.isInteger(n) && n > 0)
  )
}

// The comparison archive is intentionally independent of doc.sources.
// An object identifier here may address a local photo only via crew/compare.
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const sha = /^[a-f0-9]{64}$/
export function externalURL(value: unknown) {
  try {
    const u = new URL(text(value))
    return ['http:', 'https:'].includes(u.protocol) && !u.password && !u.username ? u.href : ''
  } catch {
    return ''
  }
}
function caption({ finding, url, rank, title }: EvidenceImage) {
  const line = finding.split(/[。；\n]/, 1)[0] || ''
  const explicit = line.match(/^\s*(?:图|Fig\.?)\s*(\d{1,5})(?:\D|$)/i)?.[1]
  const file = url && new URL(url).pathname.match(/[-_](\d{1,4})\.(?:jpe?g|webp|png)$/i)?.[1]
  const name = '图 ' + (explicit || file || rank + 1)
  const plate = /挡板/.test(line)
  let topic: string
  if (plate && /独立|分离|卸下|拆下|竖放|裸露/.test(line)) topic = '挡板分离'
  else if (plate && /装上|安装后|已装|装配/.test(line)) topic = '挡板装配'
  else if (/拆下|已拆|拆解/.test(line)) topic = '拆解'
  else if (/裸板/.test(line)) topic = '裸板'
  else if (/背面/.test(line)) topic = '背面'
  else if (/正面|正视/.test(line)) topic = '正面'
  else topic = title.length > 32 ? title.slice(0, 31) + '…' : title
  return name + ' · ' + topic
}
export function compareIndex(id: string, reply?: ComparePayload) {
  const index = new Map<string, EvidenceImage>(),
    items: EvidenceImage[] = []
  if (reply?.id === id && Array.isArray(reply.items))
    for (const v of reply.items) {
      if (!isImage(v) || index.has(v.hash)) continue
      const page = externalURL(v.page),
        url = externalURL(v.url)
      const size = isSize(v.size) ? v.size : null
      const entry: EvidenceImage = {
        caption: '',
        hash: v.hash,
        station: v.station === true,
        page,
        url,
        title: text(v.title) || '补充参考 ' + (items.length + 1),
        finding: text(v.finding),
        limit: text(v.limit),
        at: text(v.at),
        size,
        rank: items.length,
        image: '/api/crew/compare?project=' + encodeURIComponent(id) + '&item=' + v.hash,
      }
      entry.caption = entry.station ? entry.rank + 1 + ' · ' + entry.title : caption(entry)
      index.set(v.hash, entry)
      items.push(entry)
    }
  return { index, items }
}
export function isCompareTarget(target: string) {
  return target === 'compare' || target?.startsWith('compare~')
}
export function resolveCompare(index: ReturnType<typeof compareIndex>, target: string) {
  if (target === 'compare') return index.items[0]
  return index.index.get(target?.slice(8))
}
