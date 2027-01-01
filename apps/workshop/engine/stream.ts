import type { ServerResponse } from 'node:http'
import type { FileHandle } from 'node:fs/promises'
import type { BigIntStats } from 'node:fs'
import type { Library } from './library.ts'
import { createHash } from 'node:crypto'
import { open, stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { basename } from 'node:path'
import { need, Problem } from './util.ts'

// Metadata only, never model bytes. Verify an immutable object on first use,
// and re-check every replacement or edit before serving any response bytes.
const verified = new Map<string, string>()
const fingerprint = (p: string, s: BigIntStats) => [p, s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join('|')
async function check(f: FileHandle, key: string, digest: string) {
  if (verified.get(key) === digest) return
  const hash = createHash('sha256')
  const buf = Buffer.allocUnsafe(256 * 1024)
  for (let pos = 0; ;) {
    const { bytesRead } = await f.read(buf, 0, buf.length, pos)
    if (!bytesRead) break
    hash.update(buf.subarray(0, bytesRead))
    pos += bytesRead
  }
  need(hash.digest('hex') === digest, '资料指纹变化，请恢复原件或导入新版本', 409, 'CORRUPT')
  if (verified.size >= 128) {
    const first = verified.keys().next()
    if (!first.done) verified.delete(first.value)
  }
  verified.set(key, digest)
}
export async function streamFile(
  res: ServerResponse,
  path: string,
  type: string | undefined,
  { digest, asset = false, download = false }: { digest?: string; asset?: boolean; download?: boolean } = {},
) {
  const req = res.req
  let f: FileHandle | undefined
  try {
    need(type, '文件未找到', 404)
    let enc = ''
    if (asset && /\.(js|css|json|glb|hdr|svg)$/.test(path)) {
      res.setHeader('Vary', 'Accept-Encoding')
      const accepts = String(req.headers['accept-encoding'] || '')
        .split(',')
        .some((v) => /^\s*gzip\s*(;\s*q\s*=\s*(?:1(?:\.0*)?|0?\.\d*[1-9]\d*))?\s*$/i.test(v))
      if (accepts) {
        const zip = await stat(path + '.gz').catch(() => null)
        if (zip?.isFile() && zip.mtimeMs >= (await stat(path)).mtimeMs) enc = 'gzip'
      }
    }
    f = await open(enc ? path + '.gz' : path, 'r')
    const s = await f.stat({ bigint: true }),
      key = fingerprint(path, s)
    need(s.isFile(), '文件未找到', 404)
    if (digest) await check(f, key, digest)
    if (res.destroyed) return
    if (download) res.setHeader('Content-Disposition', 'attachment')
    if (asset) {
      const tag =
        '"' +
        createHash('sha256')
          .update(key + enc)
          .digest('hex')
          .slice(0, 32) +
        '"'
      // Non-fingerprinted assets revalidate even when the site is updated in place.
      const hashed = /-[a-zA-Z0-9_-]{8,}\.(?:js|css|woff2)$/.test(basename(path))
      res.setHeader('Cache-Control', hashed ? 'private, max-age=31536000, immutable' : 'private, no-cache')
      res.setHeader('ETag', tag)
      if (req.headers['if-none-match'] === tag) {
        res.writeHead(304)
        res.end()
        return
      }
    }
    if (enc) res.setHeader('Content-Encoding', enc)
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': String(s.size) })
    if (req.method === 'HEAD' || !s.size) {
      res.end()
      return
    }
    await pipeline(f.createReadStream({ start: 0, autoClose: false, highWaterMark: 128 * 1024 }), res)
  } catch (e) {
    if (res.destroyed || res.headersSent) {
      if (!res.destroyed) res.destroy()
      return
    }
    if (
      (e != null && typeof e === 'object' && 'code' in e ? e.code : undefined) === 'ENOENT' ||
      (e != null && typeof e === 'object' && 'code' in e ? e.code : undefined) === 'ENOTDIR'
    )
      throw new Problem(
        digest ? '原件缺失，请重新导入同一文件' : '文件未找到',
        digest ? 409 : 404,
        digest ? 'MISSING' : 'NOT_FOUND',
      )
    throw e
  } finally {
    await f?.close().catch(() => {})
  }
}
export const privateObject = (lib: Library, res: ServerResponse, digest: string, type: string | undefined) =>
  streamFile(res, lib.path(digest), type, { digest })
