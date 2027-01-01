import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'
import { publishDelivery, revise } from '@partscope/publisher'
import { ModelStore } from '@partscope/store'
import { bytes, read, sample, sandbox, triangle } from './fixture.ts'

const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const stamp = (p: Record<string, unknown>) => (p._bundle as Record<string, unknown>).geometrySha256

async function publish(store: ModelStore, root: string, type: 5 | 8) {
  const id = type === 5 ? 'trial-fan' : 'trial-tower'
  const src = await sample(root, { id })
  const info =
    type === 5
      ? { diameter: 120, thickness: 27 }
      : { sockets: ['AM5'], size: [120, 120, 150], contact: [0, 0, -70] }
  await publishDelivery(store, async (out) => {
    await out.add('nested/main.glb', triangle())
    await out.copy('cover.png', join(src, 'preview.png'))
    await out.copy('fit.glb.gz', join(src, 'geometry/fit.glb.gz'))
    return {
      version: '1.0.0',
      scope: 'public',
      order: 1,
      adapter: 'glb',
      cover: 'cover.png',
      geometry: 'nested/main.glb',
      fit: 'fit.glb.gz',
      product: {
        ...(await read(src, 'product.json')),
        id,
        type,
        _bundle: { geometrySha256: 'a'.repeat(64) },
      },
      rig: { name: id, info },
      sources: { links: ['https://example.org/fixture'] },
    }
  })
  return id
}

test('publication and static export bind a full GLB digest, independent of package fields and metadata', async (t) => {
  const { root, store, close } = await sandbox()
  t.after(close)
  const id = await publish(store, root, 5)
  await publish(store, root, 8)
  const expected = hash(triangle())
  const published = store.catalog().products
  assert.deepEqual(published.map(stamp), [expected, expected])
  assert.deepEqual(store.catalog('static').products.map(stamp), [expected, expected])
  const dest = join(root, 'static-models')
  await store.snapshot(dest)
  assert.deepEqual((await read(dest, 'catalog.json')).products.map(stamp), [expected, expected])
  await revise(store, id, async ({ read, json, manifest }) => {
    const assembly = await read(manifest.entries.assembly)
    const info = { ...(assembly.info as object), lead: { length: 400 } }
    await json(manifest.entries.assembly, { ...assembly, info })
  })
  assert.equal(store.files(id).version, '1.0.1')
  assert.equal(stamp(required(store.catalog().products[0])), expected)
  const archive = join(root, 'peer.psmodel')
  await writeFile(archive, await bytes(await store.download(id)))
  const peer = new ModelStore(join(root, 'peer'))
  try {
    await peer.install(archive)
    assert.equal(stamp(required(peer.catalog('static').products[0])), expected)
  } finally {
    peer.close()
  }
  const next = triangle()
  next.writeFloatLE(0.5, next.length - 24)
  await revise(store, id, async ({ put, manifest }) => {
    await put(manifest.entries.geometry, next)
  })
  assert.equal(stamp(required(store.catalog().products[0])), hash(next))
  assert.notEqual(hash(next), expected)
  // Replacing an installed model by a same-length GLB is caught on explicit
  // verification. Catalog reads still return the original, persisted digest.
  const m = store.files(id)
  await writeFile(join(store.location(m), m.entries.geometry), triangle())
  assert.equal(stamp(required(store.catalog().products[0])), hash(next))
  await assert.rejects(store.verify(id), /不一致/)
})

test('a fan receipt tracks both the recipe and its external casting', async (t) => {
  const { root, store, close } = await sandbox()
  t.after(close)
  for (const withCast of [false, true]) {
    const id = withCast ? 'moulded-fan' : 'plain-fan'
    const geometry = 'geometry/recipe.json'
    const cast = 'geometry/mould.json'
    const src = await sample(root, { id })
    await publishDelivery(store, async (out) => {
      if (withCast) await out.json(cast, { inset: 1 })
      await out.json(geometry, {
        engine: 'partscope/recipe@1',
        id,
        category: 'fan',
        stock: {},
        textures: {},
        inputs: {
          kind: 'fan',
          size: [120, 120],
          fan: { depth: 25 },
          ...(withCast ? { castingUrl: 'pkg:/' + cast } : {}),
        },
      })
      await out.copy('cover.png', join(src, 'preview.png'))
      return {
        version: '1.0.0',
        scope: 'public',
        order: 1,
        adapter: 'recipe',
        cover: 'cover.png',
        geometry,
        product: { ...(await read(src, 'product.json')), type: 5 },
        rig: { name: id, info: { diameter: 120, thickness: 25 } },
        sources: { links: ['https://example.org/fixture'] },
      }
    })
    const dir = store.location(store.files(id))
    const expected = hash(
      Buffer.from(
        JSON.stringify([
          hash(await readFile(join(dir, geometry))),
          withCast ? hash(await readFile(join(dir, cast))) : null,
        ]),
      ),
    )
    const live = () => stamp(required(store.catalog('static').products.find((p) => p.id === id)))
    assert.equal(live(), expected)
    if (withCast) {
      await revise(store, id, async ({ json }) => {
        await json(cast, { inset: 2 })
      })
      assert.notEqual(live(), expected)
    }
  }
})

test('pre-digest package records retain their verification, download and catalog contracts', async (t) => {
  const { root, store, close } = await sandbox()
  t.after(close)
  const id = await publish(store, root, 5)
  const row = required(store.db.prepare('SELECT data FROM packages WHERE id=?').get(id))
  const old: { product: { _bundle: { geometrySha256?: string } } } = JSON.parse(String(row.data))
  delete old.product._bundle.geometrySha256
  store.db.prepare('UPDATE packages SET data=? WHERE id=?').run(JSON.stringify(old), id)
  const revision = store.revision
  assert.equal(stamp(required(store.catalog().products[0])), undefined)
  assert.equal(stamp(required(store.catalog('static').products[0])), undefined)
  assert.equal((await store.verify(id)).version, '1.0.0')
  assert.ok((await bytes(await store.download(id))).length)
  await store.snapshot(join(root, 'old-library'))
  assert.equal(stamp(required(store.catalog().products[0])), undefined)
  assert.equal(store.revision, revision)
  const m = store.files(id)
  const source = join(store.location(m), m.entries.catalog)
  const text = await readFile(source, 'utf8')
  await writeFile(source, text.replace('Heat spreader', 'Test spreader'))
  await assert.rejects(store.verify(id), /不一致/)
})

test('unrelated product families retain their original catalog shape', async (t) => {
  const { root, store, close } = await sandbox()
  t.after(close)
  await store.install(await sample(root))
  assert.equal(stamp(required(store.catalog().products[0])), undefined)
})
