import type { ProductRelation } from '@partscope/renderer/recipes/relations'
import type { HardwareProduct } from '@partscope/fit/types'
import type { IndexedProduct } from '../../platform/products.ts'
import { relations, connections } from '@partscope/renderer/recipes/relations'
import products, { match, whenCatalogChanges } from '../../platform/data.ts'

let families: Map<string, number>
const normalize = (x?: string) => (x === 'Kioxia' ? 'KIOXIA' : (x ?? ''))

export const structure = (p: IndexedProduct) =>
  p.module?.approx
    ? '识别'
    : p.drive?.inferred
      ? '外观'
      : p.grade === '单面拆解'
        ? '单面'
        : p.grade === '认证样品'
          ? '认证'
          : '拆解'
const sample = (p: IndexedProduct, aux = false) => {
  const d = p.drive,
    m = p.module
  const row = m ? p.memory + ' · ' + p.die + ' · ' + p.cell : aux ? 'Intel' : normalize(p.maker)
  const col = m
    ? m.gen === 4
      ? 'DDR4 无板载 PMIC'
      : p.pmic || '未核实'
    : aux
      ? 'Intel'
      : normalize(p.memory)
  const cache = d && (d.hmb ? 'HMB' : d.dramless ? '无独立 DRAM' : d.cache ? '独立 DRAM' : '未核实')
  const name = p.name + (p.variant ? ' · ' + p.variant : '')
  const detail = {
    product: p,
    uid: p.id + (aux ? '.optane' : ''),
    aux,
    row,
    col,
    name,
    cache,
    layout: d?.inferred ? undefined : p.chipLayout,
    revision: (families.get(p.family ?? '') ?? 0) > 1,
    scope: structure(p),
    type: p.type,
  }
  if (m)
    return {
      ...detail,
      chip: 1,
      controller: p.targets?.power,
      primary: p.memory + ' ' + p.die,
      primaryCode:
        m.ic || m.mark || (m.packMark && m.packMark + ' · SPD ' + m.memoryId) || p.cell + ' · ' + p.rank,
      medium: p.generation + ' · ' + p.cell,
      other: m.gen === 4 ? 'DDR4 无板载 PMIC' : m.pmic || 'PMIC 未核实',
      count: m.count,
    }
  if (!d) throw Error('Missing storage sample')
  if (aux)
    return {
      ...detail,
      chip: 9,
      controller: 8,
      primary: 'Intel ' + d.aux,
      primaryCode: 'PCIe 3.0 ×2',
      medium: 'Intel 3D XPoint',
      other: '32 GB · 加速介质',
      count: 1,
    }
  return {
    ...detail,
    chip: p.targets?.chip,
    controller: p.targets?.controller,
    primary: p.ctl ?? d.controller,
    primaryCode: d.ctrlMark || '',
    medium: p.flash ?? d.nand,
    other: d.flashMark || '',
    count: d.packages || d.visiblePackages || 0,
  }
}
export type ChipSample = ReturnType<typeof sample>
export let pairs: ProductRelation[], samples: ChipSample[]
export const paired = (p: HardwareProduct) => connections(pairs, p)
function reindex() {
  const all = products.filter((p) => p.drive || p.module)
  families = new Map()
  for (const { family } of all) if (family) families.set(family, (families.get(family) ?? 0) + 1)
  pairs = relations(products).sort(
    (a, b) =>
      b.a.type - a.a.type ||
      ['sku', 'controller', 'package', 'pmic', 'technology', 'dram', 'series'].indexOf(
        a.facts[0]?.key ?? '',
      ) -
        ['sku', 'controller', 'package', 'pmic', 'technology', 'dram', 'series'].indexOf(
          b.facts[0]?.key ?? '',
        ),
  )
  samples = all.flatMap((p) => (p.drive?.hybrid ? [sample(p), sample(p, true)] : [sample(p)]))
}
reindex()
whenCatalogChanges(reindex)
export function searchParts(type: number, q = '', scope = 'all') {
  return samples.filter(
    (x) =>
      x.type === type &&
      match(x.product, q) &&
      (scope === 'all' ||
        (scope === 'verified' && x.scope === '拆解') ||
        (scope === 'alternate' && x.revision) ||
        (scope === 'hybrid' && x.product.drive?.hybrid) ||
        (scope === 'ddr5' && x.product.module?.gen === 5) ||
        (scope === 'ckd' && x.product.module?.ckd) ||
        (scope === 'ddr4' && x.product.module?.gen === 4) ||
        (scope === 'direct' && !['外观', '认证'].includes(x.scope))),
  )
}
export function chipMatrix(items: ChipSample[]) {
  const sorted = (key: 'row' | 'col') =>
    Array.from(new Set(items.map((v) => v[key]))).sort(
      (a, b) =>
        items.filter((v) => v[key] === b).length - items.filter((v) => v[key] === a).length ||
        a.localeCompare(b, 'en'),
    )
  const rows = sorted('row'),
    cols = sorted('col')
  const slice = (row = '', col = '') =>
    items.filter((v) => (!row || v.row === row) && (!col || v.col === col))
  return { rows, cols, slice }
}
export function featureIndex(info: Pick<ChipSample, 'product'>, code: number, back = false) {
  const p = info.product
  if (p.drive?.inferred) return
  if (code === 1 && back && p.rear !== undefined && p.rear >= 0) return p.rear
  if (code === 1 && back && p.targets?.rear !== undefined && p.targets.rear >= 0) return p.targets.rear
  if (code === -3 && p.drive?.vacancies) return back ? p.targets?.rearUnused : 4
  if (code === -3 && p.drive?.empty) return 4
  return code >= 0 && p.parts[code] ? code : undefined
}
