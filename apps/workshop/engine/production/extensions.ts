import type { SolidInput, SolidBody, GaugeRoutine } from './types.ts'
// Static registry. Recipes can request a known profile but never supply
// module names or executable code. Build and metrology are kept separate.
import * as enterprise from './enterprise/index.ts'
import * as dram from './dram/index.ts'
import * as graphics from './graphics/index.ts'
import * as fans from './fans/index.ts'
export const plugins = { enterprise, dram, graphics, fans }
export const requests = {
  enterprise: enterprise.enterpriseRequest.optional(),
  dram: dram.dramRequest.optional(),
  graphics: graphics.graphicsRequest.optional(),
  fans: fans.fansRequest.optional(),
}
interface Design {
  name: keyof typeof requests
  make: (input: SolidInput) => Promise<SolidBody>
}
export const designs = new Map<string, Design>(),
  gauges = new Map<string, GaugeRoutine>()
function register(
  name: Design['name'],
  ids: string[],
  make: Design['make'],
  checks: string[],
  gauge: GaugeRoutine,
) {
  for (const id of ids) {
    if (designs.has(id)) throw Error('重复的工艺名称 ' + id)
    designs.set(id, { name, make })
  }
  for (const id of checks) {
    if (gauges.has(id)) throw Error('重复的量规名称 ' + id)
    gauges.set(id, gauge)
  }
}
register(
  'enterprise',
  enterprise.enterpriseDesigns,
  enterprise.enterpriseSolid,
  enterprise.enterpriseGauges,
  enterprise.enterpriseGauge,
)
register('dram', dram.dramDesigns, dram.dramSolid, dram.dramGauges, dram.dramGauge)
register(
  'graphics',
  graphics.graphicsDesigns,
  graphics.graphicsSolid,
  graphics.graphicsGauges,
  graphics.graphicsGauge,
)
register('fans', fans.fansDesigns, fans.fansSolid, fans.fansGauges, fans.fansGauge)
