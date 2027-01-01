// SPDX-License-Identifier: AGPL-3.0-only
// Shared by the atlas, assembly workers and main-thread rendering fallback.
import type { Catalog } from '@partscope/contract/client'
type TextAsset = { url: string; size: number }
export type Registry = Catalog & { englishText?: TextAsset }
type Download = { controller: AbortController; count: number; request: Promise<Uint8Array<ArrayBuffer>> }
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const list = (v: unknown): v is unknown[] => Array.isArray(v)
const objectName = /\/objects\/([a-f0-9]{64})\.(psbr|psgz|json|webp|png|jpg|jpeg|ktx2|bin|txt|md|hdr)$/
const mib = 1024 * 1024
const inFlight = new Map<string, Download>()
export function registryURL(value: string) {
  const url = new URL(value)
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (
    (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
    url.search ||
    url.hash ||
    url.username ||
    url.password ||
    !url.pathname.endsWith('/catalog.json')
  ) {
    throw Error('远程图鉴需要公开的 HTTPS catalog.json 地址')
  }
  return url.href
}
async function readLimited(
  stream: ReadableStream<Uint8Array> | null,
  max: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!stream) throw Error('模型响应为空')
  let total = 0
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > max) {
        await reader.cancel()
        throw Error('资源超出大小限制')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const only = chunks[0]
  if (chunks.length === 1 && only && only.buffer instanceof ArrayBuffer)
    return new Uint8Array(only.buffer, only.byteOffset, only.length)
  const body = new Uint8Array(total)
  let cursor = 0
  for (const c of chunks) {
    body.set(c, cursor)
    cursor += c.length
  }
  return body
}
// Only anonymous immutable public objects and a fully validated registry can
// enter this cache. Never cache studio responses or session information.
export const registryCache = 'partscope-registry-v1'
async function openCache() {
  try {
    return await globalThis.caches?.open(registryCache)
  } catch {
    return undefined
  }
}
async function verified(url: string, signal: AbortSignal) {
  const expected = url.match(objectName)?.[1]
  if (!expected || !globalThis.crypto?.subtle) throw Error('请用 HTTPS 或 localhost 打开图鉴以校验模型')
  const cache = await openCache()
  const cached = await cache?.match(url).catch(() => undefined)
  const res =
    cached ||
    (await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal, redirect: 'error' }))
  if (!res.ok) throw Error('模型资源加载失败 · HTTP ' + res.status)
  const data = await readLimited(res.body, 25 * mib)
  signal?.throwIfAborted()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  if (Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') !== expected) {
    if (cached) await cache?.delete(url).catch(() => {})
    throw Error('资源校验失败，请重新加载图鉴')
  }
  if (!cached)
    await cache
      ?.put(
        url,
        new Response(data, {
          headers: { 'Content-Type': res.headers.get('Content-Type') || 'application/octet-stream' },
        }),
      )
      .catch(() => {})
  return data
}
// Each caller owns its cancellation. Only the last subscriber can cancel a
// shared download. Completed bodies are left to the browser's cache.
export function getObject(url: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  let pending = inFlight.get(url)
  if (!pending) {
    const controller = new AbortController()
    pending = { controller, count: 0, request: verified(url, controller.signal) }
    inFlight.set(url, pending)
    const finish = () => {
      if (inFlight.get(url) === pending) inFlight.delete(url)
    }
    pending.request.then(finish, finish)
  }
  pending.count++
  return new Promise<Uint8Array<ArrayBuffer>>((done, fail) => {
    const cleanup = () => {
      signal?.removeEventListener('abort', abort)
      if (--pending.count === 0 && inFlight.get(url) === pending) {
        inFlight.delete(url)
        pending.controller.abort()
      }
    }
    const abort = () => {
      cleanup()
      fail(signal?.reason)
    }
    signal?.addEventListener('abort', abort, { once: true })
    pending.request.then(
      (result) => {
        if (!signal?.aborted) {
          cleanup()
          done(result)
        }
      },
      (err: unknown) => {
        if (!signal?.aborted) {
          cleanup()
          fail(err)
        }
      },
    )
  })
}

