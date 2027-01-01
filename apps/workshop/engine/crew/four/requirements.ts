import type { Project, PhysicalIndex, PartDescriptor } from '../../project-types.ts'
// Expected architecture comes from the product class + accepted specifications.
// Never derive the denominator from what happens to have been annotated.
import { contactAudit, pinSpec, shieldAudit } from './fitment.ts'
import { evidenced } from './methods.ts'
const text = (p: PartDescriptor) =>
  [p.id, p.name, p.label, /^[a-z0-9_.-]{1,40}$/i.test(p.role || '') ? p.role : '', p.marking]
    .filter(Boolean)
    .join(' ')
const match = (k: string, re: RegExp, exclude?: RegExp) => (p: PartDescriptor) =>
  (!k || k.split(' ').includes(p.kind)) && re.test(text(p)) && (!exclude || !exclude.test(text(p)))
const housing =
  /保护盖|防尘|垫片|散热|护甲|螺|支架|标贴|封条|遮罩|盖板|导热|装甲|背板|cover|shield|sink|latch|锁扣|标签|固定|印字|丝印|扣座/i
const occupied = (p: PartDescriptor) =>
  p.kind === 'ic' && evidenced(p) && !housing.test(text(p)) && !/空焊盘/i.test(text(p))
const socket = (r: RegExp) => match('socket', r, housing)
const circuit = (r: RegExp) => (p: PartDescriptor) => occupied(p) && r.test(text(p))
const topCount = (input: string, regex: RegExp, otherwise = 1) => {
  const n = Number(input?.match(regex)?.[1])
  return Number.isInteger(n) && n > 0 && n < 4096 ? n : otherwise
}
const sideUnit = (p: PartDescriptor) => (/双层|双口|双联|2[\s×x]*口|堆叠|stacked/i.test(text(p)) ? 2 : 1)
const pciUnit = (p: PartDescriptor) =>
  /x\s*16|×\s*16|长槽|全长/i.test(text(p))
    ? 164
    : /x\s*8|×\s*8/i.test(text(p))
      ? 98
      : /x\s*4|×\s*4/i.test(text(p))
        ? 64
        : 36
