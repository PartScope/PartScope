import type { HardwareProduct, Parts, HardwareRole } from './types.ts'
// A category only exposes the measurements it can supply. The comparison
// formatter also accepts partial measurements when a package has no model.
type AllFields = { [R in HardwareRole]: keyof Parts[R] }[HardwareRole]
type SpecInfo = {
  [K in AllFields]?: { [R in HardwareRole]: K extends keyof Parts[R] ? Parts[R][K] : never }[HardwareRole]
} & { mountType?: string }
type Cell = string | number
type SpecRow<V extends Cell = Cell, T extends Cell = Cell> =
  [string, string | V] | [string, string | V, T | null]
type CatalogGroup<V extends Cell, T extends Cell> = [string, SpecRow<V, T>[]]
export type CatalogItem<V extends Cell = Cell, T extends Cell = Cell> = Pick<HardwareProduct, 'type'> &
  Partial<Omit<HardwareProduct, 'type' | 'rig' | 'specs'>> & {
    rig?: Partial<NonNullable<HardwareProduct['rig']>> & { info?: Pick<SpecInfo, 'mountType'> }
    specs?: CatalogGroup<V, T>[]
  }
type FieldReader = (input: {
  product: CatalogItem
  info: SpecInfo
  rows: SpecRow[]
}) => string | boolean | number | null | undefined
type ComparisonRow<V extends Cell, T extends Cell> = {
  key: string
  label: string
  section?: string
  required?: boolean
  values: (V | string)[]
  targets: (T | null | undefined)[]
}
type Comparison<V extends Cell, T extends Cell> = (ComparisonRow<V, T> & { different: boolean })[]

// Machine IDs stay independent of the display language and of each package's
// native sections. A missing required value is visible, never guessed or zero.
const mm = (n?: number) => (Number.isFinite(n) ? n + ' mm' : undefined)
const qty = (n: number | null | undefined, s: string) => (Number.isFinite(n) ? n + ' ' + s : undefined)
const list = (a: unknown, u = '') => (Array.isArray(a) && a.length ? a.join(' / ') + u : undefined)
const size = (a: unknown) =>
  Array.isArray(a) && a.length && a.every(Number.isFinite) ? a.join(' × ') + ' mm' : undefined
