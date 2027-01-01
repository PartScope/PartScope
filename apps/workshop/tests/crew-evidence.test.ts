import type { AstraExtraction } from '../engine/astra.ts'
import type { z } from 'zod'
import { responses } from './evidence-fixtures.ts'
import { sampleJob, FixtureTools } from './crew-fixtures.ts'
import { sampleSource, sampleProject } from './project-fixtures.ts'
import type { JobContext } from '../engine/crew/types.ts'
import type { ProjectChange, XY, Project } from '../engine/project-types.ts'
import { required } from './assertions.ts'
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, existsSync } from 'node:fs'
import { IncomingMessage } from 'node:http'
import { Socket } from 'node:net'
import { gzipSync } from 'node:zlib'
import sharp from 'sharp'
import { temporary, testLibrary } from './support.ts'
import { Library, verifyStorage } from '../engine/library.ts'
import { edit, newProject } from '../engine/project.ts'
import { sha } from '../engine/util.ts'
import { toolbox } from '../engine/crew/host.ts'
import {
  evidenceTools,
  evidenceInstructions,
  referenceTools,
  evidenceResult,
  readingIssues,
  verifyReadings,
} from '../engine/crew/evidence/index.ts'
import { collectTools } from '../engine/crew/evidence/acquire.ts'
import { tagReading, checkedReading } from '../engine/crew/evidence/reading-proof.ts'
import { readingTools } from '../engine/crew/evidence/readings.ts'
import { frameCoverage, referenceFrame, fullFace } from '../engine/crew/evidence/frame.ts'
import { evidenceScope, scopeReader } from '../engine/crew/evidence/scope.ts'
import { scanPage } from '../engine/crew/evidence/pages.ts'
import { addressesOf, publicAddress, publicReader, publicURL } from '../engine/crew/evidence/network.ts'
import { picture } from '../engine/crew/evidence/reference.ts'
const host = 'https://samples.publiccatalog.org',
  cdn = 'https://images.manufacturing.net'
const url = host + '/products/GE-2025-Q'
const signal = new AbortController().signal
function body(bytes: Buffer | string, statusCode = 200, headers: IncomingMessage['headers'] = {}) {
  const r = new IncomingMessage(new Socket())
  r.statusCode = statusCode
  r.headers = headers
  r.push(typeof bytes === 'string' ? Buffer.from(bytes) : bytes)
  r.push(null)
  return r
}
const html = Buffer.from(
  '<html><head><title>GE-2025-Q Spec</title>' +
    '<meta property="og:image" content="//images.manufacturing.net/hero.png"></head>' +
    '<body>Example Memory GE-2025-Q. Module package 100 × 60 × 6 mm. DIMM 288 pins. Printed board X4-880 revision R2.3. Single module 24 GB. Non-ECC Unbuffered. XMP 8000 MT/s.' +
    '<img data-original="/images/side.png" srcset="/images/a.jpg 640w, /images/b.jpg 1200w" alt="side">' +
    '<a href="/manual.pdf">Manual</a><a href="https://localhost/hidden.jpg">not public</a>' +
    '<a href="/ref.png?token=secret">no</a><script type="application/ld+json">{"image":"https:\\/\\/images.manufacturing.net\\/front.webp"}</script>' +
    '<a href="/pcb/run.cad">CAD</a></body></html>',
)
const specimen = {
  name: 'Example Memory',
  sku: 'GE-2025-Q',
  manufacturer: 'Example',
  variant: '24 GB · Single',
  scopeNote: 'Hardware revision pending cross-check.',
}
type RequestFile = NonNullable<Parameters<typeof collectTools>[1]>
type IndependentReader = {
  slot?: JobContext['reading']
  event?: JobContext['event']
  read?: AstraExtraction
}
type Rig = ReturnType<typeof rig>
type Actor = ReturnType<Rig['actor']>
function rig(t: TestContext, id = 'unit', identity = specimen) {
  const tmp = temporary('crew-refs'),
    lib = new Library(tmp.dir),
    controller = new AbortController()
  t.after(() => {
    controller.abort()
    lib.close()
    tmp.dispose()
  })
  newProject(lib, { category: 'ram', id, identity })
  const read = () => lib.read(id)
  let serial = Promise.resolve()
  const change = (op: string, p: ProjectChange = {}, b?: Buffer) => {
    const r = serial.then(() => {
      const { rev } = read()
      if (p.rev != null && p.rev !== rev) throw Error('STALE')
      return edit(lib, id, op, { ...p, rev }, b)
    })
    serial = r.then(
      () => {},
      () => {},
    )
    return r
  }
  const ctx = sampleJob(lib, id, 'read', { read, change, signal: controller.signal })
  function actor(role: string, fetch?: RequestFile | null, blind?: IndependentReader) {
    const registry = new FixtureTools()
    const tools = { ...ctx, role, tool: registry.tool }
    if (role === 'read') referenceTools(tools)
    else evidenceTools(tools, fetch ?? undefined)
    if (blind) {
      assert.ok(registry.handlers.delete('evidence_reading'))
      readingTools({ ...tools, reading: blind.slot ?? ((f) => f()), event: blind.event }, blind.read)
    }
    function call<K extends keyof typeof responses>(
      k: K,
      p?: unknown,
    ): Promise<z.output<(typeof responses)[K]>>
    async function call(k: keyof typeof responses, p?: unknown) {
      return responses[k].parse(await registry.invoke(k, p))
    }
    return Object.assign(call, { entries: registry.handlers })
  }
  const state = (key: string) => evidenceResult(lib, id, key)
  return { ...ctx, actor, state, controller }
}
const specimenRequest = async (u: string) => ({ url: u, bytes: html, mime: 'text/html', chain: [u] })
const addDoc = async (r: Rig) =>
  (await r.actor('official', specimenRequest)('evidence_capture', docFields)).source.id
const docFields = {
  url,
  label: 'GE-2025-Q',
  owner: 'maker',
  role: 'spec',
  origin: 'Example Memory',
  note: 'exact product page',
}
const rawImage = async (k = 0) =>
  sharp({ create: { width: 1200, height: 800, channels: 3, background: { r: 100 + k, g: 151, b: 218 } } })
    .png()
    .toBuffer()
async function addPhoto(r: Rig, view: string, k = 0) {
  const url = cdn + '/unit' + k + '.png',
    bytes = await rawImage(k)
  return (
    await r.actor('teardown', async (u: string) => ({ url: u, bytes, mime: 'image/png', chain: [u] }))(
      'evidence_capture',
      { ...docFields, url, role: 'photo', owner: 'review', origin: 'Independent Lab', label: view, view },
    )
  ).source.id
}
const measure = {
  width: 100,
  height: 60,
  depth: 6,
  note: 'Shown in the official drawing',
  quote: 'Module package 100 × 60 × 6 mm.',
}
const marks = (back: boolean): { px: XY; mm: XY; check: boolean }[] =>
  (
    [
      [0, 0],
      [100, 0],
      [100, 60],
      [0, 60],
      [24, 37],
    ] satisfies XY[]
  ).map(([x, y], i) => ({ px: [100 + (back ? 100 - x : x) * 10, 100 + y * 10], mm: [x, y], check: i === 4 }))

test('HTTPS intake checks the authority, all resolved addresses and synthetic DNS separately', async () => {
  for (const addr of [
    '10.0.0.2',
    '192.168.10.1',
    '127.0.0.1',
    '100.96.0.1',
    '169.254.169.254',
    '192.0.2.1',
    '198.18.1.7',
    '255.255.255.255',
    '::1',
    '::ffff:127.0.0.1',
    'fe80::1',
    'fd11::11',
    '2002::3',
    '2001:db8::4',
    '64:ff9b::1',
  ])
    assert(!publicAddress(addr), addr)
  assert(publicAddress('1.1.1.1'))
  assert(publicAddress('2606:4700:4700::1111'))
  for (const u of [
    'http://some.org',
    'https://localhost',
    'https://host.local',
    'https://a:pw@some.org/',
    'https://some.org:8080',
    'https://127.0.0.1',
    'https://[::1]',
    'https://some.org/login/',
    'https://some.org/foo?api_key=1',
    'https://some.org/img?access_token=y',
    'file:///unknown',
  ])
    assert.throws(() => publicURL(u), u)
  assert.equal(publicURL(url + '#page=2').href, url)
  const virtual = async () => [{ address: '198.18.0.4' }]
  let seen = ''
  assert.deepEqual(
    await addressesOf('some.org', signal, virtual, async (name) => {
      seen = name
      return ['1.1.1.1']
    }),
    ['1.1.1.1'],
  )
  assert.equal(seen, 'some.org')
  await assert.rejects(
    addressesOf('some.org', signal, virtual, async () => ['127.0.0.1']),
    /非公网/,
  )
  await assert.rejects(
    addressesOf(
      'some.org',
      signal,
      async () => [{ address: '1.1.1.1' }, { address: '192.168.1.1' }],
      () => assert.fail(),
    ),
    /非公网/,
  )
})

