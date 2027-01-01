import type { SolidInput } from '../types.ts'
import { z } from 'zod'
import { need } from '../../util.ts'
export { verifyEdge as dramGauge } from './gauge.ts'
export { standards } from './standards.ts'
export const dramGauges = ['d5-udimm', 'd4-udimm', 'd5-sodimm']
const illuminated = ['d5-neo-shell', 'd5-neo-guide', 'd5-side-led', 'd5-ene32', 'd5-apw-package']
const soarBlade = ['d5-krrb-shell', 'd5-krrb-back', 'd5-krrb-guide', 'd5-krrb-tim', 'd5-krrb-vrm-tim']
export const dramDesigns = [
  ...dramGauges,
  'd5-spd8',
  'd5-pmic28',
  'd5-choke',
  'd5-fillet',
  'd5-fbga82',
  'd5-p8911',
  'd5-rtq5132',
  'd5-flat-coil',
  ...illuminated,
  ...soarBlade,
]
const point = z.number().positive().max(160)
export const dramRequest = z
  .object({
    corner: z.enum(['round', 'bevel', 'square']).optional(),
    tilt: z.number().min(-90).max(90).optional(),
    face: z
      .object({
        hash: z.string().regex(/^[a-f0-9]{64}$/),
        box: z.array(z.number().nonnegative().max(98000)).length(4),
        evidence: z.number().int().min(0).max(11),
        quad: z
          .array(z.tuple([z.number().nonnegative(), z.number().nonnegative()]))
          .length(4)
          .optional(),
      })
      .strict()
      .optional(),
    lands: z
      .array(
        z
          .object({
            x: point,
            y: point,
            r: z.number().min(0.1).max(1),
            side: z.enum(['front', 'back']),
            shape: z.enum(['disc', 'ring', 'square', 'solid-square']).optional(),
          })
          .strict(),
      )
      .max(24)
      .optional(),
  })
  .strict()
export async function dramSolid({ ctx, f, p, lib }: SolidInput) {
  if (soarBlade.includes(p.design)) {
    const { krrbSolid } = await import('./krrb.ts')
    return krrbSolid({ ctx, f, p, lib })
  }
  if (illuminated.includes(p.design)) {
    const { illuminatedSolid } = await import('./radiator.ts')
    return illuminatedSolid({ ctx, f, p, lib })
  }
  need(p.dram?.tilt == null, '倾斜角只适用于侧发光封装')
  if (p.design === 'd5-fbga82') {
    const { skPackage } = await import('./fbga.ts')
    return skPackage({ ctx, f, p, lib })
  }
  need(!p.dram?.face?.quad, '四角标定只适用于有依据的封装')
  if (p.design === 'd5-fillet') {
    const { fillet } = await import('./devices.ts')
    return fillet({ f, p })
  }
  if (p.design === 'd5-choke' || p.design === 'd5-flat-coil') {
    const { choke } = await import('./devices.ts')
    return choke({ f, p })
  }
  if (
    p.design === 'd5-spd8' ||
    p.design === 'd5-pmic28' ||
    p.design === 'd5-p8911' ||
    p.design === 'd5-rtq5132'
  ) {
    const { device } = await import('./devices.ts')
    return device({ ctx, f, p, lib })
  }
  need(!p.dram?.face, '载板与金手指禁止封装丝印')
  const { specification, carrierAsset, edgeAsset } = await import('./card.ts')
  const d = specification(p.design),
    { plan } = ctx
  const gauge = plan.gauges.find((q) => q.type === p.design)
  const base = ctx.parts.get(plan.base),
    edge = gauge && ctx.parts.get(gauge.owner)
  const target = edge && ctx.family.get(edge.family)
  const count = 2 * (d.banks[0] + d.banks[1])
  need(
    gauge && base && edge && target?.kind === 'contact' && target.scope === 'common' && base !== edge,
    '必须登记分离的公共内存金手指与对应机械图',
  )
  need(
    gauge.pitch === d.pitch && target.pitch === d.pitch && gauge.contacts === count && target.pins === count,
    '物理触点数或节距不符',
  )
  const dy = plan.assemblyDatum === 'envelope' ? plan.size[1] - d.H : 0
  need(
    !dy || (p.design === 'd5-udimm' && dy > 0 && dy < 49 && Math.abs(base.y - (d.H * 0.5 + dy)) < 0.015),
    '内存外壳基准与 PCB 不一致',
  )
  need(
    Math.abs(plan.size[0] - d.W) < 0.01 &&
      Math.abs(plan.size[1] - dy - d.H) < 0.01 &&
      Math.abs(plan.thickness - d.thickness) < 0.05,
    '此板型的尺寸与清单不匹配',
  )
  need(!p.print && !p.substrate && !p.band && !p.dot, '此模板仅支持内存基板及独立金手指')
  if (f.id === target.id) {
    need(!p.artwork && !p.mask && !p.dram, '独立金手指没有专用板面工艺')
    return edgeAsset(p.design)
  }
  need(f.id === base.family && f.kind === 'base', '内存板型不能用于其它零件')
  need(!p.artwork || f.scope === 'product', '带样品印刷的载板必须仅限此产品')
  const holes = plan.zones.flatMap((q) => (q.kind === 'bore' ? [{ ...q, y: q.y - dy }] : []))
  const inset = dy && holes.every((q) => Math.abs(q.y - (d.H - 2.4)) < 0.025) ? 2.4 : d.hole[1]
  need(
    holes.length === 2 &&
      [d.hole[0], d.W - d.hole[0]].every((x) =>
        holes.some(
          (b) =>
            Math.abs(b.x - x) < 0.04 && Math.abs(b.y - (d.H - inset)) < 0.04 && Math.abs(b.r - 0.75) <= 0.01,
        ),
      ),
    '定位孔与内存机械图不符',
  )
  need(!p.dram?.lands?.length || p.artwork, '测量焊盘须配合已登记的样品工艺')
  const carrier = await carrierAsset(p.design, { holes, mask: p.mask, ...p.dram })
  if (!p.artwork) return carrier
  const { coat } = await import('./finish.ts')
  return coat(lib, ctx, carrier, d, p.mask)
}
