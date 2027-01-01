import type { Project, Source, Fact } from '../../project-types.ts'
// A QVL proves one tested row, not a picture or the bill of materials
// of a different kit. Do not infer records by proximity between markers.
import type { Library } from '../../library.ts'
import { load } from 'cheerio'
import { excerpt, need } from '../../util.ts'
import { pagesOf } from '../../project.ts'
const skuToken = /(?:^|[^a-z0-9])F[45][-_][A-Z0-9]{7,26}[-_][A-Z0-9]{3,12}(?![-_a-z0-9])/gi
const compact = (v?: string) => excerpt(v).normalize('NFKC').toUpperCase()
const esc = (v: string) => v.replace(/[.*+?^$()|[\]\\]/g, '\\$&')
const word = (line: string, key: string) =>
  new RegExp('(?:^|[^A-Z0-9_-])' + esc(compact(key)) + '(?![A-Z0-9_-])').test(compact(line))
function exactRow(row: string, target: string) {
  return word(row, target) && (row.match(skuToken) || []).length === 1
}
export function qvlRows(lib: Library, doc: Project, s: Source) {
  const target = doc.identity.sku
  if (
    s.owner !== 'maker' ||
    s.quarantine ||
    !s.extracted ||
    doc.category !== 'ram' ||
    !/^F[45]-[A-Z0-9]+-[A-Z0-9]+$/i.test(target)
  )
    return []
  const result: { page: number; text: string; columns?: [string, string][] }[] = [],
    pages = pagesOf(lib, s)
  if (!pages.some((p) => word(p, target))) return []
  if (s.format === 'text') {
    const raw = lib.get(s.hash).toString('utf8')
    if (!/<tr[\s>]/i.test(raw) || !/<t[hd][\s>]/i.test(raw)) return []
    const $ = load(raw)
    $('tr').each((_, el) => {
      if (result.length >= 14) return false
      const row = $(el)
      if (!compact(row.text()).includes(compact(target))) return
      const cols = row
        .children('th,td')
        .toArray()
        .map((e): [string, string] => [excerpt($(e).attr('data-label') || ''), excerpt($(e).text())])
      if (cols.length < 5 || !cols.some(([, v]) => compact(v) === compact(target))) return
      const headers = cols.map(([k]) => k).join(' ') + ' ' + row.closest('table').find('thead').text()
      if (
        !/module\s*(?:p\/?n|part)|memory\s*module|内存型号/i.test(headers) ||
        !/ss\/?ds|\brank\b|chip\s*brand/i.test(headers)
      )
        return
      const text = excerpt(cols.map(([, v]) => v).join(' '))
      if (text.length < 900 && exactRow(text, target) && excerpt(pages[0]).includes(text))
        result.push({ page: 1, text, columns: cols.filter(([k, v]) => k && v) })
    })
  }
  if (s.format === 'pdf')
    for (const [i, b] of pages.entries()) {
      const page = excerpt(b)
      if (result.length >= 14) break
      if (!word(page, target) || !/(qualified\s+vendors?\s+list|\bqvl\b)/i.test(page.slice(0, 580))) continue
      if (!/module/i.test(page.slice(0, 580)) || !/SS\/DS|rank/i.test(page.slice(0, 580))) continue
      const starts = [...page.matchAll(/\bDDR[3456]\s+\S+/gi)]
      for (const [j, start] of starts.entries()) {
        const text = page.slice(start.index, starts[j + 1]?.index || page.length).trim()
        if (text.length > 320 || !/G\.?\s*Skill/i.test(text) || !exactRow(text, target)) continue
        result.push({ page: i + 1, text })
      }
    }
  return result
}
export function qvlFact(
  lib: Library,
  doc: Project,
  s: Source,
  f: Pick<Fact, 'quote' | 'value' | 'field'> & { page?: number },
) {
  const rows = qvlRows(lib, doc, s)
  if (!rows.length) return false
  const q = excerpt(f.quote)
  const exact = rows.find(
    (r) => r.page === (f.page || 1) && r.text.includes(q) && exactRow(q, doc.identity.sku),
  )
  need(exact, 'QVL 必须逐字摘取包含当前完整料号的同一行，不可跨行或仅摘型号附近的列')
  need(
    word(q, f.value) &&
      (!exact.columns?.length || exact.columns.some(([, v]) => excerpt(v) === excerpt(f.value))),
    'QVL 数值必须按该行原列字样填写，解释另写在复核说明里',
  )
  need(
    !/板号|序列号|外形|尺寸|位置|固件|批次|走线|丝印|照片|配准/.test(f.field),
    'QVL 不能作为实物几何、板号或批次依据',
  )
  return true
}