test('an archived board review proves exact visible image links, not neighbouring TACHYON ICE variants or inferred CDN neighbours', (t) => {
  const lib = testLibrary(t)
  const sku = 'Z890 AORUS TACHYON DUO X ICE',
    other = 'Z890 AORUS TACHYON ICE',
    heading = 'GIGABYTE ' + sku + '開箱首測'
  const item = 'https://www.coolaler.com/gigabyte-z890-aorus-tachyon-duo-x-ice-review/'
  const base = 'https://www.coolaler.com.tw/coolalercbb/Z890TACHYON/'
  const file = (i: number) => base + i + '.JPG'
  const img = (n: number, caption = '') => '<div><img alt="' + caption + '" data-url="' + file(n) + '"></div>'
  const capture = (
    n: number,
    {
      title = heading,
      headline = heading,
      body = '',
      url = file(n),
      canonical = item,
      article = item,
      owner = 'review',
      tamper = '',
      missing = false,
      quarantine = '',
    } = {},
  ) => {
    const fragment =
      '<h1>' +
      headline +
      '</h1><div class="entry-content">' +
      (body ||
        '<p>' +
          sku +
          ' front</p>' +
          img(10) +
          '<p>' +
          sku +
          ' horizontal slots</p>' +
          img(11) +
          '<h2>' +
          sku +
          '背面</h2>Comparison with ' +
          other +
          img(18) +
          '<p>' +
          sku +
          ' test bench</p><img src="' +
          base.replace('Z890TACHYON', '270K') +
          '11.JPG">' +
          'LED gallery' +
          img(22) +
          img(23) +
          img(24) +
          img(25) +
          img(26) +
          '<h3>' +
          other +
          '</h3>' +
          img(27) +
          '<aside>' +
          img(28) +
          '</aside><script>"' +
          file(29) +
          '"</script>') +
      '</div>'
    const data = Buffer.from(
      '<html><head><title>' +
        title +
        '</title><link rel="canonical" href="' +
        canonical +
        '"></head><body><article>' +
        fragment +
        '</article><footer>' +
        img(30) +
        '</footer></body></html>',
    )
    const photo = Buffer.from('archived binary ' + n)
    const p = sampleSource(sha(data), {
      id: 'article',
      owner: 'review',
      role: 'other',
      format: 'text',
      url: article,
      extracted: 'approved-text',
      quarantine,
    })
    const s = sampleSource(sha(photo), {
      id: 'photo',
      owner,
      role: 'teardown',
      view: n === 18 ? 'back' : 'bare',
      url,
      format: 'image',
      label: '局部拆盖 ' + sku,
      note: item,
    })
    lib.present = (h: string) => !(tamper === 'image' && h === s.hash)
    lib.get = (h: string) =>
      tamper === h || (tamper === 'article' && h === p.hash) || (tamper === 'image' && h === s.hash)
        ? Buffer.from('changed')
        : h === p.hash
          ? data
          : photo
    const doc = sampleProject('board', sku, 'board')
    doc.sources = missing ? [s] : [s, p]
    return scopeReader(lib, doc)(s)
  }
  for (const n of [18, 26]) {
    const m = capture(n)
    assert.equal(m.tier, 'sku')
    assert(m.eligible && !m.sampleVerified && m.strict)
    assert.equal(m.linkage, 'review-article')
    assert.equal(m.attribute, 'data-url')
    assert.equal(m.parent, 'article')
    assert(required(m.albumAnchors).length >= 2)
    assert.match(m.limits, /局部/)
  }
  for (const n of [27, 28, 29, 30, 31]) assert(!capture(n).eligible)
  for (const opts of [
    { missing: true },
    { quarantine: 'neighbour' },
    { title: other },
    { headline: other },
    { title: heading + ' VS ' + other },
    { body: '<p>' + other + '</p>' + img(26) },
    { body: '<p>' + sku + '</p>' + img(20) + img(26) },
    { body: '<p>' + sku + '</p>' + img(20) + '<p>' + sku + '</p>' + img(26, other) },
    {
      body:
        '<p>' + sku + '</p>' + img(20) + '<p>' + sku + '</p>' + img(22) + '<h2>' + other + '</h2>' + img(26),
    },
    { url: file(26) + '?changed=1' },
    { canonical: item + 'page-2' },
    { owner: 'maker' },
    { article: 'https://www.coolaler.com.example.org/review' },
    { tamper: 'article' },
    { tamper: 'image' },
    { url: file(26).replace('Z890TACHYON', 'AORUSX870E') },
  ])
    assert(!capture(26, opts).eligible, JSON.stringify(opts))
})

test('a mixed QVL only supplies exact observed same-row values, never the neighbouring SKU, a manufacturer photo or a cross-row claim', async (t) => {
  const r = rig(t, 'qvl', kit)
  const columns = ['Module Supplier', 'Density', 'Rank', 'Module P/N.', 'SS/DS', 'Chip Brand', 'Timing']
  const values = ['G.SKILL', '24GB', '1Rx8', kit.sku, 'SS', 'Hynix M-die', '40-48-48-128']
  const other = ['G.SKILL', '24GB', '2Rx8', kit.sku.slice(0, -1) + 'S', 'DS', 'Other batch', '48-58-58-138']
  const table = [values, other]
    .map(
      (v) =>
        '<tr>' +
        columns.map((name, i) => '<td data-label="' + name + '">' + v[i] + '</td>').join('') +
        '</tr>',
    )
    .join('')
  const bytes = Buffer.from(
    '<html><body><h1>Qualified Vendor List</h1><table>' + table + '</table></body></html>',
  )
  const a = r.actor('facts', async (u: string) => ({ url: u, bytes, mime: 'text/html', chain: [u] }))
  const d = await a('evidence_capture', { ...docFields, role: 'other' })
  const source = d.source.id
  const view = await a('ref_text', { source })
  assert.equal(required(view.qvl).length, 1)
  assert.equal(required(view.qvl?.[0]).text, values.join(' '))
  assert(!required(view.scope).eligible)
  const p = { source, page: 1, field: 'QVL Rank', value: '1Rx8', quote: values.join(' ') }
  for (const wrong of [
    { quote: other.join(' ') },
    { value: '2Rx8' },
    { quote: values.slice(0, 3).join(' ') },
    { value: 'Hynix' },
    { quote: p.quote + ' ' + other[0] },
    { field: 'PCB 位置' },
  ])
    await assert.rejects(a('evidence_nominate', { ...p, ...wrong }), /QVL/)
  const { candidate } = await a('evidence_nominate', p)
  const answer = {
    candidate,
    status: 'accepted',
    value: p.value,
    reason: 'Tested module row only',
    quote: p.quote,
  }
  await assert.rejects(a('evidence_resolve', { ...answer, level: 'verified' }), /observed/)
  await assert.rejects(
    a('evidence_resolve', { ...answer, quote: undefined, region: '0'.repeat(64) }),
    /读图区域与候选不符/,
  )
  assert.equal((await a('evidence_resolve', answer)).level, 'observed')
})

// Optional, private QA input. The test never opens a product database
// and does not ship the copyrighted PDF or send it to a remote model.
test('local drawing regressions replay native HANA, Innodisk and 24k pages and measured regions with a stubbed independent reader', async (t) => {
  const local = (name: string) => new URL('../../qa/rig-royal/' + name + '.pdf', import.meta.url)
  const drawings: [string, number, number[], number, string, string][] = [
    [
      'ud5',
      61,
      [773, 1136, 77, 26],
      0,
      '1feae6626214c97f6ae117021a8d566026806895f817554584a8bc6ff2fb326d',
      '82774d2b2d81b5739b8786d719f7f5d27bcc995ebf5ee1566821ac47dae833fc',
    ],
    [
      'ud4',
      10,
      [730, 376, 74, 27],
      0,
      'f0fc2f64eba1542fb91963f634a106e8b2aa91c9bd4580deae19fc2486dbf405',
      'ac5b05f541fc5f0f5a39060ba04764e96dde7f346072c3666144c2ef81070043',
    ],
    [
      '24k',
      2,
      [1555, 1582, 27, 62],
      90,
      'ffb73c6d8408ad596d0d6fd1c26b9a8181c45a5e9416668d3141a85af05ddbf9',
      '2768dab04d985d87509b9d3add671ffd4248eddfcafedbddba61ccb9b4702ec8',
    ],
  ]
  if (!drawings.every(([n]) => existsSync(local(n))))
    return t.skip('local scanned diagrams are not installed')
  const r = rig(t, 'instruments', kit)
  for (const [name, page, box, angle, document, raster] of drawings) {
    assert.ok(name != null)
    const bytes = readFileSync(local(name))
    assert.equal(sha(bytes), document)
    const collect = r.actor('official', async (u: string) => ({
      url: u,
      bytes,
      mime: 'application/pdf',
      chain: [u],
    }))
    const {
      source: { id: source },
    } = await collect('evidence_capture', {
      ...docFields,
      url: host + '/fixture/' + name + '.pdf',
      label: name + ' fixture',
      origin: 'Local drawing regression fixture',
      role: 'drawing',
      owner: 'review',
    })
    const a = r.actor('facts', null, {
      read: async ({ prompt }, opts) => {
        assert(!prompt.includes('133.35'))
        assert.ok(document != null)
        required(opts?.event)({ type: 'thread', thread: document.slice(0, 16), model: 'gpt-6.3-astra' })
        return [{ field: '1', value: '133.35', quote: '133.35' }]
      },
    })
    const found = await a('evidence_reading', {
      source,
      page,
      items: [{ feature: 'module length', box, angle, reading: '133.35' }],
    })
    assert.equal(found.raster, raster)
    const { candidate, value, region } = required(found.rows[0])
    assert.match(required(region), /^box-/)
    const loc = required((await a('ref_facts', { candidate })).items[0]?.locator)
    assert.deepEqual(loc.box, box)
    assert.equal(loc.source, source)
    assert.equal(loc.page, page)
    await a('evidence_resolve', {
      candidate,
      value,
      region,
      status: 'accepted',
      reason: 'Reproducible mechanical datum on fixture only',
      level: 'observed',
    })
  }
  assert.deepEqual(await verifyReadings(r.lib, r.read().doc), {
    ok: true,
    issues: [],
    metrics: { readings: 3 },
  })
  assert.equal(r.read().doc.identity.width, 0)
})

