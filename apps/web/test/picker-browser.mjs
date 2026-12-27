import { chromium } from 'playwright-core'
import { build } from 'vite'
import { fileURLToPath } from 'node:url'
import { readInstalled } from '@partscope/store'
const root = fileURLToPath(new URL('../', import.meta.url))
const entry = fileURLToPath(new URL('../src/picker-check.jsx', import.meta.url)).replaceAll('\\', '/')
export async function pickerBrowser(client) {
  const bundle = await build({
    root,
    configFile: false,
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'selector-only',
        enforce: 'pre',
        resolveId(id) {
          if (id.endsWith('picker-check.jsx')) return entry
        },
        load(id) {
          if (id.endsWith('picker-check.jsx')) return client
        },
      },
    ],
    build: {
      write: false,
      emptyOutDir: false,
      minify: false,
      lib: { entry, formats: ['iife'], name: 'SelectorCheck' },
    },
  })
  const { output } = Array.isArray(bundle) ? bundle[0] : bundle
  const js = output.find((f) => f.type === 'chunk').code
  const css = output.find((f) => f.fileName.endsWith('.css')).source
  const browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1350, height: 780 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(4500)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = async (q) => {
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
