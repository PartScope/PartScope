// Optional integration check against an actual, already reviewed station.
// Does not stage a production preview, write a verdict, or touch the real index.
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'
import { inspect } from '../apps/workshop/tools/ps/inspect.ts'
import { release } from '../apps/workshop/tools/ps/release.ts'
import { ModelStore, projectRoot, readInstalled } from '@partscope/store'
import { getSlot } from '../apps/workshop/tools/ps/common.ts'
const item = getSlot(process.argv[2] || 13)
const temp = await mkdtemp(join(tmpdir(), 'ps-release-'))
const production = new ModelStore(),
  test = new ModelStore(temp)
const spa = join(projectRoot, 'apps/web/dist/index.html')
try {
  const before = (await stat(spa)).mtimeMs
  const target = await inspect(join(item.path, 'product.json'))
  assert.equal(target.result.ok, true, JSON.stringify([...target.result.errors, ...target.result.findings]))
  for (const id of [...(item.category === 'chassis' ? ['mpg-z890i-edge-ti-wifi'] : []), item.id]) {
    await test.install(production.location(production.files(id)))
  }
  const old = test.files(item.id)
  const entry = await release(target, { store: test })
  assert.equal((await stat(spa)).mtimeMs, before)
  assert.notEqual(old.version, entry.version)
  const current = await test.verify(item.id)
  const json: { data: { components: unknown[] } } = JSON.parse(
    readInstalled(entry.viewerUrl, temp).toString('utf8'),
  )
  assert.equal(json.data.components.length, target.p.components.length)
  assert(readInstalled(entry.modelUrl, temp).equals(target.bytes))
  test.change(item.id, { action: 'switch', version: old.version })
  assert.equal(test.files(item.id).version, old.version)
  console.log({
    id: item.id,
    previous: old.version,
    candidate: current.version,
    thumbnail: target.result.thumbnail,
    parts: json.data.components.length,
    materials: target.result.materials,
    fit: target.result.fit?.triangles,
    paired: target.result.chassisPairs,
    microscopy: target.result.microscopy,
    warning: target.result.warnings.filter((s) => /影棚|配合检查|装机台|显微图/.test(s)),
    rollback: true,
    webUnchanged: true,
  })
} finally {
  production.close()
  test.close()
  await rm(temp, { recursive: true, force: true })
}