test('no label from a mixed or partially legible pair is silently picked, even if one matches exactly', async (t) => {
  const r = rig(t, 'pair', kit),
    image = await rawImage(5)
  const get = async (u: string) => ({ url: u, bytes: image, mime: 'image/png', chain: [u] })
  const capture = await r.actor('teardown', get)('evidence_capture', {
    ...docFields,
    view: 'other',
    role: 'other',
  })
  const source = capture.source.id
  const o = r.actor('facts', null, {
    read: async (_: unknown, opts) => {
      required(opts?.event)({ type: 'thread', thread: '1234567890abcdef', model: 'gpt-6.3-astra' })
      const silver = kit.sku.slice(0, -1) + 'S'
      return [
        { field: '1', value: kit.sku, quote: kit.sku },
        { field: '2', value: silver, quote: silver },
      ]
    },
  })
  const expected = r.read().rev
  const reading = await o('evidence_reading', {
    source,
    items: [
      { box: [190, 185, 180, 17], reading: kit.sku },
      { box: [196, 612, 214, 22], reading: kit.sku },
    ],
  })
  assert.equal(reading.rows.length, 2)
  assert(reading.rows.every((q) => q.failed))
  assert.equal(r.read().rev, expected)
})

test('unsigned legacy readings require original isolated role events and the exact project revision, never the quote alone', async (t) => {
  const r = rig(t, 'legacy', kit),
    image = await rawImage(6),
    { lib } = r
  const get = async (u: string) => ({ url: u, bytes: image, mime: 'image/png', chain: [u] })
  const source = (
    await r.actor('teardown', get)('evidence_capture', { ...docFields, view: 'other', role: 'other' })
  ).source.id
  const thread = '1234567890abcdef',
    model = 'gpt-6.3-astra'
  const o = r.actor('facts', null, {
    read: async (_: unknown, opts) => {
      required(opts?.event)({ type: 'thread', thread, model })
      return [{ field: '1', value: kit.sku, quote: kit.sku }]
    },
  })
  const box: [number, number, number, number] = [120, 238, 200, 23]
  const sample = await o('evidence_reading', { source, items: [{ box, reading: kit.sku }] })
  const original = r.read().doc.facts.find((f) => f.id === required(sample.rows[0]).candidate)
  assert.ok(original != null)
  const {
    seal,
    p: { authority, ...old },
  } = checkedReading(r.read().doc, original)
  assert(seal && authority)
  await r.change('resolve', {
    id: original.id,
    status: 'rejected',
    reason: 'Reproduce a historical record in isolation',
  })
  const revived = await r.change('fact', { fact: { ...original, quote: tagReading(old) } })
  const fresh = r.read().doc.facts.find((f) => f.status === 'candidate')
  assert.ok(fresh != null)
  await r.change('resolve', {
    id: fresh.id,
    status: 'accepted',
    reason: 'Observed physical SKU',
    level: 'observed',
  })
  const after = r.read().doc
  assert.match(required(readingIssues(lib, after)[0]), /独立读图任务/)
  lib.db.exec(
    'CREATE TABLE IF NOT EXISTS crew_orders(key TEXT PRIMARY KEY,project TEXT);CREATE TABLE IF NOT EXISTS crew_events(seq INTEGER PRIMARY KEY,job TEXT,role TEXT,kind TEXT,detail TEXT);',
  )
  lib.db.prepare('INSERT INTO crew_orders(key,project) VALUES(?,?)').run('job', r.id)
  const event = (k: string, v: unknown) =>
    lib.db
      .prepare("INSERT INTO crew_events(job,role,kind,detail) VALUES('job','facts',?,?)")
      .run(k, JSON.stringify(v))
  event('reading', {})
  event('thread', { thread, model })
  event('revision', { rev: revived.rev })
  assert(readingIssues(lib, after).length)
  event('result', { name: 'evidence_reading', ok: true })
  assert.deepEqual(readingIssues(lib, after), [])
  assert((await verifyReadings(lib, after)).ok)
  const copy = structuredClone(after)
  required(copy.facts.find((f) => f.id === fresh.id)).created = '0000'
  assert.deepEqual(readingIssues(lib, copy), [], 'an irrelevant timestamp is not a receipt')
  const moved = required(copy.facts.find((f) => f.id === fresh.id)?.box)
  moved[0] = required(moved[0]) + 10
  assert(readingIssues(lib, copy).length)
  lib.db.prepare("UPDATE crew_orders SET project='other'").run()
  assert(readingIssues(lib, after).length)
  lib.db.prepare('UPDATE crew_orders SET project=?').run(r.id)
  lib.db.prepare("UPDATE crew_events SET role='teardown' WHERE kind='reading'").run()
  assert(readingIssues(lib, after).length)
})

test('a dynamic listing requires an archived public item, its first image, the same numbered original CDN and an independently accepted physical label', async (t) => {
  const r = rig(t, 'listing', kit),
    item = 'm12345678901'
  const link = 'https://jp.mercari.com/item/' + item
  const photo = (n: number) =>
    'https://static.mercdn.net/item/detail/orig/photos/' + item + '_' + n + '.jpg?1000000000'
  const html = Buffer.from(
    '<html><head><title>G.SKILL Trident Z5 Royal DDR5-8000</title><meta property="og:image" content="' +
      photo(1) +
      '"></head><body>G.Skill DDR5 RAM kit photo, actual original photographs of a kit and retail packaging from several angles. Trident Z5 Royal DDR5-8000.</body></html>',
  )
  let turn = 0
  const back = await rawImage(4)
  const read = async (u: string) => ({
    url: u,
    bytes: u === link ? html : u === photo(3) ? back : await rawImage(25 + turn++),
    mime: u === link ? 'text/html' : 'image/png',
    chain: [u],
  })
  const a = r.actor('teardown', read)
  const p = {
    ...docFields,
    role: 'other',
    owner: 'community',
    origin: 'Public marketplace',
    url: link,
    label: 'Memory listing',
  }
  const d = await a('evidence_capture', p),
    pageSource = d.source.id
  const raw = { ...p, label: 'Label', view: 'other', url: photo(3) }
  const {
    source: { id: source },
  } = await a('evidence_capture', raw)
  const front = { ...p, url: photo(2), role: 'photo', view: 'front', pageSource }
  await assert.rejects(a('evidence_capture', front), /SKU/)
  await assert.rejects(
    a('evidence_capture', { ...raw, role: 'photo', view: 'back', confirmView: true }),
    /未分类/,
  )
  const facts = r.actor('facts', read, {
    read: async ({ prompt }, o) => {
      assert(!prompt.includes(kit.sku))
      required(o?.event)({ type: 'thread', thread: '1234567890abcdef', model: 'gpt-6.3-astra' })
      return [{ field: '1', value: kit.sku, quote: kit.sku }]
    },
  })
  const items = [{ box: [140, 125, 222, 33], reading: kit.sku }]
  await assert.rejects(
    facts('evidence_reading', { source, items: [{ ...items[0], reading: kit.sku.slice(0, -1) + 'S' }] }),
    /同款/,
  )
  const candidate = required((await facts('evidence_reading', { source, items })).rows[0])
  const { region } = candidate
  const lock = {
    candidate: required(candidate).candidate,
    value: kit.sku,
    status: 'accepted',
    reason: 'Two independent readings of the visible manufacturer kit marking',
    region,
  }
  assert.equal(required((await facts('ref_facts', { candidate: lock.candidate })).items[0]).region, region)
  await assert.rejects(a('evidence_capture', front), /SKU/)
  await assert.rejects(facts('evidence_resolve', { ...lock, region: 'c'.repeat(64) }), /读图区域与候选不符/)
  await assert.rejects(facts('evidence_resolve', { ...lock, quote: 'bad' }), /原句/)
  await facts('evidence_resolve', lock)
  const seen = await a('evidence_capture', { ...raw, role: 'photo', view: 'back', confirmView: true })
  assert(seen.confirmed && seen.source.view === 'back' && seen.scope.labelFact === lock.candidate)
  const q = await a('evidence_capture', front)
  assert.equal(q.scope.linkage, 'same-listing')
  assert.equal(q.scope.labelSource, source)
  assert.equal(q.scope.labelFact, lock.candidate)
  assert.equal(q.scope.parent, pageSource)
  assert.equal(q.scope.sampleVerified, false)
  assert.equal(q.scope.item, item)
  assert.equal(q.scope.photo, 2)
  const original = r.read().doc
  assert.equal((await verifyReadings(r.lib, original)).metrics.readings, 1)
  const clone = structuredClone(original),
    anchor = clone.sources.find((v) => v.id === source)
  assert.ok(anchor != null)
  anchor.url = photo(6).replace(item, 'm98765432100')
  assert.deepEqual(
    readingIssues(r.lib, clone),
    [],
    'editing the URL does not erase a reading of the retained original',
  )
  assert(!scopeReader(r.lib, clone)(required(clone.sources.find((v) => v.id === q.source.id))).eligible)
  const collision = structuredClone(original)
  collision.facts.push({
    ...required(collision.facts.find((f) => f.id === lock.candidate)),
    id: 'f-conflict',
    value: kit.sku.slice(0, -1) + 'S',
  })
  assert(readingIssues(r.lib, collision).length)
  assert(
    !scopeReader(r.lib, collision)(required(collision.sources.find((v) => v.id === q.source.id))).eligible,
  )
  const side = { ...front, url: photo(4), view: 'side' }
  const gallery = await a('evidence_gallery', { source: pageSource, urls: [side.url] })
  assert(gallery.sheet)
  for (const bad of [
    { role: 'teardown', view: 'bare' },
    { role: 'photo', view: 'bare' },
    { batch: 'Unknown' },
    { owner: 'maker' },
    { url: photo(4).replace(item, 'm98765432100') },
    { url: photo(4).replace('static.mercdn.net', 'static.mercdn.net.example.org') },
    { url: photo(4).replace('/orig/', '/thumb/') },
    { url: photo(4).replace('?1000000000', '?format=preview') },
    { url: photo(4).replace('_4.', '_04.') },
  ])
    await assert.rejects(a('evidence_capture', { ...side, ...bad }), /SKU/)
  await assert.rejects(
    facts('evidence_nominate', {
      source: q.source.id,
      field: 'DRAM',
      value: 'A-die',
      box: [1, 1, 100, 100],
      quote: 'A-die',
    }),
    /外观参考/,
  )
  assert.deepEqual(verifyStorage(r.lib, r.read().doc), [])
})

