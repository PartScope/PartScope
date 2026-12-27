import Fastify from 'fastify'
import fastifyStatic from '@fastify/static'
import compression from '@fastify/compress'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ModelStore } from '@partscope/store'
import { projectRoot } from '@partscope/store'
import { PackageError, requireValid } from '@partscope/contract'
import { packageRoutes } from './routes/packages.ts'
import { catalogRoutes } from './routes/catalog.ts'
export type Workshop = { handle: (req: IncomingMessage, res: ServerResponse) => Promise<void> }
export type AppOptions = {
  store: ModelStore
  workshop?: Workshop
  webRoot?: string
  log?: boolean
  dev?: boolean
}
export async function createApp({
  store,
  workshop,
  log = false,
  dev = false,
  webRoot = join(projectRoot, 'apps/web/dist'),
}: AppOptions) {
  const app = Fastify({
    logger: log,
    requestTimeout: 200000,
    bodyLimit: 1024 * 1024,
    routerOptions: { maxParamLength: 300 },
  })
  app.addHook('onRequest', async (req, reply) => {
    const host = req.headers.host
    requireValid(host && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host), '仅允许本机访问', 403)
    const origin = req.headers.origin
    requireValid(
      !origin || origin === 'http://' + host || (dev && origin === 'http://127.0.0.1:5173'),
      '仅接受同源请求',
      403,
    )
    const site = req.headers['sec-fetch-site']
    requireValid(
      !site || site === 'same-origin' || site === 'none' || req.headers['sec-fetch-mode'] === 'navigate',
      '请从本机站点打开资源',
      403,
    )
    reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff')
    reply.header('Cross-Origin-Resource-Policy', 'same-origin').header('Referrer-Policy', 'no-referrer')
    reply.header(
      'Content-Security-Policy',
      "default-src 'self'; base-uri 'none'; connect-src 'self' blob: data:; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; form-action 'none'",
    )
    // The existing studio owns SQLite editing, SSE and high-resolution evidence.
    // Stream its requests untouched, before Fastify consumes binary bodies.
    if (/^\/(?:api\/(?!v1(?:\/|$))|preview\/|manual\/|world\/|thumb\/)/.test(req.url)) {
      requireValid(workshop, '当前实例未启动建模工坊', 503)
      reply.hijack()
      await workshop.handle(req.raw, reply.raw)
    }
  })
  app.setErrorHandler((err, req, reply) => {
    const status =
      err instanceof PackageError ? err.status : Number((err as { statusCode?: number }).statusCode) || 500
    if (status >= 500) req.log.error(err)
    const message =
      err instanceof PackageError
        ? err.message
        : status >= 500
          ? '服务处理失败，请检查后端日志'
          : status === 413
            ? '模型包超过上传上限'
            : '请求格式无效'
    void reply.code(status).send({ error: message, status })
  })
  await app.register(compression, {
    threshold: 1536,
    encodings: ['gzip'],
    customTypes: /^(?:application\/(?:json|javascript)|text\/)/,
  })
  await app.register(fastifyStatic, { root: webRoot, cacheControl: false, serve: !dev })
  await app.register(catalogRoutes, { store })
  await app.register(packageRoutes, { store, prefix: '/api/v1' })
  return app
}
