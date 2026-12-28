// Offline browser with actual worker rendering. All package reads stay on this machine.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { build } from 'vite'
import { projectRoot, readInstalled } from '@partscope/store'

export async function atlasBrowser(source, files, intercept) {
const web = join(projectRoot, 'apps/web')
const entry = join(web, 'src/atlas-check.jsx').replaceAll('\\', '/')
files.set('/assets/studio.hdr',readFileSync(join(web, 'public/assets/studio.hdr')))
files.set('/mark.svg',readFileSync(join(web, 'public/mark.svg')))
const bundle = await build({
  configFile: false,
  root: web,
  publicDir: false,
  logLevel: 'error',
  worker: { format: 'es' },
  plugins: [
    {
      name: 'atlas-test',
      resolveId(id) {
        if (id === entry) return entry
      },
      load(id) {
        if (id === entry) return source
      },
    },
  ],
  build: { write: false, target: 'esnext', minify: false, rolldownOptions: { input: entry } },
})
let html =
  '<!doctype html><meta charset="utf-8"><div id="root" class="app" style="grid-template:1fr/1fr;--shelf:0px"></div>'
for (const a of bundle.output) {
  files.set('/' + a.fileName, a.code ?? a.source)
  if (a.isEntry) html += '<script type="module" src="/' + a.fileName + '"></script>'
  if (a.fileName.endsWith('.css')) html += '<link rel="stylesheet" href="/' + a.fileName + '"/>'
}
files.set('/', html)
const types = {
  js: 'text/javascript',
  css: 'text/css',
  json: 'application/json',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  woff2: 'font/woff2',
  glb: 'model/gltf-binary',
  svg: 'image/svg+xml',
}
const origin = 'https://atlas-check.invalid'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] })
const context = await browser.newContext({
  locale: 'zh-CN',
  viewport: { width: 1470, height: 920 },
  reducedMotion: 'reduce',
})
const errors = []
await context.route('**/*', async (route) => {
  const url = new URL(route.request().url()),
    name = decodeURI(url.pathname)
  if (url.origin !== origin) return route.abort()
  if (name === '/favicon.ico') return route.fulfill({ status: 204 })
  if (intercept && (await intercept(name, route))) return
  const data = name.startsWith('/models/') ? readInstalled('.' + name) : files.get(name)
  if (!data) {
    errors.push('missing ' + name)
    return route.fulfill({ status: 404 })
  }
  return route.fulfill({
    contentType: name === '/' ? 'text/html' : types[name.split('.').at(-1)] || 'application/octet-stream',
    body: typeof data === 'string' ? data : Buffer.from(data),
  })
})
const page = await context.newPage()
page.setDefaultTimeout(16000)
page.on('pageerror', (e) => {
  errors.push(e.stack)
  console.error(e.stack)
})


return {origin,browser,page,errors}
}