test('dynamic snapshots are exact URL-, order- and role-scoped, bounded, one-use, and fall back to the current response on a cache miss', async (t) => {
  const r = rig(t)
  const urls = Array.from({ length: 6 }, (_, i) => url + '?view=' + i)
  let calls = 0
  const fetch = async (u: string) => ({
    url: u,
    chain: [u],
    mime: 'text/html',
    bytes: Buffer.concat([html, Buffer.from('<!-- version ' + ++calls + ' -->')]),
  })
  const a = r.actor('official', fetch),
    b = r.actor('teardown', fetch)
  for (const url of urls) await a('evidence_explore', { url })
  assert.equal((await a('evidence_capture', { ...docFields, url: urls[1] })).fromPreview, false)
  assert.equal((await b('evidence_capture', { ...docFields, url: urls[5] })).fromPreview, false)
  const first = await a('evidence_capture', { ...docFields, url: urls[5] })
  assert(first.fromPreview)
  const bytes = r.lib.get(required(r.read().doc.sources.find((s) => s.id === first.source.id)).hash)
  assert.match(bytes.toString(), /version 6/)
  assert.equal(calls, 8)
  assert.equal((await a('evidence_capture', { ...docFields, url: urls[5] })).fromPreview, false)
  assert.equal(calls, 9)
})

test('scanned diagrams require a blind second reading, audited crop, separate approval and observed grade', async (t) => {
  const r = rig(t, 'test-reading', kit),
    bytes = manualFixture()
  const off = r.actor('official', async (u: string) => ({
    url: u,
    bytes,
    mime: 'application/pdf',
    chain: [u],
  }))
  const {
    source: { id: source },
  } = await off('evidence_capture', { ...docFields, role: 'drawing', owner: 'review' })
  const request = {
    source,
    page: 1,
    items: [{ reading: '133.35', feature: 'nominal card width', box: [140, 423, 400, 120] }],
  }
  const pending = r.read().rev
  const unavailable = r.actor('facts', null, {
    slot: async () => {
      throw Error('NO_SLOT')
    },
  })
  await assert.rejects(unavailable('evidence_reading', request), /NO_SLOT/)
  assert.equal(r.read().rev, pending)
  let answer = '123.45',
    called = 0,
    log: string[] = []
  const a = r.actor('facts', null, {
    event: (e) => log.push(e.type),
    read: async (payload, opts) => {
      assert.ok(request.items[0] != null)
      assert(!payload.prompt.includes(request.items[0].reading) && !payload.prompt.includes(kit.sku))
      assert(!payload.prompt.includes(source) && !payload.prompt.includes(request.items[0].feature))
      assert.ok(opts)
      assert(!opts.publicSearch && opts.subscriptionOnly && opts.signal === r.signal)
      assert(!opts.catalog && Buffer.isBuffer(payload.image))
      required(opts?.event)({ type: 'thread', thread: '1234567890abcdef', model: 'gpt-6.3-astra' })
      called++
      return [{ field: '1', value: answer, quote: answer }]
    },
  })
  const failure = await a('evidence_reading', request)
  assert(required(failure.rows[0]).failed)
  assert.equal(r.read().rev, pending)
  answer = '133.35'
  const success = await a('evidence_reading', request)
  assert.equal(called, 2)
  assert.deepEqual(log, ['note', 'thread', 'note', 'thread'])
  const { candidate, region } = required(success.rows[0])
  const f = required((await a('ref_facts', { candidate })).items[0])
  assert.equal(f.level, 'observed')
  assert.equal(f.status, 'candidate')
  assert.equal(f.value, '133.35 mm')
  assert.ok(request.items[0] != null)
  assert.deepEqual(f.box, request.items[0].box)
  assert(
    f.quote.includes(required(success.raster)) &&
      f.quote.includes(sha(bytes)) &&
      f.quote.includes(required(region)),
  )
  assert.deepEqual(required(r.read().doc.sources.find((s) => s.id === f.source)).parent, { source, page: 1 })
  assert.equal((await a('ref_overview')).datums.length, 0)
  const response = {
    candidate,
    status: 'accepted',
    level: 'observed',
    reason: 'Independent reading of package drawing only',
    quote: f.quote,
    value: f.value,
  }
  await assert.rejects(a('evidence_resolve', { ...response, level: 'verified' }), /observed/)
  await assert.rejects(
    a('evidence_nominate', { source: f.source, quote: f.quote, field: f.field, value: f.value, box: f.box }),
    /独立转录/,
  )
  await a('evidence_resolve', response)
  assert.deepEqual(readingIssues(r.lib, r.read().doc), [])
  assert.deepEqual(await verifyReadings(r.lib, r.read().doc), {
    ok: true,
    issues: [],
    metrics: { readings: 1 },
  })
  assert.equal((await a('ref_overview')).datums.length, 1)
  assert.equal(required((await a('evidence_reading', request)).rows[0]).unchanged, true)
  assert.equal(called, 2)
  assert.equal(r.read().doc.identity.width, 0)
  assert.deepEqual(verifyStorage(r.lib, r.read().doc), [])
})

test('partial module backing never substitutes for the full product; independently surveyed GPU PCBs stay PCB-only', () => {
  const image = sampleSource('h', {
    id: 'S',
    width: 549,
    height: 1080,
    label: 'photo',
    view: 'back',
    format: 'image',
    role: 'photo',
  })
  const align = {
    hash: 'h',
    side: 'back',
    width: 100,
    height: 60,
    H: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    corners: [
      [406.555, 70.469],
      [-481.633, 61.729],
      [-507.795, 325.139],
      [440.17, 341.287],
    ],
    points: marks(true).map((p) => ({ ...p, px: p.px.map((v) => v * 0.33) })),
  }
  const doc: Project = { ...sampleProject('ram', 'kit'), sources: [image], align: { S: align } }
  const metrics = frameCoverage(image, align)
  assert.equal(metrics.visible, 2)
  assert(Math.abs(metrics.areaRatio - 0.46421) < 0.00001)
  assert.equal(fullFace(doc, 'back'), false)
  assert.equal(fullFace({ ...doc, category: 'board' }, 'back'), false)
  const gpu: Project = { ...doc, category: 'gpu', sources: [{ ...image, label: '同型号裸板背面' }] }
  assert(fullFace(gpu, 'back'))
  assert(fullFace(gpu, 'back', () => ({ strict: true, eligible: true })))
  assert(!fullFace(gpu, 'back', () => ({ strict: true, eligible: false })))
  assert.ok(gpu.sources[0] != null)
  assert(!referenceFrame(gpu, gpu.sources[0], align).coversAssembly)
  assert.equal(referenceFrame(gpu, gpu.sources[0], align).plane, 'pcb')
  assert(!fullFace({ ...gpu, sources: [{ ...gpu.sources[0], label: '裸板背面局部' }] }, 'back'))
})

