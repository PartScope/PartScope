// SPDX-License-Identifier: AGPL-3.0-only
// A local D1-compatible adapter, for tests and the loopback community preview only.
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import type { Store, Statement, Binding } from '../apps/community/store.ts'

export function communityStore(file = ':memory:') {
  const raw = new DatabaseSync(file)
  raw.exec(readFileSync(new URL('../apps/community/migrations/0001_inbox.sql', import.meta.url), 'utf8'))
  function prepare(sql: StatementSync, values: Binding[] = []): Statement {
    return {
      bind: (...args) => prepare(sql, args),
      async first<T>() {
        return (sql.get(...values) ?? null) as T | null
      },
      async all<T>() {
        return { results: sql.all(...values) as T[] }
      },
      async run() {
        return { meta: { changes: Number(sql.run(...values).changes) } }
      },
    }
  }
  const db: Store = {
    prepare: (sql) => prepare(raw.prepare(sql)),
    async batch(statements) {
      raw.exec('BEGIN IMMEDIATE')
      try {
        const result = await Promise.all(statements.map((s) => s.run()))
        raw.exec('COMMIT')
        return result
      } catch (e) {
        raw.exec('ROLLBACK')
        throw e
      }
    },
  }
  return { db, close: () => raw.close() }
}
