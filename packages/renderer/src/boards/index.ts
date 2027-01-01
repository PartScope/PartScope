import type { AtlasProfile, HardwareProduct } from '@partscope/fit/types'
export function profileFor(product?: Pick<HardwareProduct, 'profile'>) {
  return product?.profile
}
export const indexFor = (d: Pick<AtlasProfile, 'targets' | 'parts'> | undefined, role: string) =>
  d?.parts.findIndex((p) => p.id === (d.targets[role] || role)) ?? -1
