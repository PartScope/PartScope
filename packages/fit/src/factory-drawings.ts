// Measured legacy releases. Chassis fit millimetres. Fixed sections end at the
// harness breakout. No routes to the motherboard are stored here.
type Point = readonly [number, number, number]
type Port = { at: Point; axis: Point; up?: Point }
type Lead = Port & {
  type: string
  hide?: string[]
  source?: string
  radius?: number
  owner?: string
  fixed?: Point[]
  cores?: number
  exitGrade?: string
  note?: string
  slot?: string
  device?: string
  location?: string
  pins?: number
  pitch?: number
  volts?: number
  amps?: number
  wireLength?: number
  ratedAmps?: number
  ampBasis?: string
}
type Hub = {
  id: string
  label: string
  owner: string
  source: string
  ports: (Port & { id: string; label: string; tach?: boolean; slots: string[] })[]
  control: Port & { cores: number; hide: string[]; fixed?: Point[]; radius?: number }
  power: Port
}
type Drawing = {
  frontIO?: Lead[]
  fanLeads?: Record<string, Partial<Lead> & { device: string }>
  sfxFace?: { delta: Record<string, Point>; hide: string[]; source: string }
  fanHub?: Hub
  layouts?: Record<string, Lead[]>
  trialEnvelope?: { width: number; height: number }
}
const drawings = new Map<string, Drawing>()
for (const hash of ['v-626d2ea68dd841', 'v-13bf6afcc2c247'])
  drawings.set(hash, {
    frontIO: [
      {
        type: 'usb3',
        at: [121, 164.345, 24],
        axis: [0, -1, 0],
        hide: ['front-wires'],
        source:
          'https://www.fractal-design.cn/app/uploads/2024/10/Torrent-Nano-Manual-V1.1_2024-10-28.pdf#page=17',
      },
      {
        type: 'typeE',
        at: [121, 164.345, -42],
        axis: [0, -1, 0],
        hide: ['front-wires'],
        source:
          'https://www.fractal-design.cn/app/uploads/2024/10/Torrent-Nano-Manual-V1.1_2024-10-28.pdf#page=17',
      },
      {
        type: 'audio',
        at: [121, 164.345, 51],
        axis: [0, -1, 0],
        hide: ['front-wires'],
        source:
          'https://www.fractal-design.cn/app/uploads/2024/10/Torrent-Nano-Manual-V1.1_2024-10-28.pdf#page=17',
      },
      {
        type: 'panel',
        at: [121, 164.345, 0],
        axis: [0, -1, 0],
        hide: ['front-wires'],
        source:
          'https://www.fractal-design.cn/app/uploads/2024/10/Torrent-Nano-Manual-V1.1_2024-10-28.pdf#page=17',
      },
      {
        type: 'argb',
        at: [-1.3, 101.9, 80.36],
        axis: [1, 0, 0],
        hide: ['argb-lead'],
        source: 'https://www.fractal-design.cn/app/uploads/2022/01/Torrent-Nano_Product-Sheet_EN.pdf#page=4',
      },
    ],
    fanLeads: {
      'front-180': {
        device: 'Dynamic X2 GP-18 PWM',
        source:
          'https://assets.fractal-design.com/files/uxzbxy2o/production/b0340a43de3a085483844e74539d4e87b9f136ca.pdf#page=5',
        radius: 1.36,
        at: [102, 90, -92],
        fixed: [
          [106.97, 30, -25.7],
          [106.14, 60, -54],
          [106.14, 79, -77],
          [106.14, 88, -89],
          [102, 90, -92],
        ],
        axis: [-4.14, 2, -3],
        pins: 4,
        volts: 12,
        wireLength: 1000,
        amps: 0.35,
        ampBasis: 'maximum',
        hide: ['gp-wire'],
        note: '线长与最大电流取自同型号风扇，随箱版本待核。',
      },
    },
  })
