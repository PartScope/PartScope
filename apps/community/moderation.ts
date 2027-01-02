// SPDX-License-Identifier: AGPL-3.0-only
import { isStage, isSlug, isKind, repository, type IntakeKind, type Topic, type Stage } from './contract.ts'
import { Refusal, slug, text, requireInput } from './input.ts'
import { reviewQueue, type Store } from './store.ts'

function publicCopy(data: Record<string, unknown>) {
  const { stage, model, issue } = data
  requireInput(isStage(stage) && (model === '' || isSlug(model)))
  requireInput(typeof issue === 'number' && Number.isSafeInteger(issue) && issue >= 0 && issue <= 2147483647)
  const title = text(data.title, 160, true).replace(/\s+/g, ' ')
  const summary = text(data.summary, 650, true)
  return { title, summary, stage, model, issue }
}
async function checkIssue(db: Store, kind: IntakeKind, id: string, issue: number) {
  if (!issue || !isKind(kind)) return
  const existing = await db
    .prepare(`SELECT id,kind FROM topics WHERE issue=? AND id!=?`)
    .bind(issue, id)
    .all<{ kind: Topic['kind'] }>()
  if (existing.results.some((t) => repository(t.kind) === repository(kind)))
    throw new Refusal(409, 'duplicate')
}
export async function moderation(
  db: Store,
  data: Record<string, unknown>,
  now: number,
  github: string | undefined,
  send: typeof fetch,
) {
  if (data.action === 'queue') return reviewQueue(db, !!github)
  const id = slug(data.id)
  const conflict = () => {
    throw new Refusal(409, 'changed')
  }
  if (data.action === 'photo') {
    const row = await db
      .prepare("SELECT attachment AS photo FROM inbox WHERE id=? AND decision='pending'")
      .bind(id)
      .first<{ photo: string }>()
    if (!row?.photo) throw new Refusal(404, 'missing')
    return row
  }
  if (data.action === 'sync') {
    if (!github) throw new Refusal(503, 'github')
    return sync(db, id, data.updated, github, now, send)
  }
  if (data.action === 'update') {
    const { title, summary, stage, model, issue } = publicCopy(data)
    const old = await db
      .prepare('SELECT kind,issue,sync,updated FROM topics WHERE id=?')
      .bind(id)
      .first<Pick<Topic, 'kind' | 'issue' | 'updated'> & { sync: string }>()
    if (!old || old.updated !== data.updated || (old.sync === 'sending' && old.updated > now - 120000))
      throw new Refusal(409, 'changed')
    if (old.sync && !issue && data.checked !== true) throw new Refusal(409, 'check')
    await checkIssue(db, old.kind, id, issue)
    const updated = Math.max(old.updated + 1, now)
    const result = await db
      .prepare(
        "UPDATE topics SET title=?,summary=?,stage=?,model=?,issue=?,updated=?,sync='' WHERE id=? AND updated=? AND sync=?",
      )
      .bind(title, summary, stage, model, issue, updated, id, old.updated, old.sync)
      .run()
    if (!result.meta.changes) conflict()
    return { id }
  }
  if (data.action === 'decline') {
    // Keep just a receipt for the submitter. Do not retain private evidence on a decision.
    const result = await db
      .prepare(
        "UPDATE inbox SET decision='declined',updated=?,attachment='',details='{}' WHERE id=? AND decision='pending'",
      )
      .bind(now, id)
      .run()
    if (!result.meta.changes) conflict()
    return { id }
  }
  if (data.action === 'merge') {
    const target = slug(data.target)
    const result = await db
      .prepare(
        `UPDATE inbox SET decision='merged',target=?,updated=?,attachment='',details='{}'
      WHERE id=? AND decision='pending' AND (target IS NULL OR target=?)
      AND EXISTS(SELECT 1 FROM topics WHERE id=? AND (topics.kind=inbox.kind OR inbox.kind='evidence'))`,
      )
      .bind(target, now, id, target, target)
      .run()
    if (!result.meta.changes) conflict()
    return { id: target }
  }
  requireInput(data.action === 'publish')
  const { title, summary, stage, model, issue } = publicCopy(data)
  const pending = await db
    .prepare("SELECT kind,match_key FROM inbox WHERE id=? AND decision='pending'")
    .bind(id)
    .first<{ kind: IntakeKind; match_key: string }>()
  if (!pending || pending.kind === 'evidence') throw new Refusal(409, 'changed')
  const target = crypto.randomUUID()
  await checkIssue(db, pending.kind, target, issue)
  // Only reviewer-written public fields are projected. D1 commits both statements together.
  const result = await db.batch([
    db
      .prepare(
        `INSERT INTO topics(id,kind,title,summary,stage,model,issue,match_key,created,updated)
      SELECT ?,kind,?,?,?,?,?,CASE WHEN kind='request' THEN match_key ELSE NULL END,created,?
      FROM inbox WHERE id=? AND decision='pending' AND target IS NULL
      ON CONFLICT DO NOTHING`,
      )
      .bind(target, title, summary, stage, model, issue, now, id),
    db
      .prepare(
        `UPDATE inbox SET target=?,decision='approved',updated=?,attachment='',details='{}'
      WHERE id=? AND decision='pending' AND EXISTS(SELECT 1 FROM topics WHERE id=?)`,
      )
      .bind(target, now, id, target),
  ])
  if (!result[0]?.meta.changes || !result[1]?.meta.changes) throw new Refusal(409, 'duplicate')
  return { id: target }
}

