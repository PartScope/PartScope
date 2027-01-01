import { checked } from '../mesh.ts'
import type { Vector } from '../../project-types.ts'
import type { FanStock } from './types.ts'
import { slSides } from './sl.ts'
const sources = [
  {
    title: 'LIAN LI · UNI FAN SL-INF 120 REVERSE · UF-RSLIN120-1B',
    url: 'https://lian-li.com/product/uni-fan-sl-infinity-reverse-blade/',
  },
  {
    title: 'LIAN LI · G50.12RSLIN1.01',
    url: 'https://drive.google.com/file/d/1vzfj3jvPqgxKCPvEM5KEERgsLmuz42SR/view?usp=sharing',
    page: 1,
  },
  {
    title: 'Overclockers UK · FG-01U-LL / BG-FG-01U-LL · wired reverse pack views',
    url: 'https://www.overclockers.co.uk/lian-li-uni-sl120-inf-reverse-blade-addressable-rgb-black-120mm-fan/BG-FG-01U-LL.html',
  },
  { title: 'LIAN LI · 镜面出风侧', url: 'https://lian-li.com/wp-content/uploads/2023/06/0003.jpg' },
  { title: 'LIAN LI · 支架进风侧', url: 'https://lian-li.com/wp-content/uploads/2023/06/0001.jpg' },
]
const railSources = [
  ...sources,
  {
    title: 'LIAN LI · G50.12RSLIN1.01 · 级联、锁合方向与模块换向',
    url: 'https://drive.google.com/file/d/1vzfj3jvPqgxKCPvEM5KEERgsLmuz42SR/view?usp=sharing',
    page: 2,
  },
  { title: 'LIAN LI · 扁触片和可卸锁键', url: 'https://lian-li.com/wp-content/uploads/2023/06/008.jpg' },
]
const bounds: Record<string, [string, Vector, Vector]> = {
  frame: ['反叶导流框与侧触点', [120.08, 122, 23.86], [0.04, 0, 0]],
  impeller: ['半透明九叶反向叶轮', [100.46404, 100.1692, 19.38], [0.07741, -0.22386, 2.02]],
  brace: ['弧形后支架与线托', [92.0924, 92.0924, 3.91], [0, 0, -10.195]],
  cushion: ['四角双面减振片', [119.31, 121.39, 25], [0, 0, 0]],
  hub: ['电机背面金属铭牌', [32.62, 32.62, 0.402], [0, 0, -12.041]],
  'center-mirror': ['轮毂半透镜与环形光导', [35.28, 35.28, 3.89], [0, 0, 10.075]],
  'frame-strips': ['双面折线光导', [117.22628, 116.048, 23.89], [0, 0, 0.05]],
  'side-mirrors': ['双侧阶梯轮廓镜腔', [113.088, 122, 19.108], [0, 0, -0.143]],
  'key-top': ['上侧可拆锁键', [5.01, 6.52, 14.8], [-60.295, 49.3, 0]],
  'key-bottom': ['下侧可拆锁键', [5.01, 6.52, 14.8], [-60.295, -51.3, 0]],
}
export const opticalLayout = {
  format: 'PartScope/fan-optics/1',
  product: 'sl-inf',
  project: 'sl-inf-r120b',
  sku: 'UF-RSLIN120-1B',
  coordinates: 'mm, fan centre origin, +X right, +Y up, +Z mirror outlet, relative to assembled frame',
  packageCount: 40,
  packageLayout: null,
  virtualPitchMm: 0.5,
  zones: [
    {
      id: 'inner',
      logicalCount: 8,
      objects: [
        { role: 'impeller', primitive: 0, surface: 'blade-diffuser', spin: true },
        {
          role: 'center-mirror',
          primitive: 1,
          surface: 'annular-guide',
          r: [15.32, 17.15],
          z: [8.61, 11.06],
        },
        {
          role: 'center-mirror',
          primitive: 2,
          surface: 'center-mirror',
          center: [0, 0, 11.99],
          radius: 15.61,
          normal: [0, 0, 1],
          reflectorZ: 8.41,
        },
      ],
    },
    {
      id: 'outer',
      logicalCount: 12,
      objects: [
        {
          role: 'frame-strips',
          primitive: 0,
          surface: 'frame-strips',
          paths: [1, -1].map((s) => [
            [-58.19, s * 30.75],
            [-31.75, s * 57.36],
            [31.75, s * 57.36],
            [58.19, s * 30.75],
          ]),
          z: [11.995, -11.895],
        },
        { role: 'side-mirrors', primitive: 2, surface: 'side-guide', y: [59.641, -59.641] },
        {
          role: 'side-mirrors',
          primitive: 3,
          surface: 'side-mirrors',
          centers: [
            [0, 60.782, -0.143],
            [0, -60.782, -0.143],
          ],
          normals: [
            [0, 1, 0],
            [0, -1, 0],
          ],
          reflectorAbsY: 59.0225,
          halfProfileXZ: [
            [0, 8.13],
            [39.45, 8.13],
            [42.26, 5.52],
            [54.1, 5.52],
          ],
          symmetry: ['x', 'z'],
        },
      ],
    },
  ],
  note: '两个灯效组按官方说明，8+12 仅为有线控制器逻辑通道。镜腔内层为成像原理近似，未推断灯珠排布、走线、编号或电气时序。',
}
export const slCatalog = Object.entries(bounds).map(([role, [title, size, at]]): FanStock => ({
  id: 'fan-sl-inf-r120b-' + role,
  title: 'SL-INF 120 Reverse · ' + title,
  version: role === 'frame' ? '1.0.1' : '1.0.0',
  footprint: 'FAN-UF-RSLIN120-1B-' + role.toUpperCase() + (role === 'frame' ? '-LINK' : ''),
  group: 'fan',
  mount: 'other',
  scope: 'common',
  mpn: ['UF-RSLIN120-1B'],
  mechanical: true,
  pins: null,
  pitch: null,
  size,
  at,
  role,
  shape: 'infinity',
  side: checked(slSides[role]),
  spin: role === 'impeller' || role === 'center-mirror',
  sources: role === 'frame' || role.startsWith('key-') ? railSources : sources,
  note:
    role === 'frame' || role.startsWith('key-')
      ? '黑色有线 120 mm 反叶。外观按双面商品图、说明书和尺寸表标定。镜片与导光件按外观分件。透光层、滑槽深度和锁键背面为推定，针头表示压合姿态。无隐藏 LED 排布、内部定子和触点电气定义。'
      : '黑色有线 120 mm 反叶。外观按双面商品图、说明书和尺寸表标定。镜片与导光件按外观分件，透光层厚度为推定。无隐藏 LED 排布、内部定子和触点电气定义。',
}))
export const slLegacyFrame: FanStock = {
  ...checked(slCatalog[0]),
  version: '1.0.0',
  footprint: 'FAN-UF-RSLIN120-1B-FRAME',
  size: [120, 122, 23.86],
  at: [0, 0, 0],
  sources,
  note: '黑色有线 120 mm 反叶。外观按双面商品图、说明书和尺寸表标定。镜片与导光件按外观分件，透光层厚度为推定。无隐藏 LED 排布、内部定子和触点电气定义。',
}
export const slKit = {
  product: 'sl-inf',
  name: 'UNI FAN SL-INF 120 Reverse',
  sku: 'UF-RSLIN120-1B',
  shape: 'infinity',
  bearing: 'FDB',
  rpm: 2100,
  revision: 'UF-RSLIN120-1B · 120 mm wired black reverse',
  width: 120,
  height: 122,
  depth: 25,
  total: 25,
  pitch: 105,
  bore: 4.18,
  count: 9,
  pivot: [0, 0, 0],
  spin: 1,
  reverse: true,
  flow: [0, 0, 1],
  sources: railSources,
  wire: [
    [17.16, 7.74, -10.85],
    [25.27, 0.91, -10.84],
    [32.52, -7.59, -10.84],
    [37.31, -15.91, -10.84],
    [41.56, -24.53, -10.88],
  ],
  parts: slCatalog.map(({ id, role, at, size, side, spin, footprint }) => ({
    id,
    role,
    at,
    size,
    side,
    spin,
    footprint,
  })),
  print: [{ side: 'back', role: 'hub', center: [0, 0, -12.249], diameter: 32.62 }],
  optics: opticalLayout,
}