for (const hash of ['v-eb92b6c8631d42'])
  drawings.set(hash, {
    frontIO: [
      {
        type: 'usb3',
        at: [217.95, -125.54, 21],
        radius: 2.21,
        axis: [-1, 0, 0],
        owner: 'switch-card',
        hide: ['switch-leads'],
        source: 'https://gzhls.at/blob/ldb/0/2/2/6/42c1d488002dfe18dd20448f4b6434a7f47f.pdf#page=3',
        exitGrade: 'inferred',
      },
      {
        type: 'typeE',
        at: [223.95, -125.54, -19.07],
        radius: 2.62,
        axis: [-1, 0, 0],
        owner: 'switch-card',
        hide: ['switch-leads'],
        source: 'https://gzhls.at/blob/ldb/0/2/2/6/42c1d488002dfe18dd20448f4b6434a7f47f.pdf#page=3',
        exitGrade: 'inferred',
      },
      {
        type: 'audio',
        at: [223.95, -125.54, -37.26],
        radius: 1.71,
        axis: [-1, 0, 0],
        owner: 'switch-card',
        hide: ['switch-leads'],
        source: 'https://gzhls.at/blob/ldb/0/2/2/6/42c1d488002dfe18dd20448f4b6434a7f47f.pdf#page=3',
        exitGrade: 'inferred',
      },
      {
        type: 'panel',
        at: [223.95, -125.54, -55.14],
        radius: 1.51,
        axis: [-1, 0, 0],
        owner: 'switch-card',
        hide: ['switch-leads'],
        source: 'https://gzhls.at/blob/ldb/0/2/2/6/42c1d488002dfe18dd20448f4b6434a7f47f.pdf#page=3',
        exitGrade: 'inferred',
      },
    ],
    fanLeads: {
      'rear-140-a': {
        slot: 'rear-140-a',
        device: 'MasterFrame 400 Mesh Gold · 140 × 30 mm',
        location: '后置原装扇',
        owner: 'fan-arms',
        fixed: [
          [-207.94, 51.4, 49.5],
          [-208.13, 67.4, 52.5],
          [-208.15, 88.4, 52.5],
          [-208.16, 102.4, 53.5],
          [-207.64, 107.4, 58.5],
          [-204, 109.4, 74.5],
        ],
        at: [-204, 109.4, 74.5],
        axis: [0.22020218103562497, 0.1209902093602335, 0.967921674881868],
        hide: ['fan-cable'],
        source:
          'https://www.coolermaster.com/en-global/products/masterframe-400-mesh-gold-limited-edition.html',
        pins: 4,
        volts: 12,
        pitch: 2.54,
        radius: 1.35,
        exitGrade: 'inferred',
        note: '四针 PWM 端子按模型推定，原装扇线长、额定电流和调速方式待核。',
      },
    },
    sfxFace: {
      delta: {
        '3a': [-12.5, 0, -11.25],
        '3b': [-12.5, 0, -11.25],
        '3a-outer': [-12.5, 0, -11.25],
        '3b-outer': [-12.5, 0, -11.25],
        '3c': [11.25, 0, -12.5],
      },
      hide: ['power-atx-screws'],
      source: 'https://gzhls.at/blob/ldb/0/2/2/6/42c1d488002dfe18dd20448f4b6434a7f47f.pdf#page=7',
    },
  })
