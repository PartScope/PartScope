import type { SolidInput } from '../types.ts'
import { z } from 'zod'
import { need } from '../../util.ts'
import { chassis, housingRequests } from './chassis.ts'
import { connector } from './connectors.ts'
export { standards } from './standards.ts'
export { enterpriseGauge } from './gauge.ts'
export const enterpriseGauges = ['sff-ta-1002-1c', 'sff-8639', 'sata-22']
export const enterpriseDesigns = [...enterpriseGauges, 'ssd-chassis']
export const enterpriseRequest = z.discriminatedUnion('profile', housingRequests)
export async function enterpriseSolid({ ctx, f, p, lib }: SolidInput) {
  if (p.design === 'ssd-chassis') return chassis({ ctx, f, p, lib })
  need(!p.artwork, '设备接口及机械外形不能使用整板投影')
  if (enterpriseGauges.includes(p.design)) return connector({ ctx, f, p })
  need(false, '尚未登记的机身规格', 422, 'UNVERIFIED_PROFILE')
}
