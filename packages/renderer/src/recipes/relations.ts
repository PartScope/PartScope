import type { HardwareProduct } from '@partscope/fit/types'
// The catalog and the local agent share these typed matching rules.
// A vendor name, a flash layer count, or a nearby revision never proves
// package equality. Different samples of a retail SKU remain independent.
const unknown = (s?: string) => !s || /未核|待核|未知|自研|平台|未确认|…|[.]{3}/.test(s)
const tidy = (s: string) =>
  String(s || '')
    .replace(/\s+/g, ' ')
    .trim()
const vendor = (s: string) => (s === 'Kioxia' ? 'KIOXIA' : s)
const arg = (key: string, value: string, label: string, description: string) => ({
  key,
  value: tidy(value),
  label,
  description,
})
const specs = (p: HardwareProduct, k: string) =>
  p.specs.flatMap((a) => a[1]).find(([label]) => label === k)?.[1]
export const pmicOf = (p: HardwareProduct) =>
  p.module && p.module.gen === 5 ? (specs(p, '电源管理') ?? '') : ''
export const sampleName = (p: HardwareProduct) => p.name + (p.variant ? ' · ' + p.variant : '')
const modelByMark = new Map([['SM2259H AB', 'SM2259H']])
const uncertain = /推定|未知|待核|疑似|推测|可能|未核|[?？]/
function markedStorage(product: HardwareProduct) {
  const rows = product.specs.flatMap((block) => block[1])
  const read = (pattern: RegExp) =>
    rows
      .filter(([name, text]) => pattern.test(name) && !uncertain.test(text))
      .map(([, text]) => text)
      .join(' ')
  // Compare the printed token only. Nothing here attributes a controller
  // revision, NAND generation or BOM to another retail sample.
  const mark = read(/主控|控制器/).match(/\bS [A-Z0-9]{4,6}\b/)?.[0]
  const technology = read(/介质|存储技术/).match(/\b(?:3D XPoint|BiCS\d+|V-NAND V\d+)\b/i)?.[0]
  return [
    {
      key: 'controller',
      value: mark,
      label: '同主控顶标',
      description: '顶盖可读丝印相同。芯片步进和固件请分别核对。',
    },
    {
      key: 'technology',
      value: technology,
      label: '同介质技术',
      description: '仅匹配标明的介质技术，未据此推断颗粒代际或容量。',
    },
  ].filter((x) => x.value)
}
function traits(p: HardwareProduct) {
  const d = p.drive,
    m = p.module
  if (!(d || m)) return p.type === 4 && p.specs ? markedStorage(p) : []
  const out: { key: string; value: string; label: string; description: string }[] = []
  if (p.family) {
    if (d && !unknown(d.sku))
      out.push(arg('sku', d.sku, '同型号换料', '零售型号相同，请按具体样品核对主控、丝印与封装数量。'))
    out.push(arg('series', p.family, '同系列', '系列相同，容量、版本及内部器件可能不同。'))
  }
  if (d && !d.inferred) {
    if (!d.unknownControl && !unknown(d.controller) && !unknown(d.maker))
      out.push(
        arg(
          'controller',
          d.maker + ' ' + (modelByMark.get(d.ctrlMark) || d.controller),
          '同主控',
          '按主控型号归组。完整丝印、封装后缀和批次分别核对。',
        ),
      )
    if (!unknown(d.flashMark) && !unknown(d.memory))
      out.push(
        arg(
          'package',
          vendor(d.memory) + ' ' + d.flashMark,
          '同颗粒丝印',
          '完整封装标记一致。批次和固件以各自样品为准。',
        ),
      )
    if (/^(B\d+[A-Z]|BiCS\d+|第二代 3D XPoint|V-NAND V\d+)$/.test(d.nand) && !unknown(d.memory))
      out.push(
        arg(
          'technology',
          [vendor(d.memory), d.nand, d.cell === '3D XPoint' ? '' : d.cell].filter(Boolean).join(' '),
          '同代介质',
          '介质代际相同，封装料号、单颗容量和裸片数仍可不同。',
        ),
      )
    if (!unknown(d.cacheMark) && !d.hmb && !d.dramless)
      out.push(arg('cache', d.cacheMark, '同缓存丝印', '独立 DRAM 的封装标记一致，主控和闪存单独核对。'))
  }
  if (m && p.grade !== '认证样品') {
    if (unknown(m.ic) && !unknown(m.mark) && /^[CD][89][A-Z0-9]{3}$/.test(m.mark))
      out.push(
        arg(
          'package',
          m.memory + ' ' + m.mark,
          '同颗粒丝印',
          '完整 FBGA 丝印一致，分别核对板型、时钟驱动器和速度。',
        ),
      )
    if (!unknown(m.ic))
      out.push(
        arg(
          'package',
          m.ic,
          '同颗粒料号',
          '按完整器件型号匹配。相同的颗粒也能搭配不同的电源管理和时序设定。',
        ),
      )
    if (!unknown(m.die))
      out.push(
        arg(
          'dram',
          [p.generation, p.memory, p.cell, p.die].join(' '),
          '同代颗粒',
          '厂商、DDR 代际、裸片版本和密度一致。封装后缀请逐项核对。',
        ),
      )
    const pmic = pmicOf(p)
    if (!unknown(pmic) && !unknown(m.pmic) && pmic !== m.pmic)
      out.push(arg('pmic', pmic, '同 PMIC', '按电源管理芯片的完整公开型号或丝印匹配。'))
  }
  return out
}
const reuse = new WeakMap<HardwareProduct, ReturnType<typeof traits>>()
function signatures(p: HardwareProduct) {
  if (!reuse.has(p)) reuse.set(p, traits(p))
  return reuse.get(p)!
}
export function commonParts(p: HardwareProduct, q: HardwareProduct) {
  if (p.id === q.id || p.type !== q.type) return []
  const b = signatures(q)
  const pairs = signatures(p).filter((a) => b.some((t) => t.key === a.key && t.value === a.value))
  return pairs
    .filter((a) => {
      if (a.key === 'series' && pairs.some((x) => x.key === 'sku')) return false
      if (a.key === 'dram' && pairs.some((x) => x.key === 'package')) return false
      return true
    })
    .map((a) => (a.key === 'series' ? { ...a, value: p.name.split(/\s+\d+(?:GB|TB)\b/)[0] } : a))
}
export interface ProductRelation {
  a: HardwareProduct
  b: HardwareProduct
  facts: ReturnType<typeof commonParts>
  key: string
}
export function relations(products: HardwareProduct[], type?: number) {
  const items = products.filter((p) => (p.module || p.drive || p.type === 4) && (!type || type === p.type))
  const result: ProductRelation[] = []
  for (const [i, a] of items.entries())
    for (const b of items.slice(i + 1)) {
      const facts = commonParts(a, b)
      if (facts.length) result.push({ a, b, facts, key: a.id + '/' + b.id })
    }
  return result
}
export function pairPath(a: HardwareProduct, b: HardwareProduct) {
  return '#' + a.id + '/pair/' + b.id
}
export function findRelation(pairs: ProductRelation[], left: string, right: string) {
  const pair = pairs.find(
    (e) => (e.a.id === left && e.b.id === right) || (e.a.id === right && e.b.id === left),
  )
  return pair && (pair.a.id === left ? pair : { ...pair, a: pair.b, b: pair.a })
}
export function connections(pairs: ProductRelation[], p: HardwareProduct) {
  return pairs.filter((e) => [e.a, e.b].includes(p)).map((e) => (e.a === p ? e : { ...e, a: e.b, b: e.a }))
}
export function pairSummary({ a, b, facts }: ProductRelation) {
  const [fact] = facts,
    m = a.module,
    d = a.drive,
    n = b.module,
    e = b.drive
  if (a.type === 4 && (!d || !e)) return facts.map((f) => f.description).join(' ')
  if (!fact) return ''
  const change = (x: string, y: string) => x + ' 与 ' + y
  const controller = (p: HardwareProduct) =>
    !p.drive || p.drive.unknownControl ? '型号待核实' : p.drive.controller
  const controllers = (): [string, string] => [controller(a), controller(b)]
  if (fact.key === 'sku' && d && e) {
    const packages =
      d.packages && e.packages && d.packages !== e.packages
        ? '，闪存封装数分别为 ' + d.packages + ' 颗和 ' + e.packages + ' 颗'
        : ''
    return '同一零售型号。两个样品分别采用 ' + change(...controllers()) + packages + '。'
  }
  if (fact.key === 'controller' && d && e) {
    if (d.mediumGb && e.mediumGb && d.mediumGb !== e.mediumGb)
      return (
        '两块盘都装了 ' +
        d.packages +
        ' 颗 ' +
        d.cell +
        '。单颗容量分别为 ' +
        d.mediumGb +
        ' Gb 和 ' +
        e.mediumGb +
        ' Gb。'
      )
    if (d.layers && e.layers && d.layers !== e.layers)
      return (
        '主控同属 ' +
        d.controller +
        '。介质分别为 ' +
        d.layers +
        ' 层和 ' +
        e.layers +
        ' 层，主控后缀也可逐项核对。'
      )
    if (d.cell !== e.cell)
      return '主控同属 ' + d.controller + '。一款使用 ' + d.cell + '，另一款使用 ' + e.cell + '。'
  }
  if (fact.key === 'package' && m && n) {
    if (Boolean(m.ckd) !== Boolean(n.ckd))
      return (
        '两套都装了 ' +
        m.count +
        ' 颗 ' +
        m.bits +
        ' Gb 的 ' +
        m.mark +
        '。CUDIMM 在金手指上方增加了 ' +
        (m.ckdCode || n.ckdCode || 'CKD') +
        ' 时钟驱动器。'
      )
    if (!unknown(pmicOf(a)) && !unknown(pmicOf(b)) && pmicOf(a) !== pmicOf(b))
      return '颗粒相同，供电方案分别采用 ' + change(pmicOf(a), pmicOf(b)) + '。'
    if (m.ckd && n.ckd) return '两款 CUDIMM 使用同一颗粒料号，都带时钟驱动器。点击版图可分别检查 CKD。'
  }
  if (fact.key === 'package' && d && e)
    return '两块盘均使用 ' + d.flashMark + ' 封装。可对照缓存、封装数量与 PCB 布局。'
  if (fact.key === 'technology' && a.ctl !== b.ctl)
    return '相同介质代际，主控分别为 ' + change(...controllers()) + '。'
  if (fact.key === 'pmic')
    return '相同 PMIC，搭配 ' + change(a.memory + ' ' + a.cell, b.memory + ' ' + b.cell) + ' 颗粒。'
  return fact.description
}
