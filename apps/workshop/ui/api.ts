import type { WorkshopBase } from './desk.ts'
import type { Project, Source } from '../engine/project-types.ts'
import { recipeFor } from '../rules/contract.ts'
let key = ''
async function req<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options)
  let body: unknown
  try {
    body = await res.json()
  } catch {
    throw Error('工作台连接中断，请检查服务后重试')
  }
  if (!res.ok) {
    const message =
      !!body && typeof body === 'object' && 'error' in body && typeof body.error === 'string' && body.error
    const code =
      body && typeof body === 'object' && 'code' in body && typeof body.code === 'string'
        ? body.code
        : undefined
    throw Object.assign(new Error(message || '操作没有完成'), { status: res.status, code })
  }
  // Responses are supplied by the matching local workshop routes.
  return body as T
}
export async function boot() {
  const b = await req<WorkshopBase>('/api/bootstrap')
  key = b.token
  return b
}
export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))
export const get = <T = unknown>(path: string, signal?: AbortSignal) => req<T>('/api/' + path, { signal })
export const post = <T = unknown>(path: string, params: object = {}, bytes?: Blob | ArrayBuffer | null) => {
  const headers = { 'X-PS-Key': key, 'Content-Type': bytes ? 'application/octet-stream' : 'application/json' }
  let body: string | Blob = JSON.stringify(params)
  if (bytes) {
    const head = new TextEncoder().encode(body),
      len = new ArrayBuffer(4)
    new DataView(len).setUint32(0, head.byteLength, true)
    body = new Blob([len, head, bytes])
  }
  return req<T>('/api/' + path, { method: 'POST', headers, body })
}
export const projectUrl = (id: string, tail: string) => '/api/projects/' + encodeURIComponent(id) + '/' + tail
export const sourceUrl = (id: string, s: string, what: string) =>
  projectUrl(id, 'source/' + encodeURIComponent(s) + '/' + what)
export const docImage = (id: string, s: Source | string) =>
  sourceUrl(id, typeof s === 'string' ? s : s.id, 'image')
export async function grab(url: string, name: string) {
  const r = await fetch(url)
  if (!r.ok) {
    const e: unknown = await r.json()
    throw Error(
      (!!e && typeof e === 'object' && 'error' in e && typeof e.error === 'string' && e.error) ||
        '暂时无法下载',
    )
  }
  saveFile(await r.blob(), name)
}
export function saveFile(bytes: Blob, name: string) {
  const u = URL.createObjectURL(bytes),
    a = document.createElement('a')
  a.download = name
  a.href = u
  a.click()
  setTimeout(() => URL.revokeObjectURL(u), 16000)
}
export const searchKey = (x: string) =>
  String(x ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, '')
export function byteLabel(n = 0) {
  if (n < 1024) return n + ' B'
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB'
  return (n / 1048576).toFixed(2) + ' MB'
}
export const fmt = (n?: number | null, d = 2) =>
  n != null && Number.isFinite(n)
    ? Number(n.toFixed(d)).toLocaleString('zh-CN', { maximumFractionDigits: d, useGrouping: false })
    : '—'
export const nfmt = (n: number) => Number(n).toLocaleString('zh-CN')
export const when = (v: string | number) =>
  new Date(v).toLocaleString('zh-CN', {
    hour12: false,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
export const viewOf = (v: string) => (v === 'clay' ? 'front' : v === 'inside' || v === 'explode' ? 'bare' : v)
export function searchURL(doc: Project) {
  const { manufacturer, name, sku, boardNo, revision } = doc.identity
  const k = doc.category
  const hint = recipeFor(k).query || 'technical drawing'
  return (
    'https://www.bing.com/search?q=' +
    encodeURIComponent([manufacturer, sku || name, boardNo, revision, hint].filter(Boolean).join(' '))
  )
}
