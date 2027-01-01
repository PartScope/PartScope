// Source deduplication and compilation stay in the workshop. Reader and
// workshop check the same public, per-layout routing declarations.
import { wiringSpec, ledgerSchema, families, unique } from '@partscope/contract/wiring'
export { wiringSpec, inspectWiring } from '@partscope/contract/wiring'

export function sourceKey(value: string) {
  const url = new URL(value)
  const domain = url.hostname.replace(/^(?:www|m)\./, '')
  if (domain === 'bilibili.com') {
    const part = url.pathname.match(/^\/video\/([a-z0-9_-]+)/i)
    if (part) return 'bili/' + part[1] + '/' + (url.searchParams.get('p') || '1')
  }
  if (['youtube.com', 'youtu.be'].includes(domain)) {
    const clip =
      domain === 'youtu.be'
        ? url.pathname.split('/')[1]
        : url.searchParams.get('v') || url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1]
    if (clip) return 'youtube/' + clip
  }
  return (
    domain +
    url.pathname.replace(/\/$/, '') +
    '?' +
    (url.searchParams.get('v') || '') +
    '#' +
    (url.searchParams.get('p') || '')
  )
}
export function ledgerOf(data: unknown) {
  const { videos } = ledgerSchema.parse(data)
  type Video = (typeof videos)[number]
  type Source = Video['shots'][number] & Pick<Video, 'url' | 'scope' | 'build' | 'author'>
  const issues: string[] = [],
    sources = new Map<string, Source>()
  unique(
    videos.map((v) => v.id),
    '视频',
    issues,
  )
  const builds = new Map<string, string>()
  for (const v of videos) {
    const key = sourceKey(v.url)
    if (builds.has(key) && builds.get(key) !== v.build) issues.push('同一视频被计为不同实装 · ' + v.id)
    builds.set(key, v.build)
    for (const o of v.shots) {
      if (sources.has(o.id)) issues.push('镜头重复 · ' + o.id)
      sources.set(o.id, { ...o, url: v.url, scope: v.scope, build: v.build, author: v.author })
    }
  }
  if (issues.length) throw Error(issues.join('\n'))
  return { videos, sources }
}
export function compileWiring(
  ledger: unknown,
  zones: unknown,
  patterns: { evidence: string[] }[],
  passages?: unknown,
) {
  const { sources } = ledgerOf(ledger)
  const used = new Set(patterns.flatMap((r) => r.evidence))
  return wiringSpec.parse({
    version: 1,
    zones,
    patterns,
    ...(passages ? { passages } : {}),
    sources: [...used].map((id) => {
      const row = sources.get(id)
      if (!row) throw Error('走线依据缺少镜头 · ' + id)
      if (row.scope === 'other' || !['direct', 'partial'].includes(row.visible))
        throw Error('不能采用未见、反例或异款镜头 · ' + id)
      return row
    }),
  })
}
export function coverage(ledger: unknown, input?: unknown) {
  const routing = input ? wiringSpec.parse(input) : undefined
  const { videos, sources } = ledgerOf(ledger),
    rows = [...sources.values()]
  const layout = new Map<
    string,
    { samples: Set<string>; partial: number; visible: number; conflicts: number; other: number }
  >()
  for (const s of rows) {
    const group = s.layout + ' · ' + s.family
    const item = layout.get(group) ?? {
      samples: new Set<string>(),
      partial: 0,
      visible: 0,
      conflicts: 0,
      other: 0,
    }
    layout.set(group, item)
    if (s.scope === 'other' || !['direct', 'partial'].includes(s.visible)) {
      if (s.visible === 'conflict') item.conflicts++
      else item.other++
    } else {
      item.samples.add(s.build)
      item[s.visible === 'direct' ? 'visible' : 'partial']++
    }
  }
  const layouts = [...layout].map(([group, item]) => ({ group, ...item, samples: item.samples.size }))
  if (routing) {
    const expected = compileWiring(ledger, routing.zones, routing.patterns, routing.passages)
    if (JSON.stringify(expected.sources) !== JSON.stringify(routing.sources))
      throw Error('走线摘要与原始账本不一致，请从工位重建。')
  }
  return {
    videos: videos.length,
    independent: new Set(
      videos
        .filter((v) => v.scope !== 'other' && v.shots.some((s) => ['direct', 'partial'].includes(s.visible)))
        .map((v) => v.build),
    ).size,
    shots: rows.length,
    layouts,
    patterns: routing?.patterns.length || 0,
    zones: routing?.zones.length || 0,
    passages: routing?.passages?.length || 0,
    missing: families.filter((k) => !routing?.patterns.some((p) => p.family === k)),
  }
}
