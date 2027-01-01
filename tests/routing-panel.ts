import type { ComponentType } from 'react'
import type { TestContext } from 'node:test'
import type { BuildConfig, Evaluation, RouteReport } from '@partscope/fit/types'
import { chooseLanguage, getLocale } from '@partscope/i18n'
import { readFileSync } from 'node:fs'
import { transformWithOxc } from 'vite'

export type PanelResult = { config: BuildConfig; wires: RouteReport[]; waiting?: string[] }
type PanelModule = {
  default: ComponentType<{ result: Evaluation; config: BuildConfig; report: PanelResult }>
  routesFor: typeof import('../apps/web/src/features/builder/route-summary.ts').routesFor
}

// Exercise the actual locale hook and the routing panel in Node without starting a browser.
async function jsx(url: URL, overrides: Record<string, string> = {}) {
  const { code } = await transformWithOxc(
    readFileSync(url, 'utf8').replace("import './routing.css'", ''),
    url.pathname,
    { jsx: { runtime: 'automatic' } },
  )
  const linked = code.replace(
    /from "([^"]+)"/g,
    (_: string, id: string) =>
      'from ' +
      JSON.stringify(overrides[id] || (id.startsWith('.') ? new URL(id, url).href : import.meta.resolve(id))),
  )
  return 'data:text/javascript;base64,' + Buffer.from(linked).toString('base64')
}

export async function routingPanel(t: TestContext): Promise<PanelModule> {
  const previous = getLocale()
  chooseLanguage('zh-CN')
  t.after(() => {
    chooseLanguage(previous)
  })
  const path = await jsx(new URL('../apps/web/src/features/builder/Routing.tsx', import.meta.url), {
    '@partscope/i18n/react': await jsx(new URL(import.meta.resolve('@partscope/i18n/react'))),
  })
  return import(path)
}
