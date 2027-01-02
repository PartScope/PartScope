import { getLocale, changed, type Locale } from './locale.ts'
import shell from '../en/shell.json' with { type: 'json' }
import community from '../en/community.json' with { type: 'json' }
import localCommunity from '../zh-CN/community.json' with { type: 'json' }
import catalog from '../en/catalog.json' with { type: 'json' }
import atlas from '../en/atlas.json' with { type: 'json' }
import builder from '../en/builder.json' with { type: 'json' }
import fit from '../en/fit.json' with { type: 'json' }
import phrases from '../en/phrases.json' with { type: 'json' }
import lanes from '../en/lanes.json' with { type: 'json' }
import power from '../en/power.json' with { type: 'json' }
import systems from '../en/systems.json' with { type: 'json' }

import localShell from '../zh-CN/shell.json' with { type: 'json' }
import localCatalog from '../zh-CN/catalog.json' with { type: 'json' }
import localAtlas from '../zh-CN/atlas.json' with { type: 'json' }
import localBuilder from '../zh-CN/builder.json' with { type: 'json' }
import localFit from '../zh-CN/fit.json' with { type: 'json' }
import localSystems from '../zh-CN/systems.json' with { type: 'json' }
import localPhrases from '../zh-CN/phrases.json' with { type: 'json' }
import localPower from '../zh-CN/power.json' with { type: 'json' }
import localLanes from '../zh-CN/lanes.json' with { type: 'json' }
import scene from '../en/scene.json' with { type: 'json' }
import localScene from '../zh-CN/scene.json' with { type: 'json' }
import cable from '../en/cable.json' with { type: 'json' }
import localCable from '../zh-CN/cable.json' with { type: 'json' }
import type workshop from '../en/workshop.json'

export { chooseLanguage, chooseLocale, getLocale, locales, preferenceKey } from './locale.ts'
export type { Locale } from './locale.ts'
export type MessageId =
  | keyof typeof shell
  | keyof typeof community
  | keyof typeof catalog
  | keyof typeof atlas
  | keyof typeof builder
  | keyof typeof fit
  | keyof typeof systems
  | keyof typeof phrases
  | keyof typeof power
  | keyof typeof lanes
  | keyof typeof scene
  | keyof typeof cable
  | keyof typeof workshop

const originals = new Map<string, string>()
const localized = new Map<string, string>()

type Format = { chunks: string[]; output: string; weight: number }
const direct = new Map<string, string>()
const formats = new Map<string, Format[]>()
const han = /[\u3400-\u9fff]/
const cache = new Map<string, string>()
let descriptions: ReadonlyMap<string, string> = new Map()

/** Only legacy model and solver text requires matching by value. UI calls use stable IDs. */
export function register<Key extends MessageId>(
  messages: Readonly<Record<Key, string>>,
  chinese: Readonly<Record<NoInfer<Key>, string>>,
) {
  for (const id of Object.keys(messages) as Key[]) {
    const output = messages[id]
    originals.set(id, output)
    const translation = chinese[id]
    if (!translation) continue
    localized.set(id, translation)
    const key = translation.replace(/\{\d+\}/g, '{}')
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
register(scene, localScene)
register(cable, localCable)
register(shell, localShell)
register(community, localCommunity)
register(catalog, localCatalog)
register(atlas, localAtlas)
register(builder, localBuilder)
register(fit, localFit)
register(systems, localSystems)
register(phrases, localPhrases)
register(power, localPower)
register(lanes, localLanes)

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
        .replace(/\{(\d+)\}/g, (_: string, n: string) => translate(values[Number(n)] ?? '', depth + 1))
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
      result = key.replace(/[\u3400-\u9fff]+/g, (part: string, index: number) => {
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
export function $t<T>(value: T): T extends string ? string : T
export function $t(value: unknown): unknown {
  return getLocale() === 'en' && typeof value === 'string' ? translate(value) : value
}
/** Search both languages regardless of the selected UI language. */
export function english(value: string) {
  return translate(value)
}

/** UI messages use English defaults and indexed parameters. Replace in one pass so
 * braces and dollar signs in model names never become part of the format. */
export function msgText(id: MessageId, ...args: readonly (string | number)[]): string {
  return formatMessage(getLocale(), id, ...args)
}
export function formatMessage(locale: Locale, id: MessageId, ...args: readonly (string | number)[]): string {
  const en = locale === 'en'
  if (en && String(args[0]) === '1') {
    if (id === 'phrases.fillEmptyBays') id = 'phrases.fill1EmptyBay'
    if (id === 'phrases.hideIntersectionsParts') id = 'phrases.hideIntersections1Part'
    if (id === 'phrases.viewIntersectionsParts') id = 'phrases.viewIntersections1Part'
  }
  const pattern = (en ? undefined : localized.get(id)) ?? originals.get(id) ?? id
  return pattern.replace(/\{(\d+)\}/g, (slot: string, index: string) => {
    const i = Number(index)
    if (i >= args.length) return slot
    const value = String(args[i])
    return en ? translate(value) : value
  })
}
