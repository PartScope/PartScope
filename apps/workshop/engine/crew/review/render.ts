import type { RenderQuery } from './camera.ts'
import type { PixelBox } from '../view-types.ts'
import type { Project } from '../../project-types.ts'
import type { Library } from '../../library.ts'
import { stripTypeScriptTypes } from 'node:module'
import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { readHeader } from '../../glb.ts'
import { need, Problem } from '../../util.ts'

const origin = 'http://workshop.invalid'
const dir = dirname(fileURLToPath(import.meta.resolve('three')))
const files = new Map<string, string>([
  ['/camera.ts', fileURLToPath(new URL('./camera.ts', import.meta.url))],
  ['/three.module.js', resolve(dir, 'three.module.js')],
  ['/three.core.js', resolve(dir, 'three.core.js')],
  ...[
    'loaders/GLTFLoader',
    'utils/BufferGeometryUtils',
    'utils/SkeletonUtils',
    'environments/RoomEnvironment',
  ].map((name): [string, string] => [
    '/' + (name.startsWith('utils/') ? name : name.split('/').at(-1)) + '.js',
    resolve(dir, '../examples/jsm/' + name + '.js'),
  ]),
])
const html =
  '<!doctype html><meta charset="utf-8"><script type="importmap">{"imports":{"three":"/three.module.js","three/addons/loaders/GLTFLoader.js":"/GLTFLoader.js","three/addons/environments/RoomEnvironment.js":"/RoomEnvironment.js"}}</script><script type="module" src="/camera.ts"></script>'
const browserOptions = { headless: true, timeout: 10000 }
let chosen: string | undefined
async function launch(signal?: AbortSignal) {
  for (const channel of chosen ? [chosen] : ['chrome', 'msedge', 'bundled']) {
    signal?.throwIfAborted()
    try {
      const browser = await chromium.launch({
        ...browserOptions,
        ...(channel === 'bundled' ? {} : { channel }),
      })
      chosen = channel
      return browser
    } catch {
      if (signal?.aborted) signal.throwIfAborted()
    }
  }
  chosen = undefined
  throw new Problem(
    '未能启动 Chrome、Edge 或 Playwright Chromium，不能用静态样图代替验收。',
    503,
    'REVIEW_BROWSER',
  )
}
export async function render(
  lib: Library,
  doc: Project,
  query: RenderQuery,
  signal?: AbortSignal,
  region?: PixelBox,
) {
  signal?.throwIfAborted()
  need(doc.model, 'Missing model')
  const asset = lib.get(doc.model.hash)
  const { desc } = readHeader(asset)
  const labels = (desc.nodes ?? []).map(
    (n) => (typeof n.extras?.partscopeId === 'string' && n.extras.partscopeId) || n.name || '',
  )
  const parts = doc.bom.parts
    .filter((p) => p.physical)
    .map(({ id, kind, explode }) => ({ id, kind, explode }))
  const target = query.part && parts.find((p) => p.id === query.part)
  if (query.view === 'detail') need(target, '选择有实体的特写部件编号')
  const opts = { labels, parts, width: 1536, height: 1040, query, region }
  const browser = await launch(signal)
  let timeout = false,
    closed: Promise<void>
  const stop = () => {
    closed ??= browser.close().catch(() => {})
    return closed
  }
  const timer = setTimeout(() => {
    timeout = true
    void stop()
  }, 90000)
  signal?.addEventListener('abort', stop, { once: true })
  try {
    signal?.throwIfAborted()
    const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false })
    // An isolated in-memory origin: even chrome cannot follow a link in the
    // mesh or read an arbitrary source file. The requested camera has no URL.
    await context.route('**/*', (route) => {
      const { origin: host, pathname } = new URL(route.request().url())
      if (host !== origin) return route.abort()
      const reply = (contentType: string, body: string | Buffer) =>
        route.fulfill({ status: 200, contentType, body, headers: { 'Cache-Control': 'no-store' } })
      if (pathname === '/') return reply('text/html', html)
      if (pathname === '/asset.glb') return reply('model/gltf-binary', asset)
      const file = files.get(pathname)
      if (file)
        return reply(
          'text/javascript',
          pathname.endsWith('.ts') ? stripTypeScriptTypes(readFileSync(file, 'utf8')) : readFileSync(file),
        )
      return route.abort()
    })
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 190)))
    page.on('requestfailed', (req) => {
      if (req.url().endsWith('.js')) errors.push('离线渲染模块缺失 ' + new URL(req.url()).pathname)
    })
    await page.goto(origin + '/', { waitUntil: 'load', timeout: 17000 })
    need(!errors.length, errors[0] || 'Measurement check failed')
    const frame = await page.evaluate(async (value) => window.capture(value), opts)
    need(!errors.length, errors[0] || 'Measurement check failed')
    need(frame.png && frame.metrics.triangles > 0, '浏览器没有返回真实 GLB 画面')
    return { image: Buffer.from(frame.png, 'base64'), metrics: frame.metrics }
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

    signal?.throwIfAborted()
    if (timeout)
      throw new Problem(
        '超过 90 秒，当前模型未能完成渲染。请先检查模型资源及本地浏览器。',
        504,
        'REVIEW_TIMEOUT',
      )
    throw new Problem(
      '独立 GLB 渲染失败 · ' + String(e.message).split('\n')[0]!.slice(0, 210),
      422,
      'REVIEW_RENDER',
    )
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
    await stop()
  }
}