function quoteForGithub(text: string) {
  return text
    .replaceAll('@', '＠')
    .replaceAll('\r', '')
    .split('\n')
    .map((line) => '    ' + line)
    .join('\n')
}
// Only an explicit, authenticated action can write to GitHub. Never auto-retry a
// timed-out create. The reviewer can reconcile by attaching the existing issue.
async function sync(
  db: Store,
  id: string,
  expected: unknown,
  token: string,
  now: number,
  send: typeof fetch,
) {
  const topic = await db
    .prepare('SELECT kind,title,summary,issue,updated,stage FROM topics WHERE id=?')
    .bind(id)
    .first<{
      kind: Topic['kind']
      title: string
      summary: string
      issue: number
      updated: number
      stage: Stage
    }>()
  if (!topic || topic.issue || topic.stage === 'live' || topic.updated !== expected)
    throw new Refusal(409, 'changed')
  const claimed = await db
    .prepare("UPDATE topics SET sync='sending', updated=? WHERE id=? AND issue=0 AND sync='' AND updated=?")
    .bind(now, id, topic.updated)
    .run()
  if (!claimed.meta.changes) throw new Refusal(409, 'changed')
  const tag = { request: 'Request', fix: 'Model', fit: 'Fit', feature: 'Feature', bug: 'Bug' }[topic.kind]
  try {
    const response = await send('https://api.github.com/repos/' + repository(topic.kind) + '/issues', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      headers: {
        Authorization: 'Bearer ' + token,
        'User-Agent': 'PartScope-Community',
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: '[' + tag + '] ' + topic.title.replaceAll('@', '＠'),
        body:
          quoteForGithub(topic.summary) +
          '\n\n[PartScope](https://partscope.madtom.us/#community/' +
          id +
          ')\n\n<!-- partscope:' +
          id +
          ' -->',
      }),
    })
    if (response.status !== 201) throw Error()
    const result: unknown = await response.json()
    requireInput(
      !!result &&
        typeof result === 'object' &&
        'number' in result &&
        typeof result.number === 'number' &&
        Number.isSafeInteger(result.number) &&
        result.number > 0,
    )
    const saved = await db
      .prepare("UPDATE topics SET issue=?,sync='',updated=? WHERE id=? AND sync='sending'")
      .bind(result.number, now + 1, id)
      .run()
    if (!saved.meta.changes) throw Error()
    return { issue: result.number }
  } catch {
    await db.prepare("UPDATE topics SET sync='check' WHERE id=? AND sync='sending'").bind(id).run()
    throw new Refusal(502, 'check')
  }
}
