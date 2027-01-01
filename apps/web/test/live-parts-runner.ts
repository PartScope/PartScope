import { required } from './check.ts'
import type { Browser, Page } from 'playwright-core'
// In-memory checking only. No build outputs or server records are changed.
// Private preview bytes and metadata are injected inside the isolated
// browser context. No model, job or document is served over HTTP.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { build, normalizePath } from 'vite'
import { chromium } from 'playwright-core'
const path = (s: string) => fileURLToPath(new URL('../' + s, import.meta.url))
const modulePath = (s: string) => JSON.stringify(normalizePath(path('src/' + s)))
type PreviewState = { errors: string[]; refused: string[]; requests: string[] }
type Preview<T> = {
  id: string
  fragment?: string
  queue?: readonly object[]
  crew?: object
  viewport?: { width: number; height: number }
  reducedMotion?: 'reduce' | 'no-preference'
  snapshot(step: number | null): object | Promise<object>
  frame(hash: string | null): Buffer | Promise<Buffer>
  visit(page: Page, state: PreviewState): Promise<T>
}
export async function preview<T>({
  id,
  fragment,
  snapshot,
  frame,
  visit,
  queue = [],
  crew,
  viewport = { width: 1280, height: 820 },
  reducedMotion = 'reduce',
}: Preview<T>) {
  const key = 'live-view-check'
  const entry =
    'import React from "react";import {createRoot} from "react-dom/client";import ' +
    modulePath('styles.css') +
    ';import ' +
    modulePath('shell.css') +
    ';import Live from ' +
    modulePath('Live.tsx') +
    ';createRoot(document.getElementById("app")).render(React.createElement(Live,{id:location.hash.split("/")[1],active:true}))'
  const bundle = await build({
    root: path(''),
    configFile: false,
    mode: 'studio',
    envFile: false,
    publicDir: false,
    logLevel: 'error',
    plugins: [
      {
        name: key,
        resolveId: (q: string) => (q === key ? key : null),
        load: (q: string) => (q === key ? entry : null),
      },
    ],
    build: { write: false, minify: false, target: 'es2022', rollupOptions: { input: key } },
  })
  const buildResult = Array.isArray(bundle) ? bundle[0] : bundle
  if (!buildResult || !('output' in buildResult)) throw Error('Expected a non-watch Vite build')
  const { output } = buildResult
  const scripts = new Map(output.map((q) => ['/' + q.fileName, q]))
  const start = required(output.find((q) => q.type === 'chunk' && q.isEntry)).fileName
  const css = output
    .filter((q) => q.fileName.endsWith('.css'))
    .map((q) => '<link rel="stylesheet" href="/' + q.fileName + '">')
    .join('')
  const server = createServer((req, res) => {
    if (req.url === '/') {
      res.setHeader('Content-Type', 'text/html;charset=utf-8')
      return res.end(
        '<!doctype html><html lang="zh-CN"><meta name="viewport" content="width=device-width,initial-scale=1">' +
          css +
          '<body><main id="app" style="display:flex;height:100dvh"></main><script type="module" src="/' +
          start +
          '"></script></body></html>',
      )
    }
    const q = scripts.get(req.url ?? '')
    if (!q) {
      res.writeHead(404)
      return res.end()
    }
    res.setHeader(
      'Content-Type',
      q.type === 'chunk' ? 'application/javascript' : req.url?.endsWith('.css') ? 'text/css' : 'font/woff2',
    )
    res.end(q.type === 'chunk' ? q.code : q.source)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('Missing HTTP listener')
  const base = 'http://127.0.0.1:' + address.port
  let browser: Browser | undefined
  try {
    for (const channel of ['chrome', 'msedge', null]) {
      try {
        browser = await chromium.launch({
          headless: true,
          args: ['--use-angle=d3d11', '--enable-gpu', '--enable-unsafe-swiftshader'],
          ...(channel ? { channel } : {}),
        })
        break
      } catch {}
    }
    if (!browser) throw Error('Chrome, Edge or Chromium is required')
    const ctx = await browser.newContext({
      viewport,
      serviceWorkers: 'block',
      reducedMotion,
      permissions: ['clipboard-read', 'clipboard-write'],
    })
    const state: PreviewState = { errors: [], refused: [], requests: [] }
    const snapshotUrl = '/api/live/' + id
    await ctx.route('**/*', async (route) => {
      const request = route.request(),
        u = new URL(request.url()),
        p = u.pathname
      if (request.method() !== 'GET' || u.origin !== base) {
        state.refused.push(p)
        return route.abort()
      }
      if (p === '/' || scripts.has(p)) return route.continue()
      if (p === '/assets/studio.hdr')
        return route.fulfill({ body: readFileSync(path('public/assets/studio.hdr')) })
      state.requests.push(p + u.search)
      if (p === '/api/crew/events' || p === snapshotUrl + '/events') {
        return route.fulfill({
          contentType: 'text/event-stream',
          body: 'retry: 180000\nevent: queue\ndata: ' + JSON.stringify(queue) + '\n\ndata: {}\n\n',
        })
      }
      if (p === '/api/projects') return route.fulfill({ json: [{ id, name: id }] })
      if (p === '/api/crew') return route.fulfill({ json: crew || { orders: [], phases: {} } })
      if (p === snapshotUrl)
        return route.fulfill({ json: await snapshot(Number(u.searchParams.get('step')) || null) })
      if (
        [snapshotUrl + '/frame', '/api/projects/' + id + '/model', '/api/prefab/' + id + '/frame'].includes(p)
      ) {
        const body = await frame(u.searchParams.get('hash'))
        return route.fulfill({ contentType: 'model/gltf-binary', body }).catch((e: unknown) => {
          if (!(e instanceof Error)) throw e
          if (!/closed|canceled|intercept|abort/i.test(e.message)) state.errors.push(e.message)
        })
      }
      if (!p.startsWith('/api/')) return route.fulfill({ status: 204 })
      state.refused.push(p)
      return route.fulfill({ status: 404, json: { error: 'Not included in preview' } })
    })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => state.errors.push(e.message))
    page.on('console', (e) => {
      if (e.type() === 'error' && /Shader|WebGL/i.test(e.text())) state.errors.push(e.text().slice(0, 500))
    })
    page.setDefaultTimeout(24000)
    await page.goto(base + '/' + (fragment || '#live/' + id), { waitUntil: 'domcontentloaded' })
    try {
      await page.locator('.live-camera[data-ready=true]').waitFor()
      return await visit(page, state)
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

      const message = (await page.locator('.live-wait,.lp-message').allTextContents()).join(' ')
      throw Error(
        [
          e.message.slice(0, 450),
          ...state.errors,
          message,
          ...state.refused,
          ...state.requests.slice(-6),
        ].join('\n'),
        { cause: e },
      )
    }
  } finally {
    await browser?.close()
    server.closeAllConnections()
    server.close()
  }
}
