import { getLocale } from './locale.ts'
import en from '../en/scene.json' with { type: 'json' }
import zh from '../zh-CN/scene.json' with { type: 'json' }
export { getLocale, chooseLanguage, type Locale } from './locale.ts'
// Rendering workers need only the scene vocabulary. Keep the UI catalog out of the worker bundle.
export function sceneText(id: keyof typeof en): string {
  return (getLocale() === 'zh-CN' ? zh : en)[id]
}
