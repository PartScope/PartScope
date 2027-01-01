import { bindingList } from '../engine/production/contract.ts'
import { jobsSchema, readOrder } from '../engine/production/work-orders.ts'
import { z } from 'zod'
const job = jobsSchema.shape.jobs.element
  .partial({ rev: true, recipe: true })
  .extend({ retain: z.array(z.string()).optional() })
  .loose()
const inputJobs = z.object({ jobs: z.array(job) })
// Freeze the repeatable inputs for reviewed local jobs. Read-only on the
// source and destination libraries. No generated models are copied across.
import { resolve, dirname, relative, join } from 'node:path'
import { writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { Library } from '../engine/library.ts'
import { printOrder } from '../engine/production/lettering.ts'
import { lightingOrder } from '../engine/production/lighting.ts'
import { need, requireValue } from '../engine/util.ts'

const [source, destination, candidate, file, ...patches] = process.argv.slice(2)
for (const path of [source, destination])
  need(path && existsSync(join(path, 'workshop.sqlite')), '缺少工作库')
need(
  source && destination && candidate && file && resolve(source) !== resolve(destination),
  '请指定不同的来源、目标和输出',
)
const base = dirname(resolve(file))
const save = (p: string, d: unknown) => {
  mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p, JSON.stringify(d, null, 2) + '\n')
}
const rel = (p: string) => relative(base, resolve(p)).split('\\').join('/')
const lib = new Library(source),
  target = new Library(destination)
const jobs = new Map<string, z.output<typeof job>>()
try {
  for (const input of [candidate, ...patches]) {
    for (const q of inputJobs.parse(readOrder(input)).jobs) {
      for (const k of ['recipe', 'origin', 'review'] as const)
        if (q[k]) q[k] = rel(resolve(dirname(input), q[k]))
      jobs.set(q.id, { ...jobs.get(q.id), ...q })
    }
  }
  for (const [id, q] of jobs) {
    const old = target.head(id),
      { doc } = lib.read(id),
      factory = doc.factory
    need(
      factory?.receipt && doc.model && q.expected === factory.receipt.asset && q.expected === doc.model.hash,
      '装配成品校对失败 ' + id,
    )
    need(!old || target.read(id).doc.identity.sku === doc.identity.sku, '已有另一件同名产品 ' + id)
    q.rev = old?.rev || 0
    if (!old) delete q.replace
    if (q.observations) {
      q.observations = rel(source)
      q.digest = requireValue(lib.head(id), 'Missing source revision ' + id).digest
    }
    if (q.retain?.length) {
      const rows = bindingList.parse(lib.data(requireValue(factory.selections, 'Missing stock selections')))
      const versions = Object.fromEntries(
        q.retain.map((f) => [
          f,
          requireValue(
            rows.find((r) => r.family === f),
            '缺少指定的旧件 ' + f,
          ).key,
        ]),
      )
      q.retained = {
        library: rel(source),
        digest: requireValue(lib.head(id), 'Missing source revision ' + id).digest,
        versions,
      }
      delete q.retain
    }
    if (factory.imprint) {
      const v = factory.imprint
      need(v.asset === q.expected, '印刷层对应了旧装配 ' + id)
      q.print = 'pinned/' + id + '/order.json'
      q.printExpected = v.model
      save(resolve(base, q.print), printOrder.parse(lib.data(v.order)))
    }
    if (factory.lighting) {
      const { assembly, sku, profile, evidence, note, surfaces, digest } = factory.lighting
      q.lighting = 'pinned/' + id + '/light.json'
      q.lightingExpected = digest
      const s = surfaces.map(({ part, group, primitive, kind, index }) => ({
        part,
        group,
        primitive,
        kind,
        index,
      }))
      save(
        resolve(base, q.lighting),
        lightingOrder.parse({
          format: 'PartScope/lighting/1',
          project: id,
          assembly,
          sku,
          profile,
          evidence,
          note,
          surfaces: s,
        }),
      )
    }
    for (const k of ['recipe', 'origin', 'review', 'print', 'lighting'] as const)
      if (q[k]) need(existsSync(resolve(base, q[k])), '未找到输入文件 ' + q[k])
  }
  save(file, { format: 'PartScope/runs/1', workers: 4, jobs: [...jobs.values()] })
  console.log(
    jobs.size,
    'orders with',
    [...jobs.values()].filter((q) => q.print).length,
    'print runs and',
    [...jobs.values()].filter((q) => q.lighting).length,
    'lighting layouts',
  )
} finally {
  lib.close()
  target.close()
}
