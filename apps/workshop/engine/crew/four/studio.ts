import type { JobContext } from '../types.ts'
import { stripTypeScriptTypes } from 'node:module'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve, sep } from 'node:path'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import { z } from 'zod'
import { need } from '../../util.ts'
import { reviewAngle } from './standard.ts'
const root = fileURLToPath(new URL('../../../', import.meta.url))
const origin = 'http://127.0.0.1:18341'
const html =
  '<!doctype html><meta charset="utf-8"><script type="importmap">' +
  JSON.stringify({ imports: { three: '/build/three.module.js', 'three/addons/': '/examples/jsm/' } }) +
  '</script>'
const hdr = ['portal/assets/studio.hdr', 'dist/world/studio.hdr', '../web/public/assets/studio.hdr'].map(
  (p) => resolve(root, p),
)
const modules = fileURLToPath(new URL('../', import.meta.resolve('three'))).replace(/[\\/]$/, '')
const shared = fileURLToPath(new URL('./', import.meta.resolve('@partscope/renderer/studio/studio')))
const js = new Set([
  '/antialias.ts',
  '/studio-proof.ts',
  '/studio.ts',
  '/probe.ts',
  '/surface.ts',
  '/resin.ts',
  '/finishes.ts',
])
async function openBrowser() {
  const args = ['--enable-gpu', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])]
  let error: unknown
  for (const channel of ['chrome', 'msedge', undefined])
    try {
      return await chromium.launch({ channel, args, timeout: 15000 })
    } catch (e) {
      error = e
    }
  throw error
}
// Use a fresh context for each inspection. All routes are fulfilled from
// the current in-memory GLB, the installed renderer and the local HDR.
// No HTTP listener and no access to the user's browsing profile.
export async function studioRender(
  bytes: Buffer,
  {
    width = 1440,
    height = 1000,
    only = [],
    focus = [],
    angle = 'hero',
    lights = true,
    yaw = 0,
    exposure = 0,
    custom,
    up,
    signal,
    offsets,
  }: Partial<import('../../../lib/studio-proof.ts').ProofSettings> & { signal?: AbortSignal } = {},
) {
  const path = hdr.find((p) => existsSync(p))
  need(path, '当前安装缺少影棚 HDR，请构建前端资源。')
  signal?.throwIfAborted()
  const browser = await openBrowser()
  const stop = () => browser.close().catch(() => {})
  signal?.addEventListener('abort', stop, { once: true })
  const deadline = setTimeout(stop, 240000)
  try {
    signal?.throwIfAborted()
    const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' })
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (e) => {
      if (e.type() === 'error') errors.push(e.text().slice(0, 300))
    })
    await page.route('**/*', async (r) => {
      const u = new URL(r.request().url()),
        p = u.pathname
      if (u.origin !== origin) return r.abort()
      if (p === '/') return r.fulfill({ contentType: 'text/html', body: html })
      if (p === '/asset.glb') {
        // Chrome's CDP pipe has a 100 MiB ceiling including the base64 envelope.
        // Keep each response well below it, including for 100+ MiB motherboards.
        const start = Number(u.searchParams.get('offset') || 0)
        if (!Number.isSafeInteger(start) || start < 0 || start >= bytes.length) return r.abort()
        return r.fulfill({
          contentType: 'model/gltf-binary',
          headers: { 'X-Asset-Bytes': String(bytes.length) },
          body: bytes.subarray(start, start + 16777216),
        })
      }
      if (p === '/world/studio.hdr' || p === '/assets/studio.hdr')
        return r.fulfill({ contentType: 'application/octet-stream', path })
      if (js.has(p))
        return r.fulfill({
          contentType: 'text/javascript',
          body: stripTypeScriptTypes(
            await readFile(
              p === '/studio-proof.ts' ? resolve(root, 'lib' + p) : resolve(shared, p.slice(1)),
              'utf8',
            ),
          ),
        })
      if (/^\/(build|examples\/jsm)\/[a-zA-Z0-9._/-]+\.js$/.test(p)) {
        const module = resolve(modules, p.slice(1))
        if (module.startsWith(modules + sep) && existsSync(module))
          return r.fulfill({ contentType: 'text/javascript', path: module })
      }
      return r.abort()
    })
    await page.goto(origin)
    const { url, ...info } = await page.evaluate(
      async (options) => (await import('/studio-proof.ts')).renderProof(options),
      { width, height, only, focus, angle, lights, yaw, exposure, custom, up, offsets },
    )
    need(!errors.length, 'WebGL 复核错误 ' + errors.join(' · ').slice(0, 420))
    const image = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
    const stats = await sharp(image).resize(80, 60).stats()
    need(
      stats.channels.slice(0, 3).some((c) => c.max - c.min > 52),
      '该机位无法确认有效画面，请换机位复查',
    )
    return { image, ...info }
  } finally {
    clearTimeout(deadline)
    signal?.removeEventListener('abort', stop)
    await browser.close().catch(() => {})
  }
}
export function studioTools(ctx: JobContext) {
  if (!['build', 'deliver'].includes(ctx.role)) return
  const id = z.string().trim().min(1).max(140),
    axis = z.number().min(-32).max(32)
  ctx.studioViews = []
  ctx.tool(
    'crew_studio',
    '通过网页实际 Three.js 影棚、HDR 和 PBR 渲染当前 GLB。view 用拆罩范围，ids 指定仅显示分件，focus 指定特写，angle 为机位或 direction=[右,上,外]。source 与 crop 可拼同角度实物对照。查印字、反光、热垫、介质、引脚与灯效。输出相片后记录所见。',
    z.strictObject({
      view: z
        .enum(['top', 'bottom', 'inside', 'underside', 'edge', 'socket', 'vrm', 'io', 'io-back', 'pch'])
        .optional(),
      ids: z.array(id).min(1).max(250).optional(),
      focus: z.array(id).max(80).optional(),
      angle: z
        .enum(['top', 'bottom', 'front', 'north', 'left', 'side', 'hero', 'inboard', 'rear', 'low', 'rim'])
        .optional(),
      direction: z.tuple([axis, axis, axis]).optional(),
      lights: z.boolean().default(true),
      yaw: z.number().min(-360).max(360).default(0),
      exposure: z.number().min(-1.5).max(1.5).default(0),
      source: id.optional(),
      crop: z
        .tuple([
          z.number().int().nonnegative(),
          z.number().int().nonnegative(),
          z.number().int().positive(),
          z.number().int().positive(),
        ])
        .optional(),
    }),
    async (p) => {
      const { doc } = ctx.read()
      const bytes = ctx.lastFrame?.bytes || (doc.model?.hash && ctx.lib.get(doc.model.hash))
      need(bytes, '请先生成可见的 GLB')
      const scope = p.view ? reviewAngle(doc, p.view, ctx.lastFrame?.parts || doc.model?.components) : null
      if (scope?.absent && !p.ids) return { missing: true, reason: scope.absent }
      const angle = p.angle || scope?.mode || 'hero'
      const result = await studioRender(bytes, {
        ...p,
        only: p.ids || scope?.only || [],
        angle,
        custom: p.direction,
        signal: ctx.signal,
      })
      let { image, ...info } = result
      if (p.source) {
        const src = doc.sources.find((q) => q.id === p.source && q.format === 'image' && !q.quarantine)
        need(src, '对照原图不在本工单')
        const original = sharp(ctx.lib.get(src.hash))
        if (p.crop) {
          const [left, top, width, height] = p.crop
          need(
            src.width && src.height && left + width <= src.width && top + height <= src.height,
            '对照框超出照片',
          )
          original.extract({ left, top, width, height })
        }
        const a = await original.resize(1024, 950, { fit: 'contain', background: '#18222d' }).png().toBuffer()
        const b = await sharp(image)
          .resize(1024, 950, { fit: 'contain', background: '#18222d' })
          .png()
          .toBuffer()
        image = await sharp({ create: { width: 2056, height: 950, channels: 3, background: '#4e6268' } })
          .composite([
            { input: a, left: 0, top: 0 },
            { input: b, left: 1032, top: 0 },
          ])
          .png()
          .toBuffer()
        ctx.sawPhotos.add(src.id)
      }
      ctx.sawModel = true
      if (!ctx.dirty) {
        const picture =
          ctx.role === 'deliver'
            ? ctx.lib.put(await sharp(image).jpeg({ quality: 94, chromaSubsampling: '4:4:4' }).toBuffer())
            : undefined
        ;(ctx.studioViews ??= []).push({ ...p, angle, ...info, picture })
        if (p.view && !p.ids && !p.focus?.length && !p.angle && !p.direction) ctx.examined.add(p.view)
      }
      return {
        image,
        angle,
        ...info,
        stale: !!ctx.dirty,
        layout: p.source ? '左实物原图，右当前模型' : '当前模型',
      }
    },
  )
}
