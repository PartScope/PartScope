import englishShell from '../en/shell.json' with { type: 'json' }
import chineseShell from '../zh-CN/shell.json' with { type: 'json' }
import { useSyncExternalStore } from 'react'
import { chooseLanguage, getLocale, snapshot, subscribe } from './locale.ts'

export function useLocale() {
  useSyncExternalStore(subscribe, snapshot, snapshot)
  return getLocale()
}

export function LanguageSwitch() {
  const en = useLocale() === 'en'
  const label = en ? chineseShell['shell.switchToSimplifiedChinese'] : englishShell['shell.switchToEnglish']
  const target = en ? 'zh-CN' : 'en'
  return (
    <button
      type="button"
      className="psLang"
      lang={target}
      aria-label={label}
      title={label}
      onClick={() => chooseLanguage(target)}
    >
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <circle cx="12" cy="12" r="9.5" />
        <ellipse cx="12" cy="12" rx="4.1" ry="9.5" />
        <path d="M2.5 12h19" />
      </svg>
      <span>{en ? chineseShell['shell.languageName'] : englishShell['shell.languageName']}</span>
    </button>
  )
}
