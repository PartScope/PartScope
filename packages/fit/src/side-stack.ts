import { map3 } from './axes.ts'
import type { Bounds } from './hardware.ts'
import type { ChassisInfo, FitContext, CaseFit } from './types.ts'
import { profileCheckKey } from './case-profiles.ts'
// A measurement tool. The radiator is never billed as an installed cooler.
// Lengths include end tanks. A hose, fitting or offset port needs its own drawing.
const url = (sku: string, size: number) =>
  'https://www.corsair.com/ww/en/p/custom-liquid-cooling/' +
  sku +
  '/hydro-x-series-xr5-' +
  size +
  'mm-water-cooling-radiator-' +
  sku
type SideStack = NonNullable<CaseFit['stack']>
export const sideSamples: SideStack['sample'][] = [
  { id: 'xr5-240', span: 240, size: [280, 120, 30], name: 'Hydro X XR5 240', url: url('cx-9030002-ww', 240) },
  { id: 'xr5-280', span: 280, size: [310, 140, 30], name: 'Hydro X XR5 280', url: url('cx-9031002-ww', 280) },
]
const round = (x: number) => Math.round(x * 100) / 100
export function sideStack(h: ChassisInfo, sample: SideStack['sample'], t = 25): SideStack | undefined {
  const groups = h?.groups
  if (!groups || !h.mounts || !h?.sideRad?.includes(sample?.span)) return
  const [length, width, depth] = sample.size
  const axes = h.mounts.fans.filter(
    (f) => f.size === width && f.into[2] < -0.999 && groups.sideBracket.includes(f.owner),
  )
  const a = axes[0]
  if (!a) return
  const b = axes.find(
    (s) =>
      s !== a &&
      s.owner === a.owner &&
      Math.abs(s.at[1] - a.at[1]) < 0.05 &&
      Math.abs(s.at[2] - a.at[2]) < 0.05 &&
      Math.abs(Math.abs(s.at[0] - a.at[0]) - width) < 0.6,
  )
  if (!a || !b) return
  const [x, y, z] = map3(a.at, (v, k) => (v + b.at[k]!) / 2)
  const box: Bounds = {
    min: [x - length / 2, y - width / 2, z - t - depth],
    max: [x + length / 2, y + width / 2, z - t],
  }
  const bank: Bounds = { min: [x - width, y - width / 2, z - t], max: [x + width, y + width / 2, z] }
  return { hits: [], sample, owner: a.owner, box, bank, depth: t + depth, fan: t, key: sample.id + '-' + t }
}
export function intersection(a: Bounds, b: Bounds) {
  const min = map3(a.min, (v, i) => Math.max(v, b.min[i]!)),
    max = map3(a.max, (v, i) => Math.min(v, b.max[i]!))
  return max.every((v, i) => v - min[i]! > 0.02) ? { min, max } : null
}
export function checkStack({
  rows,
  v,
  config,
  unplaced,
  fit,
  add,
}: Pick<FitContext, 'rows' | 'v' | 'config' | 'unplaced' | 'fit' | 'add'>) {
  const h = v.chassis,
    reg = fit.case
  if (!config.sideTest || !reg) return
  const sample = sideSamples.find((s) => s.id === config.sideTest)
  const groups = h?.groups
  if (!h || !groups || !sample) return
  const side = reg.fans.filter((s) => groups.sideBracket.includes(s.owner))
  const sideFan = !unplaced.has('fan') && side.length > 0
  const f = side
    .map((s) => s.info || v.fan)
    .filter((a) => !!a)
    .sort((a, b) => b.thickness - a.thickness)[0]
  const matched = !!f && sideFan && sample?.size[1] === f.diameter
  const stack = sideStack(h, sample, matched ? f.thickness : 25)
  if (!stack) return
  reg.stack = stack
  const known = rows.chassis?.product?.sideChecks?.[profileCheckKey(h, stack.key)]
  stack.surveyed = !!known
  stack.hits = (known || []).filter(
    (a) => !a.id || !groups.looseCable.includes(a.id) || unplaced.has('psu') || !reg.psu,
  )
  stack.spacer = !matched
  const test = (name: string | undefined, br?: Bounds) => {
    if (!br) return
    const clip = intersection(stack.box, br) || intersection(stack.bank, br)
    if (clip) stack.hits.push({ name: name ?? '', clip })
  }
  for (const k of ['gpu', 'psu', 'cooler'] as const)
    if (!unplaced.has(k))
      test({ gpu: '显卡', psu: '电源', cooler: 'CPU 散热器' }[k], k === 'psu' ? reg.psu?.box : reg[k])
  for (const s of reg.fans) if (s.owner !== stack.owner && !unplaced.has('fan')) test(s.label, s.box)
  if (matched && side.length < 2) stack.single = true
  if (sideFan && f && !matched) stack.mismatch = f.diameter
  if (reg.cooler) {
    const plane: Bounds = { min: [...stack.box.min], max: stack.box.max }
    plane.min[2] = reg.cooler.min[2] - 1
    if (intersection(plane, reg.cooler)) stack.limit = round(stack.box.min[2] - reg.cooler.min[2])
  }
  const names = [...new Set(stack.hits.filter((a) => !a.flexible).map((a) => a.name))]
  const leads = stack.hits.filter((a) => a.flexible).map((a) => a.name.split(' · ')[0])
  stack.summary = [
    stack.mismatch ? '已选 ' + stack.mismatch + ' mm 风扇与此排孔距不匹配。' : '',
    names.length
      ? '红色标出重叠位置，涉及' + names.join('、') + '。'
      : stack.surveyed
        ? '居中试放未发现刚性件相交。'
        : '尚无同厚度的箱体核验。',
    leads.length ? '黄色标出需要改线的位置，涉及' + leads.join('、') + '。' : '',
  ].join('')
  add(
    'check',
    ['chassis', 'fan'],
    '侧冷排试尺 · ' + sample.name,
    stack.summary +
      '按水室居中估计，需复核接头、管路和实际孔位。' +
      (stack.single ? '目前只选了一枚侧扇。' : '') +
      '此试尺不计入清单。',
    sample.url,
    'chassis',
  )
}
