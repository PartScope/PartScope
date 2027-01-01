import type { StationProduct } from './ps/station.ts'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { args, output, readJSON, writeJSON, run } from './ps/common.ts'
import { auditSurfaces, surfaceReport } from './ps/surface-audit.ts'

// Deliberately diagnostic. Bevels, tangent poles and analytic cylinders
// need optical review; do not turn these counters into a release score.
await run(async () => {
  const [[file], opts] = args('part out', 'all')
  if (!file || opts.help)
    return console.log('ps-surface product.json | model.glb [--part ID] [--all] [--out path.json]')
  const path = file.toLowerCase().endsWith('.json')
    ? resolve(dirname(file), readJSON<StationProduct>(file).model)
    : file
  const data = await auditSurfaces(readFileSync(path))
  const issues = data.details.filter((q) => !opts.part || q.owner === opts.part)
  if (opts.part && !issues.length) throw Error('找不到导出实体 ' + opts.part)
  const selected =
    opts.part || opts.all ? issues : issues.filter((q) => q.distorted || q.flips || q.abrupt || q.inverted)
  const report = { model: file, summary: surfaceReport(data), details: selected }
  if (opts.out) writeJSON(resolve(opts.out), report)
  output({
    ...report,
    details: opts.part || opts.all ? selected : selected.sort((a, b) => b.mm2 - a.mm2).slice(0, 12),
  })
})
