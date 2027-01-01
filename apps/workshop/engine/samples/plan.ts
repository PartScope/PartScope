import type { WorkshopProduct } from '../installed.ts'
import type { Sample } from './write.ts'
import type { Place } from './mesh.ts'
import type { SourceLink, BillOfMaterials } from '../project-types.ts'
import { mapVector } from '../coordinates.ts'
import { gauges } from './passages.ts'
import * as T from 'three'
import { validateBom } from '../assembly.ts'
import { round, need, safeURL, sha } from '../util.ts'
import { sku, sampleInfo } from './source.ts'
const labels: Record<string, string> = {
  'ssd-label': '正面标签',
  'rear-foil': '背贴与导热层',
  'lower-shell': '下壳',
  cover: '上盖',
  'board-label': '版本贴纸',
  'test-land': '测试焊盘',
  'latch-rail': '锁扣与导轨',
  guides: '侧边导轨',
  'speed-switch': '转速开关',
  'fan-frames': '冷排框架',
  carrier: '支撑骨架',
  'view-port': '透光窗',
  shroud: '外罩',
  backplate: '背板',
  'cold-plate': '冷板',
  sink: '散热鳍片',
  vapor: '均热板',
  'heat-front': '正面散热片',
  'heat-rear': '背面散热片',
  pwm: '供电与控制线',
  'pads-top': '正面减振垫',
  'pads-bottom': '背面减振垫',
  motor: '电机',
  bearing: '轴承',
  impeller: '叶轮',
  'rear-brace': '支臂',
  'edge-mirrors': '边缘镜组',
  ports: '输出接口与挡板',
  connector: '设备连接器',
  processor: '图形核心',
  x16: 'PCIe 金手指',
  vrm: '供电相组',
  base: '印制板',
  'P6-blank': 'P6 空焊位',
  '12v': '供电接口',
  radiator: '冷排',
  hoses: '水管和接头',
  'rgb-packages': '灯珠',
  'light-guide': '导光条',
  'aura-bar': '导光条',
  'tail-fan': '背面风扇',
  lid: '散热顶盖',
  dies: '处理器裸片',
  cache: '缓存结构',
  pmic: '板载电源',
  spd: 'SPD',
  power: '电源管理',
  nand: 'NAND 闪存',
  'rear-nand': '背面 NAND',
  controller: '主控',
  dram: 'DRAM',
  'rear-dram': '背面缓存',
  'dram-rear': '背面 DRAM',
  'dram-front': '正面缓存',
  'optane-controller': '傲腾主控',
  'optane-media': '3D XPoint',
  'led-controller': '灯效控制器',
}
const solid = (name: string, kind: string, material: string, step: number, marking = '') => ({
  name,
  kind,
  material,
  step,
  marking,
})
const ord = (i: number) => ' ' + String(i).padStart(2, '0')
function describe(p: WorkshopProduct, g: Place, count: number) {
  const { parent: key, sub: s } = g
  const d = p.drive,
    m = p.module
  const name = labels[key] || p.parts[g.hotspot]?.[0] || key
  if (key === 'base' && !s)
    return p.fan
      ? solid('扇框', 'guard', 'plastic', 0)
      : solid(p.kind === 'cpu' || p.id === 'cpu' ? '封装基板' : 'PCB 与板边结构', 'base', 'mask', 0)
  if (s) {
    if (s.kind === 'unfitted')
      return solid(
        [s.back ? '背面' : '正面', s.label || '预留焊位', ord(count)].join(' · '),
        'contact',
        'other',
        0,
        '空焊位 · 未装器件',
      )
    if (s.kind === 'res' || s.kind === 'mlcc')
      return solid((s.kind === 'res' ? '贴片电阻' : '片式电容') + ord(count), 'passive', 'ceramic', 2)
    if (s.kind === 'inductor') return solid('电感' + ord(count), 'power', 'other', 2, s.label)
    if (s.kind === 'chip')
      return solid(
        (key === 'base' ? '小型 IC' : name) + ord(count),
        ['power', 'pmic'].includes(key) ? 'power' : 'ic',
        'resin',
        2,
        s.label,
      )
    if (s.kind === 'bga') {
      let mark = s.label
      if (key === 'controller') mark = d?.ctrlMark || p.ctl
      if (key === 'nand' || key === 'rear-nand') mark = d?.flashMark || mark
      if (key.includes('dram')) mark = m?.ic || m?.mark || d?.cacheMark || mark
      if (key.includes('dram') && m)
        return solid(
          [m.memory, m.die, m.bits + ' Gb', s.back ? '背面' : '正面', count].join(' · '),
          'ic',
          'resin',
          1,
          mark,
        )
      return solid(name + ord(count), 'ic', 'resin', 1, mark)
    }
  }
  if (key.startsWith('gddr7-')) return solid('GDDR7 · ' + key.slice(6), 'ic', 'resin', 1, p.memoryCode)
  if (/^(?:processor|dies|cache)$/.test(key)) return solid(name, 'ic', 'silicon', 1, p.gpuModel || '')
  if (['connector', 'x16', 'P6-blank', 'test-land'].includes(key)) return solid(name, 'contact', 'gold', 1)
  if (/^(ports|12v|fanconnect|pump-fan-connectors|speed-switch)$/.test(key))
    return solid(name, 'socket', 'plastic', 1)
  if (/^(?:impeller|axial|tail-fan)/.test(key))
    return solid(
      key.includes('-') && key !== 'tail-fan'
        ? '叶轮 ' + (Number(key.split('-')[1]) + (key.startsWith('axial') ? 1 : 0))
        : name,
      'rotor',
      'plastic',
      3,
    )
  if (/^(?:motor|bearing)$/.test(key)) return solid(name, 'bearing', key === 'motor' ? 'copper' : 'nickel', 1)
  if (/^(?:pwm|hoses)$/.test(key)) return solid(name, 'cable', key === 'pwm' ? 'plastic' : 'rubber', 2)
  if (/^(heat-|vapor|cold-plate|lid|sink|radiator)/.test(key))
    return solid(name, 'spreader', /vapor|cold/.test(key) ? 'copper' : 'aluminium', 3)
  if (/^(?:ssd-label|rear-foil)$/.test(key)) {
    const heat = d?.heatsink || ['t705', 'wd'].includes(d?.finish ?? '')
    return heat
      ? solid(key === 'ssd-label' ? '散热鳍片与上盖' : '散热托架', 'spreader', 'aluminium', 3)
      : solid(name, 'label', 'paper', 3)
  }
  if (/^(?:light-guide|view-port|edge-mirrors|aura-bar)/.test(key)) return solid(name, 'guard', 'glass', 3)
  if (/^(?:vrm|power|pmic|mp29816|up9529|mps-control)/.test(key)) return solid(name, 'power', 'resin', 2)
  if (key === 'decoupling') return solid(name, 'passive', 'ceramic', 2)
  if (key.startsWith('pads-')) return solid(name, 'guard', 'rubber', 3)
  if (/^(?:carrier|rear-brace|lower-shell|latch-rail|guides|fan-frames|backplate|cover|shroud)/.test(key))
    return solid(name, 'guard', p.fan ? 'plastic' : 'aluminium', 3)
  if (key.includes('label')) return solid(name, 'label', 'paper', 3)
  return solid(name, 'ic', 'resin', 2)
}
export function physicalPlan(model: Sample, proof = '') {
  const { places, size, product: p } = model
  const counters = new Map<string, number>(),
    ext = mapVector(size, (n) => round(n))
  const parts: Omit<BillOfMaterials['parts'][number], 'angle' | 'ref'>[] = []
  for (const group of places) {
    const { parent, sub, meta, id } = group
    const counterCode = [parent, sub?.kind].join('.'),
      ordinal = (counters.get(counterCode) || 0) + 1
    counters.set(counterCode, ordinal)
    const label = describe(p, group, ordinal)
    group.step = label.step
    const { name, kind, material, marking } = label
    const [cx, cy, z] = group.box.getCenter(new T.Vector3()).toArray()
    const [w, h, d] = group.box.getSize(new T.Vector3()).toArray()
    const [, heading, description] = p.parts[group.hotspot] || []
    const text = description || p.note || '可从零件清单定位此装配。'
    const minor = !!sub && ['res', 'mlcc', 'inductor'].includes(sub.kind)
    const known = group.hotspot >= 0 && !minor
    const side = sub
      ? sub.back
        ? 'back'
        : 'front'
      : /^(rear-|backplate|lower-shell|heat-rear|pads-bottom)/.test(parent)
        ? 'back'
        : /^(base|connector|x16|ports|hoses|radiator|12v)/.test(parent)
          ? 'both'
          : 'front'
    const detail = [
      sub
        ? '图鉴布置 ' + parent + '，局部编号 ' + sub.index + '，按样品图估计封装外形。'
        : '图鉴装配 ' + parent + '。',
      heading ? '对应特写「' + heading + '」。' : '',
      minor ? '阻容类型、数值和精确焊盘未核实。' : '尺寸为几何包络，未覆盖的结构为推定。',
    ].join('')
    const item = {
      id,
      name,
      kind,
      material,
      marking: marking || '',
      side,
      x: round(ext[0] / 2 + cx),
      y: round(ext[1] / 2 - cy),
      z: round(z),
      w: round(w),
      h: round(h),
      d: round(d),
      level: 'inferred',
      proof,
      physical: true,
      parent: '',
      detail,
      role: parent,
      hotspot: known,
      description: known ? text.slice(0, 420) : '',
      explode: [meta.dx || 0, -(meta.dy || 0), meta.lift || 0],
    }
    parts.push(item)
  }
  need(
    parts.every((p) => p.w > 0 && p.h > 0 && p.d > 0),
    '实体包络不应为零',
  )
  return validateBom({ parts, zones: gauges(model, proof), exemptions: [] })
}
export function referenceLinks(p: WorkshopProduct) {
  const rows: [string, string | undefined, string?][] = [
    [p.sourceLabel || p.brand + ' · 规格', p.url, '厂商规格或产品介绍。'],
    ...(p.evidence || []),
  ]
  const byUrl = new Map<string, SourceLink>()
  for (let [i, [title, url, note]] of rows.entries()) {
    if (!url?.startsWith('https:')) continue
    const address = safeURL(url)
    if (byUrl.has(address)) continue
    const official = i === 0 || (!!p.url && new URL(address).hostname === new URL(p.url).hostname)
    byUrl.set(address, {
      id: 'src-' + sha(Buffer.from(p.id + ' ' + address)).slice(0, 15),
      title: title.slice(0, 138),
      url: address,
      owner: official ? 'maker' : 'review',
      role: official ? 'spec' : 'teardown',
      view: 'other',
      note: (note || '').slice(0, 510),
      boardNo: '',
      revision: '',
    })
  }
  return [...byUrl.values()]
}
export function bodyDimensions(p: WorkshopProduct) {
  if (p.fan && p.size) return [...p.size, p.fan.depth]
  if (p.size) return p.size
  return [40, 40]
}
export function frameNote(p: WorkshopProduct) {
  const shape =
    bodyDimensions(p)
      .map((v) => round(v, 4))
      .join(' × ') + ' mm'
  const type =
    p.id === 'waterforce'
      ? '显卡本体 ' + shape + '。展示总包络还包括冷排、风扇、接头及当前弯曲姿态的水管。'
      : p.id === 'gpu'
        ? '显卡规格 ' + shape + '。展示总包络包括金属挡板下探的插脚。'
        : p.fan
          ? '框体参考 ' + shape + '。展示总包络还包括减振垫和收拢的连接线。'
          : '图鉴外形参考 ' + shape + '。'
  return type + '工坊坐标以检入装配的外接包络为基准。与实物标称或公差分开，不用于验证装机净空。'
}
export function identity(p: WorkshopProduct, model: Sample) {
  const info = sampleInfo(p)
  const [width, height, depth] = mapVector(model.size, (v) => round(v))
  return {
    name: p.name,
    manufacturer: p.brand,
    sku: info.sku || p.name,
    variant: p.variant || p.sample || p.tags.join(' · '),
    batch: (info.batch || '图鉴样品').slice(0, 92),
    scopeNote: ((p.note || '') + ' 仅按所列资料还原，未确认同批次全部用料及硬件修订。').slice(0, 590),
    width,
    height,
    depth,
    dimensionNote: frameNote(p),
  }
}
export function projectMemo(p: WorkshopProduct, model: Sample, plan: BillOfMaterials) {
  return [
    'PartScope 组装记录 · ' + p.name,
    sku(p),
    p.sample || '',
    p.note || '',
    frameNote(p),
    '模型当前坐标包络 ' + model.size.map((v) => round(v)).join(' × ') + ' mm',
    '只记录模型构建输入。器件坐标仅作可视化，未经过逐件实物测量。独立照片和原厂资料需要分别留档。',
    '物理节点 ' + plan.parts.length + ' 个。剖解图、替代高亮层与推定功能区不计入实体。',
    ...p.specs.flatMap(([title, rows]) => ['', title, ...rows.map(([key, v]) => key + '　' + v)]),
    '',
    '资料线索',
    ...referenceLinks(p).flatMap((x) => [x.title, x.url, x.note]),
    '',
    '装配清单　单位 mm　左上为原点　Z 正向朝外',
    ...plan.parts.map((v) => [v.id, v.name, v.role, v.marking, v.x, v.y, v.z, v.w, v.h, v.d].join('  ')),
  ].join('\n')
}
