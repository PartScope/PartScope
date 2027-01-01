import { holes, windowOf } from './reference.ts'

// This is independent, synthetic test input to the same declarative tools
// as a production agent. No model-building or review hooks live here.
export const families: Record<string, string> = {
  U2: 'lqfp48-7x7-p050',
  J2: 'header-3p-p20-window',
  U1: 'lqfp48-7x7-p050',
  L1: 'choke-window-951-734',
  C1: 'can-smd-d63-h71',
  J1: 'header-3p-p20-window',
}
export type Images = Record<string, string> & { front: string; bare: string; back: string }
export function outline(images: Images, board = false) {
  const parts: { id: string; source: string; box: number[]; [k: string]: unknown }[] = [],
    zones: Record<string, unknown>[] = []
  const put = (
    id: string,
    name: string,
    kind: string,
    material: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    detail: string,
    explode = [0, 0, 0],
  ) =>
    parts.push({
      id,
      name,
      kind,
      material,
      source: id === 'HS1' ? images.front : images.bare,
      box: windowOf(x, y, w, h),
      z,
      d,
      angle: 0,
      detail,
      hotspot: true,
      description: detail,
      explode,
      level: 'observed',
      side: id === 'PCB' ? 'both' : 'front',
      ...(id === 'PCB' ? {} : { parent: id === 'HS1' ? 'U1' : 'PCB' }),
      ...(id === 'HS1' ? { marking: 'T47' } : id === 'PCB' ? { marking: 'T47-PCB' } : {}),
    })
  put('PCB', '六孔校验基板', 'base', 'mask', 44, 27, -3.55, 88, 54, 1.6, '面板四角和热扩散器两侧有贯穿定位孔')
  put(
    'U1',
    'FK48 校验芯片',
    'ic',
    'resin',
    44,
    27,
    -2,
    9,
    9,
    1.5,
    '中央方形树脂封装，四侧各十二个弯脚',
    [0, 0, 7],
  )
  put(
    'HS1',
    '中央梳齿散热器',
    'spreader',
    'aluminium',
    44,
    27,
    1.55,
    22,
    22,
    5.6,
    '中心有 T47 字样，左右各五道铝肋',
    [0, 0, 19],
  )
  put(
    'C1',
    '滤波罐',
    'passive',
    'aluminium',
    17,
    17,
    0.8,
    6.3,
    6.3,
    7.1,
    '左上角圆形铝罐和折弯脚垫',
    [0, 0, 4],
  )
  put(
    'L1',
    '折弯屏蔽电感',
    'power',
    'resin',
    17,
    34,
    -0.472,
    13,
    7.34,
    4.556,
    '左下角矩形封装，侧窗内有铜片',
    [-3, 0, 5],
  )
  put(
    'J1',
    '三位测试端子',
    board ? 'socket' : 'contact',
    'plastic',
    72,
    20,
    0.235,
    9.31,
    4.355,
    5.97,
    '右上开窗式三触点端子，间距 2 mm',
    [3, 0, 5],
  )
  put(
    'F1',
    '十字螺帽',
    'fastener',
    'nickel',
    72,
    37,
    -1.95,
    6,
    6,
    1.6,
    '右下圆肩螺帽，帽面有十字槽',
    [0, 0, 9],
  )
  if (board) {
    put(
      'U2',
      'FK48 选择开关',
      'ic',
      'resin',
      60.2,
      11.5,
      -2,
      9,
      9,
      1.5,
      '右上第二颗方形封装，将 U1 数据切换至一组端子',
      [0, 0, 7],
    )
    put(
      'J2',
      '第二组三位端子',
      'socket',
      'plastic',
      72,
      10,
      0.235,
      9.31,
      4.355,
      5.97,
      '开窗三端触点与 J1 同规格，两者互斥',
      [3, 0, 5],
    )
  }
  for (const [i, [x, y]] of holes.entries())
    zones.push({
      id: 'H' + (i + 1),
      name: '基准孔 ' + (i + 1),
      kind: 'bore',
      source: images.front,
      box: windowOf(x, y, 3.7, 3.7),
      z: 0,
      d: 10,
      allowed: ['PCB'],
      detail: '图纸孔心和通道边界，基板实体必须钻通',
    })
  return { parts, zones }
}
export function segments(images: Images) {
  const groups: { owner: string; note: string; segments: unknown }[] = []
  const group = (owner: string, note: string, segments: unknown) => groups.push({ owner, note, segments })
  group('PCB', '以轮廓和六孔位置为机械依据', [
    {
      type: 'plate',
      corner: 1.5,
      bevel: 0.05,
      holes: holes.map((_, i) => ({ kind: 'zone', zone: 'H' + (i + 1), clearance: 0.02 })),
      finish: { color: '#18454c', texture: 'matte' },
    },
    ...holes.map(([x, y]: [number, number]) => ({
      type: 'cylinder',
      size: [6.1, 6.1, 0.015],
      at: [x - 44, y - 27, -0.8075],
      holes: [{ kind: 'round', r: 1.97 }],
      material: 'gold',
    })),
    {
      type: 'box',
      material: 'gold',
      at: [-8, 9, -0.8075],
      size: [2.1, 2.1, 0.015],
      repeat: { count: 5, step: [4, 0, 0] },
    },
    {
      type: 'text',
      at: [0, 0, -0.806],
      rotate: [0, 180, 0],
      size: [15, 3.5, 0.001],
      text: {
        source: images.back,
        box: windowOf(44, 27, 15, 3.5),
        label: 'T47-PCB',
        family: 'engraved',
        ink: '#f5f5e8',
      },
    },
  ])
  const finish = { texture: 'brushed', color: '#b5bfc8' }
  const rib = (sign: number) => ({
    type: 'box',
    size: [0.69, 20.5, 4.6],
    at: [sign * 4.2, 0, 0.5],
    repeat: { step: [sign * 1.4, 0, 0], count: 5 },
    bevel: 0.073,
    finish,
  })
  group('HS1', '校验图中央凸台与左右各五根实体鳍片', [
    { type: 'box', size: [22, 22, 1], at: [0, 0, -2.3], bevel: 0.16, finish: { color: '#737d87' } },
    rib(-1),
    rib(1),
    { type: 'box', size: [4.6, 20.5, 4.6], at: [0, 0, 0.5], bevel: 0.08, finish },
    {
      type: 'text',
      at: [0, 0, 2.806],
      size: [4.1, 1.55, 0.004],
      text: {
        source: images.front,
        box: windowOf(44, 27, 4.1, 1.55),
        label: 'T47',
        family: 'engraved',
        weight: '600',
        ink: '#172534',
      },
    },
  ])
  group('F1', '帽顶实体十字凹槽及台阶', [
    { type: 'cylinder', size: [6, 6, 0.7], at: [0, 0, -0.45], bevel: 0.065 },
    {
      type: 'cylinder',
      size: [4.68, 4.68, 0.9],
      at: [0, 0, 0.35],
      bevel: 0.035,
      holes: [
        {
          kind: 'polygon',
          outline: [
            [-0.19, -1.4],
            [0.19, -1.4],
            [0.19, -0.19],
            [1.4, -0.19],
            [1.4, 0.19],
            [0.19, 0.19],
            [0.19, 1.4],
            [-0.19, 1.4],
            [-0.19, 0.19],
            [-1.4, 0.19],
            [-1.4, -0.19],
            [-0.19, -0.19],
          ],
        },
      ],
    },
  ])
  return groups
}
export const notes = {
  front: [
    '短边和长边约为五比八，中心为散热器',
    '四个角孔和左右两个中孔都露出板缘',
    '中央横排 T47 位于左右鳍片之间',
  ],
  back: [
    '反面自右向左对应同一矩形底板',
    '两组对称贯穿孔形成六个独立开口',
    '背面中心 T47-PCB 字码下方有五个方形测试点',
  ],
  side: ['高铝罐与散热器顶端位于同一高度', '右侧开窗式接口由正面向上伸出', '基板和散热器底座之间夹有芯片'],
  angle: ['较亮的铝肋沿边缘形成圆润高光', '左侧铝罐和折弯电感之间留有间隔', '六孔周围的板缘与侧边轮廓连续'],
  inside: [
    '移开中央散热器后露出方形黑色封装',
    '两个中孔分布在芯片左右的净空区',
    '芯片四侧有金属弯脚，右上为三位接口',
  ],
  explode: [
    '散热器向上移开，中央封装位于下方',
    '左右两列零件拉开后能看到降落位置',
    '右下螺帽独立分离且六孔留在基板上',
  ],
  clay: ['去掉底色后仍能识别十条散热肋', '十字形凹槽与基板孔均有可见立壁', '板边拐角和梳齿转角保留圆角'],
  detail: ['方形封装近角可见方向圆点', '四边弯脚各自成列且与封装分开', '树脂顶面与金属底脚明度分明'],
}
