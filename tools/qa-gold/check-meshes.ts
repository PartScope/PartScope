// Validate every installed binary, including compact buffers, accessories and IO layers.
// This check is read-only. A successful validation does not establish real-world fit.
import { ModelStore } from '@partscope/store'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { validateBytes, type ValidationReport } from 'gltf-validator'
const target = process.env.PS_QA || 'storage/checks/meshes'
const db = new ModelStore()
const selected = process.argv.slice(2)
type Message = ValidationReport['issues']['messages'][number]
type Groups = Record<string, Omit<Message, 'code'> & { count: number }>
type Report = Pick<ReturnType<ModelStore['files']>, 'id' | 'version' | 'adapter' | 'category' | 'scope'> & {
  files: {
    file: string
    hash: string
    bytes: number
    errors: number
    warnings: number
    groups: Groups
    truncated: boolean
    triangles?: number
    vertices?: number
  }[]
}
const rows: Report[] = []
let issues = 0
await mkdir(target, { recursive: true })
try {
  for (const row of db.inventory().items) {
    if ((selected.length && !selected.includes(row.id)) || !row.version) continue
    const m = db.files(row.id)
    if (!m) continue
    const summary: Report = {
      id: m.id,
      version: m.version,
      adapter: m.adapter,
      category: m.category,
      scope: m.scope,
      files: [],
    }
    rows.push(summary)
    for (const f of m.files.filter((o) => /\.glb(?:\.gz)?$/i.test(o.path))) {
      const file = await readFile(join(db.location(m), f.path))
      const source = f.path.endsWith('.gz') ? gunzipSync(file) : file
      const value = await validateBytes(new Uint8Array(source.buffer, source.byteOffset, source.byteLength), {
        uri: f.path,
        maxIssues: 150,
      })
      const { numErrors, numWarnings, messages, truncated } = value.issues
      const groups: Groups = {}
      for (const { code, message, pointer, severity } of messages) {
        if (severity > 1) continue
        const record = (groups[code] ??= { count: 0, severity, pointer, message })
        record.count++
      }
      issues += numErrors
      summary.files.push({
        file: f.path,
        hash: createHash('sha256').update(source).digest('hex'),
        bytes: file.length,
        errors: numErrors,
        warnings: numWarnings,
        groups,
        truncated,
        triangles: value.info?.totalTriangleCount,
        vertices: value.info?.totalVertexCount,
      })
      console.log(m.id, m.version, f.path, numErrors, numWarnings)
    }
    await writeFile(join(target, m.id + '.json'), JSON.stringify(summary, null, 2))
  }
} finally {
  db.close()
}
await writeFile(join(target, 'validation.json'), JSON.stringify(rows, null, 2))
console.log(
  rows.length +
    ' installed products, ' +
    rows.flatMap((r) => r.files).length +
    ' buffers, ' +
    issues +
    ' errors',
)
if (issues) process.exitCode = 1
