import type { Vector } from '../../project-types.ts'
import type { FanStock } from './types.ts'
import type { FanRequest, StandardSource } from '../types.ts'
import { swCatalog, swKit } from './sw-catalog.ts'
import { slCatalog, slKit, slLegacyFrame } from './sl-catalog.ts'
import { forms, roles } from './assembly.ts'
import { requireValue } from '../../util.ts'

// Approved stock bounds and placements relative to the optical axis. Stock
// meshes are centred by the library, never use their own centre as a pivot.
const bounds: Record<keyof typeof forms, Record<(typeof roles)[number], [Vector, Vector]>> = {
  noctua: {
    frame: [
      [120, 120, 25],
      [0, 0, 0],
    ],
    impeller: [
      [109.89067, 110.09416, 19.64],
      [0.10466, -0.00025, 2],
    ],
    brace: [
      [108.27767, 108.27767, 4.12],
      [0, 0, -10.18],
    ],
    cushion: [
      [120, 120, 27],
      [0, 0, 0],
    ],
    hub: [
      [41.68, 41.68, 0.289],
      [0, 0, -12.2355],
    ],
  },
  arctic: {
    frame: [
      [120, 120, 24.436],
      [0, 0, 0],
    ],
    impeller: [
      [112.42, 112.42, 19.43],
      [0, 0, 1.895],
    ],
    brace: [
      [106.70464, 106.70464, 4.07],
      [0, 0, -10.155],
    ],
    cushion: [
      [115.95147, 115.95147, 25],
      [0, 0, 0],
    ],
    hub: [
      [38.16, 38.16, 0.196],
      [0, 0, -12.172],
    ],
  },
}
const labels = {
  frame: '双法兰导流框',
  impeller: '叶轮与封闭转子壳',
  brace: '出风侧四臂支架',
  cushion: '双面减振角垫',
  hub: '背面铭牌底材',
}
export const catalog: FanStock[] = Object.values(forms).flatMap((f) =>
  roles.map((role): FanStock => {
    const [size, at] = bounds[f.shape][role]
    return {
      id: 'fan-' + f.slug + '-' + role,
      title: f.name + ' · ' + labels[role],
      version: role === 'hub' || (role === 'impeller' && f.shape === 'arctic') ? '1.0.1' : '1.0.0',
      footprint: 'FAN-' + f.slug.toUpperCase() + '-' + role.toUpperCase(),
      group: 'fan',
      mount: 'other',
      scope: 'common',
      mpn: [f.mpn],
      mechanical: true,
      pins: null,
      pitch: null,
      size,
      at,
      role,
      shape: f.shape,
      side: ['frame', 'impeller'].includes(role) ? 'front' : 'back',
      spin: role === 'impeller',
      sources: f.sources,
      note: '外形依据尺寸图与实拍校准。相片无法唯一确定叶片扭角、壁厚及倒角，采用配合检查后的拟合值。封闭电机，未还原不可见内构。',
    }
  }),
)
catalog.push(...slCatalog, ...swCatalog, slLegacyFrame)
const kit = (
  product: string,
  shape: keyof typeof forms,
  bearing: string,
  rpm: number,
  revision: string,
  sources: StandardSource[] = [],
) => {
  const f = forms[shape]
  return {
    product,
    name: f.name,
    sku: f.mpn,
    shape,
    bearing,
    rpm,
    revision,
    width: f.width,
    depth: f.depth,
    total: f.total,
    pitch: f.pitch,
    bore: f.bore,
    count: f.count,
    pivot: [0, 0, 0],
    spin: 1,
    wire: f.wire,
    sources: [...sources, ...f.sources],
    parts: catalog
      .filter((v) => v.shape === shape)
      .map(({ id, role, at, size, side, spin, footprint }) => ({
        id,
        role,
        at,
        size,
        side,
        spin,
        footprint,
      })),
    print: [
      {
        side: 'back',
        role: 'hub',
        center: [0, 0, f.rear - 0.007],
        diameter: shape === 'noctua' ? 41.68 : 38.16,
      },
      ...(shape === 'arctic'
        ? [{ side: 'front', role: 'impeller', center: [0, 0, 11.245], diameter: 37.74 }]
        : []),
    ],
  }
}
export const fanKits = {
  'sl-inf': slKit,
  'sw4-pro': swKit,
  fan: kit('fan', 'noctua', 'SSO2', 2000, 'NF-A12x25 PWM'),
  'p12-max': kit('p12-max', 'arctic', 'FDB', 3300, 'ACFAN00280A · FDB'),
  'p12-max-dbb': kit('p12-max-dbb', 'arctic', 'DBB', 3300, 'ACFAN00280A · 2023 DBB', [
    {
      title: 'P12 Max · 2023, dual ball bearing specification',
      url: 'https://cdn.thefpsreview.com/wp-content/uploads/2023/03/Spec_Sheet_P12_Max_EN.pdf',
      page: 1,
    },
  ]),
}
export function fromRequest(r: FanRequest | undefined) {
  const kit = requireValue(
    r && Object.hasOwn(fanKits, r.product) && Object.entries(fanKits).find(([id]) => id === r.product)?.[1],
    '无可核查的风扇版次',
    422,
    'GAUGE',
  )
  return requireValue(
    catalog.find((m) => m.shape === kit.shape && m.role === r?.part),
    '缺少风扇公共件',
    422,
    'GAUGE',
  )
}
