import type { Project, PartDescriptor } from '../../project-types.ts'
// Production work is selected from the product and verified facts, even when
// there is no BOM yet. Never dispatch by SKU, job id, model name or slot.
export const roles = ['collect', 'layout', 'build', 'deliver']
const words = (p: PartDescriptor) => [p.id, p.name, p.label, p.marking, p.role].filter(Boolean).join(' ')
export const evidenced = (p: PartDescriptor) =>
  !!p &&
  p.physical !== false &&
  !/示意|概念|占位|无定位|待定位|仅作分层|未定位|unlocated/i.test(words(p)) &&
  !/仅作分层|仅示意|概念灰块|仅作示意/.test(p.detail || '')
export const packagePart = (p: PartDescriptor) => p.kind === 'ic' || p.kind === 'processor'
export const wording = (p: PartDescriptor) => words(p)
const named = (regex: RegExp) => (p: PartDescriptor) => regex.test(words(p))
export function formatOf(doc: Project) {
  const facts = (doc.facts || []).filter((f) => f.status === 'accepted')
  const name = [
    doc.identity?.name,
    doc.identity?.sku,
    doc.identity?.variant,
    ...facts
      .filter((f) => /板型|外形规格|接口形式|盘体规格|form factor|接口类型|主接口/i.test(f.field))
      .map((f) => f.value),
  ].join(' ')
  if (doc.category === 'ram') return /DDR5/i.test(name) ? 'DDR5' : 'DIMM'
  if (doc.category === 'gpu') return 'PCIe'
  if (doc.category !== 'ssd') return ''
  return (
    name.match(/\bE[13]\.[LS]\b/i)?.[0].toUpperCase() ||
    (/U[. ]?2\b|8639/i.test(name)
      ? 'U.2'
      : /U[. ]?3\b/i.test(name)
        ? 'U.3'
        : /M[. ]?2\b|22(?:30|42|60|80|110)\b/i.test(name)
          ? 'M.2'
          : /SATA/i.test(name)
            ? 'SATA'
            : '')
  )
}
const edgeDefinitions: Record<string, string[]> = {
  'U.2': [
    'SFF-8639 盘端插头',
    '查 SFF-TA-8639 设备插头图与同板两面插合端微距，核实下挂/上挂与 PCB 台阶。勿用主机端、SATA 22 或同尺寸白模。',
    '取板边基准 C/D、导向角、两耳、舌尖、15+6+7 与反面40、焊端扇出、锁柱及避让，记录哪面是主控面。',
    '先检公库 SFF-8639：68 位，15/7 段间距 1.27，6和反40间距 0.8 mm。核键脊向上/下、分级触长、两侧导壁与倒角。另做同版注塑肩、压爪、弯折细颈、落锡与板上焊盘，不能齐刷刷焊条。',
    '正反俯视加插入轴端视，核两面节距分段、短长针、导向壁、支耳与紧固脚、塑件厚度、焊端和 PCB 接缝；68 只证明数量。',
  ],
  SATA: [
    'SATA 设备端',
    '找 7+15 盘端工程图与开壳微距。',
    '分开 L 形双舌、两组针、焊尾和固定爪。',
    '按 SATA 22 选库件，板侧弯脚与壳体退让单独装配。',
    '查双缺口、长短针、外伸端和焊盘。',
  ],
  'M.2': [
    'M.2 卡边与安装口',
    '核尺寸、键型和模块厚度、正反金指微距。',
    '分面标触点节距、缺口、端面、半孔与套环。',
    '从公共库找键型、板厚相同的件。金指、铜边与阻焊层独立，金色和粗糙度正反一致。',
    '两面与板缘斜视对照缺口、接触带长度、端面倒角、铣边和安装环。',
  ],
  EDSFF: [
    'EDSFF 板缘',
    '查同厚度裸板与 SFF-TA-1002，再查 E1.S/1006、E1.L/1007、E3/1008 相应外形规范及板厚。',
    '标注实装 1C/2C/4C 选项、露板舌、肩、根部铣槽、触点分组、接地长指、安装孔和外壳导轨。',
    '标准卡边与 PCB 同一连续板厚。1C 核 0.60 mm 双面各28，核触片伸出、阶差、端面与倒角，不能套排针塑壳。按照片补阻焊开窗、露铜与板端器件。',
    '两面单独数针，沿插入轴看板舌高度、端部退角与两边肩位，核实装厚度和方向，查厚度分型。',
  ],
  DIMM: [
    'DIMM 卡边',
    '取该代 UDIMM/RDIMM 标准、双面端部照片和基准。',
    '量防呆口、板底弧线、两端卡扣、锁孔与不等长金指。',
    '用同代同型公共件，DDR5 桌面 DIMM 按实物 144/面，双面金层同材质，留 PCB 断面。',
    '查缺口方向、厚度与倒角，正反面分段计数、开孔、阻焊露铜与金面一致性。',
  ],
  PCIe: [
    'PCIe 插卡金指',
    '按 CEM 核宽度、挡板与卡边正反面。',
    '注册键槽、A/B 侧、短针、尾扣和板边。',
    '按实装 x1/x4/x8/x16 选型，共用同版本金指库件。卡边厚度和触点高度分开。',
    '对照 CEM 与实物复核 A/B 分段计数、短针、导入斜边、厚度和机箱支架。',
  ],
}
export function methodsFor(doc: Project) {
  const list: {
      key: string
      label: string
      view: string
      match: (p: PartDescriptor) => boolean
      steps: Record<string, string | undefined>
    }[] = [],
    category = doc.category,
    format = formatOf(doc)
  const parts = (doc.bom?.parts || []).filter((p) => p.physical !== false)
  const features = [
    doc.identity?.name,
    doc.identity?.variant,
    ...(doc.facts || []).filter((f) => f.status === 'accepted').map((f) => f.field + ' ' + f.value),
    ...parts.map(words),
  ].join(' ')
  function add(key: string, match: (p: PartDescriptor) => boolean, view: string, ...steps: string[]) {
    const [label = key, ...todo] = steps
    list.push({ key, label, view, match, steps: Object.fromEntries(roles.map((role, i) => [role, todo[i]])) })
  }
  if (['gpu', 'board', 'ssd', 'ram'].includes(category)) {
    add(
      'substrate',
      (p) => p.kind === 'base' && /板体|主板|电路板|PCB|基板/i.test(words(p)),
      'inside',
      '裸板双面与内部层次',
      '以型号＋容量＋板号找全板拆解。同版正/背裸板、遮挡区各自归档；宣传分解图、局部揭盖、异版参考单列。找不到同版保留未证范围。',
      '逐面配准并记录镜像与旋向，用孔和板边交叉验证。分别标注板轮廓、铣槽、每组实装/空焊、阻焊开窗、过孔与可见铜区，单独标灰色示意范围。未看到的半边不复制。',
      '真板厚、芯层断面、孔壁、露铜、局部过孔与焊盘分材质。按标注实例化贴片/插件，拆开外壳应见真实器件、导热层和支撑，不得撒点、镜像补齐或将原照全铺。',
      '拆罩正反分别用实拍逐行对照轮廓、孔、实装/空焊和漏件。检查壳、导热层、芯片与 PCB 截面；未证区域、演示结构不能按实装验收。',
    )
  }
  const edge =
    edgeDefinitions[format] ||
    (/^E[13]\./.test(format) ? edgeDefinitions.EDSFF : format === 'DDR5' ? edgeDefinitions.DIMM : null)
  if (edge)
    add(
      'interface',
      (p) =>
        ['socket', 'contact', 'base', 'other'].includes(p.kind) &&
        /卡边|板舌|插头|金指|金手指|触点|导向|焊脚|焊尾|焊端|SFF|finger|edge|plug/i.test(words(p)),
      'edge',
      ...edge,
    )
  if (category === 'ram')
    add(
      'organization',
      (p) => packagePart(p) || /SPD|PMIC|时钟|电感|颗粒|导热垫/i.test(words(p)),
      'inside',
      '内存组织与电源',
      '查同料号拆甲和 SPD/评测截图，核单条容量、Rank、位宽、Die 密度、封装与堆叠、PMIC、SPD Hub、温感及 RGB 控制。套装总量不等于单条。厂商爆炸图不能证明布件。',
      '分清 1Rx8/1Rx16、ECC、堆叠和工艺。按实板逐面标全颗粒与空位、PMIC、SPD、时钟、电感、阻容、灯珠。只知组织不知坐标就保留清单缺口，不用示意方块。',
      '核单条数据宽度/封装位宽×Rank 与容量、堆叠。按实拍做芯片封装、PMIC 焊脚、电感线圈、局部滤波、端部标志。双面装甲与热垫拆开，未核布局不进实装层。',
      '逐面对照完整裸板。检查数量/面别、顶标、PMIC 端子、供电与端部小件、双面热垫。局部分解图不能证明整条实装。',
    )
  if (category === 'ssd')
    add(
      'storage',
      (p) => packagePart(p) || /PLP|电感|供电|掉电/i.test(words(p)),
      'inside',
      '控制器与介质组织',
      '按同容量 PCB 编号查主控、介质颗粒、独立缓存、PMIC、掉电保护和背面。区分外壳 SA/PBA 与裸板 PB 及容量变型。3D XPoint 不套 NAND。',
      '分面标每颗控制器、介质、缓存、PMIC、PLP、被动件、空焊盘、热垫和封装方向。逐一关联编号近摄。裸板与壳体以孔和接口同坐标对齐。',
      '按实际封装构造基底、塑封、金属盖、键点、边角、底部接触与热垫。不同面别和型号不得复制顶标。露出的焊盘要与已装颗粒区分。',
      '裸板正反逐颗核对介质种类、封装数、方向、间隙以及主控、缓存、供电和焊盘。缺内部照片按未知保留。',
    )
  if (category === 'board') {
    add(
      'socket-bed',
      (p) => /CPU.*插座|处理器插座|针床|触点阵列|LGA|AM5|压框|cpu-cap/i.test(words(p)),
      'socket',
      'CPU 插座分解',
      '找同制式厂商图纸、针尖阵列、缺位、节距、方向和同板压框照片。别板只确认制式。',
      '独立标针床、框、盖、锁杆、背板和安装柱。长短轴与 Pin1 分开核。针床为 socket 下 contact 子件；参考 crew_work 里的库件原尺寸。',
      '检索同制式针床，按 model_generate 可用制式补库。拆盖可见逐枚弯曲弹针与实际缺位开窗，压框镂空让位，盖、轴与扣杆不能穿入针尖。',
      '拆盖数物理弹针，放大看尖端方向、每个避空、Pin1、压框与键，背面复核支柱与背板。',
    )
    add(
      'power-banks',
      (p) => /供电|VRM|功率级|DrMOS|电容|电感|choke|^vr-/i.test(words(p)),
      'vrm',
      '每排供电与散热',
      '同板拆下每排 VRM 的正反近照，交叉核原厂相数、控制器、功率级、扼流圈、滤波器和固定孔。相数不直接等于封装数。',
      '逐排按器件中心和实际间距分别标 PWM、功率级、电感、电容与散热接触区。裸板缺失时用可见边缘标可证元件，未知件保留缺口。',
      '功率级、扼流圈、滤波与导热垫独立装配。导热面接触、散热器底切槽，禁止用鳍片覆盖空板。优先复用电感/QFN/电容公件。',
      '拆每排鳍片，逐排对照参考，查空排、漏件、孔位和导热面；电源座不作功率级。',
    )
    add(
      'io-panel',
      (p) => /后置|挡板|I\/O|RJ45|HDMI|USB|音频座|天线|iopanel/i.test(words(p)),
      'io',
      '后置 I/O 与板侧连接器',
      '正交端视、笼体背侧与板边实拍分开。取开孔、字标和每层端口中心/宽高及对应实装系列机械图。',
      '对挡板四角作平面校正后逐排测量开孔和层叠关系。端面用局部坐标，不套主板 XY。标开口、折边、金属笼体、插合轴和焊脚归属。',
      '标准库件核端口堆叠与朝向。真开孔、笼体与弹片、舌片、端子、焊脚、RJ45 簧片、灯窗、音频内圈及标字分层。逐层复核插入深度。',
      '用同角度挡板正投影逐孔配对中心和边距。查字向、重叠、插合面、内侧落脚和遮挡。数量相等不代表位置正确。',
    )
    add(
      'fabric',
      (p) => /PCH|南桥|芯片组|PROM21|交换|MUX|网控|LAN|无线|网卡|USB4|音频芯片/i.test(words(p)),
      'pch',
      '芯片组与 I/O 分配',
      '找手册框图与同版拆解、点位、高清丝印。分别取 CPU、每颗桥、LAN/WLAN、USB4、MUX/交换器端口与速度、共享状态。逻辑引用不证明物理点位。',
      '每颗桥、实证开关、网控、音频、垂直无线卡与座独立标注。拓扑和实际点位分开。缺硬件位置只保留逻辑功能。',
      '芯片组与散热及导热层独立。无线模块和插合座分件。通道分支只经已证的 MUX，未证的物理路线不入板。',
      '拆罩核实每颗封装、安装关系、型号与定位。逐项比对 I/O 手册，含共享和 USB4。',
    )
  }
  if (['gpu', 'board', 'ssd', 'ram', 'cpu'].includes(category)) {
    add(
      'lettering',
      (p) =>
        packagePart(p) &&
        (/主控|NAND|XPoint|介质|颗粒|DRAM|GPU|显存|PMIC|芯片组|PCH|SPD|处理器|controller|cache/i.test(
          words(p),
        ) ||
          !!p.marking),
      'inside',
      '逐颗顶标与封装',
      '为每类关键封装找可辨字近摄、拆解原图和厂商标识说明。逐行读料号、方向、定位点、批次。整板缩图看不清必须查原始大图。只抄可证字串，批次与共用料号分开。',
      '逐颗关联整板框和近摄框。记录顶部字码、分行、方向、Pin1、顶面压痕，正反分开。同料异批分开，不因第二行不清而省略第一行。',
      'geometry_print 使用归档原片框与可核字符，TrueType/OpenType 字体逐行重绘，不用模糊纹理、折线拼字、杜撰批号；可读部分独立重绘。环氧微粒延续至侧壁，激光、定位点、基底另层。',
      '每类封装至少一处 2× 微距，逐面查每个实装 ID 的字层、方向、位置、压痕及侧壁。未辨字行和证明不足的同型复用要点名。',
    )
  }
  if (/RGB|ARGB|灯效|发光|LED 灯|灯珠|灯带|灯条|light(ing|bar)/i.test(features))
    add(
      'lighting',
      named(/LED|灯|发光|导光|RGB|发亮|透光/i),
      'top',
      '灯光与导光',
      '同版开关灯照、拆下扩散罩与灯控软件描述交叉核地址、分区、灯珠间距。逻辑地址不能当物理坐标。',
      '灯珠、PCB、扩散件、入光边、遮光件分开；只量出分区就单列。',
      '建光源、磨砂扩散、遮光与发光遮罩，保留分区可调。不得整件自发光。',
      '同机位检查熄灯、点亮、反射、字形边缘和亮度过渡，标明缺物理位置。',
    )
  if (
    /屏幕|副屏|彩色屏|显示屏|dashboard|OLED|切割玻璃|玻璃饰面|镜面|徽标|图形标志|龙纹|装甲|铭牌/i.test(
      features,
    )
  )
    add(
      'appearance',
      named(/logo|图标|徽|饰|玻璃|屏|图案|龙纹|镜面|铭牌|装甲|三角|字标|导光/i),
      'top',
      '外观特征与光学层',
      '列出所有招牌区域。找厂家透明分层原图、正交与斜角相片、亮灭对照。分清玻璃反光和图案、显示内区和盖片、材质与分割线。',
      '每个装饰区域单独标外廓、透光区、切边、底板、折面、刻线、按键与字标。正反丝印逐面核对，透明原画和底壳共用配准但独立关联。',
      '用实体折面、倒角、层隙和按键做轮廓；geometry_artwork 只还原复杂徽标和发光图案，文字用 geometry_print。镜面、镀层、深玻璃、暗印与发光分层。',
      '同角正视和掠射逐区对照轮廓、按钮、图案负形、字形方向、暗纹和光泽。看网页 PBR 实景，不用无光栅格图判定光学效果。',
    )
  if (category === 'gpu')
    add(
      'cooler',
      (p) => /风扇|背板|风罩|框|鳍片|热管|冷板|导热|挡板|均热|cooler|fan/i.test(words(p)),
      'top',
      '显卡框架与散热结构',
      '找鳍片与框体局部、双面拆解、显存和供电微距。',
      '分别标风扇轴径、叶数、导流圈、支架断缝、背板窗口、热管和接触面。',
      '检查非贯通区、通风、线束、扭转叶片与鳍片，不用平图。',
      '同角度核对两侧开孔、分离框架、热接触及侧面供电。',
    )
  add(
    'surfaces',
    (p) => ['ic', 'processor', 'base', 'guard', 'spreader', 'socket', 'contact'].includes(p.kind),
    'top',
    'PBR 材质与实景复核',
    '收集正视和掠射特写，区分阻焊、裸铜、焊锡、镀金、塑封/注塑、CNC、拉丝/喷砂、镜面、透明罩；记录高光变化。',
    '给每类材料与部件登记对应照片和区域；亮边、反射与印字不能混为同一色贴图。',
    'geometry_finish 区分表面工艺，粗糙度/法线按毫米控制，侧壁延续。保留金属/非金属差异、玻璃 Fresnel 和局部高光，喷砂与拉丝不通用。',
    '从 studio 实际 PBR 输出正反与斜角，查细节、色彩、反光、过曝、溢光、表面连续性和字向。仅几何预览不能说明 PBR 已验。',
  )
  return list
}
