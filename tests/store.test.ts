import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFile, readFile, stat, readdir, unlink } from 'node:fs/promises'
import { ModelStore, inspect, readInstalled } from '@partscope/store'
import { projectLinks } from '@partscope/store'
import { idSchema, safePath, type Manifest } from '@partscope/contract'
import { revise, seal } from '@partscope/publisher'
import { sample, sandbox, bytes, read } from './fixture.ts'

test('an installed directory and a .psmodel have identical passive, version-scoped resources', async (t) => {
  const { root, store, close } = await sandbox()
  t.after(close)
  const src = await sample(root, { privateMedia: true })
  await store.install(src)
  const p = required(store.catalog().products[0])
  assert.equal(p.note, './models/specimen/1.0.0/sources.json')
  assert.deepEqual(p.ink, { source: './models/specimen/1.0.0/private/note.txt' })
  assert.equal('ink' in required(store.catalog('static').products[0]), false)
  assert(
    readInstalled(String(p.modelUrl), store.root).equals(await readFile(join(src, 'geometry/model.glb'))),
  )
  const file = join(root, 'published.psmodel')
  await writeFile(file, await bytes(await store.download('specimen')))
  const peer = new ModelStore(join(root, 'peer'))
  try {
    await peer.install(file)
    assert.deepEqual(peer.catalog('static').products, store.catalog('static').products)
    assert.equal(
      peer.files('specimen').files.some((f) => f.path.startsWith('private')),
      false,
    )
    assert.throws(() => peer.resolveFile('specimen', '1.0.0', 'private/note.txt'))
    assert.throws(() => peer.resolveFile('specimen', '1.0.0', '../index.sqlite'))
  } finally {
    peer.close()
  }
})
test('stage, switch, disable, restore and rollback survive reopening SQLite', async (t) => {
  const { root, store, close } = await sandbox()
  t.after(close)
  await store.install(await sample(root), { activate: false })
  assert.equal(store.catalog().products.length, 0)
  store.change('specimen', { action: 'enable' })
  const second = await sample(root, { version: '2.3.0' })
  await store.install(second, { activate: false })
  assert.equal(store.files('specimen').version, '1.0.0')
  assert.equal(required(store.inventory().items[0]).releases.length, 2)
  store.change('specimen', { action: 'switch', version: '2.3.0' })
  assert.equal(required(store.catalog().products[0]).name, 'Fixture 2.3.0')
  assert.throws(() => store.change('specimen', { action: 'disable', revision: 0 }), /已发生变化/)
  assert.throws(() => store.change('specimen', { action: 'switch', version: '9.0.0' }))
  await assert.rejects(store.install(second), /已安装/)
  store.change('specimen', { action: 'disable' })
  assert.throws(() => store.resolveFile('specimen', '2.3.0', 'geometry/model.glb'))
  assert.doesNotThrow(() => store.resolveFile('specimen', '2.3.0', 'preview.png'))
  store.change('specimen', { action: 'remove' })
  assert.throws(() => store.change('specimen', { action: 'enable' }))
  store.change('specimen', { action: 'restore' })
  store.change('specimen', { action: 'switch', version: '1.0.0' })
  const peer = new ModelStore(store.root)
  try {
    assert.equal(required(peer.catalog().products[0]).name, 'Fixture 1.0.0')
    assert.equal(peer.log(1)[0]?.previous, '2.3.0')
    assert.equal(peer.revision, 8)
  } finally {
    peer.close()
  }
})
test('failed upgrades preserve the pointer, skip lost writes, and clean staging directories', async (t) => {
  const { root, store, close } = await sandbox()
  t.after(close)
  await store.install(await sample(root))
  const peer = new ModelStore(store.root)
  try {
    const first = await sample(root, { version: '1.1.0' })
    const second = await sample(root, { version: '1.2.0' })
    const results = await Promise.allSettled([
      store.install(first, { revision: 1 }),
      peer.install(second, { revision: 1 }),
    ])
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
    assert.equal(peer.revision, 2)
  } finally {
    peer.close()
  }
  const previous = store.files('specimen')
  const candidate = await sample(root, { version: '1.3.0' })
  await unlink(join(candidate, 'sources.json'))
  await assert.rejects(store.install(candidate))
  await assert.rejects(store.install(await sample(root, { version: '1.4.0', scope: 'local' })), /范围/)
  assert.equal(store.revision, 2)
  assert.deepEqual(store.files('specimen'), previous)
  assert.deepEqual(await readdir(join(store.root, '.stage')), [])
})
test('a public snapshot can be built without any private images or local-only hardware', async (t) => {
  const { root, store, close } = await sandbox()
  t.after(close)
  await store.install(await sample(root, { privateMedia: true }))
  await store.install(await sample(root, { id: 'local-part', scope: 'local' }))
  const dir = join(root, 'site')
  await store.snapshot(dir)
  assert.deepEqual(
    (await read(dir, 'catalog.json')).products.map((p: { id: string }) => p.id),
    ['specimen'],
  )
  assert.equal(
    (await read(join(dir, 'specimen', '1.0.0'), 'product.json')).note,
    './models/specimen/1.0.0/sources.json',
  )
  await assert.rejects(stat(join(dir, 'specimen', '1.0.0', 'private')))
  await assert.rejects(stat(join(dir, 'local-part')))
  await assert.rejects(store.download('local-part'))
  const file = join(root, 'copy.psmodel')
  await writeFile(file, await bytes(await store.download('local-part', undefined, true)))
  assert.ok((await stat(file)).size > 100)
})
test('review-only patch is immutable and cannot overwrite a newer edition', async (t) => {
  const { root, store, close } = await sandbox()
  t.after(close)
  await store.install(await sample(root))
  const result = await revise(store, 'specimen', async (d) => {
    await d.json('product.json', { ...(await d.read('product.json')), note: 'Updated caption' })
  })
  assert.equal(result?.version, '1.0.1')
  assert.equal(required(store.catalog().products[0]).note, 'Updated caption')
  await assert.rejects(revise(store, 'specimen', async () => {}, '1.0.0'))
  await assert.rejects(
    revise(store, 'specimen', async (d) => {
      await d.json('product.json', {})
    }),
  )
  assert.equal(store.revision, 2)
  store.change('specimen', { action: 'switch', version: '1.0.0' })
  assert.equal(required(store.catalog().products[0]).note, './models/specimen/1.0.0/sources.json')
})
test('reject reserved paths, prototype keys, broken links and unsafe file types', async (t) => {
  const { root, store, close } = await sandbox()
  t.after(close)
  for (const id of [
    'live',
    'workshop',
    'packages',
    'constructor',
    '../bad',
    'com1',
    'nul',
    'a/b',
    'A B',
    'build',
  ])
    assert.equal(idSchema.safeParse(id).success, false)
  for (const file of [
    '../model.glb',
    '..\\a.json',
    'C:/bad.glb',
    'file.js',
    'file.svg',
    'sub//file.webp',
    'CON.glb',
    'a.json:run',
    'private/aux.txt',
  ])
    assert.equal(safePath(file), false)
  const src = await sample(root, { privateMedia: true }),
    m: Manifest = await read(src)
  const prototypeKey: unknown = JSON.parse('{"__proto__":{"x":1}}')
  for (const input of [
    'pkg:/private/note.txt',
    'pkg:/gone.glb',
    'javascript:alert(0)',
    './api/v1/session',
    'file:///etc/',
    'blob:temp',
    '/models/other/model.glb',
    prototypeKey,
  ])
    assert.throws(() => projectLinks(input, m))
  await writeFile(join(src, 'script.js'), 'bad')
  await assert.rejects(store.install(src), /不支持/)
  assert.equal(store.revision, 0)
})
test('ZIP handling rejects a traversal record, invalid stream and unlisted resources', async (t) => {
  const { root, store, close } = await sandbox()
  t.after(close)
  await store.install(await sample(root))
  const clean = await bytes(await store.download('specimen'))
  const corrupt = Buffer.from(clean.toString('latin1').replaceAll('sources.json', '../evil.json'), 'latin1')
  const file = join(root, 'bad.psmodel')
  for (const payload of [corrupt, Buffer.from('not a zip'), clean.subarray(0, 20)]) {
    await writeFile(file, payload)
    await assert.rejects(store.install(file), /压缩包|模型文件|目录/)
  }
  await assert.rejects(stat(join(root, 'evil.json')))
  assert.deepEqual(await readdir(join(store.root, '.stage')), [])
})
test('GLBs must be self-contained, compressed fit models readable, recipe fields bounded', async (t) => {
  const { root, close } = await sandbox()
  t.after(close)
  await assert.rejects(inspect(await sample(root, { uri: 'external.bin' })), /内嵌/)
  await assert.rejects(inspect(await sample(root, { badGzip: true })), /试装文件|试装模型/)
  await assert.rejects(inspect(await sample(root, { recipe: true })), /品类/)
  const src = await sample(root)
  const original = await readFile(join(src, 'manifest.json'), 'utf8')
  await writeFile(join(src, 'product.json'), '{}')
  await assert.rejects(seal(src, '2.0.0'))
  assert.equal(await readFile(join(src, 'manifest.json'), 'utf8'), original)
})
