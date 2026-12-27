import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { getObject, loadRegistry, projectObjects, registryURL } from '@partscope/renderer/remote'

const object = (bytes: Uint8Array, suffix: string) =>
  './objects/' + createHash('sha256').update(bytes).digest('hex') + suffix
test('registry URL and object names reject arbitrary protocols, paths and reserved metadata', () => {
  for (const url of [
    'http://example.com/catalog.json',
    'https://user@example.com/catalog.json',
    'https://x/catalog.json?token=foo',
    'file:///catalog.json',
  ])
    assert.throws(() => registryURL(url))
  const base = 'https://models.example.org/hw/catalog.json'
  assert.equal(registryURL(base), base)
  for (const value of [
    '"./objects/../a"',
    '"./objects/a.glb"',
    '"data:image/jpeg,0"',
    '{"__proto__":1}',
    '"file:///tmp"',
  ])
    assert.throws(() => projectObjects(Buffer.from(value), base))
})

test('the registry fetches metadata only and shares a verified model until the last consumer cancels', async (t) => {
  const geometry = Buffer.from('geometry')
  const model = object(geometry, '.psbr')
  const item = {
    id: 'test',
    modelUrl: model,
    parts: [],
    tags: [],
    specs: [],
    _bundle: { scope: 'public', version: '1.0.0' },
  }
  const metadata = gzipSync(Buffer.from(JSON.stringify([item])))
  const details = object(metadata, '.psgz')
  const index = {
    api: 1,
    schema: 'partscope/registry@1',
    revision: 1,
    details,
    sizes: { [details]: metadata.length, [model]: geometry.length },
    entries: [{ id: 'test', version: '1.0.0', resources: [model] }],
  }
  let count = 0,
    tampered = false
  const server = createServer((req, res) => {
    if (req.url === '/v1/catalog.json') res.end(JSON.stringify(index))
    else if (req.url === '/v1/' + details.slice(2)) res.end(metadata)
    else if (req.url === '/v1/' + model.slice(2)) {
      count++
      setTimeout(() => res.end(tampered ? 'broken' : geometry), 15)
    } else res.writeHead(404).end()
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const base = 'http://127.0.0.1:' + address.port + '/v1/catalog.json'
  const catalog = await loadRegistry(base)
  assert.equal(count, 0)
  assert.equal(catalog.products.length, 1)
  const url = new URL(model, base).href
  assert.equal(catalog.products[0]?.modelUrl, url)
  const a = new AbortController()
  const p = getObject(url, a.signal)
  const q = getObject(url)
  a.abort()
  await assert.rejects(p, { name: 'AbortError' })
  assert.deepEqual(Buffer.from(await q), geometry)
  assert.equal(count, 1)
  tampered = true
  await assert.rejects(getObject(url), /校验/)
  index.entries[0]!.resources = []
  await assert.rejects(loadRegistry(base), /外部依赖/)
  index.entries[0]!.resources = [model]
  index.entries[0]!.version = '1.0.1'
  await assert.rejects(loadRegistry(base), /与清单不一致/)
  index.sizes[details] = metadata.length - 1
  await assert.rejects(loadRegistry(base), /长度不符/)
})
