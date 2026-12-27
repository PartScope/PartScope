import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import {
  getObject,
  loadEnglishText,
  loadRegistry,
  projectObjects,
  registryURL,
} from '@partscope/renderer/remote'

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
    tags: ['双滚珠轴承'],
    specs: [],
    _bundle: { scope: 'public', version: '1.0.0' },
  }
  const metadata = gzipSync(Buffer.from(JSON.stringify([item])))
  const details = object(metadata, '.psgz')
  const translations = gzipSync(
    Buffer.from(
      JSON.stringify([
        ['双滚珠轴承', 'Dual ball bearing'],
        ['外部标签', 'Absent from this catalog'],
      ]),
    ),
  )
  const en = object(translations, '.psgz')
  const duplicate = gzipSync(
    Buffer.from(
      JSON.stringify([
        ['双滚珠轴承', 'First'],
        ['双滚珠轴承', 'Second'],
      ]),
    ),
  )
  const invalid = object(duplicate, '.psgz')
  let textRequests = 0
  const index = {
    api: 1,
    schema: 'partscope/registry@1',
    revision: 1,
    details,
    locales: { en },
    sizes: { [details]: metadata.length, [model]: geometry.length, [en]: translations.length },
    entries: [{ id: 'test', version: '1.0.0', resources: [model] }],
  }
  let count = 0,
    tampered = false
  const server = createServer((req, res) => {
    if (req.url === '/v1/catalog.json') res.end(JSON.stringify(index))
    else if (req.url === '/v1/' + details.slice(2)) res.end(metadata)
    else if (req.url === '/v1/' + en.slice(2)) {
      textRequests++
      res.end(tampered ? 'altered' : translations)
    } else if (req.url === '/v1/' + invalid.slice(2)) res.end(duplicate)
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
  assert.equal(textRequests, 0)
  const asset = catalog.englishText
  assert.ok(asset)
  assert.equal(asset.url, new URL(en, base).href)
  const copy = await loadEnglishText(asset, undefined, catalog.products)
  assert.deepEqual([...copy], [['双滚珠轴承', 'Dual ball bearing']])
  assert.equal(textRequests, 1)
  assert.equal(count, 0)
  await assert.rejects(
    loadEnglishText({ ...asset, size: asset.size - 1 }, undefined, catalog.products),
    /size mismatch/,
  )
  await assert.rejects(
    loadEnglishText({ ...asset, size: 6 * 1024 * 1024 }, undefined, catalog.products),
    /reference/,
  )
  await assert.rejects(
    loadEnglishText(
      { url: new URL(invalid, base).href, size: duplicate.length },
      undefined,
      catalog.products,
    ),
    /entry/,
  )
  for (const bad of ['https://example.invalid/' + en, model, details, '']) {
    index.locales.en = bad
    assert.equal((await loadRegistry(base)).englishText, undefined)
  }
  index.locales.en = en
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
  await assert.rejects(loadEnglishText(asset, undefined, catalog.products), /校验/)
  await assert.rejects(getObject(url), /校验/)
  index.entries[0]!.resources = []
  await assert.rejects(loadRegistry(base), /外部依赖/)
  index.entries[0]!.resources = [model]
  index.entries[0]!.version = '1.0.1'
  await assert.rejects(loadRegistry(base), /与清单不一致/)
  index.sizes[details] = metadata.length - 1
  await assert.rejects(loadRegistry(base), /长度不符/)
})
