import type { Project } from '../project-types.ts'
// A render is evidence of only the actual physical groups in the frame.
// Model inspection still runs independently; presence never implies quality.
import { policy } from '../../rules/contract.ts'
import { need } from '../util.ts'
const range = (prefix: string, n: number, first = 0) =>
  Array.from({ length: n }, (_, i) => prefix + (i + first))
const plans: Record<string, [string, ...string[]][]> = {
  'edition-20': [
    ['PCB 与安装孔', 'PCB'],
    [
      '处理器与双芯片组',
      'AM5',
      'LOAD_PLATE',
      'AM5_BRACKET_A',
      'AM5_BRACKET_B',
      'AIO_POGO',
      'SOCKET_BACK',
      'PCH1',
      'PCH2',
    ],
    [
      '内存、扩展槽与 M.2',
      'DIMM_A1',
      'DIMM_A2',
      'DIMM_B1',
      'DIMM_B2',
      'DIMM2',
      'PCIE1',
      'PCIE2',
      ...range('M2_', 5, 1),
      ...range('M2_', 5, 1).map((k) => k + '_FIX'),
    ],
    ['板边接口与排针', 'ATX24', 'EPS1', 'EPS2', 'PANEL', 'FAN_HEADERS', 'SATA'],
    ['后置 I/O 与无线网卡', 'REAR_IO', 'WIFI'],
    ['板载控制器与网络', 'LAN1', 'LAN2', 'USB4', 'AUDIO'],
    ['供电与电感', 'VRM_TOP', 'VRM_LEFT'],
    ['可见贴片与板面丝印', 'SMD_FRONT', 'SMD_BACK', 'SILK'],
    ['分体装甲与散热', 'IO_COVER', 'M2_COVER', 'PCH_COVER'],
    ['背板与紧固结构', 'BACKPLATE'],
    [
      '扩展附件',
      'DIMM2_CARD',
      'DIMM2_CARD_1',
      'DIMM2_CARD_1_FIX',
      'DIMM2_CARD_2',
      'DIMM2_CARD_2_FIX',
      'DIMM2_SENSOR',
      'DIMM2_SINK_1',
      'DIMM2_SINK_2',
      'DIMM2_HINGE',
    ],
  ],
  pro6000: [
    ['主板与 PCIe 子板', 'base', 'pcie-adapter', 'mezzanine'],
    ['核心与压架', 'processor', 'spring'],
    ['双面显存', ...range('front-gddr-', 16), ...range('back-gddr-', 16)],
    ['正反面供电', 'workstation-power', 'vrm', 'rear-rail'],
    ['顶边接口与可拆盖', 'service', 'service-cover'],
    ['输出模组与屏蔽罩', 'display-card', 'display-shield'],
    ['冷板、鳍片与风扇', 'contact-plate', 'rear-plate', 'cooling-fins', 'axial-0', 'axial-1'],
    ['外框与双面盖板', 'core-frame', 'front-panels', 'rear-panels'],
  ],
  noctua4080: [
    ['主板与核心', 'base', 'processor', 'anchor'],
    ['正背面器件', 'vrm', 'rear-bank', 'bios'],
    ['外设与互连', 'ports', '12vhpwr', 'fan-jacks', 'x16'],
    ['散热器与线束', 'vapor', 'sink', 'wires'],
    ['风扇与框架', 'axial-0', 'axial-1', 'fan-case-0', 'fan-case-1'],
    ['前后盖板', 'shroud', 'backplate'],
  ],
}
export function structuralPlan(id: string) {
  return plans[id]?.map(([label, ...ids]) => ({ label, ids }))
}
export function coverage(doc: Project, names: string[], four = doc.model?.workflow === 4) {
  let plan: ReturnType<typeof structuralPlan>
  if (four) {
    const parts = doc.bom.parts.filter((p) => p.physical !== false)
    if (!parts.length) return
    const groups = new Map<string, string[]>()
    for (const p of parts) {
      if (!groups.has(p.kind)) groups.set(p.kind, [])
      groups.get(p.kind)!.push(p.id)
    }
    plan = [...groups.entries()].map(([kind, ids]) => ({
      label: Object.hasOwn(policy.parts, kind) ? policy.parts[kind as keyof typeof policy.parts] : kind,
      ids,
    }))
  } else plan = structuralPlan(doc.id)
  if (!plan) return
  const found = new Set(names)
  const steps = plan.map(({ label, ids }) => {
    const missing = ids.filter((n) => !found.has(n))
    return { label, total: ids.length, count: ids.length - missing.length, missing }
  })
  const left = steps.filter((s) => s.missing.length)
  return {
    done: steps.length - left.length,
    total: steps.length,
    steps,
    next: left[0]?.label || '',
    remaining: left.length,
  }
}
export function requireCoverage(
  doc: Project,
  meta: Pick<import('../project-types.ts').InspectedModel, 'meshNodes'>,
) {
  if (!plans[doc.id]) return
  const registered = new Set(doc.bom.parts.filter((p) => p.physical).map((p) => p.id))
  const names = meta.meshNodes.flatMap((node) =>
    node.chain.map((a) => a.name).filter((n) => registered.has(n)),
  )
  const v = coverage(doc, names)
  if (!v) return
  need(
    !v.remaining,
    '仍有 ' + v.remaining + ' 道工序缺件，请先补齐「' + v.next + '」。当前帧只能预览。',
    409,
    'INCOMPLETE_ASSEMBLY',
    v,
  )
}
