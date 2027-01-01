// Functional diagrams. Coordinates express stage order and branches only.
// They do not describe board placements, pin assignments or fabrication nets.
export const reading: Record<string, [string, string]> = {
  intro: ['TI · 变换器拓扑手册', 'https://www.ti.com/lit/eb/slyu036a/slyu036a.pdf'],
  passive: [
    'Eaton · 功率因数校正',
    'https://www.eaton.com/content/dam/eaton/products/electronic-components/resources/technical/eaton-power-factor-correction-pfc-app-notes.pdf',
  ],
  pfc: ['TI · PFC 基础', 'https://www.ti.com/lit/ml/slup390/slup390.pdf'],
  interleave: ['TI · UCC28070 交错控制', 'https://www.ti.com/lit/ds/symlink/ucc28070.pdf'],
  pole: ['TI · 图腾柱参考设计', 'https://www.ti.com/tool/TIDM-1007'],
  llc: [
    'Infineon · LLC 谐振变换',
    'https://www.infineon.com/product-information/how-does-a-gan-based-llc-converter-work',
  ],
  shift: ['TI · 移相全桥', 'https://www.ti.com/lit/an/snva610/snva610.pdf'],
  outputs: [
    'Tom’s Hardware · 输出整流及稳压',
    'https://www.tomshardware.com/reviews/power-supplies-101%2C4193-12.html',
  ],
  standby: [
    'Power Integrations · 反激变换',
    'https://www.power.com/products/innoswitch/innoswitch3-ce/inn3164c-h101',
  ],
  atx: ['Intel · ATX12VO 设计指南', 'https://cdrdv2-public.intel.com/613768/613768_2.11.pdf'],
  rails: [
    'ATX12VO · 主板供电分工',
    'https://www.tomshardware.com/news/msi-demoes-intel-atx12vo-power-savings',
  ],
  ...Object.fromEntries(
    Object.entries({
      2521: '海韵 TX-1600 Noctua Edition',
      2399: 'Corsair RM850x ATX 3.1',
      106: 'Thermaltake Smart Pro RGB 850 W',
      588: 'GameMax GP-400A rev.2',
      112: 'be quiet! Pure Power 10 600 W',
      1891: 'ROG Thor 1600T',
    }).map(([key, name]): [string, [string, string]] => [
      key,
      ['Cybenetics · ' + name, 'https://www.cybenetics.com/ISO17025/psus/' + key + '/'],
    ]),
  ),
}

const N = (
  id: string,
  label: string,
  icon: string,
  col: number,
  row = 1,
  description = '',
  tone = 'primary',
) => ({ id, label, icon, x: 90 + 184 * col, y: 86 + row * 138, description, tone })
const ac = N('ac', '交流输入', 'ac', 0, 1, '市电经输入滤波后进入前端，本页聚焦功率因数校正的差异。')
const rect = N('bridge', '二极管桥', 'rectify', 1, 1, '多个二极管交替导通，把交流变为同一极性的脉动直流。')
const bulk = N('bulk', '直流母线', 'bulk', 5, 1, '高压侧储能电容承接前端的脉动功率，为隔离变换级供电。')
const input = N('bus', '直流母线', 'bulk', 0, 1, '整流或 PFC 后的高压直流进入主开关级。')
const iso = N('xf', '隔离变压器', 'isolate', 3.65, 1, '改变电压比例，同时隔开一次侧与二次侧。')
const output = N('dc', '整流与滤波', 'sync', 5, 1, '把高频交流或脉冲变为直流，再由后级滤波。', 'secondary')
const tank = N(
  'tank',
  'LLC 谐振网络',
  'llc',
  2.38,
  1,
  '谐振电感、励磁电感和谐振电容共同决定增益。励磁电感可由主变压器提供。',
)
const step = N('convert', '升压单元', 'pfc', 3.3, 1, '开关管、电感和升压二极管调节输入电流，并向母线供能。')
const main = N('second', '次级绕组', 'isolate', 0, 1, '从隔离变压器获得高频交流。', 'secondary')
const plus = N(
  'plus',
  '+12 V 母线',
  'bus',
  2.38,
  1,
  '为高功率负载供电，也可作为本机或主板上降压电路的输入。',
  'secondary',
)
const sr = N(
  'sr',
  '同步整流',
  'sync',
  1.18,
  1,
  '整流管按导通时序工作，降低大电流输出的导通损耗。',
  'secondary',
)
const rail = (value: string, x: number, y: number, desc = '') =>
  N('r' + value, '+' + value + ' V', 'outputs', x, y, desc, 'secondary')
