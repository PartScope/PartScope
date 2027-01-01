import { required } from './check.ts'
import type { Locator } from 'playwright-core'
import { chromium } from 'playwright-core'
import { build } from 'vite'
import { fileURLToPath } from 'node:url'
import { readInstalled } from '@partscope/store'
const root = fileURLToPath(new URL('../', import.meta.url))
export async function pickerBrowser(client: 'bay-picker' | 'selector') {
  const entry = fileURLToPath(new URL('./clients/' + client + '.tsx', import.meta.url))
  const bundle = await build({
    root,
    configFile: false,
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      write: false,
      emptyOutDir: false,
      minify: false,
      lib: { entry, formats: ['iife'], name: 'SelectorCheck' },
    },
  })
  const buildResult = Array.isArray(bundle) ? bundle[0] : bundle
  if (!buildResult || !('output' in buildResult)) throw Error('Expected a non-watch Vite build')
  const { output } = buildResult

  const js = required(output.find((f) => f.type === 'chunk')).code
  const style = output.find((f) => f.type === 'asset' && f.fileName.endsWith('.css'))
  if (!style || style.type !== 'asset') throw Error('Missing picker stylesheet')
  const css = typeof style.source === 'string' ? style.source : Buffer.from(style.source).toString('utf8')
  const browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1350, height: 780 } })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(4500)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const click = async (q: Locator) => {
    await q.click()
    await page.waitForTimeout(40)
  }
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.startsWith('/models/'))
      return route.fulfill({ body: readInstalled('.' + decodeURI(url.pathname)) })
    return route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body><div id="root"></div></body></html>',
    })
  })
  async function load() {
    await page.goto('http://picker.test/')
    await page.addStyleTag({ content: css })
    await page.addScriptTag({ content: js })
  }
  return { browser, page, button, click, errors, load }
}