async function decodeGLB(bytes: Uint8Array, signal?: AbortSignal) {
  const brotli = await (await import('brotli-dec-wasm')).default
  const decoder = new brotli.DecompressStream()
  let read = 0,
    written = 0,
    result: Uint8Array<ArrayBuffer> | undefined
  // Keep the WebAssembly heap bounded even for high detail motherboards.
  try {
    for (;;) {
      signal?.throwIfAborted()
      const input = bytes.subarray(read, read + 256 * 1024)
      const part = decoder.decompress(input, mib)
      try {
        const output = part.buf
        if (!result && output.length) {
          if (output.length < 12) throw Error('模型头不完整')
          const header = new DataView(output.buffer, output.byteOffset, 12)
          const length = header.getUint32(8, true)
          if (
            header.getUint32(0, true) !== 0x46546c67 ||
            header.getUint32(4, true) !== 2 ||
            length < 28 ||
            length > 384 * mib
          )
            throw Error('无效的 GLB 模型')
          result = new Uint8Array(length)
        }
        read += part.input_offset
        if (output.length && result) result.set(output, written)
        written += output.length
        if (part.code === brotli.BrotliStreamResultCode.ResultSuccess) {
          if (!result || written !== result.length || read !== bytes.length) throw Error('模型长度与声明不符')
          return result.buffer
        }
        if (
          (!output.length && !part.input_offset) ||
          (read >= bytes.length && part.code === brotli.BrotliStreamResultCode.NeedsMoreInput)
        )
          throw Error('模型数据不完整')
      } finally {
        part.free()
      }
    }
  } finally {
    decoder.free()
  }
}

export async function modelBuffer(address: string | URL, signal?: AbortSignal) {
  const url = String(address)
  if (url.endsWith('.psbr')) return decodeGLB(await getObject(url, signal), signal)
  const r = await fetch(address, { signal })
  if (!r.ok) throw Error('模型请求失败 · HTTP ' + r.status)
  if (url.endsWith('.gz') && !r.headers.get('content-encoding')) {
    if (!r.body) throw Error('Empty model response')
    return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  }
  return r.arrayBuffer()
}

function addressOf(path: unknown, base: string | URL) {
  if (
    typeof path !== 'string' ||
    !path.startsWith('./objects/') ||
    path.slice(1).match(objectName)?.[0] !== path.slice(1)
  )
    throw Error('图鉴资源地址不合法')
  return new URL(path, base).href
}
export function projectObjects(
  input: Uint8Array,
  base: string | URL,
  sizes?: Readonly<Record<string, unknown>>,
): unknown {
  return JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(input),
    (key: string, value: unknown) => {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) throw Error('模型包含保留字段')
      if (typeof value === 'string' && value.startsWith('./objects/')) {
        if (sizes && !Object.hasOwn(sizes, value)) throw Error('图鉴含未声明的资源')
        return addressOf(value, base)
      }
      if (typeof value === 'string' && /^\s*(?:javascript|vbscript|data|file|blob|pkg):/i.test(value))
        throw Error('模型引用无效')
      return value
    },
  )
}

export async function modelJSON(address: string | URL, signal?: AbortSignal): Promise<unknown> {
  const url = String(address)
  if (objectName.test(url)) {
    return projectObjects(await getObject(url, signal), new URL('../', url))
  }
  const r = await fetch(address, { signal })
  if (!r.ok) throw Error('模型描述加载失败 · HTTP ' + r.status)
  return r.json()
}

