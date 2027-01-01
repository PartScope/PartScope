import { demo } from './support.ts'
import { writeFileSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { makeOrder } from '../engine/workorder.ts'
import { inspectModel, assessModel } from '../engine/glb.ts'
import assert from 'node:assert/strict'

const app = await demo()
try {
  const bom = structuredClone(app.doc.bom)
  const refs = bom.parts.filter((p) => p.kind === 'passive' && p.ref !== 'C1').map((p) => p.ref)
  bom.parts = bom.parts.filter((p) => !refs.includes(p.ref))
  await app.edit('bom', { bom })
  await app.edit('reconcile', {
    kind: 'repeat',
    seed: 'C1',
    refs,
    proof: app.doc.identity.basis,
    note: '校验板同组陶瓷电容',
  })
  const manifest = makeOrder(app.lib, app.id)
  assert.equal(manifest.draft, false)
  assert.equal(manifest.parts.filter((x) => x.repeat).length, 11)
  writeFileSync(join(app.dir, 'work-order.json'), JSON.stringify(manifest))
  const python = process.env.BPY_PYTHON || 'python'
  const script = fileURLToPath(new URL('./bridge.py', import.meta.url))
  const run = spawnSync(python, [script, app.dir], {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 180000,
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' },
  })
  if (run.status !== 0)
    throw Error(run.error?.message || run.stderr.slice(-1400) || 'bpy returned ' + run.status)
  console.log(
    run.stdout
      .split(/\r?\n/)
      .filter((s) => s.startsWith('OK'))
      .join('\n'),
  )
  const glb = readFileSync(join(app.dir, 'out.glb'))
  const model = await inspectModel(glb),
    checks = assessModel(app.snap().doc, model)
  assert.equal(Object.keys(checks.mapped).length, 18)
  assert.deepEqual(checks.errors, [])
  assert.equal(model.meshNodes.length, 42)
  assert.equal(
    model.meshNodes.some((m) => m.chain.some((n) => n.name.includes('GUIDE'))),
    false,
  )
  console.log(
    'Validated 128 pad references, 11 repeated parts, ' +
      model.meshNodes.length +
      ' meshes, ' +
      model.triangles +
      ' triangles. Guide objects excluded.',
  )
} finally {
  app.dispose()
}
