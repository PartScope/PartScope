import shell from '../en/shell.json' with { type: 'json' }
import localShell from '../zh-CN/shell.json' with { type: 'json' }
/** UI choices are local. Model IDs, units and shared build fragments never depend on this state. */
export const locales = ['en', 'zh-CN'] as const
export type Locale = (typeof locales)[number]
export const preferenceKey = 'partscope.locale'

export function chooseLocale(query: string | null, stored: string | null, browser: string): Locale {
  for (const value of [query, stored]) {
    if (value === 'zh-CN' || value === 'en') return value
  }
  return /^zh(?:-|$)/i.test(browser) ? 'zh-CN' : 'en'
}

function initialLocale(): Locale {
  if (typeof window === 'undefined') return 'en'
  let saved: string | null = null
  try {
    saved = localStorage.getItem(preferenceKey)
  } catch {
    /* storage can be disabled */
  }
  const requested = new URL(location.href).searchParams.get('lang')
  const language = chooseLocale(requested, saved, navigator.language)
  if (requested === language && saved !== language) {
    try {
      localStorage.setItem(preferenceKey, language)
    } catch {
      /* the explicit URL continues to work without storage */
    }
  }
  return language
}
let current = initialLocale()
let revision = 0
const listeners = new Set<() => void>()
export const getLocale = () => current
export const snapshot = () => revision
export function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function changed() {
  revision++
  for (const notify of listeners) notify()
}
function updateDocument() {
  if (typeof document === 'undefined') return
  const en = current === 'en'
  document.documentElement.lang = current
  document
    .querySelector('meta[name="description"]')
    ?.setAttribute('content', (en ? shell : localShell)['shell.explorePcPartsIn3dCompareSpecifications'])
  // The exported player owns app.webmanifest and shares this locale module.
  const manifest = document.querySelector('link[rel="manifest"]')
  const href = manifest?.getAttribute('href')
  if (href === './manifest.webmanifest' || href === './manifest.zh-CN.webmanifest') {
    manifest?.setAttribute('href', en ? './manifest.webmanifest' : './manifest.zh-CN.webmanifest')
  }
}
updateDocument()

export function chooseLanguage(value: Locale) {
  if (!locales.includes(value)) return
  if (typeof window !== 'undefined') {
    const url = new URL(location.href)
    let persistent = true
    try {
      localStorage.setItem(preferenceKey, value)
    } catch {
      persistent = false
    }
    // Keep explicit locale links correct on refresh without interfering with the hash router.
    if (url.searchParams.has('lang') || !persistent) {
      url.searchParams.set('lang', value)
      history.replaceState(history.state, '', url.href)
    }
  }
  if (value === current) return
  current = value
  updateDocument()
  changed()
}