export async function loadRegistry(address: string, signal?: AbortSignal) {
  const base = registryURL(address)
  const cache = await openCache()
  try {
    const r = await fetch(base, {
      signal,
      cache: 'no-cache',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    })
    if (!r.ok) throw Error('无法读取远程图鉴 · HTTP ' + r.status)
    const bytes = await readLimited(r.body, 4 * mib)
    const { catalog, details } = await parseRegistry(bytes, base, signal)
    // Only advance the cached index when its matching metadata is present.
    if (cache && (await cache.match(addressOf(details, base)).catch(() => undefined)))
      await cache
        .put(base, new Response(bytes, { headers: { 'Content-Type': 'application/json' } }))
        .catch(() => {})
    return catalog
  } catch (cause) {
    signal?.throwIfAborted()
    const cached = await cache?.match(base).catch(() => undefined)
    if (!cached) throw cause
    return (await parseRegistry(await readLimited(cached.body, 4 * mib), base, signal)).catalog
  }
}
async function parseRegistry(raw: Uint8Array, base: string, signal?: AbortSignal) {
  const index: unknown = JSON.parse(new TextDecoder().decode(raw))
  if (
    !record(index) ||
    index.api !== 1 ||
    typeof index.revision !== 'number' ||
    index.schema !== 'partscope/registry@1' ||
    !Number.isSafeInteger(index.revision) ||
    !list(index.entries) ||
    index.entries.length > 20000 ||
    !record(index.sizes) ||
    typeof index.details !== 'string' ||
    !index.details?.endsWith('.psgz')
  )
    throw Error('不支持的远程图鉴格式')
  for (const [path, size] of Object.entries(index.sizes)) {
    addressOf(path, base)
    if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0 || size > 25 * mib)
      throw Error('图鉴资源大小超出限制')
  }
  const packed = await getObject(addressOf(index.details, base), signal)
  if (packed.byteLength !== index.sizes[index.details]) throw Error('图鉴元数据长度不符')
  const bytes = await readLimited(
    new Response(packed).body!.pipeThrough(new DecompressionStream('gzip')),
    64 * mib,
  )
  signal?.throwIfAborted()
  const products = projectObjects(bytes, base, index.sizes)
  if (!list(products) || !products.every(record) || products.length !== index.entries.length)
    throw Error('图鉴目录数量不符')
  const seen = new Set<string>()
  for (const [i, item] of products.entries()) {
    const e = index.entries[i]
    if (
      !record(e) ||
      !record(item._bundle) ||
      typeof item.id !== 'string' ||
      !item.id ||
      typeof e.version !== 'string' ||
      e.id !== item.id ||
      seen.has(e.id) ||
      e.version !== item._bundle?.version ||
      item._bundle.scope !== 'public' ||
      !Array.isArray(item.parts) ||
      !Array.isArray(item.tags) ||
      !Array.isArray(item.specs) ||
      !list(e.resources)
    )
      throw Error('远程图鉴与清单不一致')
    seen.add(e.id)
    const allowed = new Set(e.resources.map((path) => addressOf(path, base)))
    const extras: unknown[] = []
    if (item.recipe !== undefined && item.recipe !== null) {
      if (!record(item.recipe)) throw Error('Invalid model recipe')
      for (const source of [item.recipe.stock, item.recipe.textures]) {
        if (source == null) continue
        if (!record(source) && !list(source)) throw Error('Invalid recipe resources')
        extras.push(...Object.values(source))
      }
    }
    const links = [
      item.cover,
      item.modelUrl,
      item.fitUrl,
      item.viewerUrl,
      item.assemblyUrl,
      item.kitUrl,
      item.castingUrl,
      ...extras,
    ]
    for (const url of links)
      if (url && (typeof url !== 'string' || !allowed.has(url))) throw Error('模型含外部依赖')
  }
  const result: Registry = { api: 1, mode: 'static', revision: index.revision, products }
  // Localized copy is optional and travels separately from measured data.
  // Never issue a request for an arbitrary address supplied by a registry.
  const name = record(index.locales) ? index.locales.en : undefined
  if (
    typeof name === 'string' &&
    name.endsWith('.psgz') &&
    Object.hasOwn(index.sizes, name) &&
    typeof index.sizes[name] === 'number' &&
    index.sizes[name] <= 5 * mib &&
    name !== index.details
  ) {
    result.englishText = { url: addressOf(name, base), size: index.sizes[name] }
  }
  return { catalog: result, details: index.details }
}

export async function loadEnglishText(
  asset: TextAsset,
  signal: AbortSignal | undefined,
  products: readonly unknown[],
) {
  signal?.throwIfAborted()
  if (
    !asset?.url?.endsWith('.psgz') ||
    !objectName.test(asset.url) ||
    !Number.isInteger(asset.size) ||
    asset.size <= 0 ||
    asset.size > 5 * mib
  )
    throw Error('Invalid translation reference')
  const packed = await getObject(asset.url, signal)
  if (packed.byteLength !== asset.size) throw Error('Translation size mismatch')
  const bytes = await readLimited(
    new Response(packed).body!.pipeThrough(new DecompressionStream('gzip')),
    16 * mib,
  )
  signal?.throwIfAborted()
  const entries: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  if (!list(entries) || entries.length > 50000) throw Error('Invalid translation list')
  // Only let this catalog describe its own strings. Never install patterns or markup.
  const labels = new Set<string>()
  const visit = (item: unknown): void => {
    if (typeof item === 'string') {
      if (/[\u3400-\u9fff]/.test(item)) labels.add(item)
    } else if (item && typeof item === 'object') {
      for (const child of Object.values(item as Record<string, unknown>)) visit(child)
    }
  }
  visit(products)
  const translations = new Map<string, string>()
  for (const pair of entries) {
    if (
      !list(pair) ||
      typeof pair[0] !== 'string' ||
      typeof pair[1] !== 'string' ||
      pair.length !== 2 ||
      !pair.every((s) => typeof s === 'string' && s.length <= 4096 && s.trim()) ||
      !/[\u3400-\u9fff]/.test(pair[0]) ||
      translations.has(pair[0]) ||
      /[\u202a-\u202e\u2066-\u2069]/.test(pair[1])
    )
      throw Error('Invalid translation entry')
    if (labels.has(pair[0])) translations.set(pair[0], pair[1])
  }
  return translations
}
