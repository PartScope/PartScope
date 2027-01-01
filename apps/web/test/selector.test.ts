import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { Manifest } from '@partscope/contract'
import { ModelStore } from '@partscope/store'

// Use an isolated installation so the test sees the real SQLite schema and decoder.
test('上架序号依据首次安装，升级回退不改次序，公开库无私有占位且保留图鉴顺序', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ps-selector-'))
  const store = new ModelStore(dir)
  const { db } = store
  try {
    function add(
      id: string,
      order: number,
      day: number,
      major = 1,
      scope: Manifest['scope'] = 'public',
      state = 'enabled',
    ) {
      const version = major + '.0.0'
      const entries = {
        catalog: 'catalog.json',
        geometry: 'model.glb',
        cover: 'cover.webp',
        sources: 'sources.json',
        assembly: 'assembly.json',
      }
      const manifest: Manifest = {
        schema: 'partscope/model@1',
        name: id,
        brand: 'Fixture',
        adapter: 'glb',
        category: 'board',
        order,
        id,
        version,
        scope,
        entries,
        files: Object.values(entries).map((path) => ({ path, bytes: 1 })),
      }
      const data = JSON.stringify({ manifest, product: { id }, privateExtras: {}, size: 5 })
      db.prepare('INSERT INTO packages(id,version,category,data,scope,installed) VALUES(?,?,?,?,?,?)').run(
        id,
        version,
        manifest.category,
        data,
        scope,
        '2026-05-0' + day,
      )
      db.prepare('INSERT OR REPLACE INTO active(id,version,state) VALUES(?,?,?)').run(id, version, state)
    }
    add('alpha', 3, 1)
    add('local', 5, 2, 1, 'local')
    add('disabled', 4, 3, 1, 'public', 'disabled')
    add('beta', 1, 4)
    add('gamma', 2, 5)
    add('alpha', 3, 6, 2)
    const expect = [
      { id: 'beta', installOrder: 2 },
      { id: 'gamma', installOrder: 3 },
      { id: 'alpha', installOrder: 1 },
    ]
    assert.deepEqual(store.catalog('static').products, expect)
    assert.deepEqual(
      store.catalog('studio').products.map((p) => [p.id, p.installOrder]),
      [
        ['beta', 3],
        ['gamma', 4],
        ['alpha', 1],
        ['local', 2],
      ],
    )
    db.exec("UPDATE active SET version='1.0.0' WHERE id='alpha'")
    assert.deepEqual(store.catalog('static').products, expect)
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