for (const hash of ['v-966db0bdf8a671'])
  drawings.set(hash, {
    frontIO: [
      {
        type: 'usb3',
        at: [154.005, 228.64, -96.6],
        axis: [-1, 0, 0],
        radius: 2.04,
        hide: ['lead-usb19'],
        source: 'https://www.silverstonetek.com/downloads/Manual/case/Multi-FLP02-Manual.pdf#page=19',
        fixed: [
          [205.375, 229.04, -34],
          [201.725, 229.04, -40],
          [198.805, 229.04, -54],
          [193.215, 229.04, -63],
          [183.925, 229.04, -75.5],
          [182.005, 229.04, -84],
          [178.125, 228.74, -92.42],
          [164.005, 228.64, -96.6],
          [154.005, 228.64, -96.6],
        ],
      },
      {
        type: 'typeE',
        at: [154.005, 223.22, -101.13],
        axis: [-1, 0, 0],
        radius: 2.14,
        hide: ['lead-type-e'],
        source: 'https://www.silverstonetek.com/downloads/Manual/case/Multi-FLP02-Manual.pdf#page=19',
        fixed: [
          [205.375, 223.62, -35.74],
          [201.725, 223.62, -42],
          [198.805, 223.62, -54],
          [193.215, 223.62, -63],
          [183.925, 223.62, -75.5],
          [182.005, 223.62, -84],
          [178.125, 223.32, -94.4],
          [164.005, 223.22, -101.13],
          [154.005, 223.22, -101.13],
        ],
      },
      {
        type: 'audio',
        at: [154.005, 219.28, -96.5],
        axis: [-1, 0, 0],
        radius: 1.43,
        hide: ['lead-hda'],
        source: 'https://www.silverstonetek.com/downloads/Manual/case/Multi-FLP02-Manual.pdf#page=19',
        fixed: [
          [205.375, 219.68, -37.48],
          [201.725, 219.68, -44],
          [198.805, 219.68, -54],
          [193.215, 219.68, -63],
          [183.925, 219.68, -75.5],
          [182.005, 219.68, -84],
          [178.125, 219.38, -92.32],
          [164.005, 219.28, -96.5],
          [154.005, 219.28, -96.5],
        ],
      },
      {
        type: 'panel',
        at: [79.005, 65, -49.76],
        axis: [-1, 0, 0],
        radius: 1.49,
        hide: ['lead-fpanel'],
        source: 'https://www.silverstonetek.com/downloads/Manual/case/Multi-FLP02-Manual.pdf#page=20',
        fixed: [
          [213.105, 66, -41],
          [178.245, 66, -43],
          [117.005, 67, -48.4],
          [94.005, 66, -49.76],
          [79.005, 65, -49.76],
        ],
      },
    ],
    fanLeads: {
      'in-a': {
        fixed: [
          [183.955, -41.52, -25.47],
          [183.955, -47.97, -32.45],
          [183.955, -55.86, -41.24],
          [183.955, -63.5, -49.97],
          [183.955, -65.67, -55.47],
          [183.955, -65.67, -59.26],
          [183.955, -65.67, -60],
        ],
        at: [183.955, -65.67, -60],
        axis: [0, 0, -1],
        hide: ['in-a-wire'],
        device: 'VS120B',
        pins: 4,
        pitch: 2.54,
        volts: 12,
        wireLength: 500,
        ratedAmps: 0.11,
        radius: 1.6,
        exitGrade: 'inferred',
        source: 'https://www.silverstonetek.com/cn/product/info/fans/vs120b/',
      },
      'in-b': {
        fixed: [
          [183.955, -161.52, -25.47],
          [183.955, -167.97, -32.45],
          [183.955, -175.86, -41.24],
          [183.955, -183.5, -49.97],
          [183.955, -185.67, -55.47],
          [183.955, -185.67, -59.26],
          [183.955, -185.67, -60],
        ],
        at: [183.955, -185.67, -60],
        axis: [0, 0, -1],
        hide: ['in-b-wire'],
        device: 'VS120B',
        pins: 4,
        pitch: 2.54,
        volts: 12,
        wireLength: 500,
        ratedAmps: 0.11,
        radius: 1.6,
        exitGrade: 'inferred',
        source: 'https://www.silverstonetek.com/cn/product/info/fans/vs120b/',
      },
      out: {
        fixed: [
          [-221.145, 106.88, 12.03],
          [-221.145, 100.43, 5.05],
          [-221.145, 92.54, -3.74],
          [-221.145, 84.9, -12.47],
          [-221.145, 82.73, -17.97],
          [-221.145, 82.73, -21.76],
          [-221.145, 82.73, -22.5],
          [-220.995, 82.73, -24.64],
        ],
        at: [-220.995, 82.73, -24.64],
        axis: [0.7870688250445188, 0.6168651916286416, 0],
        hide: ['out-wire'],
        device: 'VS120B',
        pins: 4,
        pitch: 2.54,
        volts: 12,
        wireLength: 500,
        ratedAmps: 0.11,
        radius: 1.6,
        exitGrade: 'inferred',
        source: 'https://www.silverstonetek.com/cn/product/info/fans/vs120b/',
      },
    },
    fanHub: {
      id: 'flp02-pwm',
      label: 'FLP02 PWM',
      owner: 'hub-pcb',
      source: 'https://www.silverstonetek.com/downloads/Manual/case/Multi-FLP02-Manual.pdf#page=20',
      ports: [
        {
          id: 'pwm-1',
          label: 'FAN 1 · FG',
          tach: true,
          at: [86.635, 60, 11.7],
          axis: [-1, 0, 0],
          up: [0, -1, 0],
          slots: ['in-a'],
        },
        { id: 'pwm-2', label: 'FAN 2', at: [86.635, 60, 25.4], axis: [-1, 0, 0], up: [0, -1, 0], slots: [] },
        {
          id: 'pwm-3',
          label: 'FAN 3',
          at: [86.635, 60, 39.1],
          axis: [-1, 0, 0],
          up: [0, -1, 0],
          slots: ['in-b'],
        },
        { id: 'pwm-4', label: 'FAN 4', at: [86.635, 70, 46], axis: [-1, 0, 0], up: [0, 0, 1], slots: [] },
        { id: 'pwm-5', label: 'FAN 5', at: [86.635, 80, 39.1], axis: [-1, 0, 0], up: [0, 1, 0], slots: [] },
        { id: 'pwm-6', label: 'FAN 6', at: [86.635, 80, 25.4], axis: [-1, 0, 0], up: [0, 1, 0], slots: [] },
        { id: 'pwm-7', label: 'FAN 7', at: [86.635, 80, 11.7], axis: [-1, 0, 0], up: [0, 1, 0], slots: [] },
        {
          id: 'pwm-8',
          label: 'FAN 8',
          at: [86.635, 80, -2],
          axis: [-1, 0, 0],
          up: [0, 1, 0],
          slots: ['out'],
        },
      ],
      control: {
        at: [79.295, 70, -28.65],
        axis: [-1, 0, 0],
        up: [0, 1, 0],
        hide: ['lead-feedback'],
        cores: 2,
      },
      power: { at: [86.675, 60, -10.61], axis: [-1, 0, 0], up: [0, 1, 0] },
    },
  })
