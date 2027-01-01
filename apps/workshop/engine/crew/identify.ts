import type { JobContext, CrewOptions } from './types.ts'
import { z } from 'zod'
import { need, normalize } from '../util.ts'
import { isolated } from './host.ts'
export const identity = z.strictObject({
  category: z.enum(['board', 'gpu', 'cpu', 'ram', 'ssd', 'fan']),
  manufacturer: z.string().trim().min(1).max(110),
  name: z.string().trim().min(2).max(165),
  sku: z.string().trim().min(1).max(145),
  variant: z.string().trim().max(160),
  batch: z.string().trim().max(100),
  url: z.url().max(900),
  scopeNote: z.string().max(540),
})
export function cleanIdentity(v: unknown, query: string) {
  const { url, category, ...p } = identity.parse(v)
  const u = new URL(url)
  need(
    u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      !u.searchParams.has('token') &&
      !/localhost|^[0-9.]+$|\[|\]/i.test(u.hostname),
    '仅收录公开的 HTTPS 产品页面',
  )
  const terms = query.replace(/https?:\/\/\S+/gi, '').match(/[a-z\d][a-z\d_.-]{2,}/gi) || []
  const product = normalize([p.name, p.manufacturer, p.sku, p.variant, url].join(' '))
  const keys = terms.filter((x) => /\d/.test(x) && !/^(?:ddr[3456]|[0-9]+[gt]b|pcie[0-9.]+)$/i.test(x))
  if (keys.length)
    need(
      keys.some((x) => product.includes(normalize(x))),
      '产品编号与用户输入不一致',
    )
  return { identity: p, category, url }
}
export async function identifyOrder(ctx: JobContext, options: CrewOptions = {}) {
  let value: ReturnType<typeof cleanIdentity> | undefined
  ctx.tool('crew_identify', '按厂商产品页回报一款确切型号。只写身份候选，不替代证据。', identity, (v) => {
    const record = cleanIdentity(v, ctx.order.query)
    value = record
    return { accepted: true, sku: v.sku }
  })
  const r = await isolated(
    ctx,
    '你是产品识别员。仅搜索给定产品名，不发送私人信息。使用公开网络检索厂商官网获取准确产品名、部件号和品类，确认不同尾缀、容量和版本。board 主板，gpu 显卡，cpu 处理器，ram 内存，ssd 固态，fan 风扇。将唯一匹配通过 crew_identify 提交一次，url 用官方产品或手册链接。variant 仅写型号外观差异，batch 没有确切批次留空，scopeNote 写取舍。用户描述若只精确到系列，选择最吻合且资料齐全的在售样本，明确写出选择及不确定性。凡无法确认的字段不可编造。',
    JSON.stringify({ product: ctx.order.query }),
    { ...options, publicSearch: true, maxCalls: 5, timeout: 180000 },
  )
  need(value, '产品名暂未定位到确切的厂商型号', 409, 'IDENTITY')
  return { ...r, value }
}
