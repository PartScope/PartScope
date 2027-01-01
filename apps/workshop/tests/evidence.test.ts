import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { Library } from '../engine/library.ts'
import { sha } from '../engine/util.ts'
import { newProject, edit, makeFact, snapshot } from '../engine/project.ts'
import { scrubReport, sourceUrl } from '../engine/collect.ts'
import { runAstra, extractWithAI } from '../engine/astra.ts'
import { temporary } from './support.ts'
import { searchPage, paragraphs, matchedQuotes } from '../lib/reader.ts'
import sharp from 'sharp'
const options = (mode = 'snippet') => ({
  bin: process.execPath,
  args: [fileURLToPath(new URL('./mock-app.ts', import.meta.url)), mode],
  timeout: mode === 'timeout' ? 550 : 5000,
})
const z = () => {
  const { dir, dispose } = temporary(),
    lib = new Library(dir),
    id = 'unit'
  newProject(lib, {
    id,
    category: 'gpu',
    identity: { name: 'GeForce RTX 5080 OC', manufacturer: 'Example', sku: 'test' },
  })
  const rev = () => required(lib.head(id)).rev
  const act = (op: string, args = {}, b?: Buffer) => edit(lib, id, op, { rev: rev(), ...args }, b)
  const add = (name: string, txt: string | Buffer, meta = {}) =>
    act(
      'source',
      { meta: { filename: name, role: 'spec', owner: 'maker', origin: 'unit', ...meta } },
      Buffer.isBuffer(txt) ? txt : Buffer.from(txt),
    )
  return {
    lib,
    id,
    act,
    add,
    rev,
    snap: () => snapshot(lib, id),
    ask: (s: string, mode = 'snippet', consent = true) =>
      extractWithAI(lib, id, { source: s, consent, page: 1, rev: rev() }, options(mode)),
    done() {
      lib.close()
      dispose()
    },
  }
}
test('reader preserves character offsets and treats package names as literal search text', () => {
  const x =
    '导航😀'.repeat(109) + 'Graphic Engine RTX[50].c? 80\n\nCPU Socket AM5 · 中文的连续片段'.repeat(13)
  const quotes = matchedQuotes(x, [{ field: '接口', quote: 'CPU Socket AM5' }])
  const p = paragraphs(x, quotes)
  assert.equal(p.map((q) => x.slice(q.start, q.end)).join(''), x)
  assert.equal(quotes.length, 1)
  assert.equal(searchPage(x, 'RTX[50].c?').length, 13)
  assert.equal(searchPage(x, 'CPU Socket AM5 · 中文的').length, 13)
  assert.equal(searchPage(x, 'RTX*').length, 0)
  assert.equal(searchPage('a'.repeat(501), 'a').length, 500)
})
test('spec page with a different GPU in the body is quarantined, and primary material is not overwritten', async () => {
  const u = z()
  try {
    const mismatch = await u.add(
      'A.html',
      '<html><title>RTX 5080 OC</title><body>Graphic Engine NVIDIA® GeForce RTX™ 5060 Laptop GPU Video Memory 8GB GDDR7</body></html>',
    )
    const s = mismatch.doc.sources[0]
    assert.ok(s?.quarantine != null)
    assert.match(s.quarantine, /5060/)
    assert.equal(mismatch.doc.facts.length, 0)
    assert.throws(
      () => makeFact(u.lib, mismatch.doc, { source: s.id, quote: 'RTX', field: 'GPU', value: '5080' }),
      /隔离/,
    )
    await assert.rejects(u.ask(s.id), /隔离/)
    const source =
      '<html><body>Graphic Engine NVIDIA® GeForce RTX™ 5080 Video Memory 16GB GDDR7 Memory Interface 256-bit</body></html>'
    const r = await u.add('correct.html', source),
      last = r.doc.sources.at(-1)
    assert.ok(last != null)
    assert.equal(last.quarantine, '')
    assert.equal(r.doc.sources.length, 2)
    assert.ok(r.doc.facts.length >= 3)
    assert.ok(r.doc.facts.every((x) => x.status === 'candidate' && x.source === last.id))
    assert.equal(u.lib.get(last.hash).toString(), source)
    await u.add('dup.html', source)
    assert.equal(u.snap().doc.sources.length, 2)
    await u.act('scan', { source: last.id })
    assert.equal(u.snap().doc.facts.length, r.doc.facts.length)
    assert.throws(
      () => makeFact(u.lib, r.doc, { source: last.id, field: 'GPU', value: '42', quote: 'not on page' }),
      /原文/,
    )
  } finally {
    u.done()
  }
})
test('conflicting candidates require an explicit resolution; project revisions are monotonic and stale saves fail', async () => {
  const u = z()
  try {
    const a = await u.add('a.txt', '显存: 16 GB')
    const b = await u.add('b.txt', '显存: 12 GB', { origin: 'other' })
    const [x, y] = b.doc.facts
    assert.equal(a.doc.facts.length, 1)
    assert.ok(x != null)
    await u.act('resolve', { id: x.id, status: 'accepted' })
    assert.ok(u.snap().audit.issues.find((i) => i.code === 'openConflict'))
    assert.ok(y != null)
    await u.act('resolve', { id: y.id, status: 'accepted' })
    assert.ok(u.snap().audit.issues.find((i) => i.code === 'conflict'))
    await assert.rejects(u.act('resolve', { id: y.id, status: 'rejected' }), /依据/)
    await u.act('resolve', { id: y.id, status: 'rejected', reason: '参考版本范围不同' })
    assert.ok(!u.snap().audit.issues.find((i) => i.code === 'conflict' || i.code === 'openConflict'))
    const old = u.rev()
    await assert.rejects(u.act('identity', { rev: 1, identity: { name: 'stale' } }), { code: 'STALE' })
    assert.equal(u.rev(), old)
    const back = await u.act('restore', { from: a.rev })
    assert.equal(back.rev, old + 1)
    assert.equal(back.doc.sources.length, 1)
    assert.equal(u.lib.read(u.id, old).doc.sources.length, 2)
  } finally {
    u.done()
  }
})
test('SPD, NVMe and manufacturing exports are batch-specific and discard private fields before persistence', async () => {
  const a = Buffer.from('{"sn":"PRIVATE-value","mn":"example Drive","fr":"6.0","vid":83,"customer":"Me"}')
  const f = scrubReport('nvme', a)
  assert.deepEqual(f, { 控制器报告型号: 'example Drive', 固件版本: '6.0', 'PCI 厂商 ID': '83' })
  assert.deepEqual(
    scrubReport(
      'spd',
      Buffer.from(
        '<table><tr><td>DRAM Manufacturer</td><td>Name</td></tr><tr><td>Module Serial Number</td><td>PRIVATE</td></tr></table>',
      ),
    ),
    { 颗粒厂商: 'Name' },
  )
  assert.deepEqual(scrubReport('mp', Buffer.from('Controller: ABC\nFlash ID: 56 FF\n序列号: ___')), {
    主控: 'ABC',
    '闪存 ID': '56 FF',
  })
  assert.throws(() => scrubReport('mp', Buffer.from('Controller: A\nController: B')), {
    code: 'REPORT_CONFLICT',
  })
  const u = z()
  try {
    await assert.rejects(u.add('nvme.json', a), /报告/)
    const r = await u.add('nvme.json', a, {
      role: 'report',
      reportKind: 'nvme',
      owner: 'measurement',
      batch: 'sample1',
    })
    const s = r.doc.sources.at(-1)
    assert.ok(s != null)
    assert.ok(!u.lib.get(s.hash).toString().includes('PRIVATE'))
    assert.equal(u.lib.present(sha(a)), false)
    assert.ok(r.doc.facts.every((f) => f.status === 'candidate' && f.batch === 'sample1'))
    await assert.rejects(u.ask(s.id), /本机/)
    await assert.rejects(u.act('sourceInfo', { source: s.id, meta: { batch: 'all' } }), /批次/)
  } finally {
    u.done()
  }
})
test('direct download is limited to known public hosts; private access remains in the user browser', () => {
  assert.throws(() => sourceUrl('https://www.hnfix.vn/'), /不支持/)
  assert.throws(() => sourceUrl('https://rog.asus.com/x?token=example'), /令牌/)
  assert.throws(() => sourceUrl('http://rog.asus.com/'), /HTTPS/)
  assert.equal(sourceUrl('https://rog.asus.com/').hostname, 'rog.asus.com')
})
test('Codex text adapter only writes complete evidence-backed candidates into the correct project (offline mock)', async () => {
  const u = z()
  try {
    await u.add('other.txt', 'UNRELATED_PRIVATE_NOTE')
    const r = await u.add('one.txt', 'Review material. Type-A')
    assert.ok(r.target != null)
    await assert.rejects(u.ask(r.target, 'snippet', false), /明确选择/)
    await assert.rejects(u.ask(r.target, 'badQuote'), /原文/)
    await assert.rejects(u.ask(r.target, 'mixed'), /原文/)
    assert.equal(u.snap().doc.facts.length, 0)
    const result = await u.ask(r.target)
    const rec = result.doc.facts.at(-1)
    assert.ok(rec != null)
    assert.equal(rec.source, r.target)
    assert.equal(rec.status, 'candidate')
    assert.equal(rec.method, 'ai')
    assert.ok(rec.agent != null)
    assert.equal(rec.agent.model, 'gpt-6.3-astra')
    const cached = await u.ask(r.target, 'missing', false)
    assert.equal(cached.count, 0)
    assert.equal(cached.rev, result.rev)
  } finally {
    u.done()
  }
})
test('Codex image region remains tied to original raster and must stay inside bounds (offline mock)', async () => {
  const u = z()
  try {
    const bytes = await sharp({ create: { width: 480, height: 320, channels: 3, background: '#234650' } })
      .png()
      .toBuffer()
    const r = await u.add('chip.png', bytes, { role: 'teardown', owner: 'review', view: 'detail' })
    assert.ok(r.target != null)
    await assert.rejects(u.ask(r.target, 'textOnly'), /图像输入/)
    await assert.rejects(u.ask(r.target, 'badBox'), /区域/)
    const result = await u.ask(required(r.target)),
      f = result.doc.facts[0]
    assert.ok(f != null)
    assert.deepEqual(f.box, [38.4, 64, 153.6, 128])
    assert.equal(f.level, 'observed')
    assert.equal(f.status, 'candidate')
  } finally {
    u.done()
  }
})
test('model substitution, host actions, timeouts and malformed model replies abort intake (offline mock)', async () => {
  assert.deepEqual(await runAstra(null, options()), {
    requested: 'gpt-6.3-astra',
    available: true,
    image: true,
    billing: 'chatgpt',
  })
  assert.equal((await runAstra(null, options('apikey'))).billing, 'api')
  assert.equal((await runAstra(null, options('provider'))).billing, 'unknown')
  const ask = (mode: string) => runAstra({ prompt: 'Type-A' }, options(mode))
  for (const [mode, pattern] of [
    ['missing', /不可用/],
    ['rerouted', /只读临时线程/],
    ['tool', /工具/],
    ['switch', /更改/],
    ['malformed', /结构/],
    ['timeout', /超时/],
  ] as const)
    await assert.rejects(ask(mode), pattern)
})