const required = (key: string, label: string, value?: FieldReader, aliases = '') => ({
  key,
  label,
  value,
  aliases: [label, ...aliases.split('|').filter(Boolean)],
  required: true,
})
const extra = (key: string, label: string, aliases = '', value?: FieldReader) => ({
  ...required(key, label, value, aliases),
  required: false,
})
const gen = (n?: number | null) => (n ? 'PCIe ' + n + '.0' : undefined)
export const categoryFields = [
  [
    required('chipset', '芯片组', ({ product: p }) => p.chip),
    required('socket', '处理器插槽', ({ info: i }) => i.socket, 'CPU 插槽|插座|CPU 插座'),
    required('form', '主板规格', ({ info: i }) => i.shape, '板型|主板板型'),
    required('pcb', 'PCB 尺寸', ({ info: i }) => size([i.w, i.h]), '电路板尺寸'),
    required('memory', '内存类型', ({ info: i }) => i.type),
    required('dimm', '内存槽数量', ({ info: i }) => i.positions, '内存插槽'),
    required('generation', '主显卡接口代际', ({ info: i }) => gen(i.gen)),
    extra('max-memory', '最大内存', '内存上限|最大内存容量', ({ info: i }) => qty(i.maxGB, 'GB')),
    extra('pcie', '显卡插槽', '显卡插槽配置|主显卡插槽'),
    extra('m2', 'M.2 接口', 'M.2|M.2 存储|板载 M.2'),
    extra('sata', 'SATA 接口', 'SATA'),
    extra('ethernet', '有线网络', '网口|有线网卡'),
    extra('wifi', '无线网络', '无线网卡'),
    extra('usb4', 'USB4 接口', 'USB4'),
    extra('audio', '音频', '板载音频|音频芯片'),
  ],
  [
    required('architecture', '架构', ({ product: p }) => p.chip, '微架构|核心架构'),
    required('socket', '处理器插槽', ({ info: i }) => i.socket, 'CPU 插槽|插座'),
    required('cores', '核心 / 线程', undefined, '核心与线程|核心数 / 线程数'),
    required(
      'graphics',
      '集成图形',
      ({ info: i }) => (typeof i.graphics === 'boolean' ? (i.graphics ? '有' : '无') : undefined),
      '核显|集成显卡',
    ),
    required('power', '装机功耗基准', ({ info: i }) =>
      typeof i.power === 'number' && i.power
        ? qty(i.power, 'W') + (i.powerType ? ' · ' + i.powerType : '')
        : undefined,
    ),
    extra('base', '基础频率', '基准频率|性能核基础频率'),
    extra('boost', '最高加速频率', '最大睿频频率|最大睿频|最高睿频'),
    extra('cache', '三级缓存', 'L3 总量|L3 缓存|智能缓存'),
    extra('tdp', '默认 TDP', 'TDP'),
    extra('memory', '内存类型', '支持内存'),
    extra('temp', '最高工作温度', '最高温度|最高结温'),
  ],
  [
    required('gpu', '图形处理器', ({ product: p }) => p.gpuModel, 'GPU 型号|图形核心'),
    required('vram', '显存容量', ({ product: p }) =>
      p.tags
        ?.join(' ')
        .match(/\b\d+\s*GB\b/i)?.[0]
        ?.replace(/\s*GB/i, ' GB'),
    ),
    required('width', '显存位宽', ({ product: p }) => p.bus, '显存总线位宽'),
    required('tgp', '整卡功耗', ({ info: i }) => qty(i.tgp, 'W'), 'TGP|TBP|显卡功耗'),
    required('size', '整卡尺寸', ({ info: i }) => size(i.size), '卡身尺寸'),
    required('gen', '总线代际', ({ info: i }) => gen(i.gen)),
    extra('memory', '显存配置', '显存|显存规格'),
    extra('cooling', '散热方式', '冷却方式', ({ product: p }) => p.cooling),
    extra('power', '外接供电', '供电插头|显卡供电'),
    extra('minimum', '建议电源', '推荐电源', ({ info: i }) => qty(i.minimum, 'W')),
    extra('outputs', '显示输出', '输出接口'),
  ],
  [
    required('generation', '内存类型', ({ info: i }) => i.type, '内存规格'),
    required('kind', '模组类型', ({ info: i }) => i.kind),
    required('capacity', '单条容量', ({ info: i }) => qty(i.gb, 'GB')),
    required('kit', '套装条数', ({ info: i }) => i.kit),
    required('speed', '标称速率', ({ info: i }) => qty(i.rate, 'MT/s'), '速率'),
    required('height', '总高度', ({ info: i }) => mm(i.height), '模组高度'),
    extra('rank', '颗粒组织', '组织|Rank', ({ product: p }) => p.rank),
    extra('jedec', 'JEDEC', '默认速率'),
    extra('profile', '超频预设', '超频配置文件'),
    extra('timing', 'XMP 时序', '标称时序'),
    extra('pmic', '供电芯片', 'PMIC', ({ product: p }) => p.pmic),
  ],
  [
    required('capacity', '容量', ({ product: p }) => p.capacity, '标称容量|可用容量'),
    required(
      'form',
      '外形规格',
      ({ info: i, product: p }) => (i.form === 'M.2' && i.format ? 'M.2 ' + i.format : p.form || i.form),
      '外形|板型',
    ),
    required('bus', '总线', ({ info: i, product: p }) => i.bus || p.bus, '总线接口|主机接口'),
    required('cell', '存储介质', ({ product: p }) => p.cell, '介质|闪存类型'),
    required('length', '盘体长度', ({ info: i }) => mm(i.length)),
    extra('controller', '主控', '控制器|主控芯片', ({ product: p }) => p.ctl),
    extra('protocol', '协议', '接口协议|NVMe 版本'),
    extra('flash', '闪存', 'NAND|NAND 闪存', ({ product: p }) => p.flash),
    extra('dram', '独立缓存', '缓存|DRAM 缓存|DRAM'),
    extra('sequential', '连续读写', '顺序读写|最大顺序读写'),
    extra('tbw', '写入寿命', '耐久度|耐久性'),
    extra('plp', '掉电保护', '断电保护'),
  ],
  [
    required('diameter', '风扇尺寸', ({ info: i }) => mm(i.diameter), '扇框规格'),
    required('depth', '装配厚度', ({ info: i }) => mm(i.thickness), '实际厚度'),
    required('bearing', '轴承', ({ product: p }) => p.bearing, '轴承类型'),
    required('direction', '风向', ({ product: p }) => p.orientation, '气流方向'),
    extra('speed', '转速', '转速范围|最高转速'),
    extra('flow', '最大风量', '风量|额定风量'),
    extra('pressure', '最大静压', '静压|风压|最大风压'),
    extra('noise', '噪声', '噪音|最大噪声|最大噪音'),
    extra('power', '接头', '风扇接头|连接器'),
    extra('cable', '引线长度', '线长', ({ info: i }) => mm(i.wireLength)),
  ],
  [
    required('watts', '额定功率', ({ info: i }) => qty(i.watts, 'W'), '额定输出'),
    required('form', '电源规格', ({ info: i }) => i.factor, '电源外形'),
    required('depth', '机身长度', ({ info: i }) => mm(i.size?.[0])),
    required('size', '长 × 宽 × 高', ({ info: i }) => size([i.size?.[0], i.size?.[2], i.size?.[1]])),
    required('gpu16', '原生 16 针线数量', ({ info: i }) => i.gpu16),
    extra('efficiency', '效率认证', '效率|能效认证'),
    extra('standard', '标准', '电源标准'),
    extra('rail', '+12 V', '+12V|+12 V 输出'),
    extra('eps', 'CPU 供电线数量', '', ({ info: i }) => i.eps),
    extra('cooling', '风扇', '散热风扇'),
    extra('warranty', '质保', '保修'),
  ],
  [
    required('size', '装配外廓（长 × 高 × 宽）', ({ info: i }) =>
      size(i.activeEdition?.dimensions || i.size),
    ),
    required('boards', '主板兼容性', ({ info: i }) => list(i.formats), '主板|兼容主板'),
    required('power', '电源兼容性', ({ info: i }) => list(i.power), '电源|支持电源'),
    required('gpu', '显卡限长', ({ info: i }) => mm(i.maxGpu), '显卡最大长度'),
    required('air', '风冷限高', ({ info: i }) => mm(i.maxAir), '散热器限高'),
    required('fans', '风扇尺寸', ({ info: i }) => list(i.fanSizes, ' mm')),
    extra('io', '前置接口', '前置 I/O|前面板接口'),
    extra('rad', '冷排', '冷排支持|水冷支持'),
    extra('storage', '存储', '硬盘|硬盘位'),
    extra('rear', '背线', '背线空间'),
    extra('weight', '净重', '机箱净重'),
  ],
  [
    required('type', '散热方式', ({ product: p }) => p.orientation, '散热器类型'),
    required('sockets', '适用插座', ({ info: i }) => list(i.sockets), '支持插座'),
    required('size', '散热体尺寸', ({ info: i }) => size(i.size)),
    required('fan-count', '主散热风扇数量', ({ info: i }) => i.radiator?.fans?.length ?? i.rotors?.length),
    extra('height', '风冷高度', '', ({ info: i }) => (!i.radiator ? mm(i.size?.[2]) : undefined)),
    extra('radiator', '冷排尺寸', '', ({ info: i }) => size(i.radiator?.size)),
    extra('heatpipe', '热管', '热管配置'),
    extra('fan', '原装风扇', '标配风扇'),
    extra('flow', '最大风量', '风量'),
    extra('pressure', '最大静压', '静压|最大风压'),
    extra('noise', '噪声', '噪音|最大噪音'),
  ],
  [
    required(
      'span',
      '光驱位占用',
      ({ info: i }) => (i.span ? i.span + ' × 5.25″' : undefined),
      '占位|光驱位',
    ),
    required('drives', '盘位数量', ({ info: i }) => i.trays?.length),
    required('drive', '硬盘规格', ({ info: i }) => (i.output === '2.5' ? '2.5″' : i.output), '驱动器'),
    required('size', '深 × 宽 × 高', ({ info: i }) => size([i.depth, i.width, i.height])),
    required('bus', '总线', ({ product: p }) => p.bus),
    extra('fan', '后置风扇', '风扇'),
    extra('power', '背板供电', '供电'),
  ],
  [
    required('host', '上行接口', ({ info: i }) => i.protocol, '主板端'),
    required(
      'profile',
      '挡片高度',
      ({ info: i }) => (i.profile === 'low' ? '半高' : i.profile === 'full' ? '全高' : undefined),
      '挡片',
    ),
    required('slots', '占用槽数', ({ info: i }) => (typeof i.slots === 'number' ? i.slots : undefined)),
    required('length', '卡身长度', ({ info: i }) => mm(i.length)),
    required('lanes', '上行通道数', ({ info: i }) => i.lanes),
    extra('drives', '盘位数量', '', ({ info: i }) => i.drives?.length),
    extra('cooling', '风扇', '散热风扇'),
  ],
  [
    required('size', '支架尺寸', ({ info: i }) => size(i.size), '支架本体'),
    // Chassis-mounted retention kits have no telescoping post or floor footprint.
    required('min', '最低支撑高度', ({ info: i }) => (i.mountType === 'chassis' ? 'N/A' : mm(i.minHeight))),
    required('max', '最高支撑高度', ({ info: i }) => (i.mountType === 'chassis' ? 'N/A' : mm(i.maxHeight))),
    required('footprint', '底座尺寸', ({ info: i }) =>
      i.mountType === 'chassis' ? 'N/A' : size(i.footprint),
    ),
    extra('load', '额定承重'),
    extra('mount', '放置条件'),
    extra('display', 'LCD'),
  ],
]

