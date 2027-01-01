import { prepare, binary } from '../engine/samples/write.ts'
import { lookup, products } from '../engine/samples/source.ts'
import { physicalPlan, identity, referenceLinks } from '../engine/samples/plan.ts'
import { assessModel, inspectModel } from '../engine/glb.ts'
import { writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
const args = process.argv.slice(2)
for (const id of args.length ? args : products.map((v) => v.id)) {
  try {
    const record = lookup(id),
      start = performance.now()
    const model = await prepare(record),
      { data, nodes, images, materials, triangles } = binary(model)
    const summary = await inspectModel(data)
    const bom = physicalPlan(model)
    const r = assessModel({ identity: identity(record, model), bom }, summary)
    if (r.errors.length)
      throw Error(
        r.errors
          .map((v) => v.message)
          .slice(0, 4)
          .join(' / '),
      )
    if (!referenceLinks(record).length) throw Error('Missing data')
    if (bom.parts.length !== nodes) throw Error('Wrong physical count')
    if (process.env.PS_OUTPUT) {
      mkdirSync(process.env.PS_OUTPUT, { recursive: true })
      writeFileSync(resolve(process.env.PS_OUTPUT, id + '.glb'), data)
    }
    console.log(
      id,
      summary.size.join('x'),
      nodes,
      triangles,
      (data.length / 1048576).toFixed(2) + 'MiB',
      images + 'img',
      materials + 'mat',
      Math.round(performance.now() - start) + 'ms',
      summary.messages?.length ? summary.messages.slice(0, 3) : 'ok',
    )
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    console.error('FAIL', id, e.message, e.stack?.split('\n')[1])
    process.exitCode = 1
  }
}
