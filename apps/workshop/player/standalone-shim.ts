import type { AtlasProfile } from '@partscope/fit/types'
export const profileFor = (p?: { profile?: AtlasProfile }) => p?.profile
export const indexFor = (d: AtlasProfile | undefined, role: string) =>
  d?.parts.findIndex((q) => q.id === (d.targets[role] || role)) ?? -1
export const mountView = () => null
