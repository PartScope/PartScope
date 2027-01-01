import type { Project, Source } from '../../project-types.ts'
// Some discontinued drives survive only in maker product tables. Permit a
// matrix row to identify the family and capacity, with a separate, exact part
// number and form-factor witness. It cannot substantiate a die or a PCB.
import type { Library } from '../../library.ts'
import { pagesOf } from '../../project.ts'
import { identityMatches } from './pages.ts'
const norm = (v?: string) =>
  String(v || '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .toUpperCase()
const boundary = (v: string) =>
  new RegExp('(?:^|[^A-Z0-9])' + v.replace(/[^A-Z0-9]/g, (c) => '\\' + c) + '(?![A-Z0-9])')
const sizeRe = /(\d+(?:\.\d+)?)\s*([GT]B)\b/g
function sizes(text: string | undefined, unit: string | undefined, value: number) {
  const group = /(?:^|[^\d.])((?:\d+(?:\.\d+)?\s*[,/]\s*)*\d+(?:\.\d+)?)\s*([GT]B)\b/g
  return [...(text ?? '').matchAll(group)].some(
    (m) => m[2] === unit && m[1]?.split(/[,/]/).some((s) => Number(s) === value),
  )
}
export function storageEdition(lib: Library, doc: Project, maker: Source) {
  if (
    doc.category !== 'ssd' ||
    !doc.renewalBase ||
    maker.owner !== 'maker' ||
    maker.quarantine ||
    !maker.extracted ||
    !maker.url
  )
    return null
  const { sku, name, manufacturer, variant } = doc.identity
  const form = norm(variant).match(/^(E[13]\.[SL]|U\.2|M\.2|SATA)(?= |$)/)?.[1]
  const capacity = [...norm(name).matchAll(sizeRe)]
  if (!form || capacity.length !== 1 || !capacity[0] || !sku || sku.length < 8) return null
  const [unit, value] = [capacity[0][2], Number(capacity[0][1])]
  const model = norm(name).split(capacity[0][0])[0]?.trim().split(' ').at(-1)
  if (!model || !/^(?=.*\d)[A-Z0-9-]{5,28}$/.test(model)) return null
  const family = boundary(model),
    connector = boundary(form),
    brand = boundary(norm(manufacturer))
  const indexes = (s: string) => [...s.matchAll(new RegExp(family.source, 'g'))].map((x) => x.index)
  const makerPages = pagesOf(lib, maker)
  for (let i = 0; i < makerPages.length; i++) {
    const page = norm(makerPages[i])
    for (const start of indexes(page)) {
      const row = page.slice(Math.max(0, start - 70), start + 127)
      const tail = page
        .slice(start, start + 96)
        .split(/\b(?:INTEL|SAMSUNG|MICRON|KIOXIA|SSD|SERIES OF)\s+[A-Z]?\d/)[0]
      if (!brand.test(row) || !connector.test(row) || !sizes(tail, unit, value)) continue
      for (const s of doc.sources) {
        if (
          !['community', 'review'].includes(s.owner) ||
          s.quarantine ||
          !s.extracted ||
          s.format !== 'text' ||
          !s.url ||
          s.hash === maker.hash ||
          new URL(s.url).hostname === new URL(maker.url).hostname
        )
          continue
        for (const raw of pagesOf(lib, s)) {
          const text = norm(raw)
          for (const j of indexes(text)) {
            const scope = text.slice(Math.max(0, j - 115), j + 130)
            if (!identityMatches({ sku }, scope) || !connector.test(scope) || !sizes(scope, unit, value))
              continue
            return {
              source: maker.id,
              page: i + 1,
              witness: s.id,
              model,
              form,
              sku,
              capacity: capacity[0][0],
              scope:
                '厂商同系列、同外形与容量记录，另有独立同料号原文。不能据此确认出货批次、控制器、颗粒、尺寸公差或内部布局。',
            }
          }
        }
      }
    }
  }
  return null
}
