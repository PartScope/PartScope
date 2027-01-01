import type { LedProfile } from './types.ts'
// Model-specific RGB layouts are installed together with the model.
export const atlas: Record<string, LedProfile> = Object.create(null)
export const basisWords = {
  window: '外观定位',
  controller: '灯控资料',
  observed: '实拍定位',
  related: '同系列参考',
  inferred: '布局推定',
}
export const lightProfile = (id?: string) => (id && Object.hasOwn(atlas, id) ? atlas[id] : null)
