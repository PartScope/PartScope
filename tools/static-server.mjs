// Node-only convenience server for a generated public distribution. No
// workshop, model manager, SQLite, or third-party runtime is required.
import { createServer } from 'node:http'
import { stat, realpath } from 'node:fs/promises'
import { createReadStream, existsSync } from 'node:fs'
import { resolve, extname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pipeline } from 'node:stream/promises'
const self = fileURLToPath(import.meta.url)
const here = fileURLToPath(new URL('.', import.meta.url))
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.glb': 'model/gltf-binary',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ktx2': 'image/ktx2',
  '.gz': 'application/gzip',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
  '.hdr': 'application/octet-stream',
  '.bin': 'application/octet-stream',
}
export async function publicServer(dir, prefix = '/') {
  const root = await realpath(dir)
  if (!existsSync(join(root, 'models', 'catalog.json')) && !existsSync(join(root, 'remote.json')))
    throw Error('请先运行 npm run build:cloud 或 npm run build:public')
  if (!/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(prefix)) throw Error('子路径应以 / 开头和结束')
  const app = createServer(async (req, res) => {
    try {
      if (!['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(405).end()
        return
      }
      const url = new URL(req.url, 'http://localhost')
      const path = decodeURIComponent(url.pathname)
      if (!path.startsWith(prefix) || /[\\\0:]/.test(path)) throw Error('path')
      const file = await realpath(resolve(root, path.slice(prefix.length) || 'index.html'))
      if (!file.startsWith(root + sep) || !mime[extname(file)]) throw Error('not published')
      const info = await stat(file)
      if (!info.isFile()) throw Error('not a file')
      res.writeHead(200, {
        'Content-Type': mime[extname(file)],
        'Content-Length': info.size,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': /\/models\/[^/]+\/\d+\.\d+\.\d+\//.test(path)
          ? 'public,max-age=31536000,immutable'
          : 'no-cache',
      })
      if (req.method === 'HEAD') res.end()
      else await pipeline(createReadStream(file), res)
    } catch {
      if (!res.headersSent) res.writeHead(404).end()
      else res.destroy()
    }
  })
  return app
}
if (process.argv[1] && resolve(process.argv[1]) === self) {
  const dir = existsSync(join(here, 'site', 'index.html'))
    ? join(here, 'site')
    : resolve(here, '../apps/web/dist-public')
  const port = Number(process.env.PS_PUBLIC_PORT || process.argv[2] || 5231)
  const app = await publicServer(dir)
  app.listen(port, '127.0.0.1', () => console.log('PartScope · http://127.0.0.1:' + app.address().port + '/'))
}