const kit = {
  sku: 'F5-8000J4048F24GX2-TR5G',
  name: 'Trident Z5 Royal DDR5 金色',
  manufacturer: 'G.SKILL',
  variant: '2 x 24 GB gold',
  scopeNote: 'Verified by SKU',
}
test('memory kit evidence distinguishes sample, exact SKU, visual-only, family, alternate finish and a mixed comparison', () => {
  const d = { ...kit, batch: 'Q723' }
  const check = (title: string, body = '', batch = '') => evidenceScope(d, { title, body, batch })
  const alternate = 'F5-7200J3646F24GX2-TR5G'
  const silver = 'F5-8000J4048F24GX2-TR5S'
  assert.equal(check(kit.sku, 'Q723', 'Q723').tier, 'sku')
  assert.equal(check(kit.sku, 'Assembly Lot: Q723', 'Q723').tier, 'batch')
  assert.equal(check(kit.sku, 'Assembly Lot: Q7234', 'Q723').tier, 'sku')
  assert.equal(check(kit.sku, 'Assembly Lot: Q723', 'Q789').tier, 'sku')
  assert.equal(check('Trident Z5 Royal gold 7200', alternate).tier, 'exterior')
  assert.equal(check('Trident Z5 Royal 银色', silver).tier, 'family')
  assert.equal(check('Trident Z5 Royal Neo Gold', kit.sku).tier, 'family')
  assert.equal(check('G.SKILL Trident Z5 Royal', kit.sku + ' ' + silver).tier, 'family')
  assert.equal(check('Trident Z5 Royal gold', alternate + ' ' + silver).tier, 'family')
  assert.equal(check('皇家戟 DDR5 系列简介').tier, 'family')
  assert.equal(
    check('G.Skill Trident Z5 Royal 48 GB (2 x 24 GB) DDR5 8000 MHz CL40 Gold', kit.sku).tier,
    'sku',
  )
  assert.equal(check('Trident Z5 Royal Gold', silver).eligible, false)
  assert.equal(check('Silver edition ' + silver, kit.sku).eligible, false)
})

test('an alternate finish cannot supply measurement, specification, PCB registration or genuine teardown', async (t) => {
  const r = rig(t, 'gold', kit)
  const wrong = 'F5-8000J4048F24GX2-TR5S'
  const offered = cdn + '/silver.jpg'
  const doc = Buffer.from(
    '<html><head><title>G.SKILL Trident Z5 Royal Silver</title></head><body><h1>' +
      wrong +
      '</h1><p>Assembly uses PMIC ZX-36.</p><p>Module package 100 × 60 × 6 mm.</p><img src="' +
      offered +
      '"></body></html>',
  )
  const img = await rawImage(3)
  const mock = async (u: string) => ({
    url: u,
    bytes: u === offered ? img : doc,
    mime: u === offered ? 'image/jpeg' : 'text/html',
    chain: [u],
  })
  const a = r.actor('official', mock),
    b = r.actor('facts')
  const spec = await a('evidence_capture', { ...docFields, label: kit.sku })
  assert.equal(spec.scope.tier, 'family')
  assert(!spec.skuOrName && r.state('official').metrics.matched === 0)
  assert(r.state('official').ok && required(r.state('official').metrics.warnings).length)
  await assert.rejects(
    b('evidence_nominate', {
      source: spec.source.id,
      field: 'PMIC',
      value: 'ZX-36',
      quote: 'Assembly uses PMIC ZX-36.',
    }),
    /仅同系列/,
  )
  await assert.rejects(b('evidence_dimensions', { source: spec.source.id, ...measure }), /仅同系列/)
  const input = {
    ...docFields,
    url: offered,
    role: 'teardown',
    view: 'bare',
    label: kit.sku,
    pageSource: spec.source.id,
  }
  await assert.rejects(a('evidence_capture', input), /完整 SKU/)
  const ref = await a('evidence_capture', { ...input, role: 'other', view: 'other' })
  assert.equal(ref.scope.tier, 'family')
  assert.equal(required(r.state('teardown').metrics.views).bare, 0)
  await assert.rejects(
    r.actor('register')('evidence_register', { source: ref.source.id, side: 'front', points: marks(false) }),
    /仅同系列/,
  )
})

test('a product page binds the original view to the kit but a generic connector drawing supplies only a local measured datum', async (t) => {
  const r = rig(t, 'gold', kit)
  const original = cdn + '/kit.jpg',
    drawing = host + '/technical/reference'
  const main = Buffer.from(
    '<html><head><title>' +
      kit.sku +
      '</title></head><body><h1>' +
      kit.sku +
      '</h1><p>Gold XMP. Module package 100 × 60 × 6 mm.</p><img src="' +
      original +
      '"></body></html>',
  )
  const ref = Buffer.from(
    '<html><body><h1>Reference card overview</h1><p>Card edge nominal length 133.35 mm.</p><p>Pitch 0.85 mm.</p></body></html>',
  )
  const photo = await rawImage()
  const a = r.actor('official', async (u: string) => ({
    url: u,
    bytes: u === drawing ? ref : u === original ? photo : main,
    mime: u === original ? 'image/jpeg' : 'text/html',
    chain: [u],
  }))
  const b = r.actor('facts')
  const article = await a('evidence_capture', { ...docFields, label: 'Exact kit' })
  const shot = await a('evidence_capture', {
    ...docFields,
    url: original,
    pageSource: article.source.id,
    role: 'photo',
    view: 'front',
  })
  assert.equal(shot.scope.tier, 'sku')
  assert.equal(shot.scope.parent, article.source.id)
  const aux = await a('evidence_capture', { ...docFields, url: drawing, label: 'Mechanics', role: 'drawing' })
  assert.equal(aux.scope.tier, 'mechanical')
  const p = {
    source: aux.source.id,
    field: '板边机械基准 · 连接器验配全长',
    quote: 'Card edge nominal length 133.35 mm.',
    value: '133.35 mm',
  }
  await assert.rejects(b('evidence_nominate', { ...p, field: '外形尺寸' }), /机械参考/)
  await assert.rejects(b('evidence_nominate', { ...p, value: '138.0 mm' }), /原文未列出/)
  await assert.rejects(
    b('evidence_dimensions', { ...measure, source: aux.source.id, quote: p.quote }),
    /机械参考/,
  )
  const f = await accepted(b, p)
  assert.equal(f.level, 'observed')
  const status = await b('ref_overview')
  assert.equal(status.identity.width, 0)
  assert.equal(required(status.datums[0]).id, f.id)
  const span = {
    source: shot.source.id,
    px: [
      [100, 130],
      [900, 130],
    ],
    datum: f.id,
  }
  const based = await b('ref_alignment', span)
  assert.equal(required(based.scale).mmPerPixel, 0.1666875)
  assert(!based.registered)
  await b('evidence_dimensions', { ...measure, source: article.source.id })
  await r.actor('register')('evidence_register', {
    source: shot.source.id,
    side: 'front',
    points: marks(false),
    commit: true,
  })
  const measured = await b('ref_alignment', span)
  assert.ok(measured.scale != null)
  assert.equal(measured.scale.measuredMM, 80)
  assert.equal(measured.scale.deltaMM, -53.35)
  assert.equal(r.read().doc.identity.width, 100)
})

test('semantic blocks get spaces, while inline SKU fragments remain contiguous in preview and archive', async (t) => {
  const r = rig(t)
  const payload = Buffer.from(
    '<html><body><h1>PS-TJ47-880</h1><p>OFFLINE</p><div>GE-<strong>2025</strong>-Q</div><table><tr><td>Size</td><td>100 mm</td></tr></table><script>GE-2025-QX</script></body></html>',
  )
  assert.equal(scanPage(payload, url).body, 'PS-TJ47-880 OFFLINE GE-2025-Q Size 100 mm')
  const a = r.actor('official', async (u: string) => ({
    url: u,
    bytes: payload,
    mime: 'text/html',
    chain: [u],
  }))
  const preview = await a('evidence_explore', { url })
  assert(preview.skuOrName)
  const saved = await a('evidence_capture', docFields)
  const actual = await a('ref_text', { source: saved.source.id })
  assert.equal(actual.text, required(preview.excerpt).text)
})

test('a batched fact sheet preserves literal per-row review, isolates failed rows and never self-accepts', async (t) => {
  const r = rig(t),
    source = await addDoc(r),
    a = r.actor('facts')
  const nominal = [
    { source, field: '单条容量', value: '24 GB', quote: 'Single module 24 GB.' },
    { source, field: '组织', value: 'Buffered', quote: 'Buffered memory' },
    { source, field: '速率', value: '8000 MT/s', quote: 'XMP 8000 MT/s.' },
  ]
  const start = r.read().rev
  const batch = await a('evidence_sheet', { nominate: nominal })
  assert.equal(batch.written, 2)
  assert.equal(batch.failed, 1)
  assert.equal(required(batch.rows[1]).index, 1)
  assert.equal(batch.rev, start + 2)
  assert.equal((await a('ref_facts', { status: 'accepted' })).total, 0)
  const resolve = batch.rows
    .filter((q) => q.ok)
    .map(({ candidate, value, quote }) => ({
      candidate,
      value,
      quote,
      status: 'accepted',
      reason: 'Rechecked exact value',
    }))
  await assert.rejects(a('evidence_sheet', { nominate: nominal, resolve }), /提名或复核/)
  required(resolve[0]).value = '96 GB'
  const adopted = await a('evidence_sheet', { resolve })
  assert.equal(adopted.failed, 1)
  assert.equal(adopted.written, 1)
  assert.equal(required(adopted.rows[1]).level, 'verified')
  assert.equal((await a('ref_facts', { status: 'candidate' })).total, 1)
  assert(r.state('facts').issues.some((q) => q.includes('待核对') || q.includes('未复核')))
})