for (const hash of ['v-0e33667203f64d'])
  drawings.set(hash, {
    frontIO: [
      {
        type: 'usb3',
        at: [157.4, -64, 31],
        fixed: [
          [157.4, -64, 36.9],
          [157.4, -64, 31],
        ],
        axis: [0, 0, -1],
        radius: 2.33,
        hide: ['io-bundle'],
        source: 'https://lian-li.com/product/a4h2o/',
      },
      {
        type: 'typeE',
        at: [157.4, -16, 31],
        fixed: [
          [157.4, -16, 36.9],
          [157.4, -16, 31],
        ],
        axis: [0, 0, -1],
        radius: 2.29,
        hide: ['io-bundle'],
        source: 'https://lian-li.com/product/a4h2o/',
      },
      {
        type: 'audio',
        at: [157.4, -40.5, 31],
        fixed: [
          [157.4, -40.5, 36.9],
          [157.4, -40.5, 31],
        ],
        axis: [0, 0, -1],
        radius: 1.51,
        hide: ['io-bundle'],
        source: 'https://lian-li.com/product/a4h2o/',
      },
      {
        type: 'panel',
        pins: 2,
        at: [151.34, 43.5, 27],
        fixed: [
          [153.1, 59.05, 58.85],
          [152.89, 59.05, 54.39],
          [150.53, 56.5, 50.58],
          [150.23, 51.5, 43.66],
          [151.34, 43.5, 27],
        ],
        axis: [0, -0.7259526839058266, -0.6877446479107832],
        radius: 1.3,
        hide: ['switch-leads'],
        source: 'https://lian-li.com/product/a4h2o/',
      },
    ],
  })
