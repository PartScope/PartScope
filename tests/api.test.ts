import { required } from './assertions.ts'
import test from 'node:test'
import type { Manifest } from '@partscope/contract'
import type { Catalog } from '@partscope/contract/client'
import assert from 'node:assert/strict'
import { sandbox, sample, bytes } from './fixture.ts'
import { createApp } from '../apps/api/src/app.ts'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { ModelStore } from '@partscope/store'

test('API v1 streams an actual .psmodel and publishes changes without rebuilding the web app', async (t) => {
  const { store, root, close } = await sandbox()
  const app = await createApp({ store })
  t.after(async () => {
    await app.close()
    await close()
  })
  const source = new ModelStore(join(root, 'source'))
  const raw = await (async () => {
    try {
      await source.install(await sample(root, { privateMedia: true }))
      return await bytes(await source.download('specimen'))
    } finally {
      source.close()
    }
  })()
  const { token } = (await app.inject('/api/v1/session')).json<{ token: string }>()
  const headers = { 'x-partscope-session': token, 'content-type': 'application/octet-stream' }
  const before = (await app.inject('/models/catalog.json')).json<Catalog>()
  assert.equal(before.products.length, 0)
  const install = await app.inject({
    method: 'POST',
    url: '/api/v1/packages?revision=0',
    headers,
    payload: raw,
  })
  assert.equal(install.statusCode, 201, install.body)
  assert.equal(install.json().revision, 1)
  const catalog = (await app.inject('/models/catalog.json')).json<Catalog>()
  assert.equal(catalog.products.length, 1)
  const product = required(catalog.products[0])
  assert.ok(typeof product.modelUrl === 'string')
  assert(!product.ink)
  const u = product.modelUrl.slice(1)
  const asset = await app.inject(u)
  assert.equal(asset.statusCode, 200)
  assert.equal(asset.headers['content-type'], 'model/gltf-binary')
  assert.equal(asset.rawPayload.toString('ascii', 0, 4), 'glTF')
  const base = '/api/v1/packages/specimen'
  const manifest = (await app.inject(base + '/1.0.0/manifest')).json<Manifest>()
  assert.equal(manifest.entries.geometry, 'geometry/model.glb')
  const doc = await app.inject('/models/specimen/1.0.0/product.json')
  assert.equal(doc.json().note, './models/specimen/1.0.0/sources.json')
  const download = await app.inject(base + '/1.0.0/download')
  assert.match(String(download.headers['content-disposition']), /specimen-1\.0\.0.psmodel/)
  await writeFile(join(root, 'test.psmodel'), download.rawPayload)
  assert.equal(download.rawPayload.toString('ascii', 0, 2), 'PK')
  assert.equal(
    (
      await app.inject({
        method: 'POST',
        url: '/api/v1/packages?revision=1',
        headers,
        payload: download.rawPayload,
      })
    ).statusCode,
    409,
  )
  const action = (action: string, revision: number) =>
    app.inject({
      method: 'POST',
      url: base + '/actions',
      headers: { 'x-partscope-session': token },
      payload: { action, revision },
    })
  assert.equal((await action('disable', 0)).statusCode, 409)
  assert.equal((await action('disable', 1)).statusCode, 200)
  assert.equal((await app.inject('/api/v1/revision')).json().revision, 2)
  assert.equal((await app.inject(u)).statusCode, 404)
  assert.equal((await app.inject('/models/catalog.json')).json<Catalog>().products.length, 0)
  assert.equal((await action('enable', 2)).statusCode, 200)
  assert.equal((await app.inject('/api/v1/catalog')).json().products[0].id, 'specimen')
  assert.equal((await app.inject('/api/v1/changes')).json().length, 3)
})
test('management is loopback only, rejects unrelated origins and wrong sessions', async (t) => {
  const { store, root, close } = await sandbox()
  const app = await createApp({ store })
  t.after(async () => {
    await app.close()
    await close()
  })
  await store.install(await sample(root))
  for (const headers of [
    { origin: 'https://example.org' },
    { host: 'example.org' },
    { 'sec-fetch-site': 'cross-site' },
  ]) {
    const response = await app.inject({ url: '/api/v1/session', headers })
    assert.equal(response.statusCode, 403)
  }
  const r = await app.inject({
    method: 'POST',
    url: '/api/v1/packages/specimen/actions',
    payload: { action: 'remove' },
  })
  assert.equal(r.statusCode, 403)
  assert.equal(store.revision, 1)
  assert.equal((await app.inject('/models/specimen/1.0.0/other.txt')).statusCode, 404)
  assert.equal((await app.inject('/models/specimen/1.0.0/%2e%2e%2findex.sqlite')).statusCode, 404)
  const { token } = (await app.inject('/api/v1/session')).json<{ token: string }>()
  const upload = await app.inject({
    method: 'POST',
    url: '/api/v1/packages',
    headers: { 'x-partscope-session': token, 'content-type': 'application/octet-stream' },
    payload: Buffer.from('not a package'),
  })
  assert.equal(upload.statusCode, 422)
  assert.equal((await app.inject('/api/v1/packages')).json().items.length, 1)
  assert.equal((await app.inject('/api/v1/health')).json().service, 'partscope')
  assert.equal(
    (await app.inject('/api/v1/manifest.schema.json')).json().properties.schema.const,
    'partscope/model@1',
  )
})
