import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { ModelStore } from '@partscope/store'

// A private in-memory catalog exercises the actual reader without touching
// the installed library or switching a live model.
test('上架序号依据首次安装，升级回退不改次序，公开库无私有占位且保留图鉴顺序', () => {
  const db = new DatabaseSync(':memory:')
  const store = Object.assign(Object.create(ModelStore.prototype), { db })
  try {
    db.exec(
      'CREATE TABLE packages(id, version, data, scope, installed); CREATE TABLE active(id PRIMARY KEY, version, state); CREATE TABLE changes(revision)',
    )
    function add(id, order, day, version = 1, scope = 'public', state = 'enabled') {
      const data = JSON.stringify({
        manifest: { category: 'board', order, id },
        product: { id },
        privateExtras: {},
      })
      db.prepare('INSERT INTO packages VALUES(?,?,?,?,?)').run(id, version, data, scope, '2026-05-0' + day)
      db.prepare('INSERT OR REPLACE INTO active VALUES(?,?,?)').run(id, version, state)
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
    db.exec("UPDATE active SET version=1 WHERE id='alpha'")
    assert.deepEqual(store.catalog('static').products, expect)
  } finally {
    store.close()
  }
})