for (const hash of ['v-a389f9b37386a4'])
  drawings.set(hash, {
    frontIO: [
      {
        type: 'usb3',
        at: [85.9, 117.235, 0],
        axis: [-1, 0, 0],
        hide: ['front-leads'],
        source: 'https://www.bilibili.com/video/BV1PzdMYyEcA/?t=328',
      },
      {
        type: 'typeE',
        at: [92.9, 94.735, 0],
        axis: [-1, 0, 0],
        hide: ['front-leads'],
        source: 'https://www.bilibili.com/video/BV1PzdMYyEcA/?t=328',
      },
      {
        type: 'panel',
        at: [100.35, 76.235, 0],
        axis: [-1, 0, 0],
        hide: ['power-lead'],
        source: 'https://www.bilibili.com/video/BV1PzdMYyEcA/?t=328',
        pins: 2,
      },
    ],
    layouts: {
      vertical: [
        {
          type: 'usb3',
          at: [85.9, -117.235, 0],
          axis: [-1, 0, 0],
          hide: ['front-leads'],
          source: 'https://www.bilibili.com/video/BV1PzdMYyEcA/?t=328',
        },
        {
          type: 'typeE',
          at: [92.9, -94.735, 0],
          axis: [-1, 0, 0],
          hide: ['front-leads'],
          source: 'https://www.bilibili.com/video/BV1PzdMYyEcA/?t=328',
        },
        {
          type: 'panel',
          at: [100.35, -76.235, 0],
          axis: [-1, 0, 0],
          hide: ['power-lead'],
          source: 'https://www.bilibili.com/video/BV1PzdMYyEcA/?t=328',
          pins: 2,
        },
      ],
      'vertical-long': [
        {
          type: 'usb3',
          at: [85.9, -117.235, 0],
          axis: [-1, 0, 0],
          hide: ['front-leads'],
          source: 'https://www.bilibili.com/video/BV1PzdMYyEcA/?t=328',
        },
        {
          type: 'typeE',
          at: [92.9, -94.735, 0],
          axis: [-1, 0, 0],
          hide: ['front-leads'],
          source: 'https://www.bilibili.com/video/BV1PzdMYyEcA/?t=328',
        },
        {
          type: 'panel',
          at: [100.35, -76.235, 0],
          axis: [-1, 0, 0],
          hide: ['power-lead'],
          source: 'https://www.bilibili.com/video/BV1PzdMYyEcA/?t=328',
          pins: 2,
        },
      ],
    },
    fanLeads: {
      'top-6028-1': {
        device: 'EIXA 6028 × 3',
        source: 'https://www.bilibili.com/video/BV1PzdMYyEcA/?t=456',
        note: '三只离心扇沿专架束线。未核实板端针脚、转接线、总电流和线长。',
      },
      'top-6028-2': {
        device: 'EIXA 6028 × 3',
        source: 'https://www.bilibili.com/video/BV1PzdMYyEcA/?t=456',
        note: '三只离心扇沿专架束线。未核实板端针脚、转接线、总电流和线长。',
      },
      'top-6028-3': {
        device: 'EIXA 6028 × 3',
        source: 'https://www.bilibili.com/video/BV1PzdMYyEcA/?t=456',
        note: '三只离心扇沿专架束线。未核实板端针脚、转接线、总电流和线长。',
      },
    },
  })
for (const hash of ['v-9238bdfd5c964a'])
  drawings.set(hash, {
    frontIO: [
      {
        type: 'panel',
        pins: 2,
        at: [165.17, -6.16123, 61.4775],
        axis: [0, 0, -1],
        radius: 1.362,
        hide: ['switch-lead'],
        source: 'https://formdt1.com/products/t1ref',
      },
    ],
  })
for (const hash of ['v-269d30e4b44946'])
  drawings.set(hash, {
    frontIO: [
      {
        type: 'usb3',
        at: [171.415, 247.6215, -93.628],
        axis: [0, -1, 0],
        radius: 2.21,
        hide: ['lead-usb19'],
        source: 'https://antec.com/product/case/flux-pro-noctua-edition',
        fixed: [
          [171.415, 250.8515, -93.628],
          [171.415, 247.6215, -93.628],
        ],
      },
      {
        type: 'typeE',
        at: [142.135, 247.6215, -93.628],
        axis: [0, -1, 0],
        radius: 2.14,
        hide: ['lead-type-e'],
        source: 'https://antec.com/product/case/flux-pro-noctua-edition',
        fixed: [
          [142.135, 250.8515, -93.628],
          [142.135, 247.6215, -93.628],
        ],
      },
      {
        type: 'audio',
        at: [198.565, 247.6215, -93.628],
        axis: [0, -1, 0],
        radius: 1.54,
        hide: ['lead-hda'],
        source: 'https://antec.com/product/case/flux-pro-noctua-edition',
        fixed: [
          [198.565, 250.8515, -93.628],
          [198.565, 247.6215, -93.628],
        ],
      },
      {
        type: 'panel',
        at: [218.505, 247.6215, -93.628],
        axis: [0, -1, 0],
        radius: 1.65,
        hide: ['lead-fpanel'],
        source: 'https://antec.com/product/case/flux-pro-noctua-edition',
        fixed: [
          [218.505, 250.8515, -93.628],
          [218.505, 247.6215, -93.628],
        ],
      },
      {
        type: 'usb2',
        at: [193.9, -155.3, 92.792],
        axis: [0, 0, -1],
        radius: 1.59,
        hide: ['lead-temp'],
        source: 'https://www.hardwareasylum.com/reviews/cases/noctua_flux-pro/page2.aspx',
        fixed: [
          [179.035, -158.9185, 110.802],
          [188.295, -158.9585, 107.522],
          [193.235, -156.7285, 101.202],
          [193.9, -155.3, 92.792],
        ],
      },
    ],
  })
