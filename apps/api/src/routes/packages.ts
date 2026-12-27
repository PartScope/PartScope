import { randomBytes } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { join } from 'node:path'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { MAX_PACKAGE, commandSchema, parse, requireValid, jsonSchema } from '@partscope/contract'
import { limitStream } from '@partscope/store'
import type { ModelStore } from '@partscope/store'

export async function packageRoutes(app: FastifyInstance, { store }: { store: ModelStore }) {
  const token = randomBytes(24).toString('hex')
  async function authorize(req: FastifyRequest) {
    requireValid(req.headers['x-partscope-session'] === token, '管理会话已更新，请重新打开模型库', 403)
  }
  app.get('/session', async () => ({ token }))
  app.get('/packages', async () => store.inventory())
  app.get('/changes', async () => store.log())
  app.get('/manifest.schema.json', async () => jsonSchema)
  app.get<{ Params: { id: string; version: string } }>('/packages/:id/:version/manifest', async (req) =>
    store.files(req.params.id, req.params.version),
  )
  app.get<{ Params: { id: string; version: string } }>(
    '/packages/:id/:version/download',
    async (req, reply) => {
      const { id, version } = req.params
      const stream = await store.download(id, version)
      return reply
        .header('Content-Disposition', 'attachment; filename="' + id + '-' + version + '.psmodel"')
        .type('application/zip')
        .send(stream)
    },
  )
  app.post<{ Params: { id: string } }>('/packages/:id/actions', { onRequest: authorize }, async (req) => {
    return store.change(req.params.id, parse(commandSchema, req.body, '模型操作'))
  })
  app.addContentTypeParser('application/octet-stream', (req, payload, done) => done(null, payload))
  app.post<{ Querystring: { revision?: string; stage?: string } }>(
    '/packages',
    { onRequest: authorize, bodyLimit: MAX_PACKAGE },
    async (req, reply) => {
      requireValid(req.headers['content-type'] === 'application/octet-stream', '请上传 .psmodel 文件', 415)
      const rev = req.query.revision === undefined ? undefined : Number(req.query.revision)
      requireValid(rev === undefined || Number.isSafeInteger(rev), '模型库版本错误')
      requireValid(
        !req.headers['content-length'] || Number(req.headers['content-length']) <= MAX_PACKAGE,
        '上传的包过大',
        413,
      )
      const temp = await mkdtemp(join(store.root, '.stage', 'upload-'))
      const file = join(temp, 'model.psmodel')
      try {
        await pipeline(
          req.body as NodeJS.ReadableStream,
          limitStream(MAX_PACKAGE),
          createWriteStream(file, { flags: 'wx' }),
        )
        const result = await store.install(file, { revision: rev, activate: req.query.stage !== '1' })
        return reply.code(201).send(result)
      } finally {
        await rm(temp, { force: true, recursive: true })
      }
    },
  )
}