export function expectation(doc: Project) {
  const { identity, category } = doc
  const facts = (doc.facts || []).filter((f) => f.status === 'accepted')
  const values = (re: RegExp) =>
    facts
      .filter((f) => re.test(f.field))
      .map((f) => String(f.value))
      .join(' ')
  const form = values(/板型|接口形式|盘体规格|form factor/i)
  const product = [identity.name, identity.variant, form].join(' ')
  const ramKit = topCount(values(/组织|包装|套装|kit/i), /(?:GB|GiB)\s*[x×*]\s*(\d+)/i)
  const rows: Requirement[] = []
  const add = (key: string, label: string, test: Requirement['test'], options: Partial<Requirement> = {}) =>
    rows.push({ key, label, test, need: 1, view: 'inside', ...options })
  const contacts =
    (mode: string, n: number | ((p: PartDescriptor) => number)) =>
    (p: PartDescriptor, index: PhysicalIndex) =>
      contactAudit(doc, p, index, mode, typeof n === 'function' ? n(p) : n)
  if (['board', 'ram', 'gpu', 'ssd'].includes(category)) {
    add(
      'pcb',
      '完整 PCB 板体',
      match(
        'base',
        /pcb|板体|电路板|印制板|主板|基板|board\b/i,
        /板边段|露板段|可见板边|板舌段|边缘段|外壳|底壳|壳体|基准|底座|edge[-_ ]?only/i,
      ),
      {
        inspect: (p, index) => {
          const g = index.get(p.id),
            [w = 0, h = 0] = g?.size || []
          const thin = category === 'ram' ? 0.32 : 0.45
          if (!g || w < identity.width * 0.48 || h < identity.height * thin)
            return { id: p.id, issue: '板体覆盖过小，检查是否只留了插接端' }
        },
        hint: '板面轮廓、厚度、孔窗、切口与正反面器件基准。单独的板舌不算完整板体。',
      },
    )
  }
  if (category === 'board') {
    const chipset = values(/芯片组|chipset|PCH/i)
    const dual = /chipset\s*2|pch\s*2|双(芯片组|桥)|[×x]\s*2\s*(?:pch|芯片组)|\bX(?:6|8)70E?\b/i.test(chipset)
    const cpu = pinSpec(doc)
    const storage = values(/^存储接口$|^存储接口 · M\.2$|板载 M\.2 键位|^storage$/i)
    const ddr = values(/内存槽|memory slot/i)
    const pci = facts.filter((f) => /PCIe 扩展槽|PCIe slots/i.test(f.field))
    const pcieCount = pci.reduce((n, f) => n + topCount(f.value, /^\s*(\d+)\s*(?:[x×]\s*)?PCIe/i, 0), 0)
    const lanes = values(/存储接口.*MCIO|MCIO.*接口|MCIO.*通道/i)
    const lan = values(/后置.*RJ45|网络.*接口|RJ45.*数量/i)
    const cpuTest = socket(/处理器插座|CPU.*(插座|socket)|\bAM[45]\b|LGA[\s_-]*\d+/i)
    add(
      'pch',
      '独立芯片组封装',
      (p) =>
        circuit(
          /(?:^|[\W_])pch\d*(?![a-z])|南桥|芯片组|prom(?:ontory)?\s*21|(?:^|[\W_])(?:f?h?82)?[wzbqx]\d{3}[a-z]?(?=$|[\W_])/i,
        )(p) && !/芯片组[旁侧区]|南桥[旁侧区]|PCH[ 侧旁区-]*(?:旁|附近|上方|下方|区域)/i.test(text(p)),
      {
        need: dual ? 2 : 1,
        exact: true,
        view: 'pch',
        hint: '按手册区分每颗芯片，散热片、垫片与逻辑节点不能代替芯片。核查封装轮廓、定位、堆叠顺序。',
      },
    )
    add('cpu', 'CPU 插座与针床', cpuTest, {
      view: 'socket',
      inspect: contacts('cpu', cpu.count || 1),
      hint:
        cpu.name +
        ' · ' +
        (cpu.count ? cpu.count + ' 位，' : '核定针数，') +
        '核实节距、避空、弹片、基座、压框和上盖分离。',
    })
    add(
      'vr-phase',
      'CPU 供电功率级',
      circuit(/dr[ -]?mos|power\s*stage|功率级|供电MOS|MOSFET|SPS\b|VRM.*(功率|相位|FET)/i),
      { view: 'vrm', hint: '拆开每排 VRM 散热片。核对功率器件与相数，散热器和 EPS 电源座都不能代表功率级。' },
    )
    add(
      'vr-choke',
      'CPU 供电电感',
      match('power passive ic', /扼流|电感|choke|inductor/i, /辅助|板边|内存|PCH|网卡|声卡|音频|M\.2/i),
      { view: 'vrm', hint: '按 CPU 供电区域对应各排电感、电容与功率级。' },
    )
    add('vr-cap', 'CPU 供电滤波', match('power passive', /电容|capacitor|MLCC/i), {
      view: 'vrm',
      hint: '核实电容在 CPU 供电区的相对位置与数量，不能使用其他区域替代。',
    })
    add(
      'atx',
      '主板及 CPU 电源端子',
      match('socket power', /ATX|JPW\d|EPS|CPU_PWR|供电座|针电源|12V_2X/i, housing),
      {
        view: 'edge',
        need: 2,
        inspect: contacts('power', (p) => topCount(text(p), /(24|12|8|6|4)\s*(?:P(?:IN)?\b|针)/i, 4)),
      },
    )
    add('dimm', '内存插槽与弹片', socket(/DIMM|内存槽|DDR[345]/i), {
      view: 'inside',
      need: topCount(ddr, /(\d+)\s*[×x]?\s*(?:DDR|DIMM|条)/i),
      inspect: contacts('expansion', /DDR[45]/i.test(ddr + ' ' + product) ? 288 : 1),
    })
    add(
      'pcie',
      'PCIe 插槽与弹片',
      (p) => socket(/PCI[_ -]?E|PCIEX/i)(p) && !/接针|针排|电源|辅助|供电|旁|M\.2/i.test(text(p)),
      { view: 'inside', need: pcieCount || 1, inspect: contacts('expansion', pciUnit) },
    )
    if (!storage || /M[._]?2/i.test(storage))
      add(
        'm2',
        '板载 M.2 键座',
        (p) =>
          socket(/(?:^|[\W_])M[._]?2|M( |-)键座/i)(p) &&
          !/无线|WIFI|KEY E|触点板端|弹针|散热|针排/i.test(text(p)),
        {
          need: topCount(storage, /(\d+)\s*[×x]?\s*(?:个|条)?\s*M\.2/i),
          inspect: contacts('expansion', 1),
          hint: '区分板载、转接卡和无线 E-Key，核对缺口、端子、固定位置。',
        },
      )
    if (/SATA/i.test(storage))
      add('sata', 'SATA 数据口', (p) => socket(/SATA/i)(p) && !/电源|DOM|针排|power/i.test(text(p)), {
        view: 'edge',
        units: sideUnit,
        need: topCount(storage, /(\d+)\s*[×x]?\s*(?:个)?\s*SATA/i),
        inspect: (p, i) =>
          contacts(/直立|垂直|vertical/i.test(text(p)) ? 'expansion' : 'sata', 7 * sideUnit(p))(p, i),
        hint: '每层都要有防呆键、绝缘座和 7 路数据触点。',
      })
    if (/MCIO/i.test(lanes + ' ' + product))
      add('mcio', 'MCIO 高速接口', socket(/mcio/i), {
        view: 'edge',
        inspect: contacts('mcio', /x8|×8/i.test(lanes) ? 74 : 1),
        hint: '分别检查弹片、槽、隔舌和护壳。后排焊脚不计为插合触点。',
      })
    add('usb-header', '板边 USB 内接座', socket(/USB.*(内接|排针|前置)|^JUSB|前置 USB/i), {
      view: 'edge',
      inspect: (p, index) =>
        /双口|内接|19 针/.test(text(p)) &&
        !/Type.?C|USB.?C/i.test(text(p)) &&
        Math.max(...(p.size || []).slice(0, 2)) > 20
          ? contacts('header', 19)(p, index)
          : undefined,
    })
    add('lan', 'RJ45 网络接口', (p) => socket(/RJ45|GbE|网口/i)(p) && !/网口下|网口旁/.test(text(p)), {
      view: 'io',
      need: Math.max(1, (lan.match(/RJ45/gi) || []).length),
      inspect: contacts('rj45', 8),
    })
    add(
      'usb',
      '后置 USB 端子',
      (p) => socket(/后置.*(?:USB|Type.?C)|^usb[_-][ac]|USB.*叠座/i)(p) && !/前置|内接/i.test(text(p)),
      {
        view: 'io',
        inspect: contacts('usb', (p) =>
          /Type.?C|USB[_ -]?C/i.test(text(p)) ? 1 : /RJ45/i.test(text(p)) ? 9 : 4,
        ),
        hint: '面板开窗与实际 I/O 同向，复核金属外壳、插入深度、舌片、弹片、板端过渡。',
      },
    )
    add(
      'nic',
      '有线网络控制器',
      circuit(/I21[019]|I22[56]|AQC\d|RTL81|AR81|网卡|以太网|网[络口]控制器|Ethernet/i),
      { view: 'io-back' },
    )
    if (/wi[ -]?fi|无线/i.test(values(/无线|网络|WiFi/i) + ' ' + product))
      add(
        'wlan',
        '无线模块与插座',
        match('ic base socket', /无线模块|Wi[ -]?Fi.*模块|WLAN|key[ -]?E/i, /天线|外壳/i),
        { view: 'io-back' },
      )
    if (
      /一体.*挡板|集成.*挡板|预装.*挡板|I\/O shield/i.test(values(/挡板|后置/i) + ' ' + product) ||
      (doc.bom?.parts || []).some(match('guard other base', /iopanel|I\/O.*挡板/i))
    )
      add('shield', 'I/O 挡板与开孔', match('guard other base', /iopanel|I\/O.*挡板|IO_SHIELD/i), {
        view: 'io',
        inspect: (p, i) => ({ id: p.id, issue: shieldAudit(doc, i.get(p.id)) }),
      })
    if (/MUX|切换器|PCIe switch/i.test(values(/MUX|切换器|具体器件|物料/i)))
      add('mux', '通道切换器实体', circuit(/\bmux\d*|切换器|PCIe switch/i), {
        hint: '共享关系只说明拓扑。器件及具体位置需裸板、点位图或可读丝印证明。',
      })
  }
  if (category === 'ssd') {
    add('controller', '主控封装', circuit(/主控(?!侧|面|旁|周|附近|区)|controller|ctrl\b/i), {
      hint: '同容量、同版裸板上的控制器，核实丝印与封装。',
    })
    add('media', '存储介质封装', circuit(/NAND|XPoint|存储(封装|颗粒)|闪存|介质封装/i), {
      need: topCount(values(/介质封装数|NAND.*数量|颗粒数量/i), /(\d+)/),
      hint: '按实际面别核实位置和封装数，不能用相邻容量布局填补。',
    })
    add(
      'power',
      '板上供电及滤波',
      match(
        'power ic passive',
        /PMIC|电感|电容|电源管理|供电|power|inductor|R47|4R7|PLP/i,
        /空焊|插头|接口|导热/i,
      ),
    )
    if (
      /DRAM|DDR[345]|缓存芯片/i.test(values(/^DRAM|^缓存|独立 DRAM/i)) &&
      !/DRAMless|无独立|N\/A|不配置/i.test(values(/^DRAM|^缓存|独立 DRAM/i))
    )
      add('cache', '独立 DRAM 缓存', circuit(/DRAM|缓存|DDR[345]/i))
    add(
      'connector',
      '盘端接口与触点',
      match('socket contact', /金手指|触点|金指|插头|SFF|U\.2|edge|finger|pad-[bf]|卡边/i),
      { view: 'edge', hint: '核对接口规范、键位、数量、双面朝向、导向壁及外伸长度。' },
    )
    if (/E[13]\.[LS]|U\.[23]|2\.5|EDSFF/i.test(product))
      add(
        'case',
        '上下壳与板腔',
        match(
          'guard spreader base',
          /外壳|盖板|面壳|壳板|壳体|底壳|下壳|上壳|背盖|上盖|散热盖|cooler|tray|housing|case|cover|shell/i,
          /外廓|包络|基准|垫片|折沿|鳍片组|散热鳍|安装耳|固定耳/,
        ),
        { need: 2, view: 'edge', hint: '核查内腔、分壳、支撑点、导热接触与 PCB 间隙。' },
      )
  }
  if (category === 'ram') {
    add('dram', '独立 DRAM 封装', circuit(/DRAM|存储颗粒|内存颗粒|DDR\d.*封装/i), {
      hint: '逐面逐组核实颗粒，不凭容量猜排列。',
    })
    if (/DDR5/i.test(product)) add('pmic', 'PMIC 电源管理', circuit(/PMIC|电源管理/i))
    add('spd', 'SPD 器件', circuit(/SPD|串行检测/i))
    add('connector', '双面金手指与缺口', match('contact', /触点|卡边|金手指|finger/i), { view: 'edge' })
    if (/RGB|灯效|发光|散热马甲/i.test(product + ' ' + values(/散热|灯效/i))) {
      for (const [side, label, view] of [
        ['front', '正面散热装甲', 'top'],
        ['back', '背面散热装甲', 'bottom'],
      ] as const)
        add(
          'shell-' + side,
          label,
          (p) =>
            (p.side === side ||
              (p.side === 'both' && (p.center?.[2] ?? 0) * (side === 'back' ? -1 : 1) > 0)) &&
            match('spreader guard', /装甲|护板|马甲|散热|armor|shell/i, /端饰|端盖|导热垫/)(p),
          { view },
        )
      add(
        'light',
        '导光件与灯珠',
        match('ic passive other power', /灯珠|LED|发光二极管/i, /导光|装饰|印字/),
        { view: 'inside', hint: '核实 LED 位置与数量。仅有散光件不能证明灯珠。' },
      )
    }
  }
  if (category === 'gpu') {
    add('chip', 'GPU 核心', match('ic processor', /GPU|图形处理器|核心/i, housing))
    add('vram', '显存封装', circuit(/GDDR|VRAM|显存/i), {
      need: topCount(values(/颗粒数量|显存封装数/i), /(\d+)/),
    })
    add('vrm', '功率级与供电', match('ic power', /VRM|功率级|DrMOS|SPS/i, housing))
    add('edge', 'PCIe 金手指', match('contact', /PCIe|卡边|金手指/i), { view: 'edge' })
    add('ports', '输出接口', match('socket', /HDMI|DP|displayport|视频输出/i), { view: 'io' })
    add('thermal', '散热系统', match('spreader', /冷板|鳍片|散热|均热|热管/i), { view: 'top' })
    add('armor', '外框与背板', match('guard spreader', /外框|风罩|背板|护板|机壳/i), { view: 'bottom' })
  }
  if (category === 'cpu') {
    add('package', '封装基板', match('base', /PCB|基板|substrate/i))
    add('lands', '背面阵列', match('contact', /触点|焊盘|针脚|引脚|land/i), { view: 'bottom' })
    add('lid', '顶盖及标识', match('spreader guard', /顶盖|IHS|散热/i), { view: 'top' })
  }
  if (category === 'fan') {
    add('blade', '叶片及转子', match('', /叶片|转子|扇叶|blade/i), { view: 'top' })
    add('frame', '外框及安装结构', match('', /外框|框架|支架|frame/i), { view: 'bottom' })
    add('motor', '电机及轴承', match('', /电机|轴承|定子|bearing/i))
  }
  return { rows, kit: category === 'ram' ? ramKit : 1 }
}

interface Requirement {
  key: string
  label: string
  need: number
  view: string
  exact?: boolean
  hint?: string
  test: (p: PartDescriptor) => boolean
  units?: (p: PartDescriptor) => number
  inspect?: (
    p: PartDescriptor,
    index: PhysicalIndex,
  ) => { id: string; issue?: string; sites?: number; need?: number; mode?: string } | undefined
}
