import { useQuery, type QueryClient } from '@tanstack/react-query'
import { msgText as t } from '@partscope/i18n'
import {
  isRecord,
  isTopic,
  isSlug,
  isKind,
  isStage,
  pageSize,
  type Topic,
  type Receipt,
  type Activity,
  type ReviewList,
  type Personal,
  type Posted,
  type Intake,
  type Progress,
  type Reaction,
} from '../../../../community/contract.ts'
import { reviewJpeg } from './jpeg.ts'
export * from '../../../../community/contract.ts'

export const enabled = import.meta.env.MODE === 'public' && import.meta.env.VITE_PARTSCOPE_COMMUNITY === '1'
const key = 'ps:community:browser'
let memory = ''
const devicePattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
function device(create: boolean) {
  try {
    const value = localStorage.getItem(key)
    if (value && devicePattern.test(value)) return value
  } catch {}
  if (!memory && create) {
    memory = crypto.randomUUID()
    try {
      localStorage.setItem(key, memory)
    } catch {}
  }
  return memory
}
export function savedDevice() {
  try {
    return !!localStorage.getItem(key)
  } catch {
    return false
  }
}
export function errorText(e: unknown) {
  const code = e instanceof Error ? e.message : ''
  switch (code) {
    case 'limit':
      return t('community.limit')
    case 'large':
      return t('community.large')
    case 'invalid':
      return t('community.invalid')
    case 'duplicate':
      return t('community.duplicate')
    case 'auth':
      return t('community.auth')
    case 'changed':
      return t('community.changed')
    case 'check':
      return t('community.checkSync')
    case 'busy':
      return t('community.busy')
    case 'network':
      return t('community.network')
    default:
      return t('community.unavailable')
  }
}
function assert(value: unknown): asserts value {
  if (!value) throw Error('unavailable')
}
async function call(
  body?: Record<string, unknown>,
  opts: { admin?: string; query?: string; signal?: AbortSignal } = {},
) {
  if (!enabled || !['http:', 'https:'].includes(location.protocol)) throw Error('unavailable')
  const headers = new Headers()
  if (body) {
    headers.set('Content-Type', 'application/json')
    if (opts.admin !== undefined) headers.set('Authorization', 'Bearer ' + opts.admin)
    else headers.set('X-Community-Device', device(true))
  }
  const timeout = AbortSignal.timeout(opts.admin ? 22000 : 15000)
  const r = await fetch('./api/community' + (opts.query || ''), {
    method: body ? 'POST' : 'GET',
    body: body && JSON.stringify(body),
    headers,
    cache: 'no-store',
    mode: 'same-origin',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
  }).catch(() => {
    throw Error('network')
  })
  assert(r.headers.get('content-type')?.includes('application/json'))
  const value: unknown = await r.json()
  assert(isRecord(value))
  if (!r.ok) throw Error(typeof value.error === 'string' ? value.error : 'unavailable')
  return value
}
function validReceipt(x: unknown): x is Receipt {
  return (
    isRecord(x) &&
    isSlug(x.id) &&
    (isKind(x.kind) || x.kind === 'evidence') &&
    typeof x.subject === 'string' &&
    (x.target === null || isSlug(x.target)) &&
    ['pending', 'approved', 'merged', 'declined'].some((k) => k === x.decision) &&
    Number.isSafeInteger(x.created) &&
    Number.isSafeInteger(x.updated)
  )
}
function validActivity(x: unknown): x is Activity {
  return isRecord(x) && isSlug(x.topic) && [x.following, x.supported].every((v) => v === 0 || v === 1)
}
export const outcomes: Topic[] = [
  {
    id: 'ncase-m3',
    model: 'ncase-m3',
    title: 'NCASE M3',
    kind: 'request',
    summary: '',
    stage: 'live',
    issue: 32,
    created: 1798682097000,
    updated: 1798698951000,
    support: 0,
    evidence: 0,
  },
  {
    id: 'cooj-mq5',
    model: 'cooj-mq5',
    title: 'COOJ MQ5',
    kind: 'request',
    summary: '',
    stage: 'live',
    issue: 33,
    created: 1798682259000,
    updated: 1798698945000,
    support: 0,
    evidence: 0,
  },
]
export function useTopics(active = true) {
  return useQuery({
    queryKey: ['community', 'topics'],
    enabled: enabled && active,
    queryFn: async ({ signal }) => {
      const items = new Map<string, Topic>()
      for (let page = 0; page < 200; page++) {
        const { topics } = await call(undefined, { query: '?page=' + page, signal })
        assert(Array.isArray(topics) && topics.length <= pageSize && topics.every(isTopic))
        for (const row of topics) items.set(row.id, row)
        if (topics.length < pageSize) return [...items.values()]
      }
      throw Error('large')
    },
    staleTime: 20000,
    retry: false,
    refetchOnWindowFocus: true,
  })
}
export function useMine(active = true) {
  return useQuery({
    queryKey: ['community', 'mine'],
    enabled: enabled && active,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: true,
    queryFn: async ({ signal }): Promise<Personal> => {
      if (!device(false)) return { receipts: [], activity: [] }
      const { receipts, activity } = await call({ action: 'mine' }, { signal })
      assert(
        Array.isArray(receipts) &&
          receipts.every(validReceipt) &&
          Array.isArray(activity) &&
          activity.every(validActivity),
      )
      return { receipts, activity }
    },
  })
}
export function useHistory(topic: Topic) {
  return useQuery({
    queryKey: ['community', 'history', topic.id, topic.updated],
    enabled,
    retry: false,
    queryFn: async ({ signal }): Promise<Progress[]> => {
      const { history } = await call(undefined, { query: '?history=' + topic.id, signal })
      assert(
        Array.isArray(history) &&
          history.every(
            (x: unknown): x is Progress => isRecord(x) && isStage(x.stage) && Number.isSafeInteger(x.changed),
          ),
      )
      return history
    },
  })
}
export async function refresh(client: QueryClient) {
  await client.invalidateQueries({ queryKey: ['community'] })
}
export async function submit(entry: Intake, trap: string): Promise<Posted | { existing: string }> {
  const result = await call({ action: 'submit', entry, trap })
  if (isSlug(result.existing)) return { existing: result.existing }
  assert(validReceipt(result.receipt) && typeof result.repeat === 'boolean')
  return { receipt: result.receipt, repeat: result.repeat }
}
export async function react(id: string, field: Reaction, next: boolean) {
  const result = await call({ action: 'react', id, field, enabled: next })
  assert(result.ok)
}
export async function administer(admin: string, body: Record<string, unknown>) {
  return call(body, { admin })
}
export async function queue(admin: string): Promise<ReviewList> {
  const value = await administer(admin, { action: 'queue' })
  assert(
    Array.isArray(value.topics) &&
      value.topics.every(isTopic) &&
      Array.isArray(value.items) &&
      value.items.every((x: unknown) => isRecord(x) && isRecord(x.details) && validReceipt(x)),
  )
  return {
    items: value.items as ReviewList['items'],
    topics: value.topics as ReviewList['topics'],
    github: value.github === true,
  }
}
// Render anew locally so a phone photo is never uploaded verbatim with EXIF or its filename.
export async function preparePhoto(file: File) {
  if (!['image/jpeg', 'image/webp', 'image/png'].includes(file.type) || file.size > 15 * 1024 * 1024)
    throw Error('large')
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw Error('invalid')
    for (const size of [1680, 1260, 900, 640]) {
      const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.max(1, Math.round(scale * bitmap.width))
      canvas.height = Math.max(1, Math.round(scale * bitmap.height))
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const data = reviewJpeg(canvas.toDataURL('image/jpeg', 0.84))
      if (data) return data
    }
    throw Error('large')
  } finally {
    bitmap.close()
  }
}
