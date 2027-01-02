// SPDX-License-Identifier: AGPL-3.0-only
import { type Receipt, type Details } from './contract.ts'
import { Refusal, readBody, requireInput, slug, intake, matchKey } from './input.ts'
import { board, mine, progress, changeReaction, receiptFields, type Store } from './store.ts'
import { moderation } from './moderation.ts'

export type Bindings = {
  COMMUNITY_DB?: Store
  COMMUNITY_ADMIN?: string
  COMMUNITY_GITHUB_TOKEN?: string
}
const encoder = new TextEncoder()
const digest = async (raw: string) => {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(raw))
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
}
async function visitor(request: Request) {
  const value = request.headers.get('X-Community-Device')
  requireInput(value && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value))
  return digest('device:' + value)
}
async function ipKey(ip: string, secret: string, slot: number) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const bytes = await crypto.subtle.sign('HMAC', key, encoder.encode(slot + ':' + ip))
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
}
function reply(result: unknown, status = 200) {
  const response = Response.json(result, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  })
  if (status === 429) response.headers.set('Retry-After', '900')
  return response
}
async function quota(db: Store, key: string, max: number, now: number) {
  const window = 900000,
    slot = Math.floor(now / window)
  const row = await db
    .prepare(
      `INSERT INTO quotas(bucket,expires,used) VALUES(?,?,1)
    ON CONFLICT(bucket) DO UPDATE SET used=used+1 WHERE used<? RETURNING used`,
    )
    .bind(slot + ':' + key, (slot + 1) * window, max)
    .first<{ used: number }>()
  if (!row) throw new Refusal(429, 'limit')
  if (row.used === 1) await db.prepare('DELETE FROM quotas WHERE expires<=?').bind(now).run()
}
async function receive(db: Store, owner: string, data: Record<string, unknown>, now: number) {
  const entry = intake(data.entry)
  const { kind, hardware, fullBuild, description, outcome, reference, target, context, link, photo } = entry
  const details: Details = { description, outcome, reference, fullBuild, context, link }
  const key = matchKey(entry)
  const fingerprint = await digest(JSON.stringify(entry))
  const previous = await db
    .prepare(`SELECT ${receiptFields} FROM inbox WHERE owner=? AND fingerprint=?`)
    .bind(owner, fingerprint)
    .first<Receipt>()
  if (previous) return { receipt: previous, repeat: true }
  let subject = hardware || description.replace(/\s+/g, ' ').slice(0, 120)
  if (target) {
    const post = await db
      .prepare('SELECT title FROM topics WHERE id=?')
      .bind(target)
      .first<{ title: string }>()
    if (!post) throw new Refusal(404, 'missing')
    subject = post.title
  }
  if (kind === 'request') {
    const existing = await db
      .prepare('SELECT id FROM topics WHERE match_key=?')
      .bind(key)
      .first<{ id: string }>()
    if (existing) return { existing: existing.id }
    const pending = await db
      .prepare(`SELECT ${receiptFields} FROM inbox WHERE match_key=? AND owner=? AND decision='pending'`)
      .bind(key, owner)
      .first<Receipt>()
    if (pending && !description && !reference && !photo && !link) return { receipt: pending, repeat: true }
  }
  const id = crypto.randomUUID()
  const result = await db
    .prepare(
      `INSERT INTO inbox(id,owner,fingerprint,kind,subject,details,attachment,match_key,target,created,updated)
    SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM inbox WHERE decision='pending')<400
    ON CONFLICT(owner,fingerprint) DO NOTHING`,
    )
    .bind(
      id,
      owner,
      fingerprint,
      kind,
      subject,
      JSON.stringify(details),
      photo,
      key,
      target || null,
      now,
      now,
    )
    .run()
  const receipt = await db
    .prepare(`SELECT ${receiptFields} FROM inbox WHERE owner=? AND fingerprint=?`)
    .bind(owner, fingerprint)
    .first<Receipt>()
  if (!receipt) throw new Refusal(503, 'busy')
  return { receipt, repeat: !result.meta.changes }
}
async function dispatch(request: Request, env: Bindings, send: typeof fetch) {
  const db = env.COMMUNITY_DB,
    secret = env.COMMUNITY_ADMIN
  if (!db || !secret || secret.length < 32) throw new Refusal(503, 'unavailable')
  const url = new URL(request.url)
  if (request.method === 'GET') {
    const id = url.searchParams.get('history')
    if (id !== null) return progress(db, slug(id))
    const page = Number(url.searchParams.get('page') || 0)
    requireInput(Number.isInteger(page) && page >= 0 && page < 200)
    return board(db, page)
  }
  if (request.method !== 'POST') throw new Refusal(405, 'method')
  if (
    request.headers.get('Origin') !== url.origin ||
    (request.headers.has('Sec-Fetch-Site') && request.headers.get('Sec-Fetch-Site') !== 'same-origin')
  )
    throw new Refusal(403, 'origin')
  const now = Date.now()
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (!local && url.protocol !== 'https:') throw new Refusal(403, 'origin')
  const ip = local ? 'loopback' : request.headers.get('CF-Connecting-IP')
  if (!ip) throw new Refusal(403, 'origin')
  const authorization = request.headers.get('authorization')
  if (authorization !== null) {
    if (authorization.length > 512 || (await digest(authorization)) !== (await digest('Bearer ' + secret)))
      throw new Refusal(401, 'auth')
    const data = await readBody(request)
    return moderation(db, data, now, env.COMMUNITY_GITHUB_TOKEN, send)
  }
  const owner = await visitor(request)
  const address = await ipKey(ip, secret, Math.floor(now / 900000))
  await quota(db, 'post:' + address, 300, now)
  const data = await readBody(request)
  if (data.action === 'mine') return mine(db, owner)
  if (data.action === 'react') {
    requireInput(
      (data.field === 'supported' || data.field === 'following') && typeof data.enabled === 'boolean',
    )
    await quota(db, 'reaction:' + address, 90, now)
    const count = await changeReaction(db, owner, slug(data.id), data.field, data.enabled)
    if (!count) throw new Refusal(409, 'changed')
    return { ok: true }
  }
  if (data.action === 'submit') {
    requireInput(data.trap === '')
    await quota(db, 'submit:' + address, 8, now)
    await quota(db, 'total', 120, now)
    return receive(db, owner, data, now)
  }
  throw new Refusal(401, 'auth')
}
export async function handleCommunity(request: Request, env: Bindings, send: typeof fetch = fetch) {
  try {
    return reply(await dispatch(request, env, send))
  } catch (error) {
    if (error instanceof Refusal) return reply({ error: error.message }, error.status)
    // Never echo or log private bodies, bindings, authorization or database errors.
    return reply({ error: 'unavailable' }, 503)
  }
}
