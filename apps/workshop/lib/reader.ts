// All spans index the unchanged canonical page string in UTF-16 code units.
// The viewer can group/search text. Evidence always uses the original substring.
const headings =
  /\b(?:Graphic Engine|CPU Socket|Socket Support|Memory Type|Supported Operating Systems|Tech Specs|DDR5 Support|Motherboard Form Factor|# of CPU Cores|# of Threads|Memory Channels|Processor Technology|Max\. Boost Clock|Base Clock|L[123] Cache|Default TDP|Operating Temperature|General Specifications|Expansion Slots|Internal I\/O Connectors|Dimensions|Product IDs|Form Factor|Chipset|Wireless & Bluetooth|Features|CPU Support|Memory Specs)\b|(?:AI Performance|Bus Standard|OpenGL |Video Memory|Engine Clock|CUDA Core|Memory Speed|Memory Interface|Resolution Digital|Interface Yes x|Maximum Display Support|NVlink\/|Accessories |Software |Dimensions\s+[0-9]|Recommended PSU|Power Connectors|Slot\s+\d\.|AURA SYNC|I\/O Ports|USB \d|Rear USB|Front USB|註：|處理器 |記憶體 |晶片組 |儲存媒體 |擴充插槽 |主機板規格 )/gu
export function matchedQuotes<T extends { quote: string }>(body: string, facts: T[]) {
  const results: { start: number; end: number; f: T }[] = []
  for (const f of facts) {
    if (!f.quote) continue
    const start = body.indexOf(f.quote)
    if (start >= 0) results.push({ start, end: start + f.quote.length, f })
  }
  return results.sort((a, b) => a.start - b.start)
}
export function paragraphs(body: string, hints: { start: number }[] = []) {
  const indices = new Set([0, body.length])
  for (const m of body.matchAll(headings)) indices.add(m.index)
  for (const m of body.matchAll(/[\r\n]+/g)) indices.add(m.index + m[0].length)
  for (const { start } of hints) indices.add(start)
  const cuts = [...indices].sort((a, b) => a - b),
    out: { start: number; end: number }[] = []
  for (let i = 1; i < cuts.length; i++) {
    const start = cuts[i - 1],
      to = cuts[i]
    if (start === undefined || to === undefined) continue
    let from = start
    while (to - from > 470) {
      const options = Array.from(body.slice(from + 208, from + 416).matchAll(/[。！？]\s*|[.?!]\s+/gu))
      const split = options.at(-1)
      let end = split ? from + 208 + split.index + split[0].length : body.lastIndexOf(' ', from + 390) + 1
      if (end <= from + 140) {
        end = from + 390
        if (/[\uD800-\uDBFF]/.test(body.charAt(end - 1))) end++
      }
      out.push({ start: from, end })
      from = end
    }
    if (from < to) out.push({ start: from, end: to })
  }
  return out
}
export function searchPage(body: string, query: string, limit = 500) {
  if (!query) return []
  const rx = new RegExp(query.replace(/[.*+?^$\u007b\u007d()|[\]\\]/g, '\\$&'), 'giu')
  const list: { start: number; end: number; lo: number; hi: number }[] = []
  for (const m of body.matchAll(rx)) {
    if (list.length === limit) break
    const start = m.index,
      end = m.index + m[0].length
    const lo = Math.max(0, start - 86),
      hi = Math.min(body.length, end + 126)
    list.push({ start, end, lo, hi })
  }
  return list
}