const present = (v: unknown) =>
  v !== undefined && v !== null && String(v).trim() !== '' && String(v).trim() !== '—'
const normal = (v: unknown) => String(v).normalize('NFKC').replace(/\s+/g, '').toLowerCase()
export function specSheet<V extends Cell = string, T extends Cell = number>(
  p: CatalogItem<V, T>,
  info: SpecInfo = p.rig?.info ?? p.chassis ?? {},
  sections: CatalogGroup<V, T>[] = p.specs || [],
) {
  const rows = sections.flatMap((s) => s[1])
  const used = new Set<SpecRow<V, T>>()
  const fields = (categoryFields[p.type] ?? []).map((f) => {
    const raw = f.aliases
      .map((alias) => rows.find((r) => !used.has(r) && r[0] === alias && present(r[1])))
      .find(Boolean)
    const canonical = f.value?.({ info: info ?? {}, product: p, rows })
    const computed = present(canonical)
    const value = computed ? String(canonical) : raw?.[1]
    // Keep richer or differently qualified source rows for inspection.
    if (raw && (!computed || normal(raw[1]) === normal(value))) used.add(raw)
    return { ...f, value, target: raw?.[2], missing: !present(value) }
  })
  const missing = fields.filter((f) => f.required && f.missing).map((f) => f.key)
  const entries = fields
    .filter((f) => f.required || !f.missing)
    .map((f): SpecRow<V, T> => [f.label, f.value ?? '—', f.target ?? null])
  const rest = sections
    .map(([title, rs]): CatalogGroup<V, T> => [title, rs.filter((r) => !used.has(r))])
    .filter((s) => s[1].length)
  return { fields, missing, entries, rest }
}

