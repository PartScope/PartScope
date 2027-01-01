import type { FactoryPlan } from './types.ts'
import { planType } from './contract.ts'
import { printOrder } from './lettering.ts'
import type { Project } from '../project-types.ts'
import type { Library } from '../library.ts'
import { hash } from '../util.ts'
import { lightView } from './lighting.ts'
import { finishTable } from './finish-map.ts'
const link = (s?: string) => (/^https?:\/\//i.test(s || '') ? s : '')
export function printView(doc: Project, lib?: Library, plan?: FactoryPlan) {
  const im = doc.factory?.imprint
  if (!im?.model || im.asset !== doc.model?.hash || doc.factory?.receipt?.asset !== im.asset) return null
  const sheets =
    lib && plan
      ? printOrder.parse(lib.data(im.order)).sheets.flatMap((s) => {
          const index = im.textures.findIndex((t) => t.family === s.family && t.map === s.map && t.redrawn)
          const f = plan.families.find((f) => f.id === s.family)
          if (index < 0 || !f) return []
          const t = im.textures[index]
          if (!t) return []
          const fact = f.evidence[s.proof],
            hash = plan.sources.find((m) => m.id === fact?.source)?.hash
          const original = link(doc.sources.find((m) => m.hash === hash && !m.quarantine)?.url)
          const areas = [...new Set(plan.parts.filter((q) => q.family === s.family).map((q) => q.area))]
          const wrap = im.coatings?.find((c) => c.family === s.family)
          return [
            {
              index,
              family: s.family,
              name: f.name,
              areas,
              mirrorX: s.mirrorX,
              orientation: s.orientation,
              from: t.from,
              to: t.to,
              width: f.size[0],
              height: f.size[1],
              stock: wrap?.stock,
              model: wrap?.stockModel,
              lines: t.lettering.length,
              bare: !s.marks.length,
              reason: s.reason,
              material: wrap?.material,
              faces: wrap?.shell.length,
              original,
              refs: (s.corroboration || [])
                .map((x) => ({ url: link(x.url), use: x.use }))
                .filter((m) => m.url),
            },
          ]
        })
      : undefined
  return {
    sheets,
    url: '/api/factory/' + doc.id + '/print?hash=' + im.model,
    model: im.model,
    base: im.asset,
    textures: im.textures.length,
    redrawn: im.textures.filter((t) => t.redrawn).map((t) => t.family),
  }
}

// A saved GLB stays immutable. Only bind patterns and coatings for this exact
// assembly. A live GLB sharing the same project id is not sufficient.
export function displayView(lib: Library, doc: Project) {
  const f = doc.factory,
    base = doc.model?.hash
  if (!base || f?.receipt?.asset !== base) return
  const print = printView(doc, lib, planType.parse(lib.data(f.plan))),
    lighting = lightView(doc)
  const finishes = finishTable(lib, doc)
  const receipt = { gauges: (f.receipt.gauges || []).map(({ type }) => ({ type })) }
  const edition = hash([base, print?.model || '', lighting?.digest || '', finishes, receipt])
  return { base, edition, print, lighting, finishes, receipt }
}
