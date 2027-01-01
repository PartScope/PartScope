import type { Library } from './library.ts'
import { summary, snapshot } from './project.ts'
import { stockTrace } from './stock/tools.ts'
import { need } from './util.ts'
// Small change cursor allows the dashboard to track updates made by a second
// process (CLI, MCP, another browser). We do not re-read every source on a poll.
export function overview(lib: Library, project?: string | null, since?: string | null) {
  const db = lib.db
  const head = db
    .prepare(
      'SELECT (SELECT MAX(rowid) FROM revisions) AS doc,(SELECT MAX(seq) FROM events) AS event,(SELECT MAX(rowid) FROM stock_traces) AS op,(SELECT MAX(rowid) FROM attempts) AS intake',
    )
    .get()
  need(head, '无法读取库版本')
  const cursor = [project, head.doc, head.event, head.op, head.intake].join('-')
  if (since === cursor) return { cursor, changed: false }
  const projects = lib
    .ids()
    .map((key) => summary(lib, key))
    .sort((a, b) => Number(a.sandbox) - Number(b.sandbox) || b.at.localeCompare(a.at))
  const id =
    projects.find((v) => v.id === project)?.id ||
    projects.find((v) => v.id === 'unify-x')?.id ||
    projects[0]?.id
  if (!id) return { cursor, changed: true, projects }
  const { doc, rev, at, audit, releases } = snapshot(lib, id)
  const stock = db.prepare('SELECT COUNT(*) AS n FROM stock').get()?.n
  need(typeof stock === 'number', '无法读取模型计数')
  const last = lib
    .history(id)
    .slice(0, 8)
    .map(({ rev, at, note }) => ({ rev, at, note }))
  const tasks = db
    .prepare(
      "SELECT result FROM stock_traces WHERE project=? AND job LIKE 'agent-%' ORDER BY rowid DESC LIMIT 5",
    )
    .all(id)
    .map((q) => {
      need(typeof q.result === 'string', '模型记录无效')
      return stockTrace.parse(JSON.parse(q.result))
    })
  const { identity, model, bom } = doc
  const live = model
    ? {
        id,
        hash: model.hash,
        bytes: model.bytes,
        triangles: model.summary.triangles,
        dimensions: {
          width: identity.width || model.summary.size[0],
          height: identity.height || model.summary.size[1],
          depth: identity.depth || model.summary.size[2],
        },
        components: bom.parts
          .filter((x) => x.physical)
          .map((p) => ({
            id: p.id,
            label: p.name,
            center: [p.x, p.y, p.z],
            size: [p.w, p.h, p.d],
            parent: p.parent,
            side: p.side,
            kind: p.kind,
            hotspot: p.hotspot,
            explode: p.explode,
            ...(p.explodeWindow ? { explodeWindow: p.explodeWindow } : {}),
          })),
      }
    : null
  const verified = audit.stages.filter((v) => !v.count).length
  const outline = {
    id,
    at,
    rev,
    verified,
    ready: audit.ready,
    stages: audit.stages,
    next: audit.next,
    metrics: audit.metrics,
    warnings: audit.warnings.length,
    issues: audit.issues.slice(0, 12),
    history: last,
    tasks,
    models: stock,
    instances: doc.stock?.count || 0,
    version: releases.active?.version || '',
    released: releases.versions[0]?.version || '',
    sources: doc.sources.length,
  }
  return { cursor, changed: true, projects, outline, live }
}
