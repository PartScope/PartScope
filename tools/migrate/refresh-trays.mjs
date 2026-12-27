// Recalculate the tray checks against the active board revisions, write
// only to a staged inspection package. The caller supplies the case kit.
import { ModelStore } from '@partscope/store'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pairClearance, surveySide } from '../../apps/workshop/tools/ps/pair-clearance.mjs'
import { registerStandoffs } from '../../packages/fit/src/board-posts.js'
import { boardOrigin } from '@partscope/fit/case-fit'
import assert from 'node:assert/strict'

const folder = resolve(process.argv[2]),
  ids = process.argv.slice(3)
const db = new ModelStore()
const read = (f) => JSON.parse(readFileSync(f, 'utf8'))
try {
  assert.ok(ids.length)
  for (const id of ids) {
    const from = (key) => join(folder, id, key + '.json')
    const write = (key, data) => writeFileSync(from(key), JSON.stringify(data, null, 2) + '\n')
    const checks = read(from('checks')),
      m = db.files(id, checks.version)
    assert.ok(m?.category === 'chassis' && id === checks.id)
    const get = (key) =>
      checks.updates.includes(key) ? read(from(key)) : read(join(db.location(m), m.entries[key]))
    const viewer = get('viewer'),
      catalog = get('catalog'),
      rig = get('assembly')
    const file = readFileSync(join(folder, id, 'product.glb'))
    const kit = read(from('mount-kit'))
    if (kit.posts) {
      const owners = new Set(viewer.data.components.map((c) => c.id))
      for (const p of kit.posts) assert.ok(owners.has(p.id), p.id)
      for (const h of [catalog.chassis, viewer.chassis, rig.info]) {
        Object.assign(h.mounts.board, {
          posts: kit.posts,
          ...(kit.postTemplate ? { postTemplate: kit.postTemplate } : {}),
        })
      }
      const h = catalog.chassis
      for (const board of db
        .catalog()
        .products.filter((p) => p.type === 0 && h.formats.includes(p.rig?.info.shape))) {
        const info = board.rig.info
        const out = registerStandoffs(h.mounts.board, info.mount, boardOrigin(h, info))
        assert.ok(out?.ok && out?.points?.length === info.mount.holes.length, board.id)
        console.log(board.id, out.seats.join('/'), out.worst.toFixed(4))
      }
    }
    const warnings = []
    catalog.trayChecks = await pairClearance(catalog.chassis, file, { store: db }, warnings)
    catalog.sideChecks = await surveySide(catalog.chassis, file, viewer.data.components)
    assert.deepEqual(warnings, [])
    for (const [key, entry] of Object.entries({ catalog, viewer, assembly: rig })) {
      checks.baseSha[key] = createHash('sha256')
        .update(readFileSync(join(db.location(m), m.entries[key])))
        .digest('hex')
      if (!checks.updates.includes(key)) checks.updates.push(key)
      write(key, entry)
    }
    if (kit.note && !checks.note.includes(kit.note)) checks.note += kit.note
    write('checks', checks)
    console.log(id, Object.keys(catalog.trayChecks), Object.keys(catalog.sideChecks))
  }
} finally {
  db.close()
}