export function compareSheet<V extends Cell = string, T extends Cell = number>(
  products: readonly CatalogItem<V, T>[],
): Comparison<V, T> {
  if (!products.length) return []
  if (products.some((p) => p.type !== products[0]!.type)) throw new Error('Mixed product categories')
  const sheets = products.map((p) => specSheet(p))
  const matrix = sheets[0]!.fields
    .map((f, i) => {
      const cells = sheets.map((s) => s.fields[i]!)
      return {
        key: f.key,
        label: f.label,
        required: f.required,
        values: cells.map((c) => c.value ?? '—'),
        targets: cells.map((c) => c.target),
      }
    })
    .filter((f) => f.required || f.values.some((v) => v !== '—'))
  // Custom rows match only inside the same named section. Duplicate labels
  // in a single section retain their order and their original part links.
  const more = new Map<string, ComparisonRow<V, T>>()
  sheets.forEach(({ rest }, column) => {
    const serial = new Map<string, number>()
    for (const [title, rs] of rest)
      for (const [label, value, part] of rs) {
        const stem = JSON.stringify([title, label])
        const n = serial.get(stem) || 0
        serial.set(stem, n + 1)
        const key = stem + n
        if (!more.has(key))
          more.set(key, {
            key,
            label,
            section: title,
            values: products.map(() => '—'),
            targets: products.map(() => undefined),
          })
        const row = more.get(key)!
        row.values[column] = value
        row.targets[column] = part
      }
  })
  return [...matrix, ...more.values()].map((f) => ({
    ...f,
    different: new Set(f.values.map(normal)).size > 1,
  }))
}