const r12 = rail('12', 5, 0, '典型负载包括 CPU 与显卡供电级。')
const r5 = rail('5', 5, 1, '向需要 +5 V 的外设和板上电路供电。')
const r33 = rail('3.3', 5, 2, '向需要 +3.3 V 的负载供电。')
const buck = (v: string, col: number, row: number) =>
  N('b' + v, '降压至 ' + v + ' V', 'low', col, row, '通过独立反馈调节占空比，控制这一路输出。', 'secondary')
const leg = (id: string, name: string, col: number, row: number, description: string) =>
  N(id, name, 'switch', col, row, description)
function plate(
  id: string,
  section: number,
  name: string,
  summary: string,
  refs: string[],
  nodes: ReturnType<typeof N>[],
  tracks: string[],
  focus: string,
  notes = '',
) {
  const links = tracks.flatMap((path) =>
    path
      .split(' ')
      .slice(1)
      .map((to, i) => {
        const from = path.split(' ')[i]
        if (!from) throw Error('Missing power path source')
        return {
          from: from.replace(/^~/, ''),
          to: to.replace(/^~/, ''),
          kind: to.startsWith('~') ? 'control' : 'energy',
        }
      }),
  )
  return { id, section, name, summary, refs, nodes, links, focus, notes }
}
const fly = N(
  'switch',
  '反激开关',
  'switch',
  1.22,
  1,
  '开关导通时向磁性元件储能，关断时通过次级释放。',
  'aux',
)
const legs = [
  leg('l', '桥臂 A · 两管', 1.24, 0, '一对上下管交替驱动一个开关节点。'),
  leg('r', '桥臂 B · 两管', 1.24, 2, '另一对上下管驱动第二个开关节点，负载接在两个节点之间。'),
]
const double = [
  input,
  leg('sw', '两管同开同关', 1.15, 1, '两只开关同时导通，能量经主变压器传到次级。'),
  N('reset', '复位二极管', 'rectify', 1.15, 0, '主开关关断时提供励磁电流的复位通路。'),
  N('xf', '隔离变压器', 'isolate', 2.4, 1, '导通期间向次级传递能量。'),
  N('free', '整流与续流', 'sync', 3.63, 1, '开关关断时，输出电感经续流通路维持电流。', 'secondary'),
  N('dc', 'LC 滤波', 'filter', 5, 1, '输出电感、电容平滑电压和电流。', 'secondary'),
]
export const families = ['输入与 PFC', '隔离变换', '输出与待机']
export const diagrams = [
  plate(
    'passive',
    0,
    '被动 PFC',
    '以工频电感等无源元件改善输入电流波形。这里画出一种交流端串联电抗器的实现。',
    ['passive', 'pfc'],
    [
      ac,
      N('choke', '工频电抗器', 'filter', 1.6, 1, '借助电感限制尖峰电流。实际无源网络会因平台有所不同。'),
      { ...rect, x: 705 },
      bulk,
    ],
    ['ac choke bridge bulk'],
    'choke',
  ),
  plate(
    'boost',
    0,
    '单相升压 PFC',
    '先整流，再用一路升压变换器塑造输入电流。这里的单相指一路功率通道。',
    ['pfc', 'interleave'],
    [
      ac,
      rect,
      step,
      bulk,
      N(
        'ctl',
        '电流环与电压环',
        'control',
        3.3,
        2,
        '控制升压开关，使输入电流跟随电压，并调节母线电压。',
        'signal',
      ),
    ],
    ['ac bridge convert bulk', 'ctl ~convert'],
    'convert',
  ),
  plate(
    'inter',
    0,
    '交错升压 PFC',
    '多路升压交替开关，共用高压母线。两路交错可以减小合成纹波。图中采用有桥结构，交错也可用于无桥方案。',
    ['interleave', 'pfc'],
    [
      ac,
      rect,
      N('a', '升压通道 A', 'pfc', 3.06, 0.18, '每路有自己的电感和功率开关。'),
      N('b', '升压通道 B', 'pfc', 3.06, 1.82, '常见的两相控制将两路开关动作错开半个周期。'),
      bulk,
    ],
    ['ac bridge', 'bridge a bulk', 'bridge b bulk'],
    'a',
  ),
  plate(
    'bridgeless',
    0,
    '主动整流与交错 PFC',
    '用受控的整流开关减小主电流路径上的损耗。两个升压通道协作，为同一高压母线供电。',
    ['2521', 'interleave'],
    [
      ac,
      leg('fet', '整流 MOSFET', 1.38, 1, '以主动开关承担整流功能，具体换相方式依平台而定。'),
      N('a', 'PFC 通道 A', 'pfc', 3.22, 0.25, '升压与功率因数校正。'),
      N('b', 'PFC 通道 B', 'pfc', 3.22, 1.75, '与另一通道交错工作，输出汇合。'),
      bulk,
    ],
    ['ac fet', 'fet a bulk', 'fet b bulk'],
    'fet',
    '仅表达主功率功能，未指定启动支路或开关接法。',
  ),
  plate(
    'totem',
    0,
    '图腾柱无桥 PFC',
    '高频桥臂与工频换向桥臂协作，完成整流和升压。无桥与交错是两个独立的设计选择。',
    ['pole', '1891'],
    [
      ac,
      N('coil', '升压电感', 'filter', 1.5, 0.27, '储存和释放能量，控制高频电流。'),
      leg('hf', '高频桥臂', 3.16, 0.27, '在每个工频半周中执行高频升压调制。'),
      leg('line', '工频换向桥臂', 2.25, 1.73, '随交流极性切换导通方向，构成回流通路。'),
      bulk,
    ],
    ['ac coil hf bulk', 'ac line bulk'],
    'hf',
    '两条支路表示协作的电流回路，不表示两套独立电源。',
  ),
  plate(
    'full',
    1,
    '全桥 LLC',
    '两组桥臂共四个开关位置，差分激励同一谐振网络。通过调节频率改变谐振级增益。',
    ['llc', '2521'],
    [input, ...legs, tank, iso, output],
    ['bus l tank', 'bus r tank', 'tank xf dc'],
    'tank',
  ),
  plate(
    'half',
    1,
    '半桥 LLC',
    '一对开关驱动谐振网络。与全桥相比，桥臂数量及施加到网络的交流激励幅度不同。',
    ['llc', '2399'],
    [
      input,
      leg('mid', '半桥 · 两管', 1.18, 1, '上下开关互补工作，谐振电容同时隔断直流成分。'),
      tank,
      iso,
      output,
    ],
    ['bus mid tank xf dc'],
    'mid',
  ),
  plate(
    'psfb',
    1,
    '移相全桥',
    '两组桥臂的相位差调节变压器上的有效脉宽，次级经整流与电感滤波输出。',
    ['shift', 'intro'],
    [
      input,
      ...legs,
      N(
        'phase',
        '移相控制',
        'control',
        2.44,
        1,
        '控制两桥臂的相对时序，改变送到变压器的有效电压。',
        'signal',
      ),
      iso,
      output,
    ],
    ['bus l xf', 'bus r xf', 'phase ~l', 'phase ~r', 'xf dc'],
    'phase',
  ),
  plate(
    'two',
    1,
    '双管正激',
    '两只主开关同时导通传能，关断时由二极管为磁芯复位。次级既可联合稳压，也可接独立 DC-DC。',
    ['intro', '588', '106'],
    double,
    ['bus sw xf free dc', 'xf reset bus'],
    'sw',
  ),
  plate(
    'clamp',
    1,
    '主动钳位正激',
    '主开关负责传能，辅助开关和钳位电容协助磁芯复位，限制主开关的电压应力。',
    ['intro', '112'],
    [
      input,
      leg('main', '主开关', 1.42, 1, '导通期间将输入施加到变压器初级。'),
      N('clamp', '辅助开关与电容', 'bulk', 2.32, 0.1, '通过受控钳位支路处理励磁能量。'),
      { ...iso, x: 655 },
      output,
    ],
    ['bus main xf dc', 'xf clamp main'],
    'clamp',
  ),
  plate(
    'forward',
    1,
    '单管正激',
    '主开关导通时向次级传能。这里使用复位绕组释放励磁能量，输出电感在关断期间维持电流。',
    ['intro'],
    [
      input,
      leg('main', '单主开关', 1.23, 1, '控制每周期的导通时间。'),
      N('reset', '复位绕组', 'isolate', 1.44, 0.04, '为磁芯提供退磁通路。'),
      ...double.slice(3),
    ],
    ['bus main xf free dc', 'xf reset bus'],
    'reset',
  ),
  plate(
    'group',
    2,
    '联合稳压',
    '+12 V 与 +5 V 共用主调节环路，负载变化会相互影响。此例的 +3.3 V 使用磁放大后级。',
    ['outputs', '588'],
    [
      main,
      N('diode', '二极管整流', 'rectify', 1.2, 1, '多个次级输出分别整流。', 'secondary'),
      N(
        'shared',
        '共同调节',
        'filter',
        3.04,
        0.44,
        '主环路同时兼顾两路，交叉负载会影响电压偏差。',
        'secondary',
      ),
      N('mag', '磁放大稳压', 'filter', 3.04, 1.74, '在低压支路用可饱和电抗器调节有效脉宽。', 'secondary'),
      r12,
      r5,
      r33,
    ],
    ['second diode shared r12', 'shared r5', 'diode mag r3.3'],
    'shared',
  ),
  plate(
    'mag',
    2,
    '独立磁放大稳压',
    '主调节环路稳定 +12 V。+5 V 和 +3.3 V 各自通过磁放大后级调节。',
    ['outputs'],
    [
      main,
      N('loop', '主调节回路', 'control', 2.64, 0, '以主输出的反馈调节占空比。', 'secondary'),
      N('m1', '磁放大支路 A', 'filter', 2.64, 1, '独立调节 +5 V。', 'secondary'),
      N('m2', '磁放大支路 B', 'filter', 2.64, 2, '独立调节 +3.3 V。', 'secondary'),
      r12,
      r5,
      r33,
    ],
    ['second loop r12', 'second m1 r5', 'second m2 r3.3'],
    'm1',
  ),
  plate(
    'dcdc',
    2,
    '同步整流与 DC-DC',
    '先生成大电流 +12 V，再分别降压得到 +5 V 和 +3.3 V。两路的联合功率仍受铭牌限制。',
    ['outputs', '2521', '2399'],
    [main, sr, plus, buck('5', 3.7, 1), buck('3.3', 3.7, 2), r12, r5, r33],
    ['second sr plus r12', 'plus b5 r5', 'plus b3.3 r3.3'],
    'plus',
  ),
  plate(
    'vo',
    2,
    'ATX12VO',
    '电源输出主 +12 V 和 +12 VSB，低压轨转换移到主板。这里比较供电分工，与一次侧使用何种桥式变换无关。',
    ['atx', 'rails'],
    [
      N('psu', '电源主路', 'bus', 0, 0.54, '电源专注输出 +12 V。', 'secondary'),
      { ...plus, x: 345, y: 161 },
      N('mb', '主板降压', 'low', 3.52, 1, '低压外设所需供电由主板侧转换。', 'secondary'),
      r12,
      r5,
      r33,
      N('aux', '待机变换', 'sb', 0, 2, '独立待机供电。', 'aux'),
      N('sb', '+12 VSB', 'outputs', 1.47, 2, '供主板待机电路使用。', 'aux'),
    ],
    ['psu plus r12', 'plus mb r5', 'mb r3.3', 'aux sb'],
    'mb',
  ),
  plate(
    'fly',
    2,
    '反激待机',
    '主电源关闭时，待机支路仍可维持供电。反激在开关导通时储能，在关断时向次级放能。',
    ['standby', '2521'],
    [
      N('feed', '输入侧取电', 'ac', 0, 1, '具体取电点由电源电路决定。', 'aux'),
      fly,
      N('coil', '隔离储能磁件', 'isolate', 2.52, 1, '原副边分时传能。', 'aux'),
      N('rect', '次级整流', 'sync', 3.76, 1, '可采用二极管或同步整流。', 'aux'),
      N('sb', '+5 VSB', 'outputs', 5, 1, '传统 ATX 的待机输出。ATX12VO 的待机电压不同。', 'aux'),
    ],
    ['feed switch coil rect sb'],
    'coil',
  ),
]
