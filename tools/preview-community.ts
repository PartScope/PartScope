// SPDX-License-Identifier: AGPL-3.0-only
// Local, loopback-only review environment, with no production bindings.
import { createServer } from 'node:http'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { communityStore } from './community-store.ts'
import { publicServer } from './static-server.ts'
import { handleCommunity } from '../apps/community/api.ts'
import { photoLimit } from '../apps/community/contract.ts'

const port = Number(process.env.PS_PUBLIC_PORT || 5297)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid preview port')
const origin = 'http://127.0.0.1:' + port
process.env.PARTSCOPE_COMMUNITY = '1'
process.env.PS_COMMUNITY_PREVIEW = '1'
const { out } = await import('./build-cloud.ts')
const assets = await publicServer(out)
const base = resolve('storage/community-preview')
mkdirSync(base, { recursive: true, mode: 0o700 })
const file = join(base, 'review.key')
if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 })
const key = readFileSync(file, 'utf8').trim()
const store = communityStore(join(base, 'community.sqlite'))
const server = createServer(async (req, res) => {
  try {
    if (req.headers.host !== '127.0.0.1:' + port || !req.url?.startsWith('/') || req.url.startsWith('//')) {
      res.writeHead(400).end()
      return
    }
    const url = new URL(req.url, origin)
    if (url.origin !== origin) {
      res.writeHead(400).end()
      return
    }
    if (url.pathname !== '/api/community') {
      assets.emit('request', req, res)
      return
    }
    const headers = new Headers()
    for (const [name, value] of Object.entries(req.headers))
      if (typeof value === 'string') headers.set(name, value)
    const chunks: Buffer[] = []
    let bytes = 0
    const stream: AsyncIterable<unknown> = req
    for await (const chunk of stream) {
      if (!Buffer.isBuffer(chunk)) throw Error('Expected binary request')
      bytes += chunk.length
      if (bytes > (photoLimit * 4) / 3 + 54000) {
        res.writeHead(413).end()
        return
      }
      chunks.push(chunk)
    }
    const request = new Request(url, {
      method: req.method,
      headers,
      body: chunks.length ? Buffer.concat(chunks) : undefined,
    })
    const response = await handleCommunity(request, { COMMUNITY_DB: store.db, COMMUNITY_ADMIN: key }, () =>
      Promise.reject(new Error('Local mode')),
    )
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch {
    if (!res.headersSent) res.writeHead(500).end()
    else res.destroy()
  }
})
server.on('close', store.close)
server.listen(port, '127.0.0.1', () => {
  console.log('Community', origin + '/#community')
  console.log('Review', origin + '/#community/manage')
  console.log('Local reviewer key file', file)
})
