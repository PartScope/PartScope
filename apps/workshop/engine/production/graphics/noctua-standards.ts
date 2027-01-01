import { inspectStock } from './pcie-gauge.ts'
import { cem4, processor, twelveVHPWR, kpa } from './noctua4080-components.ts'
import { ad103 } from './noctua4080-survey.ts'
import { mlp55Standard } from './noctua4080-mlp55.ts'
export { noctuaGauge } from './noctua4080-gauges.ts'

const board =
  'https://overclockers.ru/lab/show/128691/obzor-i-testirovanie-videokarty-asus-geforce-rtx-4080-noctua-oc-edition'
const photographs =
  'https://www.computerbase.de/artikel/grafikkarten/asus-geforce-rtx-4080-noctua-oc-test.83630/'
const hplus =
  'https://www.hardwareluxx.de/index.php/artikel/hardware/grafikkarten/60865-noch-immer-die-leiseste-die-asus-geforce-rtx-4080-noctua-oc-edition-im-test.html?start=1'
export const noctuaStandards = [
  mlp55Standard,
  {
    id: 'pcie-x16-cem4',
    group: 'connector',
    mount: 'other',
    title: 'PCIe 4.0 ×16 · 16 GT/s · A1 和 B81 短指',
    footprint: 'PCIe-CEM-4.0-X16-164P-1.00-16GT-Edge',
    size: [84.3, 7, 1.57],
    pins: 164,
    pitch: 1,
    sources: [
      {
        title: 'PCI Express CEM 4.0 §9.2.6 · 图 78',
        url: 'https://studylib.net/doc/27718841/pcie-cem-spec-r4-v9-12072018-ncb',
      },
      {
        title: 'Samtec · 16 GT/s 到 32 GT/s 卡边差异',
        url: 'https://suddendocs.samtec.com/notesandwhitepapers/samtec-slides_pcie-32g-and-64g-system-design-and-test-challenges_designcon-2020.pdf',
        page: 25,
      },
      { title: 'ComputerBase · 4080 Noctua OC 背面实拍 A1', url: photographs },
    ],
    fit: {
      key: 12.15,
      notch: 1.9,
      pad: [0.7, 3.91],
      short: ['A1', 'B81'],
      detection: 3.2,
      bevel: 20,
      reference: 'CEM 4.0',
    },
    note: 'x16 插卡，背面 A1 短指由实拍复核。正面 B81 取标准名义尺寸。未使用的检测位按等长触点处理。无内部平面、层叠及网络。',
    make: cem4,
  },
  {
    id: 'power-12vhpwr',
    group: 'connector',
    mount: 'tht',
    title: '12VHPWR H+ · 反向直角 12+4 插座 · 封闭后盖',
    footprint: 'CEM-5.0-12VHPWR-HPLUS-RA-REVERSE-16P-3.00',
    size: [18.85, 15.79, 14.43],
    pins: 16,
    pitch: 3,
    sources: [
      {
        title: 'CJT C3030WRE-F-2x6P-A · H+ 插合面参照，普通方向',
        url: 'https://cjt.com/up/C3030WRE-F-2x6P-A_dwg.pdf',
        page: 1,
      },
      {
        title: 'HW Busters · H+ 与 H++ 两排接触深度对照',
        url: 'https://hwbusters.com/psus/will-my-atx-v3-0-psu-or-my-gpu-be-compatible-with-12v-2x6-do-i-need-a-new-cable-psu-gpu-everything-you-need-to-know/',
      },
      { title: 'Hardwareluxx · 4080 Noctua 实装插合面', url: hplus },
      { title: 'Overclockers · J5005 背盖及反向焊尾', url: board },
    ],
    fit: {
      series: '12VHPWR H+',
      tip: [2.4, 0.45],
      datum: [0, -2.105, 4.035],
      powerPitch: 3,
      sensePitch: 2,
      version: 'covered',
      direction: 'reverse',
    },
    note: '2023 年样品。插合端采用 H+ 公称针长，反向安装孔位、背盖和焊尾根据 J5005 实拍及同类反向板座拟合。未确认原厂插座料号，不用于生产或插合认证。',
    make: twelveVHPWR,
  },
  {
    id: 'micron-d8bzf',
    group: 'semiconductor',
    mount: 'smd',
    title: 'Micron D8BZF · GDDR6X · KPA 180 球',
    footprint: 'FBGA-180_12x14_P0.75_MO-328-KPA',
    mpn: ['MT61K512M32KPA-24:U', 'D8BZF'],
    size: [12, 14, 1.1],
    pins: 180,
    pitch: 0.75,
    sources: [
      {
        title: 'Micron · 同型 KPA 封装图 3',
        url: 'https://datasheet.octopart.com/MT61K512M32KPA-14%3AB-Micron-datasheet-149529543.pdf',
        page: 6,
      },
      { title: 'D8BZF · 封装料号', url: 'https://www.gpufix.de/en/d8bzf-r.html' },
      { title: 'Overclockers · 同卡 D8BZF 顶标', url: board },
    ],
    fit: { rows: 18, columnsPerSide: 5, diameter: 0.47, seating: 0.34 },
    note: '顶面据实装照片。外形与球阵列参照同一 KPA 机械封装图，不借用其他存储器的电气引脚定义。',
    make: kpa,
  },
  {
    id: 'ad103-301',
    group: 'semiconductor',
    mount: 'smd',
    title: 'AD103-301-A1 · 85 处封装贴片 · 正面',
    footprint: 'AD103-301-A1-VISIBLE-FACE-40x40',
    mpn: ['AD103-301-A1'],
    size: [40, 40, 1.745],
    mechanical: true,
    pins: null,
    pitch: null,
    sources: [
      { title: 'Overclockers · AD103-301-A1 微距', url: board },
      {
        title: 'NVIDIA · Ada 架构附录 B，378.6 mm²',
        url: 'https://images.nvidia.com/aem-dam/Solutions/geforce/ada/nvidia-ada-gpu-architecture.pdf',
        page: 35,
      },
    ],
    fit: {
      die: ad103.die,
      standOff: 0.278,
      passives: 85,
      photo: ad103.photo,
      registration: ad103.digest,
      orientation: 0,
    },
    note: '85 处可辨贴片按独立样品逐点实拍配准。晶粒长宽按照片和面积估计，载板高度及层厚估计。背面球阵列和功能网络未公开。',
    make: processor,
  },
].map((p) => ({
  ...p,
  version: '1.0.0',
  validate: (bytes: Buffer) => inspectStock(bytes, p.size, { type: p.id, contacts: p.pins, pitch: p.pitch }),
}))