// Small inert single-page manual, generated only for local tests.
function manualFixture() {
  const data = 'BT /F1 16 Tf 44 126 Td (GE-2025-Q pin header chart) Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 260] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + data.length + ' >>\nstream\n' + data + '\nendstream',
  ]
  let file = '%PDF-1.4\n'
  const index = ['0000000000 65535 f ']
  for (const [i, obj] of objects.entries()) {
    index.push(String(file.length).padStart(10, '0') + ' 00000 n ')
    file += i + 1 + ' 0 obj\n' + obj + '\nendobj\n'
  }
  const n = index.length,
    offset = file.length
  file +=
    'xref\n0 ' +
    n +
    '\n' +
    index.join('\n') +
    '\ntrailer\n<< /Root 1 0 R /Size ' +
    n +
    ' >>\nstartxref\n' +
    offset +
    '\n%%EOF\n'
  return Buffer.from(file)
}
test('an archived page from a real PDF parser retains its origin and never counts as a product photograph', async (t) => {
  const r = rig(t),
    bytes = manualFixture()
  const a = r.actor('official', async (url) => ({ url, bytes, mime: 'application/pdf', chain: [url] }))
  const {
    source: { id: source },
  } = await a('evidence_capture', { ...docFields, role: 'manual', url: host + '/diagram.pdf' })
  const text = await a('ref_text', { source, page: 1 })
  assert(text.skuOrName && required(text.text).includes('header chart'))
  const image = await a('ref_image', { source, page: 1, maxEdge: 320 })
  assert.deepEqual(image.size, [1600, 1040])
  assert.equal(image.display[0], 320)
  assert(!r.state('teardown').ok)
  const drawing = await a('evidence_drawing', { source, page: 1 })
  assert.deepEqual(drawing.source.parent, { source, page: 1 })
  assert.equal((await a('evidence_drawing', { source, page: 1 })).duplicate, true)
  await assert.rejects(a('evidence_drawing', { source, page: 2 }))
  assert.equal(r.state('official').ok, true)
  assert.equal(required(r.state('teardown').metrics.views).front, 0)
  await assert.rejects(
    r.actor('register')('evidence_register', {
      source: drawing.source.id,
      side: 'front',
      points: marks(false),
      commit: true,
    }),
    /原片/,
  )
  assert.deepEqual(verifyStorage(r.lib, r.read().doc), [])
})

test('one numbered contact sheet permits one multi-image save, without repeated downloads or duplicate aliases', async (t) => {
  const r = rig(t),
    source = await addDoc(r)
  const urls = (await r.actor('read')('ref_links', { source, kind: 'image' })).links.map((q) => q.url)
  const bytes = await Promise.all([
    rawImage(1),
    rawImage(2),
    rawImage(1),
    rawImage(3).then((image) => sharp(image).resize(184, 96).png().toBuffer()),
  ])
  let requests = 0
  const a = r.actor('teardown', async (u: string) => {
    requests++
    const i = urls.indexOf(u)
    if (!bytes[i]) throw Error('Network unavailable')
    return { url: u, mime: 'image/png', bytes: bytes[i], chain: [u] }
  })
  await assert.rejects(a('evidence_gallery', { source, urls: [host + '/unrelated.png'] }), /不一致/)
  assert.equal(requests, 0)
  const preview = await a('evidence_gallery', { source, urls })
  assert.ok(preview.candidates != null)
  assert.equal(preview.candidates.length, 5)
  assert.deepEqual(
    preview.candidates.map((c) => c.usable),
    [true, true, false, false, false],
  )
  assert((await sharp(required(preview.image)).metadata()).width > 800)
  assert.equal(requests, 5)
  const save = [1, 2].map((number) => ({
    number,
    origin: 'Authentic Lab',
    owner: 'review',
    label: 'test ' + number,
    note: 'Check the original',
    view: number === 1 ? 'front' : 'back',
  }))
  await assert.rejects(
    a('evidence_gallery', { sheet: preview.sheet, save: [...save, { ...save[0], number: 3 }] }),
    /重复/,
  )
  await assert.rejects(a('evidence_gallery', { sheet: '0'.repeat(64), save }), /最近/)
  assert.equal(r.read().doc.sources.length, 1)
  const out = await a('evidence_gallery', { sheet: preview.sheet, save })
  assert.equal(requests, 5)
  assert(out.saved?.length === 2 && out.saved.every((v) => !v.duplicate))
  const stored = r.read().doc.sources.slice(1)
  assert.deepEqual(
    stored.map((s) => s.hash),
    [sha(bytes[0]), sha(bytes[1])],
  )
  assert(stored.every((s) => s.note.includes(source) && s.width === 1200))
  await assert.rejects(a('evidence_gallery', { sheet: preview.sheet, save }), /最近/)
  assert.deepEqual(verifyStorage(r.lib, r.read().doc), [])
})

test('photo-only feature detection measures the held-out hole without using its predicted location', async (t) => {
  const r = rig(t),
    spec = await addDoc(r),
    f = r.actor('facts')
  await f('evidence_dimensions', { source: spec, ...measure })
  const pixels = Buffer.alloc(1200 * 800 * 3, 246)
  for (let y = 100; y < 700; y++)
    for (let x = 100; x < 1100; x++)
      if (Math.hypot(x + 0.5 - 340.45, y + 0.5 - 469.6) > 19.9)
        pixels.fill(26, (y * 1200 + x) * 3, (y * 1200 + x) * 3 + 3)
  const bytes = await sharp(pixels, { raw: { width: 1200, height: 800, channels: 3 } })
    .blur(0.74)
    .png()
    .toBuffer()
  const acquire = r.actor('teardown', async (u: string) => ({ url: u, bytes, mime: 'image/png', chain: [u] }))
  const {
    source: { id: source },
  } = await acquire('evidence_capture', {
    ...docFields,
    url: cdn + '/witness.png',
    role: 'photo',
    view: 'front',
  })
  const a = r.actor('register')
  const points = marks(false).map(({ px: [x, y], mm, check }, index) => ({
    mm,
    check,
    scan: {
      kind: ['tl', 'tr', 'br', 'bl', 'hole'][index],
      box: [x - 39, y - 42, 80, 80],
      ...(check ? { radius: 20, surface: 'light' } : { surface: 'dark' }),
    },
  }))
  const measured = await a('ref_measure', { source, regions: points.map((p) => p.scan) })
  assert.equal(measured.measured, 5, JSON.stringify(measured.results))
  const hole = required(measured.results[4])
  assert(Math.abs(required(hole.radius) - 19.9) < 0.3)
  assert(Math.hypot(...required(hole.px).map((v, i) => v - required([340.45, 469.6][i]))) < 0.16)
  const fake = structuredClone(points)
  required(fake[4]).mm = [25.3, 37]
  const failed = await a('evidence_register', { source, points: fake, side: 'front', commit: true })
  assert(
    failed.pass &&
      failed.committed &&
      required(failed.maxCheck) > 1 &&
      required(failed.maxCheck) < required(failed.limits).independentMM,
  )
  const hidden = structuredClone(points)
  required(hidden[4]).scan.box = [500, 500, 80, 80]
  const gap = await a('evidence_register', { source, points: hidden, side: 'front', commit: true })
  assert(!gap.pass && !required(gap.measured[4]).ok && !gap.committed)
  const ready = await a('evidence_register', { source, points, side: 'front', commit: true })
  assert(ready.committed && ready.pass)
  assert(required(ready.maxCheck) > 0.03 && required(ready.maxCheck) < 0.09)
  assert.deepEqual(required(ready.measured[4]).px, required(failed.measured[4]).px)
  assert.deepEqual(required(ready.points?.[4]).px, hole.px)
  const near = marks(false)
  near[4] = { px: [101, 101], mm: [0.1, 0.1], check: true }
  assert(!(await a('evidence_register', { source, points: near, side: 'front', commit: true })).committed)
  await assert.rejects(a('ref_measure', { source, regions: [{ kind: 'hole', box: [-1, -1, 85, 85] }] }))
})
test('a neighbouring SKU is flagged as an unconfirmed match without blocking the workflow', async (t) => {
  for (const suffix of ['X', '-R2']) {
    const r = rig(t)
    const bytes = Buffer.from(html.toString().replaceAll('GE-2025-Q', 'GE-2025-Q' + suffix))
    const a = r.actor('official', async (u: string) => ({ url: u, bytes, mime: 'text/html', chain: [u] }))
    const p = await a('evidence_capture', docFields)
    assert(!p.skuOrName)
    assert.equal(r.state('official').metrics.matched, 0)
    assert(r.state('official').ok && required(r.state('official').metrics.warnings).length)
  }
})

