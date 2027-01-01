import { checked } from '../mesh.ts'
import type { Vector } from '../../project-types.ts'
import type { FanStock } from './types.ts'
import { swSides } from './sw.ts'
const sources = [
  {
    title: 'be quiet! · Silent Wings Pro 4 140 mm PWM · BL099',
    url: 'https://www.bequiet.com/en-us/products/silent-wings-pro-4-140mm-pwm',
  },
  {
    title: 'be quiet! · Silent Wings Pro 4 · datasheet V1/24',
    url: 'https://cdn.shopify.com/s/files/1/1021/3389/1404/files/Datasheet_67d6e566-59f2-49ec-ad3e-b4c0e90cec35.pdf?v=1795704228',
    page: 2,
  },
  {
    title: 'be quiet! · Mounting fittings',
    url: 'https://cdn.shopify.com/s/files/1/1021/3389/1404/files/Manual_aac45149-d29b-48e3-b6f4-1710fef36bdb.pdf?v=1795704483',
    page: 1,
  },
  {
    title: 'HWCooling · BL099 · April 2023 sample, figures 02 to 05',
    url: 'https://www.hwcooling.net/en/bequiet-silent-wings-pro-4-bl099-a-140mm-sovereign-review/',
  },
  {
    title: 'Club386 · speed switch modes',
    url: 'https://www.club386.com/be-quiet-silent-wings-pro-4-140mm-pwm-review/',
  },
]
const bounds: Record<string, [string, Vector, Vector]> = {
  frame: ['收口式风道与侧边铭牌', [139.87601, 139.87601, 24.537], [0, 0, 0.0285]],
  impeller: ['七片波纹叶轮', [129.63619, 128.45776, 19.7], [-0.24176, -0.82981, 1.96]],
  brace: ['弧形后支架与导线槽', [121.92189, 121.92189, 3.912], [0, 0, -10.166]],
  cushion: ['可拆冷排安装角件', [140, 140, 25], [0, 0, 0]],
  hub: ['后架截圆铭牌', [47.77198, 35.272, 0.142], [0, 6.25, -12.013]],
  'speed-switch': ['三段限速滑钮', [17.93448, 4.354, 0.922], [-2, -16.67, -11.886]],
}
export const swCatalog = Object.entries(bounds).map(([role, [title, size, at]]): FanStock => ({
  id: 'fan-sw4-pro-bl099-' + role,
  title: 'BL099 · ' + title,
  version: '1.0.0',
  footprint: 'FAN-BL099-' + role.toUpperCase(),
  group: 'fan',
  mount: 'other',
  scope: 'common',
  mpn: ['BL099'],
  mechanical: true,
  pins: null,
  pitch: null,
  size,
  at,
  role,
  shape: 'wings',
  side: checked(swSides[role]),
  spin: role === 'impeller',
  sources,
  note: '限黑色 140 mm BL099 出厂冷排装配。叶形和波纹周期按双面实拍提取。截面、起伏幅度、卡扣深度和局部材料为近似。电机封闭，不展示无实物证据的内构。',
}))
export const swKit = {
  product: 'sw4-pro',
  name: 'Silent Wings Pro 4 140mm PWM',
  sku: 'BL099',
  shape: 'wings',
  bearing: 'FDB',
  rpm: 2400,
  revision: 'BL099 · SIW4-14025-HF-PWM · 2022/05/14',
  width: 140,
  height: 140,
  depth: 25,
  total: 25,
  pitch: 124.5,
  bore: 4.6,
  count: 7,
  pivot: [0, 0, 0],
  spin: 1,
  flow: [0, 0, -1],
  sources,
  wire: [
    [20.48, 27.16, -10.56],
    [38.71, 30.14, -10.56],
    [47.43, 29.8, -10.56],
    [54.84, 28.77, -10.56],
    [57.62, 28.13, -10.56],
    [62.93, 28.13, -9.93],
    [70, 28.13, -9.45],
  ],
  parts: swCatalog.map(({ id, role, at, size, side, spin, footprint }) => ({
    id,
    role,
    at,
    size,
    side,
    spin,
    footprint,
  })),
  print: [
    { side: 'front', role: 'impeller', center: [0, 0, 11.267], diameter: 42.85 },
    { side: 'back', role: 'hub', center: [0, 0, -12.09], diameter: 47.772 },
  ],
  selector: {
    role: 'speed-switch',
    mode: 'UHS',
    stations: [
      { label: 'M', maxRpm: 1100, moveMm: [4, 0, 0] },
      { label: 'HS', maxRpm: 1900, moveMm: [2, 0, 0] },
      { label: 'UHS', maxRpm: 2400, moveMm: [0, 0, 0] },
    ],
  },
}
