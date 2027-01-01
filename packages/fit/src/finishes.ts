import type { HardwareProduct, FinishTable } from './types.ts'
// A finish changes named surface parameters only. Attachment geometry,
// lighting profiles and supply limits always belong to the original part.
export const finishId = (id?: string) => typeof id === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(id)
const swatch = (value: unknown) => typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value)
const record = (v: unknown) => v && typeof v === 'object' && !Array.isArray(v)
const valid = (ok: unknown, msg: string) => {
  if (!ok) throw Error('配色表无效 · ' + msg)
}

export function validateFinishes(spec: FinishTable, materials: readonly { name?: string }[]): FinishTable {
  valid(
    spec?.version === 1 &&
      Array.isArray(spec.options) &&
      spec.options.length >= 2 &&
      spec.options.length <= 24,
    '版本或数量',
  )
  const names = new Map<string, number>()
  for (const m of materials) if (m?.name) names.set(m.name, (names.get(m.name) || 0) + 1)
  const ids = new Set<string>()
  const options = spec.options.map((o) => {
    valid(finishId(o?.id) && !ids.has(o.id), '配色标识无效或重复')
    ids.add(o.id)
    valid(
      typeof o.label === 'string' && o.label.trim() && o.label.length <= 40 && swatch(o.swatch),
      '名称或色样',
    )
    valid(
      record(o.materials) && (Object.keys(o.materials).length === 0) === (o.id === spec.default),
      '原色必须直接使用原始材质，其他配色需指定材质',
    )
    const pairs = Object.entries(o.materials).map(([key, patch]) => {
      valid(names.get(key) === 1 && !Object.hasOwn(Object.prototype, key), '找不到唯一的材质 ' + key)
      valid(record(patch) && Object.keys(patch).length > 0, '缺少表面参数 ' + key)
      for (const [k, v] of Object.entries(patch)) {
        valid(
          k === 'color'
            ? swatch(v)
            : ['metalness', 'roughness'].includes(k) &&
                typeof v === 'number' &&
                Number.isFinite(v) &&
                v >= 0 &&
                v <= 1,
          '非法表面参数 ' + key + '.' + k,
        )
      }
      return [key, { ...patch }] as const
    })
    if (o.url) valid(URL.canParse(o.url) && /^https?:\/\//.test(o.url), '资料链接')
    return {
      id: o.id,
      label: o.label.trim(),
      swatch: o.swatch,
      materials: Object.fromEntries(pairs),
      ...(o.url ? { url: o.url } : {}),
      ...(o.preview ? { preview: true } : {}),
    }
  })
  valid(ids.has(spec.default), '缺少原色')
  return { version: 1, default: spec.default, options }
}
export function selectFinish(spec?: FinishTable, id?: string) {
  if (spec?.version !== 1 || !Array.isArray(spec.options)) return
  return (
    spec.options.find((o) => o.id === id && finishId(id)) || spec.options.find((o) => o.id === spec.default)
  )
}
export function productFinish(product?: HardwareProduct, id?: string) {
  return selectFinish(product?.rig?.finishes, id)
}
export function finishDescription(product?: HardwareProduct, id?: string) {
  const option = productFinish(product, id)
  return option
    ? { finish: option.id, finishLabel: option.label, ...(option.preview ? { finishPreview: true } : {}) }
    : {}
}
