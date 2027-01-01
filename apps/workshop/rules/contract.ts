// One vocabulary for the workbench, CLI, automated review and export.
// All tolerances are editorial policies for a visualization, never mechanical specifications.
export const policy = {
  version: 'PS-MODEL/1.0',
  viewMinPx: 600,
  maxRmsMM: 2.0,
  maxCheckMM: 3.0,
  maxScaleRatio: 0.06,
  maxCollisionMM: 0.5,
  maxCenterErrorMM: 2.5,
  maxBoundsErrorMM: 2.5,
  maxAssetMiB: 96,
  maxSourceMiB: 64,
  maxPins: 100000,
  maxParts: 20000,
  maxDocumentPages: 500,
  levels: {
    verified: '原厂或实测',
    corroborated: '多源印证',
    observed: '可见',
    inferred: '推定',
    unknown: '未知',
  },
  views: {
    front: '正面',
    back: '背面',
    side: '侧面',
    bare: '裸板 / 内部',
    detail: '微距',
    angle: '斜视',
    drawing: '尺寸图',
    other: '其他',
  },
  roles: {
    photo: '照片',
    drawing: '机械图',
    spec: '产品规格',
    manual: '手册',
    teardown: '拆解资料',
    board: '点位图',
    schematic: '原理图',
    report: '检测报告',
    clip: '视频',
    other: '其他',
  },
  owners: {
    maker: '厂商资料',
    measurement: '实测记录',
    review: '媒体拆解',
    community: '社区资料',
    own: '自有资料',
    fixture: '校验夹具',
  },
  lanes: { placement: '只有位置', netlist: '焊盘与网络', copper: '有铜线记录' },
  surfaces: {
    mask: '阻焊层',
    ceramic: '陶瓷',
    resin: '封装树脂',
    tin: '焊锡',
    gold: '镀金',
    copper: '铜',
    aluminium: '铝',
    nickel: '镀镍',
    plastic: '塑胶',
    rubber: '橡胶',
    silicon: '硅片',
    paper: '标签',
    glass: '透光件',
    other: '其他',
  },
  parts: {
    base: '基体',
    ic: '芯片',
    passive: '阻容件',
    power: '供电',
    socket: '接插件',
    spreader: '散热件',
    guard: '外壳',
    contact: '触点',
    fastener: '固定件',
    rotor: '叶轮',
    bearing: '电机与轴承',
    cable: '线材',
    label: '标识',
    other: '其他',
  },
  stages: [
    ['identity', '型号', '确定 SKU、硬件版次和批次范围，锁定工程坐标系。'],
    ['sources', '资料', '归档原图和文档，记录出处、授权和原始指纹。'],
    ['board', '点位', '先核对板号和修订，再读元件、焊盘、网络与铜线。没有同版文件时可以记录缺口。'],
    ['facts', '规格', '逐项回到原文，解决同一批次的字段冲突。AI 只能提交候选。'],
    ['align', '配准', '用原图标基准点和独立检查点，验正反面与毫米误差。'],
    ['bom', '零件', '核对位号、来源、尺寸、禁放区、装配关系及部件热点。'],
    ['model', '模型', '导入独立 GLB，核对米制尺寸、实体节点、表面材质与视图。'],
    ['review', '验收', '逐一核对实物与渲染，确认可见误差和交互。修改关联输入会自动撤销相关签核。'],
    ['release', '交付', '生成可验证的展示包。原图、检测报告、点位文件、AI 对话不进入分发包。'],
  ] satisfies [string, string, string][],
  comparisons: {
    front: '正面',
    back: '背面',
    side: '侧面',
    angle: '斜视',
    inside: '去盖 / 内部',
    explode: '分解',
    clay: '去纹理',
    detail: '部件特写',
  },
  reviews: {
    fit: '外形、固定孔及连接器对位',
    parts: '零件、材质和空白区与证据一致',
    clearance: '装配、插拔、运动及分解顺序',
    interaction: '选取、高亮、隐藏遮挡与返回',
    signal: '连线证据与推定标记',
    license: '核对分发权限与敏感信息',
  },
}
export const recipes = {
  bay: {
    label: '光驱扩展',
    facts: ['外形尺寸', '连续光驱位', '盘位数', '盘体规格', '背板协议', '信号与供电'],
    parts: ['base', 'guard', 'socket', 'fastener'],
    inspect:
      '核实面板止口、连续 5.25 英寸孔位、托盘导轨与锁止、背板插入深度、接头及维护净空。按每个盘位逐一对应协议、上行端口与供电。',
    query: 'mobile rack 5.25 drive cage backplane dimensions manual wiring host connectors',
  },
  support: {
    label: '显卡支架',
    facts: ['外形尺寸', '调节范围', '固定方式', '承托面', '接线'],
    parts: ['base', 'guard', 'fastener'],
    inspect: '核对机箱承重面、托臂行程、屏幕方向及线路。',
    query: 'GPU support bracket dimensions base height USB manual',
  },
  aic: {
    label: '扩展卡',
    facts: ['板卡尺寸', '上行接口', '挡片规格', '占槽宽度', '下行接口', '供电'],
    parts: ['base', 'ic', 'contact', 'socket'],
    inspect:
      '以金手指和挡片为装配基准。优先配准板框、孔、铜层、装贴表与丝印，检查背面和相邻槽、散热净空、供电和下行连接。',
    query: 'PCIe add-in card PCB bracket measurements pinout manual chipset downstream slots',
  },
  cooler: {
    label: 'CPU 散热器',
    facts: ['适用插座', '散热器尺寸', '安装方向', '热管与鳍片', '标配风扇', '内存净空'],
    parts: ['base', 'spreader', 'rotor', 'fastener'],
    inspect:
      '以接触面和扣具中心定位。核对热管曲率、鳍片数量与缺口、风扇方向、卡线、轴承和扣具。按下置/上置模式分别核实内存、VRM、显卡、机箱和模组线避让。',
    query:
      'CPU cooler technical drawing mounting manual RAM clearance low profile heatpipe heatsink dimensions',
  },
  chassis: {
    label: '机箱',
    facts: ['外形尺寸', '主板规格', '电源规格', '显卡限界', '散热限高', '风扇与冷排'],
    parts: ['base', 'guard', 'fastener'],
    inspect:
      '按同版装配手册复核框架、板厚、通风孔、面板扣合、支柱、后置开口和方向。以实装基准复核主板、显卡、电源、风扇冷排、走线及维护空间，选装件单列。',
    query: 'chassis assembly manual dimensions supported GPU PSU fan bracket mounting drawing',
  },
  psu: {
    label: '电源',
    facts: ['额定功率', '外形尺寸', '接口', '风扇', '电源规范'],
    parts: ['guard', 'rotor', 'socket', 'base', 'power', 'passive'],
    inspect:
      '分别核对进风格栅、风扇、交流输入、模组端子与主板、子板、变压器和散热件。内部推断须说明证据边界。',
    query: 'power supply modular panel grill teardown PCB platform internal review',
  },
  board: {
    label: '主板',
    facts: ['板型', '芯片组', 'CPU 插座', '内存槽', '存储接口'],
    parts: ['base', 'ic', 'socket', 'power', 'passive', 'spreader', 'fastener'],
    inspect: '安装孔、背面焊点、I/O 笼、无线卡竖插和 M.2 净空。核对芯片组级联和共享通道。',
    query: 'boardview .cad .brd 点位图 维修 原理图',
  },
  cpu: {
    label: 'CPU',
    facts: ['插座', '核心数', '封装尺寸', '缓存'],
    parts: ['base', 'ic', 'contact', 'spreader', 'passive'],
    inspect: '核对载板定位、顶盖脚、裸片朝向、堆叠和背面接点。未知触点映射不能由排列推断。',
    query: 'package outline land map delid 开盖 触点图',
  },
  ram: {
    label: '内存',
    facts: ['单条容量', '组织', '接口', '速率'],
    parts: ['base', 'ic', 'contact', 'spreader', 'power'],
    inspect: '区分套装与单条、单双面与 Rank。核对金手指、防呆口、PMIC 和 SPD。颗粒料号按批次。',
    query: 'boardview PCB layout SPD teardown 点位图',
  },
  ssd: {
    label: '固态硬盘',
    facts: ['容量', '板型', '接口', '主控', '闪存'],
    parts: ['base', 'ic', 'contact', 'passive'],
    inspect: '核对容量版本、主控、缓存有无、NAND 数量、M 键及固定孔。NVMe 基本信息不能单独证实颗粒。',
    query: 'PCB boardview teardown controller NAND 点位图',
  },
  fan: {
    label: '风扇',
    facts: ['外形尺寸', '孔距', '轴承', '连接器'],
    parts: ['guard', 'rotor', 'bearing', 'cable'],
    inspect: '测孔距，查叶尖扫掠、电机支臂、两侧软垫和出线。照片无法核实内部磁路时应标推定。',
    query: 'technical drawing motor PCB pinout teardown 拆解',
  },
  gpu: {
    label: '显卡',
    facts: ['GPU', '显存', '供电接口', '显示输出', '外形尺寸'],
    parts: ['base', 'ic', 'socket', 'contact', 'power', 'spreader', 'guard', 'rotor'],
    inspect: '核对 PCB 版次、GPU、显存、VRM、均热板、热管、风扇、导热垫和挡板。OC 与非 OC 须分别确认。',
    query: 'boardview .cad .brd PCB Rev schematic 维修 点位图',
  },
  fixture: {
    label: '校验板',
    facts: ['外形尺寸', '接口'],
    parts: ['base', 'ic', 'socket'],
    inspect: '用于校验工具链，不属于商品。',
    query: 'fixture',
  },
}
// Keep a directory readable if another station has already registered a
// category that this process or an older browser did not know at startup.
// The audit still blocks publishing a project whose rules are missing.
export function recipeFor(
  category: string | null,
  table: Record<string, (typeof recipes)[keyof typeof recipes]> = recipes,
) {
  const valid = (spec?: (typeof recipes)[keyof typeof recipes]) =>
    typeof spec?.label === 'string' &&
    spec.label.trim() &&
    Array.isArray(spec.facts) &&
    Array.isArray(spec.parts) &&
    typeof spec.inspect === 'string'
  for (const source of [table, recipes]) {
    const book: typeof table = source
    const spec = book && category != null && Object.hasOwn(book, category) ? book[category] : undefined
    if (spec && valid(spec)) return spec
  }
  return {
    label: '未登记品类' + (typeof category === 'string' && category ? ' · ' + category : ''),
    facts: [],
    parts: [],
    unknown: true,
    inspect: '本机尚未加载这个品类的制作规则。可以查阅现有资料，更新工坊后再完成验收。',
    query: '',
  }
}
export const stageIndex = (id: string) => policy.stages.findIndex((t) => t[0] === id)
export const rolesFor = (v: string) => ({ inside: 'bare', explode: 'bare', clay: 'front' })[v] || v
