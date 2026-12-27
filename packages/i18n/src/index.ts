import { getLocale, changed } from './locale.ts'
import shell from '../en/shell.json' with { type: 'json' }
import catalog from '../en/catalog.json' with { type: 'json' }
import atlas from '../en/atlas.json' with { type: 'json' }
import builder from '../en/builder.json' with { type: 'json' }
import fit from '../en/fit.json' with { type: 'json' }
import phrases from '../en/phrases.json' with { type: 'json' }
import lanes from '../en/lanes.json' with { type: 'json' }
import power from '../en/power.json' with { type: 'json' }
import systems from '../en/systems.json' with { type: 'json' }

export { chooseLanguage, chooseLocale, getLocale, locales, preferenceKey } from './locale.ts'
export type { Locale } from './locale.ts'
type Format = { chunks: string[]; output: string; weight: number }
const direct = new Map<string, string>()
const formats = new Map<string, Format[]>()
const han = /[\u3400-\u9fff]/
const cache = new Map<string, string>()
let descriptions: ReadonlyMap<string, string> = new Map()

/** The source language is also the fallback. Never apply translations to records or solver inputs. */
export function register(messages: Record<string, string>) {
  for (const [key, output] of Object.entries(messages)) {
    const chunks = key.split('{}')
    if (chunks.length === 1) {
      direct.set(key, output)
      continue
    }
    // Trusted UI templates only. Literal matching avoids constructing regexes from input.
    const first = key.startsWith('{}') ? '' : key[0]!
    const list = formats.get(first) || []
    list.push({ chunks, output, weight: chunks.join('').length })
    formats.set(first, list)
  }
  for (const list of formats.values()) list.sort((a, b) => b.weight - a.weight)
  cache.clear()
}
for (const messages of [shell, catalog, atlas, builder, fit, systems, phrases, power, lanes])
  register(messages)

/** Optional model prose is plain text. It cannot define patterns or change built-in messages. */
export function modelTextVersion() {
  return textVersion
}
let textVersion = 0
export function setModelText(next: ReadonlyMap<string, string>) {
  if (descriptions === next) return
  descriptions = next
  textVersion++
  cache.clear()
  changed()
}

function renderFormat(value: string, depth: number) {
  for (const family of [value[0]!, '']) {
    const rules = formats.get(family)
    if (!rules) continue
    next: for (const { chunks, output } of rules) {
      if (!value.startsWith(chunks[0]!) || !value.endsWith(chunks.at(-1)!)) continue
      const values: string[] = []
      let cursor = chunks[0]!.length
      for (let i = 1; i < chunks.length; i++) {
        const piece = chunks[i]!
        const end = i === chunks.length - 1 ? value.length - piece.length : value.indexOf(piece, cursor)
        if (end < cursor) continue next
        values.push(value.slice(cursor, end))
        cursor = end + piece.length
      }
      if (!values.some(Boolean)) continue
      return output
        .replace(/\{(\d+)\}/g, (_, n) => translate(values[Number(n)] ?? '', depth + 1))
        .replaceAll('、', ', ')
        .trim()
    }
  }
}

function translate(value: string, depth = 0): string {
  if (!value || !han.test(value) || depth > 5) return value
  const exact = direct.get(value)
  if (exact !== undefined) return exact
  const fromCache = cache.get(value)
  if (fromCache !== undefined) return fromCache
  const key = value.trim().replace(/\s+/g, ' ')
  let result =
    direct.get(key) ??
    descriptions.get(value) ??
    descriptions.get(key) ??
    (key.length <= 320 ? renderFormat(key, depth) : undefined)
  // A template ending in "。" may otherwise consume the following sentence,
  // and splitting on every delimiter discards punctuation used by exact keys.
  if (depth < 3 && (result === undefined || han.test(result)) && /。./.test(key)) {
    const sentences = key.split(/(?<=。)/).map((part) => translate(part.trim(), depth + 1))
    if (sentences.every((part) => !han.test(part))) result = sentences.join(' ')
  }
  if (result === undefined && depth < 3) {
    // UI text often joins already resolved fields with slashes, bullets, units or numeric counts.
    const pieces = key.split(/(\s+[·|/×]\s+|[，。；：、（）【】]|\n)/)
    if (pieces.length > 1) {
      result = pieces
        .map((s, i) => (i % 2 ? (punctuation[s] ?? s) : translate(s, depth + 1)))
        .join('')
        .trim()
    } else {
      result = key.replace(/[\u3400-\u9fff]+/g, (part, index) => {
        const localized = direct.get(part) ?? descriptions.get(part)
        if (!localized) return part
        return (
          (/[\w%)]$/.test(key.slice(0, index)) ? ' ' : '') +
          localized +
          (/^[\w(]/.test(key.slice(index + part.length)) ? ' ' : '')
        )
      })
    }
  }
  if (result === undefined) return value
  const text = value.replace(value.trim(), () => result!)
  if (depth === 0 && value.length <= 4096) {
    if (cache.size >= 8000) cache.clear()
    cache.set(value, text)
  }
  return text
}
const punctuation: Record<string, string> = {
  '，': ', ',
  '。': '. ',
  '；': '. ',
  '：': ': ',
  '、': ', ',
  '（': ' (',
  '）': ')',
  '【': '[',
  '】': ']',
}

/** Pass display text only. React elements, numbers, booleans and other values pass through unchanged. */
export function $t<T>(value: T): T {
  return getLocale() === 'en' && typeof value === 'string' ? (translate(value) as T) : value
}
/** Search both languages regardless of the selected UI language. */
export function english(value: string) {
  return translate(value)
}
