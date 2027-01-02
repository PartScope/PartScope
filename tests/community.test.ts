import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { handleCommunity, type Bindings } from '../apps/community/api.ts'
import { communityStore } from '../tools/community-store.ts'
import type { Intake, Personal, Posted, ReviewList, Topic } from '../apps/community/contract.ts'
import sharp from 'sharp'
import { reviewJpeg } from '../apps/web/src/features/community/jpeg.ts'
import { intake } from '../apps/community/input.ts'

const site = 'https://partscope.madtom.us'
const url = site + '/api/community'
const standard: Intake = {
  kind: 'request',
  hardware: 'Reference 501',
  description: '',
  outcome: '',
  reference: '',
  context: '',
  link: '',
  photo: '',
  fullBuild: false,
  target: '',
}
const submit = (change: Partial<Intake> = {}) => ({
  action: 'submit',
  entry: { ...standard, ...change },
  trap: '',
})
const publish = (id: string) => ({
  action: 'publish',
  id,
  title: 'Reference 501',
  summary: 'Check the alternate mount.',
  stage: 'wanted',
  model: '',
  issue: 0,
})
const session = () => crypto.randomUUID()
function setup(t: TestContext, send?: typeof fetch, file = ':memory:') {
  const store = communityStore(file)
  t.after(store.close)
  const secret = session()
  const env: Bindings = {
    COMMUNITY_DB: store.db,
    COMMUNITY_ADMIN: secret,
    COMMUNITY_GITHUB_TOKEN: send ? session() : undefined,
  }
  const owner = session()
  async function post<T = unknown>(
    data: unknown,
    who: string = owner,
    status = 200,
    opts: Record<string, string> = {},
  ) {
    const headers = new Headers({
      'Content-Type': 'application/json',
      Origin: site,
      'CF-Connecting-IP': '192.0.2.123',
      ...opts,
    })
    if (who === 'mod') headers.set('Authorization', 'Bearer ' + secret)
    else headers.set('X-Community-Device', who)
    const resp = await handleCommunity(
      new Request(url, { method: 'POST', headers, body: JSON.stringify(data) }),
      env,
      send,
    )
    const output = await resp.text()
    assert.equal(resp.status, status, output.slice(0, 140))
    return JSON.parse(output) as T
  }
  const get = async <T = { topics: Topic[] }>(query = '') => {
    const res = await handleCommunity(new Request(url + query), env)
    assert.equal(res.status, 200)
    assert.match(res.headers.get('Cache-Control') || '', /no-store/)
    return res.json() as Promise<T>
  }
  return { post, get, owner, env, db: store.db }
}
test('anonymous intake is private, persisted and repeat-safe, including retries across a restart', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'ps-inbox-'))
  const file = join(folder, 'dev.sqlite')
  try {
    const store = communityStore(file)
    const secret = session(),
      device = session()
    const request = () =>
      new Request(url, {
        method: 'POST',
        headers: {
          Origin: site,
          'Content-Type': 'application/json',
          'X-Community-Device': device,
          'CF-Connecting-IP': '192.0.2.2',
        },
        body: JSON.stringify(submit()),
      })
    const first = await handleCommunity(request(), { COMMUNITY_DB: store.db, COMMUNITY_ADMIN: secret })
    const result = (await first.json()) as Posted
    store.close()
    assert.equal(result.receipt.decision, 'pending')
    const next = communityStore(file)
    const retry = await handleCommunity(request(), { COMMUNITY_DB: next.db, COMMUNITY_ADMIN: secret })
    next.close()
    assert.deepEqual(await retry.json(), { ...result, repeat: true })
    const { post, get } = setup(t)
    const [a, b] = await Promise.all([post<Posted>(submit()), post<Posted>(submit())])
    assert.equal(a.receipt.id, b.receipt.id)
    assert.equal((await post<Personal>({ action: 'mine' }, session())).receipts.length, 0)
    assert.equal((await post<Personal>({ action: 'mine' })).receipts.length, 1)
    assert.equal((await post<ReviewList>({ action: 'queue' }, 'mod')).items.length, 1)
    assert.ok(!JSON.stringify(await get()).includes(standard.hardware))
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
test('explicit public copy only, normalized duplicate matching, progress, and independent support & follow', async (t) => {
  const { get, post } = setup(t)
  const note = 'private-note-xxx'
  const { receipt } = await post<Posted>(submit({ reference: note }))
  const bob = session()
  const second = await post<Posted>(submit({ hardware: 'Reference-５０１' }), bob)
  const q = await post<ReviewList>({ action: 'queue' }, 'mod')
  assert.equal(q.items[0]?.similar, 1)
  const { id } = await post<{ id: string }>(publish(receipt.id), 'mod')
  await post(publish(second.receipt.id), 'mod', 409)
  await post({ action: 'merge', id: second.receipt.id, target: id }, 'mod')
  await post({ action: 'decline', id: receipt.id }, 'mod', 409)
  const publicList = await get()
  for (const sensitive of [
    note,
    receipt.id,
    second.receipt.id,
    'owner',
    'match_key',
    'details',
    'fingerprint',
  ])
    assert.ok(!JSON.stringify(publicList).includes(sensitive))
  assert.deepEqual(await post(submit({ hardware: 'reference.501' }), session()), { existing: id })
  const vote = { action: 'react', id, field: 'supported', enabled: true }
  await Promise.all([post(vote), post(vote), post(vote, bob)])
  await post({ ...vote, field: 'following' })
  const row = (await get()).topics.find((x) => x.id === id)!
  assert.equal(row.support, 2)
  await post({ ...vote, enabled: false })
  const mine = await post<Personal>({ action: 'mine' })
  assert.deepEqual(mine.activity, [{ topic: id, following: 1, supported: 0 }])
  assert.equal(mine.receipts[0]?.target, id)
  const change = { ...row, action: 'update', stage: 'working' }
  await post(change, 'mod')
  await post(change, 'mod', 409)
  const history = await get<{ history: { stage: string }[] }>('?history=' + id)
  assert.deepEqual(
    history.history.map((r) => r.stage),
    ['working', 'wanted'],
  )
  assert.equal((await post<Personal>({ action: 'mine' }, bob)).receipts[0]?.decision, 'merged')
})
test('can submit all five forms and supplementary measurements, photos stay private and are purged after review', async (t) => {
  const { post, get } = setup(t)
  const raster = await sharp({ create: { width: 60, height: 80, channels: 3, background: 'white' } })
    .jpeg()
    .toBuffer()
  const photo = 'data:image/jpeg;base64,' + raster.toString('base64')
  const id = 'ncase-m3'
  const evidence = await post<Posted>(
    submit({ kind: 'evidence', hardware: '', target: id, description: 'calipers', photo }),
  )
  const item = evidence.receipt.id
  await post({ action: 'photo', id: item }, undefined, 401)
  assert.deepEqual(await post({ action: 'photo', id: item }, 'mod'), { photo })
  await post({ action: 'merge', target: 'cooj-mq5', id: item }, 'mod', 409)
  await post({ action: 'merge', target: id, id: item }, 'mod')
  await post({ action: 'photo', id: item }, 'mod', 404)
  const board = await get()
  assert.equal(board.topics.find((t) => t.id === id)?.evidence, 1)
  assert.ok(!JSON.stringify(board).includes('calipers'))
  for (const kind of ['request', 'fix', 'fit', 'feature', 'bug'] as const) {
    const hardware = kind === 'request' || kind === 'fix' ? 'T1' : ''
    const link =
      kind === 'fit'
        ? site + '/#build/list/%7B%22caseProfile%22%3A%22slot225%22%7D'
        : kind === 'fix'
          ? site + '/#formd-t1-sandwich/17'
          : ''
    const { receipt } = await post<Posted>(
      submit({ kind, hardware, description: 'Test', outcome: 'Example', link }),
    )
    assert.equal(receipt.decision, 'pending')
    await post({ action: 'decline', id: receipt.id }, 'mod')
  }
  assert.equal((await post<ReviewList>({ action: 'queue' }, 'mod')).items.length, 0)
})
test('rejects unauthorized access, cross-site requests and oversized or malformed payloads, fails closed without storage', async (t) => {
  const { post } = setup(t)
  assert.equal((await handleCommunity(new Request(url), {})).status, 503)
  await post({ action: 'queue' }, undefined, 401)
  await post({ action: 'queue' }, undefined, 401, { Authorization: 'Bearer wrong' })
  await post(submit(), undefined, 403, { Origin: 'https://example.com' })
  await post(submit(), undefined, 415, { 'Content-Type': 'text/plain' })
  await post(submit(), undefined, 403, { 'Sec-Fetch-Site': 'cross-site' })
  await post(submit({ photo: 'x'.repeat(620000) }), undefined, 413)
  await post({ ...submit(), trap: 'spam' }, undefined, 400)
  await post(submit({ photo: 'data:image/svg+xml;base64,AA==' }), undefined, 400)
  await post(submit({ hardware: '   ' }), undefined, 400)
  await post(submit({ description: 'a'.repeat(1601) }), undefined, 400)
  await post(submit({ link: 'https://evil.invalid' }), undefined, 400)
  await post(submit({ kind: 'evidence', hardware: '', target: 'cooj-mq5' }), undefined, 400)
  await post(submit({ kind: 'fix', description: 'Bad', link: site + '/#build/list/%7B%7D' }), undefined, 400)
  await post(submit({ kind: 'bug', hardware: '', description: 'missing outcome' }), undefined, 400)
  await post(submit(), session())
  await post(submit(), session(), 429)
})
test('only an explicit moderator sync sends the sanitized projection to the selected repository, never two concurrent issues', async (t) => {
  const calls: { url: string; body: string }[] = []
  const { post, get } = setup(t, async (url, opts) => {
    calls.push({ url: String(url), body: String(opts?.body) })
    return Response.json({ number: 123 }, { status: 201 })
  })
  const { receipt } = await post<Posted>(
    submit({ description: 'do not share', reference: 'https://secret.invalid' }),
  )
  const { id } = await post<{ id: string }>({ ...publish(receipt.id), summary: 'A mount @test' }, 'mod')
  const topic = (await get()).topics.find((x) => x.id === id)!
  assert.equal(calls.length, 0)
  const sync = { action: 'sync', id, updated: topic.updated }
  await post(sync, undefined, 401)
  const effects = await Promise.all([post(sync, 'mod'), post(sync, 'mod', 409)])
  assert.deepEqual(effects[0], { issue: 123 })
  assert.equal(calls.length, 1)
  assert.equal(calls[0]!.url, 'https://api.github.com/repos/PartScope/PartScope-Models/issues')
  assert.doesNotMatch(calls[0]!.body, /do not share|secret|@test/)
  assert.equal((await get()).topics.find((x) => x.id === id)?.issue, 123)
})
test('failure after sending is reconciled manually, not retried silently', async (t) => {
  let count = 0
  const { post, get } = setup(t, async (url) => {
    assert.equal(String(url), 'https://api.github.com/repos/PartScope/PartScope/issues')
    count++
    throw Error('indeterminate')
  })
  const { receipt } = await post<Posted>(
    submit({ kind: 'feature', hardware: '', description: 'screen reader', outcome: 'readable' }),
  )
  const { id } = await post<{ id: string }>(publish(receipt.id), 'mod')
  const current = async () => (await get()).topics.find((x) => x.id === id)!
  await post({ action: 'sync', id, updated: (await current()).updated }, 'mod', 502)
  await post({ action: 'sync', id, updated: (await current()).updated }, 'mod', 409)
  await post({ ...(await current()), action: 'update' }, 'mod', 409)
  await post({ ...(await current()), action: 'update', issue: 104 }, 'mod')
  assert.equal((await current()).issue, 104)
  assert.equal(count, 1)
})

test('browser JPEG metadata and arbitrary attachments are removed or rejected before private review', async () => {
  const raster = await sharp({ create: { width: 48, height: 56, channels: 3, background: '#334455' } })
    .jpeg()
    .toBuffer()
  const segment = (type: number, value: string) => {
    const payload = Buffer.from(value)
    const n = payload.length + 2
    return Buffer.concat([Buffer.from([255, type, n >>> 8, n & 255]), payload])
  }
  const prefix = 'data:image/jpeg;base64,'
  const original = prefix + raster.toString('base64')
  const tagged =
    prefix +
    Buffer.concat([
      raster.subarray(0, 2),
      segment(0xe2, 'ICC_PROFILE\0sRGB'),
      segment(0xe1, 'Exif\0\0GPS'),
      segment(0xfe, 'private'),
      raster.subarray(2),
    ]).toString('base64')
  assert.throws(() => intake({ ...standard, photo: tagged }))
  const cleaned = reviewJpeg(tagged)
  assert.equal(cleaned, original)
  assert.equal(intake({ ...standard, photo: cleaned }).photo, original)
  assert.equal(reviewJpeg('data:image/png;base64,AA=='), '')
  assert.equal(reviewJpeg(original.slice(0, -8)), '')
  const oversized = await sharp({ create: { width: 1801, height: 1, channels: 3, background: '#334455' } })
    .jpeg()
    .toBuffer()
  assert.throws(() => intake({ ...standard, photo: prefix + oversized.toString('base64') }))
})
