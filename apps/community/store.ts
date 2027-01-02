// SPDX-License-Identifier: AGPL-3.0-only
import type { Topic, Receipt, Activity, Review, Progress, Managed } from './contract.ts'
import { pageSize } from './contract.ts'

// Structural subset of D1. Local tests run the same statements against node:sqlite.
export type Binding = string | number | null
export type Result = { meta: { changes: number } }
export type Statement = {
  bind(...values: Binding[]): Statement
  first<T>(): Promise<T | null>
  all<T>(): Promise<{ results: T[] }>
  run(): Promise<Result>
}
export type Store = { prepare(sql: string): Statement; batch(statements: Statement[]): Promise<Result[]> }
export const publicFields = `t.id,t.title,t.kind,t.summary,t.stage,t.model,t.issue,t.created,t.updated,
  (SELECT count(*) FROM participation p WHERE p.topic=t.id AND p.supported=1) AS support,
  (SELECT count(*) FROM inbox i WHERE i.target=t.id AND i.kind='evidence' AND i.decision='merged') AS evidence`
export const receiptFields = 'id,kind,subject,decision,target,created,updated'

export async function board(db: Store, page: number) {
  const { results } = await db
    .prepare(`SELECT ${publicFields} FROM topics t ORDER BY t.updated DESC,t.id LIMIT ? OFFSET ?`)
    .bind(pageSize, page * pageSize)
    .all<Topic>()
  return { topics: results }
}
export async function progress(db: Store, id: string) {
  const { results } = await db
    .prepare('SELECT stage,changed FROM progress WHERE topic=? ORDER BY id DESC LIMIT 30')
    .bind(id)
    .all<Progress>()
  return { history: results }
}
export async function mine(db: Store, owner: string) {
  const receipts = await db
    .prepare(`SELECT ${receiptFields} FROM inbox WHERE owner=? ORDER BY updated DESC LIMIT 100`)
    .bind(owner)
    .all<Receipt>()
  const activity = await db
    .prepare('SELECT topic,supported,following FROM participation WHERE owner=? AND (supported OR following)')
    .bind(owner)
    .all<Activity>()
  return { receipts: receipts.results, activity: activity.results }
}
export async function reviewQueue(db: Store, github: boolean) {
  const { results } = await db
    .prepare(
      `SELECT i.id,i.kind,i.subject,i.decision,i.target,i.created,i.updated,i.details,
    length(i.attachment)>0 AS photo,
    (SELECT count(*) FROM inbox j WHERE i.match_key=j.match_key AND j.decision='pending' AND j.id!=i.id) AS similar,
    (SELECT t.id FROM topics t WHERE t.match_key=i.match_key) AS match
    FROM inbox i WHERE i.decision='pending' ORDER BY i.created,i.id LIMIT 60`,
    )
    .all<Omit<Review, 'details'> & { details: string }>()
  const topics = await db
    .prepare(`SELECT ${publicFields},t.sync FROM topics t ORDER BY updated DESC,id LIMIT 2000`)
    .all<Managed>()
  return {
    items: results.map((row) => ({ ...row, details: JSON.parse(row.details) as Review['details'] })),
    topics: topics.results,
    github,
  }
}
export async function changeReaction(
  db: Store,
  owner: string,
  id: string,
  field: 'supported' | 'following',
  enabled: boolean,
) {
  const column = field === 'supported' ? 'supported' : 'following'
  const result = await db
    .prepare(
      `INSERT INTO participation (topic,owner,${column})
    SELECT id,?,? FROM topics WHERE id=? AND (?=0 OR stage!='live' OR ?='following')
    ON CONFLICT(owner,topic) DO UPDATE SET ${column}=excluded.${column}`,
    )
    .bind(owner, Number(enabled), id, Number(enabled), field)
    .run()
  return result.meta.changes
}