for (const hash of ['v-b94043508c4846'])
  drawings.set(hash, {
    frontIO: [
      {
        type: 'usb3',
        at: [45, -154, -89],
        axis: [0, 1, 0],
        fixed: [
          [160.27, -243.35, 85.93],
          [154, -238.43, 73.83],
          [92, -239.04, 72.23],
          [65, -232, 64],
          [48, -224, 32],
          [46, -204.79, -51.44],
          [46, -194, -76],
          [45, -181, -88],
          [45, -167, -89],
          [45, -154, -89],
        ],
        hide: ['lead-usb'],
        source: 'https://www.alktech.co/articles/review-phanteks-evolv-x2-matrix-pc-case',
        radius: 3.6,
      },
      {
        type: 'typeE',
        at: [56, -154, -87],
        axis: [0, 1, 0],
        fixed: [
          [195.66, -243.64, 85.96],
          [185.21, -231.22, 78.57],
          [109.48, -227.14, 72.22],
          [78, -221.27, 67.81],
          [58, -210.98, 30.47],
          [57, -200.15, -56.37],
          [57, -190.73, -77.6],
          [56, -178, -86],
          [56, -167, -87],
          [56, -154, -87],
        ],
        hide: ['lead-type-e'],
        source: 'https://phanteks.com/manuals/Evolv_X2_Manual_v1.2.pdf#page=20',
        radius: 2.6,
      },
      {
        type: 'audio',
        at: [33, -154, -95],
        axis: [0, 1, 0],
        fixed: [
          [125.08, -243.84, 85.13],
          [110.52, -246.91, 80.91],
          [75.29, -247.19, 82.43],
          [50, -231.17, 80.3],
          [35, -222.44, 53.71],
          [34, -219.34, -21.27],
          [34, -202.26, -71.34],
          [33, -184.47, -93.97],
          [33, -168, -95],
          [33, -154, -95],
        ],
        hide: ['lead-audio'],
        source: 'https://phanteks.com/manuals/Evolv_X2_Manual_v1.2.pdf#page=20',
        radius: 1.7,
      },
      {
        type: 'panel',
        at: [37, 196, -92],
        axis: [0, -1, 0],
        fixed: [
          [158.76, 279.31, -91.22],
          [159.89, 265.11, -82.22],
          [162.63, 246.53, -78.61],
          [148, 234, -81],
          [123.13, 230.93, -85.87],
          [71, 230, -86],
          [47, 227.4, -86],
          [39, 220, -86],
          [37, 207, -92],
          [37, 196, -92],
        ],
        hide: ['lead-front'],
        source: 'https://www.alktech.co/articles/review-phanteks-evolv-x2-matrix-pc-case',
        radius: 1.7,
      },
      {
        type: 'argb',
        at: [49, 196, -89],
        axis: [0, -1, 0],
        fixed: [
          [108.64, 278.51, -93.2],
          [105.09, 260.17, -83.73],
          [99, 247, -76],
          [89, 239, -75],
          [68, 234, -77],
          [56, 228, -81],
          [52, 220, -85],
          [49, 208, -89],
          [49, 196, -89],
        ],
        hide: ['lead-drgb', 'drgb-adapter'],
        source: 'https://phanteks.com/product/evolv-x2-matrix-black/',
        radius: 1.4,
      },
    ],
  })
// Legacy drawing: verified clear PCB rectangle in the fixed tray frame (mm).
// Independent of the manufacturer form list, not a cable clearance.
drawings.get('v-626d2ea68dd841')!.trialEnvelope = { width: 208, height: 170 }
export const factoryDrawing = (hash: string) => drawings.get(hash)
