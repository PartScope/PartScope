import { z } from 'zod'
import type { Demo } from './support.ts'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { sha, hash, now } from '../engine/util.ts'
import { Library } from '../engine/library.ts'
import { inspectModel, assessModel, readHeader } from '../engine/glb.ts'
import {
  product,
  publish,
  releaseInfo,
  verifyVersion,
  releaseBlob,
  buildZip,
  switchVersion,
  sanitizedGLB,
} from '../engine/publish.ts'
import { orderPack, makeOrder } from '../engine/workorder.ts'
import { backup, recover, verifyAll } from '../engine/archive.ts'
import { temporary, demo, unitReview, trueChecklist, clone, reference } from './support.ts'
import { boot } from '../server.ts'
const decode = (x?: Uint8Array): unknown => JSON.parse(Buffer.from(required(x)).toString())
const op = (d: Demo, v = '1.0.0') => publish(d.lib, d.id, { rev: d.snap().rev, version: v })
function changeHeader(bytes: Buffer, alter: (header: ReturnType<typeof readHeader>['desc']) => void) {
  const { desc, bin } = readHeader(bytes)
  alter(desc)
  const data = Buffer.from(JSON.stringify(desc)),
    pad = (4 - (data.length % 4)) % 4,
    newBin = 28 + data.length + pad
  const out = Buffer.alloc(newBin + bytes.length - bin, 32)
  bytes.copy(out, 0, 0, 20)
  out.writeUInt32LE(out.length, 8)
  out.writeUInt32LE(data.length + pad, 12)
  data.copy(out, 20)
  bytes.copy(out, newBin - 8, bin - 8)
  return out
}
test('GLB checks measure actual vertex bounds and reject guides, extra nodes, missing normals and wrong units', async () => {
  const u = await demo()
  try {
    assert.ok(u.doc.model != null)
    const bytes = u.lib.get(u.doc.model.hash),
      meta = await inspectModel(bytes),
      a = assessModel(u.doc, meta)
    assert.equal(a.errors.length, 0)
    assert.equal(Object.keys(a.mapped).length, 18)
    const guide = changeHeader(bytes, (g) => {
      required(g.nodes?.[0]).extras = { partscopeGuide: true }
    })
    await assert.rejects(inspectModel(guide), /参考框/)
    await assert.rejects(
      inspectModel(
        changeHeader(bytes, (g) => {
          g.images = [{ uri: 'other.png' }]
        }),
      ),
      /外部纹理/,
    )
    await assert.rejects(inspectModel(bytes.subarray(0, 31)), /GLB/)
    const altered = clone(meta)
    altered.normalMissing = 1
    altered.noPBR = 1
    altered.size[0] = 880
    altered.center[2] = 10
    required(altered.meshNodes[0]).chain = []
    const errors = assessModel(u.doc, altered).errors
    for (const key of ['normal', 'material', 'dimensions', 'center', 'unmapped'])
      assert.ok(
        errors.some((e) => e.code === key),
        key,
      )
    const badloc = clone(u.doc)
    required(badloc.bom.parts.find((x) => x.id === 'U2')).x += 4
    assert.ok(assessModel(badloc, meta).errors.some((e) => e.code === 'node_center'))
    const secret = changeHeader(bytes, (g) => {
      g.asset.extras = { author: 'PRIVATE_TEST' }
      required(g.nodes?.[2]).name = 'PRIVATE_TEST'
      required(g.materials?.[0]).extras = { memo: 'PRIVATE_TEST' }
    })
    const clean = sanitizedGLB(secret, a.mapped)
    assert.ok(!clean.includes(Buffer.from('PRIVATE_TEST')))
    assert.equal(assessModel(u.doc, await inspectModel(clean)).errors.length, 0)
  } finally {
    u.dispose()
  }
})
test('private work order includes the matching pad table only while bound; references never enter JSON for the public site', async () => {
  const u = await demo()
  try {
    const f = unzipSync(orderPack(u.lib, u.id))
    assert.ok(f['partscope.py'] && f['parts.csv'] && f['README.md'])
    const data = z
      .object({
        draft: z.boolean(),
        sandbox: z.boolean(),
        parts: z.array(z.object({ pads: z.array(z.unknown()).optional() })),
      })
      .parse(decode(f['work-order.json']))
    assert.equal(data.draft, false)
    assert.equal(data.sandbox, true)
    assert.equal(data.parts.flatMap((p) => p.pads || []).length, 128)
    const p = product(u.doc, '1.0.0')
    for (const id of ['sources', 'align', 'facts', 'board', 'approval', 'links', 'comparisons', 'batch'])
      assert.equal(id in p, false)
    for (const row of p.components)
      for (const field of ['pads', 'repeat', 'proof', 'detail', 'sourceBox'])
        assert.equal(field in row, false)
    const alter = clone(u.doc)
    required(alter.bom.parts[0]).description = 'C:\\Users\\example\\photo.png'
    assert.throws(() => product(alter, '1.0.1'), /私有标识/)
    await u.edit('board', { mode: 'absent', note: '演练取消绑定' })
    const order = makeOrder(u.lib, u.id)
    assert.ok(order.draft)
    assert.equal(order.parts.filter((p) => p.pads).length, 0)
  } finally {
    u.dispose()
  }
})
test('versioning verifies content, eight references, signature and package integrity, then retires stale approvals', async () => {
  const u = await demo(),
    scratch = temporary('archive')
  try {
    const { lib, id } = u
    await assert.rejects(op(u), { code: 'BLOCKED' })
    const s = reference(u.doc, 'front')
    assert.ok(s != null)
    await assert.rejects(u.edit('compare', { view: 'back', source: s.id }), /视角/)
    await assert.rejects(u.edit('compare', { view: 'front', source: s.id, digest: 'wrong' }), {
      code: 'STALE',
    })
    const a = await unitReview(u)
    assert.equal(a.audit.canSign, true)
    assert.equal(a.audit.ready, false)
    const sign = {
      checklist: trueChecklist(),
      digest: a.audit.stamp,
      by: 'PRIVATE_TEST',
      note: 'test-only receipt',
    }
    await assert.rejects(u.edit('sign', { ...sign, checklist: {} }), /逐项/)
    await assert.rejects(u.edit('sign', { ...sign, digest: 'outdated' }), { code: 'STALE' })
    await u.edit('sign', sign)
    assert.ok(u.snap().audit.ready)
    const v = await op(u)
    assert.equal(v.version, '1.0.0')
    assert.ok(v.bytes > 1000000)
    const checked = verifyVersion(lib, id, v.version)
    assert.equal(checked.digest, v.digest)
    assert.throws(() => switchVersion(lib, id, { version: v.version, expected: '' }), /校验项目/)
    await assert.rejects(op(u), { code: 'EXISTS' })
    await assert.rejects(op(u, '011.0.1'), /三段/)
    const contents = unzipSync(buildZip(lib, id, v.version))
    const manifest = z
      .object({ files: z.record(z.string(), z.object({ sha256: z.string() })) })
      .parse(decode(contents['checksums.json']))
    assert.equal(checked.count, Object.keys(contents).length - 1)
    for (const [file, r] of Object.entries(manifest.files))
      assert.equal(sha(required(contents[file])), r.sha256)
    for (const key of [
      'index.html',
      'product.json',
      'model.glb',
      'world/studio.hdr',
      'README.txt',
      'THIRD_PARTY.txt',
      'sw.js',
      'app.webmanifest',
    ])
      assert.ok(contents[key])
    assert.deepEqual(
      Object.keys(contents)
        .filter((k) => k.endsWith('.png'))
        .sort(),
      ['icon-192.png', 'icon-512.png'],
    )
    assert.equal(
      Object.keys(contents).some((k) => k.match(/sqlite|\.cad$|\.pdf$|work-order|\.py$|\.csv$/)),
      false,
    )
    const app = z
      .object({ scope: z.string(), start_url: z.string(), icons: z.array(z.object({ src: z.string() })) })
      .parse(decode(contents['app.webmanifest']))
    assert.equal(app.scope, './')
    assert.equal(app.start_url, './')
    assert.deepEqual(
      app.icons.map((x) => x.src),
      ['icon-192.png', 'icon-512.png'],
    )
    assert.doesNotMatch(
      Buffer.from(required(contents['sw.js'])).toString(),
      /\/api\/|\/manual\/|\.sqlite|\.cad\b|\/objects\//,
    )
    assert.equal(
      Object.values(contents).some((buf) => Buffer.from(buf).includes(Buffer.from('PRIVATE_TEST'))),
      false,
    )
    const entry = z
      .object({ sandbox: z.boolean(), components: z.array(z.unknown()) })
      .parse(decode(contents['product.json']))
    assert.equal(entry.sandbox, true)
    assert.equal(entry.components.length, 18)
    const publicMeta = await inspectModel(Buffer.from(required(contents['model.glb'])))
    assert.equal(assessModel(u.doc, publicMeta).errors.length, 0)
    const artifact = releaseInfo(lib, id, v.version),
      digest = required(artifact.manifest.files['model.glb']).sha256
    await u.edit('identity', { identity: { dimensionNote: '更正测量记录' } })
    assert.equal(u.snap().audit.ready, false)
    assert.equal(u.snap().audit.issues.filter((x) => x.code === 'stale').length, 8)
    await assert.rejects(op(u, '1.0.1'), { code: 'BLOCKED' })
    assert.equal(sha(releaseBlob(lib, id, v.version, 'model.glb')), digest)
    const before = verifyAll(lib)
    const stored = backup(lib, join(scratch.dir, 'snapshot'))
    assert.equal(stored.releases, 1)
    assert.equal(stored.objects, before.objects)
    const copy = recover(stored.path, join(scratch.dir, 'replica')),
      replica = new Library(copy.path)
    try {
      assert.deepEqual(verifyAll(replica), before)
      assert.equal(replica.read(id).digest, u.snap().digest)
      assert.equal(verifyVersion(replica, id, v.version).digest, v.digest)
    } finally {
      replica.close()
    }
    assert.throws(() => recover(stored.path, copy.path), /新目录/)
    writeFileSync(join(stored.path, 'objects', digest.slice(0, 2), digest), 'broken data')
    assert.throws(() => recover(stored.path, join(scratch.dir, 'altered')), /备份对象/)
    writeFileSync(lib.path(digest), 'broken')
    assert.throws(() => verifyVersion(lib, id, v.version), { code: 'CORRUPT' })
    assert.throws(() => verifyAll(lib), { code: 'CORRUPT' })
  } finally {
    u.dispose()
    scratch.dispose()
  }
})
test('atomic active pointer and explicit rollback use immutable prebuilt test entries', () => {
  const t = temporary(),
    lib = new Library(t.dir)
  try {
    const id = 'test-pointer'
    for (const version of ['1.0.0', '1.0.1']) {
      const data = Buffer.from('test only ' + version)
      const manifest = {
        schema: 1,
        id,
        version,
        sandbox: false,
        at: now(),
        files: { 'test.txt': { sha256: lib.put(data), bytes: data.length } },
      }
      lib.db
        .prepare('INSERT INTO releases VALUES(?,?,?,?,?,?)')
        .run(id, version, manifest.at, 1, hash(manifest), JSON.stringify(manifest))
    }
    assert.equal(switchVersion(lib, id, { version: '1.0.0', expected: '' }).version, '1.0.0')
    assert.throws(() => switchVersion(lib, id, { version: '1.0.1', expected: '' }), { code: 'STALE' })
    switchVersion(lib, id, { version: '1.0.1', expected: '1.0.0' })
    assert.equal(switchVersion(lib, id, { version: '1.0.0', expected: '1.0.1' }).previous, '1.0.1')
    assert.equal(required(lib.listVersions(id).active).version, '1.0.0')
  } finally {
    lib.close()
    t.dispose()
  }
})
test('loopback API enforces local writes, active revision, duplicate handling and document lookup', async () => {
  const t = temporary('server'),
    sr = await boot({ port: 0, dir: t.dir, loadExamples: false })
  try {
    const base = sr.url + '/api/',
      get = async (path: string): Promise<unknown> => fetch(base + path).then((r) => r.json())
    const { token, projects } = z
      .object({ token: z.string(), projects: z.array(z.unknown()) })
      .parse(await get('bootstrap'))
    assert.equal(projects.length, 0)
    const post = (path: string, p = {}, key = token) =>
      fetch(base + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'X-PS-Key': key },
        body: JSON.stringify(p),
      })
    const req = { id: 'test', category: 'gpu', identity: { name: 'API specimen' } }
    assert.equal((await post('projects', req, '')).status, 403)
    const fresh = await post('projects', req)
    assert.equal(fresh.status, 200)
    assert.equal(z.object({ rev: z.number() }).parse(await fresh.json()).rev, 1)
    assert.equal((await post('projects', req)).status, 409)
    const meta = Buffer.from(
      JSON.stringify({ rev: 1, meta: { filename: 'doc.txt', role: 'spec', owner: 'maker', origin: 'test' } }),
    )
    const len = Buffer.alloc(4)
    len.writeUInt32LE(meta.length)
    const uploaded = await fetch(base + 'projects/test/source', {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', 'X-PS-Key': token },
      body: Buffer.concat([len, meta, Buffer.from('Capacity equals 3.1TB\n型号: Model1')]),
    })
    assert.equal(uploaded.status, 200)
    const saved = z.object({ target: z.string(), rev: z.number() }).parse(await uploaded.json()),
      path = 'projects/test/source/' + saved.target
    assert.equal(saved.rev, 2)
    assert.equal(
      required(z.array(z.object({ page: z.number() })).parse(await get(path + '/search?q=3.1TB'))[0]).page,
      1,
    )
    assert.equal((await post('projects/test/identity', { rev: 1, identity: { name: 'late' } })).status, 409)
    assert.equal(z.array(z.unknown()).parse(await get('projects/test/history')).length, 2)
    assert.equal(
      z.object({ projects: z.number() }).parse(await post('check').then((r) => r.json())).projects,
      1,
    )
    assert.equal(
      (await fetch(base + 'projects/test', { headers: { Origin: 'https://example.org' } })).status,
      403,
    )
  } finally {
    await sr.close()
    t.dispose()
  }
})
