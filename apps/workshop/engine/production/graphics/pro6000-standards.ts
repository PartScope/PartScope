import type { GaugeReader, GaugeSpec, GaugePlan } from '../types.ts'
import { bridgeStandards } from './pro6000-bridge.ts'
import { inspectStock } from './pcie-gauge.ts'
import { feBody, feSize, feFit, feGauge } from './pro6000-power.ts'
import { packageBody, packageSize, packageFit, packageGauge } from './pro6000-face.ts'
import { dpBody, dpSize, dpFit, dpGauge } from './pro6000-dp.ts'
const gn =
  'https://gamersnexus.net/gpus/nvidia-rtx-pro-6000-blackwell-benchmarks-tear-down-thermals-gaming-llm-acoustic-tests'
const blank =
  'https://www.techpowerup.com/336219/nvidia-rtx-pro-6000-blackwell-workstation-edition-pcb-layout-leaked-by-insider'
const pw = 'https://cdrdv2-public.intel.com/613768/613768_2.11.pdf'
const devices = [
  {
    id: 'dp20-receptacle',
    version: '1.0.0',
    title: 'DisplayPort · 20 位全尺寸母口 · 插合段',
    group: 'connector',
    mount: 'other',
    footprint: 'DP-20P-0.5-RIGHT-NOTCH-FULL-SIZE-MATING',
    pins: 20,
    pitch: 0.5,
    size: dpSize,
    fit: dpFit,
    sources: [
      {
        title: 'Yamaichi · IO catalog DPS 20 · 第 67 页，PDF 第 34 幅',
        url: 'https://www.yamaichi.de/media/Bilder/Downloads/Yamaichi_Electronics_IO.pdf',
        page: 34,
      },
      { title: 'GamersNexus · 拆下挡板的工作站版接口 9:58', url: gn },
    ],
    note: '全尺寸 DP 斜角、屏蔽壳、舌片、两排触点按公开机械图复原。实际供应商及隐藏焊脚不详，仅包含插合部位，不作为成品料号或链路认证。',
    make: dpBody,
    gauge: dpGauge,
  },
  {
    id: 'gb202-870-face',
    version: '1.0.0',
    title: 'NVIDIA GB202-870-A1 · 金属框与 163 处可辨贴片',
    mpn: ['GB202-870-A1'],
    group: 'semiconductor',
    mount: 'smd',
    mechanical: true,
    footprint: 'GB202-870-A1-VISIBLE-FACE-63.6x56.8',
    size: packageSize,
    fit: packageFit,
    pins: null,
    pitch: null,
    sources: [
      { title: 'GamersNexus · 600 W 实拆 16:47、18:54', url: gn },
      {
        title: 'NVIDIA RTX Blackwell PRO GPU Architecture · 表 1',
        url: 'https://www.nvidia.com/content/dam/en-zz/Solutions/design-visualization/quadro-product-literature/pdf/NVIDIA-RTX-Blackwell-PRO-GPU-Architecture-v1_1.pdf',
        page: 14,
      },
      { title: 'Chiphell 经 TechPowerUp · 短板焊区实拍', url: blank },
    ],
    note: '同一工作站版拆解的两张微距。金属框、露出基板和 163 处可辨贴片按原片测绘，遮挡区域及背面球图留空。外形和高度估计只用于外观装配。',
    make: packageBody,
    gauge: packageGauge,
  },
  {
    id: 'power-12v2x6-fe',
    version: '1.0.0',
    title: '12V-2×6 · 竖排 · 斜装插座 · 短板双汇流排',
    group: 'connector',
    mount: 'tht',
    footprint: 'CEM5-16P-UPRIGHT-2BUS-4SIDE-2TAB-3.0',
    pins: 16,
    pitch: 3,
    size: feSize,
    fit: feFit,
    sources: [
      { title: 'Intel 613768 · 12V-2×6 插合面 · 图 5-7 与 5-8', url: pw, page: 65 },
      { title: 'Intel 613768 · 端子位置 · 图 5-9', url: pw, page: 66 },
      { title: 'GamersNexus · 工作站卡实拆 13:38、18:54', url: gn },
      { title: 'Chiphell 经 TechPowerUp · 主板插座开窗与焊脚对照，图 2 及 3', url: blank },
    ],
    note: '插合面来自名义机械图。立式外壳、两片汇流焊脚、四个小孔及两侧支脚对应工作站版实拍和短板双面对照。插脚与外壳后段尺寸为估计，未复原封装内不可见的连线，不能用于制板。',
    make: feBody,
    gauge: feGauge,
  },
  ...bridgeStandards,
]
export const pro6000Standards = devices.map(({ gauge: _gauge, ...d }) => ({
  ...d,
  validate: (bytes: Buffer) => inspectStock(bytes, d.size, { type: d.id, contacts: d.pins, pitch: d.pitch }),
}))
export function pro6000Gauge(io: GaugeReader, g: GaugeSpec, plan: GaugePlan) {
  const device = devices.find((v) => v.id === g.type)
  if (!device) throw Error('缺少对应实物型号的量规 ' + g.type)
  return device.gauge(io, g, plan)
}
