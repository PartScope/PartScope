import type { TestContext } from 'node:test'
import { required } from './assertions.ts'
import type { Project, ProjectChange } from '../engine/project-types.ts'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Library } from '../engine/library.ts'
import { specimen } from '../fixtures/sample.ts'
import { edit, snapshot } from '../engine/project.ts'
import { policy, rolesFor } from '../rules/contract.ts'

export function temporary(tag = 'test') {
  const dir = mkdtempSync(join(tmpdir(), 'ps-' + tag + '-'))
  const dispose = () => rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 180 })
  return { dir, dispose }
}
export const clone = structuredClone
export async function demo(opts: { id?: string } = {}) {
  const { dir, dispose } = temporary()
  const lib = new Library(dir)
  const id = opts.id || 'ps-04'
  const sample = await specimen(lib, id)
  return {
    lib,
    id,
    dir,
    sample,
    doc: sample.doc,
    dispose() {
      lib.close()
      dispose()
    },
    snap: () => snapshot(lib, id),
    edit: (op: string, p: ProjectChange = {}, data?: Buffer) =>
      edit(lib, id, op, { rev: required(lib.head(id)).rev, ...p }, data),
  }
}
export const trueChecklist = () => Object.fromEntries(Object.keys(policy.reviews).map((key) => [key, true]))
export function reference(doc: Project, view: string) {
  return doc.sources.find((s) => s.view === rolesFor(view))
}
export type Demo = Awaited<ReturnType<typeof demo>>
export async function unitReview(context: Demo) {
  // Synthetic drawing bytes stand in for renderer output solely in disposable
  // server unit tests. The end-to-end browser test captures all actual renders.
  const { lib, edit, snap } = context
  const { doc, audit } = snap()
  for (const view of Object.keys(policy.comparisons)) {
    const s = required(reference(doc, view))
    await edit(
      'compare',
      { source: s.id, view, digest: audit.content, note: 'Test of version bookkeeping', by: 'unit-test' },
      lib.get(s.hash),
    )
  }
  return snap()
}

export function testLibrary(t: TestContext, tag = 'fixture') {
  const { dir, dispose } = temporary(tag)
  const lib = new Library(dir)
  t.after(() => {
    lib.close()
    dispose()
  })
  return lib
}

export function revisionLibrary(t: TestContext, doc: Project, rev: number) {
  const lib = testLibrary(t)
  for (let i = 0; i < rev; i++) {
    const step = structuredClone(doc)
    if (i + 1 < rev) step.identity.name += ' ' + (i + 1)
    lib.commit(step, i, 'Fixture revision ' + (i + 1))
  }
  return lib
}