test('independent checks reject wrong face and over-tolerance residuals before saving any transformation', async (t) => {
  const r = rig(t)
  const [source, front, back] = await Promise.all([
    addDoc(r),
    ...['front', 'back', 'side', 'angle', 'bare', 'detail'].map((v, i) => addPhoto(r, v, i)),
  ])
  const f = r.actor('facts'),
    a = r.actor('register')
  await f('evidence_dimensions', { source, ...measure })
  for (const [field, value, quote] of [
    ['单条容量', '24 GB', 'Single module 24 GB.'],
    ['组织', 'Non-ECC Unbuffered', 'Non-ECC Unbuffered.'],
    ['接口', 'DIMM 288 pins', 'DIMM 288 pins.'],
    ['速率', '8000 MT/s', 'XMP 8000 MT/s.'],
  ] as const)
    await accepted(f, { source, field, value, quote })
  await r.actor('boardview')('evidence_board_absent', absent)
  assert.deepEqual(r.state('facts').issues, [])
  const before = r.read().rev
  const side = { source: front, side: 'front', points: marks(false) }
  const preview = await a('evidence_register', side)
  assert(preview.pass && !preview.committed)
  await assert.rejects(
    a('evidence_register', { ...side, points: side.points.map((p) => ({ ...p, check: false })) }),
    /独立/,
  )
  await assert.rejects(a('evidence_register', { ...side, side: 'back' }), /面别/)
  await assert.rejects(
    a('evidence_register', {
      ...side,
      points: [...side.points.slice(0, -1), { ...side.points[0], check: true }],
    }),
  )
  const wrong = await a('evidence_register', { ...side, source: back, side: 'back', commit: true })
  assert(!wrong.pass && !wrong.committed)
  const faults = marks(false)
  required(faults[4]).px[0] += 50
  const failed = await a('evidence_register', { ...side, points: faults, commit: true })
  assert(
    !failed.pass &&
      !failed.committed &&
      required(failed.residuals?.[4]).mm > required(failed.limits).independentMM,
  )
  assert.equal(r.read().rev, before)
  assert((await a('evidence_register', { ...side, commit: true })).committed)
  assert((await a('evidence_register', { ...side, commit: true })).unchanged)
  assert(r.state('register').ok)
  assert.deepEqual(r.state('register').metrics.missingFaces, ['back'])
  const rear = await a('evidence_register', { source: back, side: 'back', points: marks(true), commit: true })
  assert(rear.committed && rear.mirrored)
  const priorDoc = r.read().doc
  const revision = {
    front,
    back,
    previous: priorDoc.identity.dimensionNote,
    note: 'X/Y are measured from the front envelope. Rear is mirrored. Plate height is estimated.',
  }
  await assert.rejects(a('evidence_frame_note', { ...revision, width: 1 }))
  await assert.rejects(a('evidence_frame_note', { ...revision, back: front }), /独立/)
  await assert.rejects(a('evidence_frame_note', { ...revision, back: front, front: back }), /镜像/)
  const changed = await a('evidence_frame_note', revision)
  assert.equal(changed.identity.dimensionNote, revision.note)
  assert.deepEqual(r.read().doc.identity, { ...priorDoc.identity, dimensionNote: revision.note })
  assert.deepEqual(r.read().doc.align, priorDoc.align)
  await assert.rejects(a('evidence_frame_note', revision), /已变化/)
  const x = await a('ref_alignment', { source: back, px: [[860, 470]], mm: [[24, 37]] })
  assert.deepEqual(x.mm, [[24, 37]])
  assert.deepEqual(x.px, [[860, 470]])
  assert.deepEqual(r.state('register').issues, [])
  assert.deepEqual(verifyStorage(r.lib, r.read().doc), [])
})

const boardEvidence = {
  boardNo: 'X4-880',
  revision: 'R2.3',
  quote: 'Printed board X4-880 revision R2.3.',
  note: 'Number and revision printed together',
}
const absent = {
  checks: [{ url, query: 'GE-2025-Q boardview', outcome: 'No public PCB files in this archive' }],
  limitation: 'Exterior and evidenced components only; traces unknown',
}
async function accepted(a: Actor, p: unknown) {
  const f = await a('evidence_nominate', p)
  const c = required((await a('ref_facts', { candidate: f.candidate })).items[0])
  return a('evidence_resolve', {
    candidate: c.id,
    quote: c.quote,
    value: c.value,
    reason: 'Checked against original field',
    status: 'accepted',
  })
}

test('concurrent identity writes require a fresh revision and never overwrite a confirmed field', async (t) => {
  const r = rig(t),
    source = await addDoc(r)
  const a = r.actor('facts'),
    b = r.actor('boardview')
  const dims = () =>
    a('evidence_dimensions', { source, ...measure, variant: 'Changed', scopeNote: 'Changed' })
  const board = () => b('evidence_board_identity', { ...boardEvidence, source })
  const results = await Promise.allSettled([dims(), board()])
  assert.equal(results.filter((q) => q.status === 'rejected' && /STALE/.test(q.reason.message)).length, 1)
  await board()
  await dims()
  const after = r.read()
  assert.equal(after.doc.identity.boardNo, 'X4-880')
  assert.equal(after.doc.identity.revision, 'R2.3')
  assert.equal(after.doc.identity.variant, specimen.variant)
  assert(after.doc.identity.scopeNote.startsWith(specimen.scopeNote))
  assert.equal(after.doc.identity.basis, source)
  assert.equal(after.doc.identity.width, 100)
  await assert.rejects(b('evidence_board_identity', { ...boardEvidence, source, revision: 'R2.4' }), /修订/)
  await assert.rejects(a('evidence_dimensions', { source, ...measure, height: 45 }), /尺寸/)
  assert.equal((await board()).unchanged, true)
  assert.equal((await dims()).unchanged, true)
  assert.equal(r.read().rev, after.rev)
})

test('literal nominations and positive review require unchanged provenance, distinct versions and proper confidence', async (t) => {
  const r = rig(t),
    source = await addDoc(r),
    photo = await addPhoto(r, 'detail')
  const a = r.actor('facts'),
    nom = { source, field: '单条容量', quote: 'Single module 24 GB.', value: '24 GB' }
  await assert.rejects(a('evidence_nominate', { ...nom, quote: 'Single module GE-2025-Q 24 GB.' }), /连续/)
  await assert.rejects(a('evidence_nominate', { ...nom, page: 3 }), /连续/)
  const f = await a('evidence_nominate', nom)
  const resolve = {
    candidate: f.candidate,
    value: f.value,
    quote: f.quote,
    status: 'accepted',
    reason: 'Matches the source',
  }
  await assert.rejects(a('evidence_resolve', { ...resolve, value: '48 GB' }), /原句/)
  await assert.rejects(a('evidence_resolve', { ...resolve, level: 'corroborated' }), /另一独立/)
  assert.equal((await a('evidence_resolve', resolve)).level, 'verified')
  assert.equal((await a('evidence_nominate', nom)).unchanged, true)
  await assert.rejects(a('evidence_resolve', resolve), /已处理/)
  const visual = { source: photo, field: '单条容量', quote: 'Capacity marked on package', value: '48 GB' }
  await assert.rejects(a('evidence_nominate', visual), /box/)
  const q = await a('evidence_nominate', { ...visual, box: [100, 110, 80, 42] })
  const revise = { ...resolve, candidate: q.candidate, quote: q.quote, value: q.value }
  await assert.rejects(a('evidence_resolve', { ...revise, level: 'verified' }), /原厂/)
  await assert.rejects(a('evidence_resolve', revise), /冲突/)
  assert.equal(
    (
      await a('evidence_resolve', {
        ...revise,
        status: 'rejected',
        reason: 'Package capacity not module capacity',
      })
    ).status,
    'rejected',
  )
  assert.equal(
    (await accepted(a, { ...visual, field: '套装容量', box: [100, 110, 80, 42] })).level,
    'observed',
  )
  assert.equal((await a('ref_facts', { status: 'accepted' })).total, 2)
})

test('missing boardview requires a specific query, preserving URL and coverage limitations', async (t) => {
  const r = rig(t),
    a = r.actor('boardview')
  await assert.rejects(
    a('evidence_board_absent', { ...absent, checks: [{ ...absent.checks[0], query: 'other model' }] }),
    /检索/,
  )
  await assert.rejects(
    a('evidence_board_absent', { ...absent, checks: [{ ...absent.checks[0], url: 'https://localhost/' }] }),
  )
  assert.equal((await a('evidence_board_absent', absent)).board.mode, 'absent')
  assert.equal(required(r.read().doc.links[0]).url, url)
  const rev = r.read().rev
  await a('evidence_board_absent', absent)
  assert.equal(rev, r.read().rev)
  assert.deepEqual(r.state('boardview').issues, [])
})

