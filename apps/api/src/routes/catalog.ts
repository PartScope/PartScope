import type { FastifyInstance } from 'fastify'
import { readFile } from 'node:fs/promises'
import { extname, dirname, basename } from 'node:path'
import { requireValid } from '@partscope/contract'
import { projectLinks } from '@partscope/store'
import type { ModelStore } from '@partscope/store'
import sharp from 'sharp'

type FileParams = { id: string; version: string; '*': string }
const types: Record<string, string> = {
  '.glb': 'model/gltf-binary',
  '.gz': 'application/gzip',
  '.md': 'text/plain; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.ktx2': 'image/ktx2',
}
let windows = 0
async function microscope(file: string, q: Record<string, string>) {
  const [left, top, width, height] = ['x', 'y', 'w', 'h'].map((k) => Number(q[k])) as [
    number,
    number,
    number,
    number,
  ]
  requireValid(
    [left, top, width, height].every(Number.isSafeInteger) &&
      left >= 0 &&
      top >= 0 &&
      width > 0 &&
      height > 0,
    '显微视野无效',
  )
  requireValid(windows < 2, '稍后再读取原片', 429)
  windows++
  try {
    const image = sharp(file, { limitInputPixels: 150000000, failOn: 'error' })
    const size = await image.metadata()
    requireValid(left + width <= size.width && top + height <= size.height, '显微范围超出原片')
    return await image
      .extract({ left, top, width, height })
      .resize(3072, 2560, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 97, chromaSubsampling: '4:4:4' })
      .toBuffer()
  } finally {
    windows--
  }
}
export async function catalogRoutes(app: FastifyInstance, { store }: { store: ModelStore }) {
  let snapshot: { revision: number; json: string } | undefined
  app.get('/api/v1/revision', async () => ({ revision: store.revision }))
  app.get('/api/v1/health', async () => ({ service: 'partscope', api: 1, revision: store.revision }))
  for (const url of ['/models/catalog.json', '/api/v1/catalog']) {
    app.get(url, async (_req, reply) => {
      if (snapshot?.revision !== store.revision) {
        const data = store.catalog()
        snapshot = { revision: data.revision, json: JSON.stringify(data) }
      }
      return reply.type('application/json; charset=utf-8').send(snapshot.json)
    })
  }
  app.get<{ Params: FileParams; Querystring: Record<string, string> }>(
    '/models/:id/:version/*',
    async (req, reply) => {
      const { id, version, '*': key } = req.params
      const { path, manifest } = store.resolveFile(id, version, key)
      const local = key.startsWith('private/') || manifest.scope === 'local'
      if (key.startsWith('private/windows/')) {
        const bytes = await microscope(path, req.query)
        return reply.type('image/jpeg').send(bytes)
      }
      if (!local) reply.header('Cache-Control', 'private, max-age=31536000, immutable')
      const ext = extname(path)
      if (ext === '.json') {
        const data = projectLinks(JSON.parse(await readFile(path, 'utf8')), manifest, local)
        return reply.type('application/json; charset=utf-8').send(JSON.stringify(data))
      }
      if (types[ext]) reply.type(types[ext])
      return reply.sendFile(basename(path), dirname(path), { cacheControl: false })
    },
  )
}
