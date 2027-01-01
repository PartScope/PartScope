import { lookup, products } from '../engine/samples/source.ts'
import { physicalPlan } from '../engine/samples/plan.ts'
import { prepare } from '../engine/samples/write.ts'
import { checkFit, type Piece } from '../engine/samples/clearance.ts'
import { writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
const ids = process.argv.slice(2),
  dest = process.env.FIT_OUT || '../qa/recipe-fit'
mkdirSync(dest, { recursive: true })
const coords = ({ x, y, z, X, Y, Z, tag }: Piece) => [...[x, y, z, X, Y, Z].map((n) => +n.toFixed(3)), tag]
for (const id of ids.length ? ids : products.map((p) => p.id)) {
  const p = lookup(id),
    model = await prepare(p),
    bom = physicalPlan(model),
    contact: [string, string, [ReturnType<typeof coords>, ReturnType<typeof coords>][]][] = []
  const report = checkFit(model, bom, {
    detail: (a, b, h) => {
      contact.push([a.id, b.id, h.slice(0, 500).map(([u, v]) => [coords(u), coords(v)])])
    },
  })
  const { instances, separated, intersections, candidates } = report
  writeFileSync(resolve(dest, id + '.json'), JSON.stringify({ id, report, contact }))
  console.log(
    id,
    instances,
    candidates,
    separated.length,
    intersections.length,
    intersections
      .map((r) => r.join(':'))
      .slice(0, 5)
      .join(' '),
  )
}