test('only matching public CAD revision can supply pins, nets and part evidence', async (t) => {
  const r = rig(t),
    proof = await addDoc(r)
  const bytes = Buffer.from(
    'Ref,Side,Pin,Net,X_mm,Y_mm,MPN\nR1,front,1,DATA,10,20,AB13\nR1,front,2,GND,11,20,AB13\nR2,front,1,DATA,60,30,AB16\n',
  )
  const fetch = async (u: string) => ({ url: u, bytes, mime: 'text/csv', chain: [u] })
  const a = r.actor('boardview', fetch),
    b = r.actor('facts')
  const {
    source: { id: source },
  } = await a('evidence_capture', {
    ...docFields,
    url: host + '/X4.csv',
    role: 'board',
    boardNo: 'X4-880',
    revision: 'R2.3',
  })
  const match = { source, proof, note: 'Cross-checked numbers, printed revision and pads' }
  await assert.rejects(a('evidence_board_bind', match), /不匹配/)
  await a('evidence_board_identity', { ...boardEvidence, source: proof })
  await assert.rejects(a('evidence_board_absent', absent), /同版/)
  await assert.rejects(a('evidence_board_bind', { ...match, proof: source }), /依据/)
  assert.equal((await a('evidence_board_bind', match)).board.mode, 'bound')
  const p = await a('ref_board', { source, ref: 'R1' })
  assert(p.bound && p.compatible)
  assert.equal(p.pinCount, 2)
  assert.equal((await a('ref_board', { source, net: 'DATA' })).total, 2)
  const part = { source, field: 'R1', ref: 'R1', quote: 'R1', value: 'AB13' }
  await assert.rejects(b('evidence_nominate', { ...part, value: 'AB16' }), /明示/)
  assert.equal((await accepted(b, part)).level, 'observed')
  assert.deepEqual(r.state('boardview').issues, [])
  await assert.rejects(a('evidence_board_absent', absent), /已绑定/)
})

test('each host sees only the tools authorised for its role and current work order', async (t) => {
  const r = rig(t)
  const aliases = Object.keys(evidenceInstructions)
  assert.deepEqual(aliases, ['official', 'teardown', 'boardview', 'facts', 'register'])
  for (const role of aliases) {
    const host = { ...r, ...toolbox(r), role }
    evidenceTools(host)
    const names = host.catalog.declarations.map((q) => q.name)
    assert(names.includes('ref_image') && names.includes('evidence_status'))
    assert.equal(names.includes('evidence_capture'), role !== 'register')
    assert.equal(names.includes('evidence_resolve'), role === 'facts')
    assert.equal(names.includes('evidence_board_identity'), role === 'boardview')
    assert.equal(names.includes('evidence_register'), role === 'register')
    assert.equal(names.includes('evidence_frame_note'), role === 'register')
    assert.equal(
      (await host.catalog.reply({ tool: 'ref_overview', arguments: {}, callId: 'r1' })).success,
      true,
    )
    assert.equal(
      (await host.catalog.reply({ tool: 'ref_overview', arguments: { id: 'outside' }, callId: 'r2' }))
        .success,
      false,
    )
    assert.equal(r.state(role).ok, false)
  }
  const audit = r.actor('read')
  assert(![...audit.entries.keys()].some((name) => name.startsWith('evidence_')))
  const source = await addPhoto(r, 'front')
  const ctx = { ...r, ...toolbox(r) }
  referenceTools(ctx)
  const image = await ctx.catalog.reply({
    tool: 'ref_image',
    arguments: { source, maxEdge: 512 },
    callId: 'A',
  })
  assert.equal(image.success, true)
  assert.ok(image.contentItems[1] != null)
  assert.ok('imageUrl' in image.contentItems[1])
  assert.match(required(image.contentItems[1].imageUrl), /^data:image\/png;base64,/)
  newProject(r.lib, { id: 'outside', category: 'ram', identity: specimen })
  r.order.id = 'outside'
  await assert.rejects(audit('ref_image', { source }), /当前工单/)
  r.order.id = r.id
  await assert.rejects(audit('ref_image', { source: 'outside' }), /当前项目/)
  r.controller.abort()
  await assert.rejects(audit('ref_overview'), { name: 'AbortError' })
})

test('the cached preview is archived once, later requests do not require a checksum or replace the original', async (t) => {
  const r = rig(t)
  let changed = false
  const a = r.actor('official', async (u: string) => ({
    ...(await specimenRequest(u)),
    bytes: changed ? Buffer.concat([html, Buffer.from('changed')]) : html,
  }))
  const p = await a('evidence_explore', { url, kind: 'image', find: 'pins' })
  assert(!('sha256' in p))
  assert(p.skuOrName && required(p.excerpt).match && required(p.total) >= 4)
  const initial = r.read().rev
  changed = true
  assert.equal(r.read().rev, initial)
  const recorded = await a('evidence_capture', docFields)
  assert(recorded.fromPreview)
  const next = await a('evidence_capture', docFields)
  assert(!next.fromPreview)
  assert.notEqual(next.source.id, recorded.source.id)
  changed = false
  const source = recorded.source.id
  assert.deepEqual(r.lib.get(required(r.read().doc.sources.find((s) => s.id === source)).hash), html)
  assert.equal(r.read().doc.sources.length, 2)
  assert(!recorded.quarantine)
  assert.deepEqual(r.state('official').issues, [])
  assert.equal(
    required((await a('ref_links', { source, kind: 'document' })).links[0]).url,
    host + '/manual.pdf',
  )
  const hits = await a('ref_text', { source, query: 'X4-880' })
  assert.equal(required(hits.hits?.[0]).page, 1)
  assert.equal((await a('ref_text', { source })).skuOrName, true)
  await assert.rejects(a('ref_text', { source, page: 2 }))
  assert.equal(await addDoc(r), source)
  assert.equal(r.read().rev, next.rev)
  await assert.rejects(a('evidence_capture', { ...docFields, role: 'board' }), /点位/)
  await assert.rejects(a('evidence_capture', { ...docFields, url: 'http://samples.publiccatalog.org' }))
  assert.deepEqual(verifyStorage(r.lib, r.read().doc), [])
})

test('independent photo and document capture shares only an append-only project, preserving native crop coordinates', async (t) => {
  const r = rig(t)
  const views = ['front', 'back', 'side', 'angle', 'bare', 'detail']
  const [doc, ...photos] = await Promise.all([addDoc(r), ...views.map((v, i) => addPhoto(r, v, i))])
  assert.equal(new Set([doc, ...photos]).size, 7)
  assert.deepEqual(r.state('teardown').issues, [])
  const image = await r.actor('read')('ref_image', {
    source: photos[1],
    crop: [100, 20, 200, 100],
    maxEdge: 400,
    grid: true,
  })
  assert.deepEqual(image.size, [1200, 800])
  assert.deepEqual(image.display, [400, 200])
  assert(image.gridStep)
  assert.deepEqual(image.pixelMap, { origin: [100, 20], sourcePerDisplay: [0.5, 0.5] })
  assert.equal((await sharp(image.image).metadata()).width, 400)
  await assert.rejects(
    r.actor('read')('ref_image', { source: photos[1], crop: [100, 790, 100, 11] }),
    /裁切框/,
  )
  const bytes = await sharp(await rawImage())
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer()
  const turn = await picture(bytes, { crop: [670, 40, 100, 150] }, { width: 800, height: 1200 })
  assert.deepEqual(turn.size, [800, 1200])
  await assert.rejects(picture(bytes, { crop: [0, 0, 1, 23] }, { width: 1200, height: 800 }), /尺寸/)
  assert.deepEqual(verifyStorage(r.lib, r.read().doc), [])
})
test('redirects are re-resolved, HTTP challenges and overlong compressed bodies fail closed', async () => {
  const pins: string[] = []
  const serve = (
    open: NonNullable<Parameters<typeof publicReader>[0]>['open'],
    lookupIP = async (h: string) => {
      pins.push(h)
      return ['1.1.1.1']
    },
  ) => publicReader({ lookupIP, open })
  const read = serve(async (u, addr) => {
    assert.equal(addr, '1.1.1.1')
    return u.href === url ? body('', 302, { location: cdn + '/asset' }) : body('yes')
  })
  const p = await read(url)
  assert.deepEqual(pins, ['samples.publiccatalog.org', 'images.manufacturing.net'])
  assert.ok(p != null)
  assert.equal(String(p.bytes), 'yes')
  assert.deepEqual(p.chain, [url, cdn + '/asset'])
  let called = 0
  const rebound = serve(
    async () => {
      called++
      return body('', 302, { location: cdn + '/asset' })
    },
    async (h) => (h.startsWith('images') ? ['192.168.1.2'] : ['1.1.1.1']),
  )
  await assert.rejects(rebound(url), /非公网/)
  assert.equal(called, 1)
  await assert.rejects(serve(async () => body('', 301, { location: 'http://some.org/' }))(url), /HTTPS/)
  await assert.rejects(serve(async () => body('', 303, { location: url }))(url), /循环/)
  await assert.rejects(serve(async () => body('', 403))(url), /403/)
  await assert.rejects(serve(async () => body('', 200, { 'www-authenticate': 'Basic' }))(url), /受限访问/)
  await assert.rejects(
    serve(async () => body(gzipSync('x'.repeat(5000)), 200, { 'content-encoding': 'gzip' }))(url, {
      limit: 512,
    }),
    /大小限制/,
  )
  const stop = new AbortController()
  stop.abort()
  await assert.rejects(read(url, { signal: stop.signal }), { name: 'AbortError' })
})
test('catalog pages reveal original images, source sets, manual and drawing links without credentials', () => {
  const page = scanPage(html, url)
  assert.equal(page.links.filter((l) => l.kind === 'image').length, 5)
  assert(page.links.some((v) => v.url === cdn + '/front.webp'))
  assert(page.links.some((v) => v.kind === 'document' && v.url === host + '/manual.pdf'))
  assert(page.links.some((v) => v.kind === 'board'))
  assert(!page.links.some((v) => /secret|localhost/.test(v.url)))
  assert.throws(() => scanPage(Buffer.from('<html><title>Access denied</title></html>'), url), /未开放/)
})
