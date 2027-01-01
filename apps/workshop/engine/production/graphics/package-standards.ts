import { makePackage } from './packages.ts'
import { inspectPackage } from './package-gauge.ts'
const head = {
  title: 'WATERFORCE 32G · P6 邻近区域及实装连接器近照，原图 4000 × 2252',
  url: 'https://i.redd.it/amhllxu7dzmf1.jpg',
}
const face = {
  title: 'WATERFORCE 32G · 原始拆解样品，正面清理后',
  url: 'https://i.redd.it/rntov5b7dzmf1.jpg',
}
const reverse = {
  title: 'WATERFORCE 32G · 拆下显卡冷头后，另一投影视点',
  url: 'https://i.redd.it/yi9hfzt8dzmf1.jpg',
}
const holtek = {
  title: 'Holtek HT32F52342/52 Rev. 1.60 · 48-pin LQFP (7 mm × 7 mm)',
  url: 'https://www.holtek.com.cn/webapi/116711/HT32F52342_52_Datasheetv160.pdf',
  page: 44,
}
export const packageStandards = [
  {
    id: 'choke-window-951-734',
    group: 'inductor',
    mount: 'smd',
    title: '折脚功率电感 · 9.51 × 7.34 mm 本体 · 外露端片',
    footprint: 'IND-FOLDED-951-734-E13',
    size: [13, 7.34, 4.556],
    pins: null,
    pitch: null,
    mechanical: true,
    fit: {
      body: [9.51, 7.34],
      bodyCenter: [-0.325, 0],
      height: 4.556,
      tabWidth: 3.46,
      exposedX: [1.42, 2.07],
    },
    sources: [face, reverse],
    note: '以原片 #17、#38、#77、#93、#94、#96 的外伸量和露铜端头校准。长端为 +X，另一端仅估计可见范围。装配按本体中心，顶标、内部绕组及额定参数不属于此公共机械件。',
  },
  {
    id: 'lqfp48-7x7-p050',
    group: 'semiconductor',
    mount: 'smd',
    title: 'LQFP-48 · 7 × 7 mm · 0.50 mm 间距 · 鸥翼脚',
    footprint: 'LQFP-48_7x7mm_P0.50_9mm-span',
    size: [9, 9, 1.5],
    pins: 48,
    pitch: 0.5,
    sources: [holtek, head],
    note: '按合泰手册第 44 页各边 12 脚。实拍只确认封装和厂标，不以封装推定具体料号。',
  },
  {
    id: 'can-smd-d63-h71',
    group: 'capacitor',
    mount: 'smd',
    title: '铝罐贴片件 · Ø6.3 × 7.1 mm · 黑色座与滚槽',
    footprint: 'CAP-AL-D6.3-H7.1-VISIBLE-FOOT',
    size: [6.3, 6.3, 7.1],
    pins: null,
    pitch: null,
    mechanical: true,
    sources: [face, reverse],
    note: '同板 31 次侧视圆周拟合与滚边位置，罐底焊脚不可见。只验外壳，底座和高度为摄影估计，不提供封装焊盘或极性定义。',
  },
  {
    id: 'header-3p-p20-window',
    group: 'connector',
    mount: 'other',
    title: '3 位立式护套座 · 2 mm · 开窗、背扣',
    footprint: '3P-P2-OPEN-WINDOW-N-MATCH',
    size: [9.31, 4.355, 5.97],
    pins: 3,
    pitch: 2,
    sources: [head, face, reverse],
    note: '按实物上两处相互正交的开窗护套及邻近 P6 间距估计。只重建外露触点，不指定连接器系列、尾脚、插合等级或信号。',
  },
  {
    id: 'header-2x6-p20-keyed',
    group: 'connector',
    mount: 'other',
    title: '2 × 6 位立式护套座 · 2 mm · 双导向口',
    footprint: '12P-2X6-P2-WALL-KEYED-S',
    size: [15.48, 6.26, 5.97],
    pins: 12,
    pitch: 2,
    sources: [head, reverse],
    note: '按板尾实物近照测得两排、每排六个触点与导向口。重建外露结构，尺寸按近照估计。未定义尾部连接方式及信号。',
  },
].map((q) => ({
  ...q,
  version: '1.0.0',
  make: () => makePackage(q.id),
  validate: (bytes: Buffer) => inspectPackage(q.id, bytes),
}))
