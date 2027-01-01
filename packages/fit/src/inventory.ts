import type {
  HardwareRole,
  BuildConfig,
  Inventory,
  InventoryRow,
  HardwareProduct,
  Parts,
  RigFields,
} from './types.ts'
import { CpuSocket } from './specs-platform.ts'
import { PsuForm } from './specs-power.ts'
import { DriveForm, CardLayout } from './specs-storage.ts'
import {
  caseEdition,
  changeCaseEdition,
  caseProfile,
  caseProfiles,
  selectCaseProfile,
} from './case-profiles.ts'
import { productFinish } from './finishes.ts'
import { cardInterface } from './pcie.ts'
import { cardSummary } from './expansion.ts'
import { portMeasurements } from './installed-ports.ts'
import { radiatorFit, fanFitDepth } from './cooling.ts'
import { bindRotorTrials } from './cooling-fans.ts'
import { registeredCase } from './riser.ts'
import { liquidDrawing, recipeLoop } from './recipe-loop.ts'
import { baySet, storageSpecs } from './storage.ts'
import { installedDemos } from './demos.ts'
export const roles = [
  'board',
  'cpu',
  'memory',
  'drive',
  'gpu',
  'cooler',
  'psu',
  'chassis',
  'second',
  'fan',
  'support',
] as const
export const category = [
  'board',
  'cpu',
  'gpu',
  'memory',
  'drive',
  'fan',
  'psu',
  'chassis',
  'cooler',
  'bay',
  'aic',
  'support',
] as const
export const title = {
  board: '主板',
  cpu: '处理器',
  memory: '内存',
  drive: '系统盘',
  gpu: '显卡',
  cooler: 'CPU 散热',
  psu: '电源',
  chassis: '机箱',
  second: '扩展盘',
  fan: '机箱风扇',
  bay: '光驱扩展',
  aic: '扩展卡',
  support: '显卡支架',
}
export const names = {
  t1: 'formd-t1-reference',
  edge: 'mpg-z890i-edge-ti-wifi',
  max: 'meg-x870e-godlike-max-1091a12401c045',
  arc: 'rog-ddr5-rgb-6000-48gb-24gbx2-20-a513a2c71bed46',
  rom: 'romed4id-2t',
  x14: 'x14sra-t-e5b73e31f72c41',
  x3d: 'ryzen-9-9950x3d2-dual-edition',
  prime: 'prime-tx-1600-noctua-edition',
}
const { x3d, prime, edge, rom, x14, arc } = names
const amd = {
  chassis: 'northxl',
  board: 'edition-20',
  cpu: x3d,
  memory: arc,
  drive: 's990-2tb-bare',
  gpu: 'noctua4080',
  cooler: 'd15',
  singleFan: true,
  psu: prime,
  fan: 'fan',
}
export const presets = [
  { name: '创作主机', label: 'AM5 · E-ATX', config: amd },
  {
    name: '小型主机',
    label: 'LGA1851 · ITX',
    config: {
      chassis: 'nr200',
      board: edge,
      cpu: '285k',
      memory: arc,
      drive: 's990-2tb-bare',
      cooler: 'u9s',
      psu: 'sf750',
      fan: 'fan',
    },
  },
  {
    name: '存储服务器',
    label: 'SP3 · Deep ITX',
    config: {
      chassis: 'antec-flux-pro-noctua-edition',
      board: rom,
      cpu: '7302p',
      memory: 'rd4',
      drive: 's990-2tb-bare',
      cooler: 'u9sp3',
      psu: prime,
    },
  },
  {
    name: '工作站',
    label: 'Xeon · ATX',
    config: {
      chassis: 'northxl',
      board: x14,
      cpu: '698x',
      memory: 'rd5',
      drive: 's990-2tb-bare',
      gpu: 'pro6000',
      cooler: 'dx4677',
      psu: prime,
    },
  },
]
// Resolve saved envelope-only IDs after a matching model is installed. Keep
// unknown IDs intact so removing a package never silently swaps a user's CPU.
export function resolveConfig(index: Inventory, config: BuildConfig) {
  let result = config
  for (const key of roles) {
    const value = config[key]
    if (!value) continue
    const row = index.lookup.get(value)
    if (!row || row.id === value || !index.groups[key].some((item) => item === row)) continue
    if (result === config) result = { ...config }
    result[key] = row.id
  }
  if (config.disks?.length) {
    const disks = config.disks.map((d) => {
      const row = index.lookup.get(d.id)
      return row && row.id !== d.id && row.role === 'drive' ? { ...d, id: row.id } : d
    })
    if (disks.some((d, i) => config.disks?.[i] !== d)) result = { ...result, disks }
  }
  for (const field of ['fans', 'rotors'] as const) {
    if (!config[field]?.length) continue
    const fans = config[field].map((x) => {
      const row = index.lookup.get(x.id)
      const id = row && x.id !== 'off' && row.role === 'fan' && index.groups.fan.includes(row) ? row.id : x.id
      // Keep a replacement attached to its own cooler if the host also
      // changed package ID. Stale choices for a different host stay stale.
      if (!('owner' in x) || !('host' in x) || (x.owner !== 'cooler' && x.owner !== 'gpu'))
        return x.id === id ? x : { ...x, id }
      const host = field === 'rotors' && x.host === config[x.owner] ? result[x.owner] : x.host
      if (x.id === id && x.host === host) return x
      return { ...x, id, ...(host !== x.host ? { host } : {}) }
    })
    if (fans.some((x, i) => config[field]?.[i] !== x)) result = { ...result, [field]: fans }
  }
  return result
}

// Templates can use an installed supply in place of an unmodelled envelope.
// Never substitute parts in an existing build, a shared link or a real SKU.
function suggestedBuild(index: Inventory, draft: BuildConfig) {
  const config = resolveConfig(index, draft)
  if (!config.psu) return config
  const source = index.lookup.get(config.psu)
  if (!source || source.product || source.role !== 'psu') return config
  const envelope = source.info
  const compatible = index.groups.psu.filter(
    ({ product, info }) =>
      product &&
      PsuForm.same(info.factor, envelope.factor) &&
      info.watts >= envelope.watts &&
      info.eps != null &&
      envelope.eps != null &&
      info.eps >= envelope.eps &&
      info.gpu16 != null &&
      envelope.gpu16 != null &&
      info.gpu16 >= envelope.gpu16 &&
      envelope.size.every((size, i) => info.size?.[i] === size),
  )
  compatible.sort((a, b) => a.info.watts - b.info.watts || a.id.localeCompare(b.id))
  return compatible[0] ? { ...config, psu: compatible[0].id } : config
}

// A sample parts list, independent from the saved local machine. The fit
// rules consume registered dimensions and mounts, never the example's name.
export function availablePlans(index: Inventory) {
  const available = (config: BuildConfig) =>
    roles.every((key) => !config[key] || index.groups[key].some((row) => row.id === config[key]))
  const samples = index.groups.chassis
    .filter((row) => row.info.mounts)
    .flatMap((row) => {
      const modes = caseProfiles(row.info)
      return (modes.length ? modes : [null]).flatMap((mode) => {
        const h = selectCaseProfile(row.info, mode?.id)
        const example =
          mode?.example ||
          (!mode || mode.id === (h.profiles?.default ?? 'standard') ? row.product?.rig?.example : null)
        if (!example) return []
        const config: BuildConfig = mode ? { ...example, chassis: row.id, caseProfile: mode.id } : example
        const board = config.board ? index.lookup.get(config.board) : undefined
        const shape = ((board?.role === 'board' && board.info.shape) || h.formats[0] || '').replace(
          /^Mini-ITX$/,
          'ITX',
        )
        const slots = h.mounts?.gpu.slots
        const label =
          mode?.label ||
          (slots === 0
            ? '核显机箱'
            : (slots === 2 ? '双槽' : slots + ' 槽') +
              (CardLayout.is(h.layout, CardLayout.DIRECT)
                ? '直插'
                : CardLayout.is(h.layout, CardLayout.BKB)
                  ? '背面直插'
                  : '转接'))
        return [{ name: row.name, label: label + ' · ' + shape, config, caseSample: true }]
      })
    })
  const seen = new Set<string>()
  return [...presets, ...(index.demos || []), ...samples]
    .map((p) => ({ ...p, config: suggestedBuild(index, p.config) }))
    .filter((p) => available(p.config))
    .filter(({ config }) => {
      // A case and a cooler may publish the same example. Keep one copy
      // while retaining different builds for the very same chassis.
      const key = JSON.stringify(
        (Object.keys(config) as (keyof BuildConfig)[]).sort().map((k) => [k, config[k]]),
      )
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
}
export function exampleFor(
  index: Inventory,
  id: string,
  finish?: string,
  profileId?: string,
  editionId?: string,
) {
  const row = index.lookup.get(id)
  if (row?.role !== 'chassis' || !row.info.mounts) return
  const active = caseProfile(row.info, profileId)
  if (profileId && profileId !== active?.id) return
  const sample: BuildConfig | null | undefined =
    active?.example ||
    (!active || active.id === (row.info.profiles?.default ?? 'standard') ? row.product?.rig?.example : null)
  const config = suggestedBuild(index, {
    ...sample,
    chassis: id,
    ...(active ? { caseProfile: active.id } : {}),
  })
  const edition = caseEdition(row.info, editionId ?? (finish ? undefined : sample?.caseEdition), finish)
  const option = finish && productFinish(row.product, finish)
  if (option && option.id === finish) {
    const finishes = { ...config.finishes }
    if (finish === row.product?.rig?.finishes?.default) delete finishes.chassis
    else finishes.chassis = finish
    if (Object.keys(finishes).length) config.finishes = finishes
    else delete config.finishes
  }
  return Object.fromEntries(
    Object.entries(edition ? changeCaseEdition(config, row.info, edition.id) : config).filter(
      ([role, value]: [string, unknown]) =>
        roles.every((k) => k !== role || index.groups[k].some((part) => part.id === value)),
    ),
  )
}
// These are dimension references only. They never become catalog entries.
type Envelope = {
  [R in HardwareRole]: [
    R,
    string,
    string,
    string,
    string,
    R extends 'chassis'
      ? Omit<Parts[R], 'gpuH' | 'gpuD'> & Partial<Pick<Parts['chassis'], 'gpuH' | 'gpuD'>>
      : Parts[R],
  ]
}[HardwareRole]
const ranges: Envelope[] = [
  // Verified dimensions for testing bays. These are specification-only
  // entries; they do not add any legacy meshes to the public catalog.
  [
    'drive',
    'sata-870-evo-1t',
    'Samsung',
    '870 EVO 1 TB',
    'https://download.semiconductor.samsung.com/resources/data-sheet/Samsung_SSD_870_EVO_Data_Sheet_Rev1.1_230509_10129500053000.pdf#page=3',
    { form: 'SATA', bay: '2.5', bus: 'SATA 6 Gb/s', height: 6.8, size: [69.85, 100, 6.8] },
  ],
  [
    'drive',
    'sata-st2000dm008',
    'Seagate',
    'BarraCuda 2 TB · ST2000DM008',
    'https://www.seagate.com/www-content/product-content/barracuda-fam/barracuda-new/en-us/docs/100817550b.pdf#page=11',
    {
      form: 'SATA',
      bay: '3.5',
      bus: 'SATA 6 Gb/s',
      height: 20.2,
      size: [101.6, 146.99, 20.2],
      bottom: {
        maxInsert: 3.81,
        thread: '6-32 UNC',
        url: 'https://www.seagate.com/www-content/product-content/barracuda-fam/barracuda-new/en-us/docs/100817550b.pdf#page=21',
      },
    },
  ],
  [
    'chassis',
    'define7',
    'Fractal Design',
    'Define 7 Black',
    'https://www.fractal-design.com/products/cases/define-series/define-7/black/',
    {
      size: [547, 475, 240],
      formats: ['E-ATX', 'ATX', 'Micro-ATX', 'Mini-ITX'],
      maxAir: 185,
      maxPsu: 250,
      maxGpu: 470,
      power: ['ATX'],
      topRad: 420,
      fanSizes: [120, 140],
      fanPos: '后部',
      storage: baySet(6, 2, 1),
      desc: '按随附数量规划 6 个兼容托架、2 个独立托架和 1 个外露光驱位。储存布局与开放布局净空不同。',
    },
  ],

  [
    'cpu',
    '225t',
    'Intel',
    'Core Ultra 5 225T',
    'https://www.intel.com/content/www/us/en/products/sku/241870/intel-core-ultra-5-processor-225t-20m-cache-up-to-4-90-ghz/specifications.html',
    {
      socket: 'LGA1851',
      power: 114,
      powerType: '最大睿频功耗',
      graphics: true,
      coolerQvl: {
        ids: ['l9i', 'd9lb'],
        url: 'https://www.noctua.at/en/compatibility/by-components/cpus/intel-core-ultra-5-225t',
      },
    },
  ],
  [
    'cooler',
    'axp90-x47-full',
    'Thermalright',
    'AXP90-X47 FULL',
    'https://www.thermalright.com/product/axp90-x47-full/',
    // Stock TL-9015R adds 15 mm to the 32 mm copper heatsink.
    {
      size: [94.5, 95, 47],
      sockets: ['AM5', 'AM4', 'LGA1700', 'LGA1851', 'LGA1200', 'LGA1151', 'LGA1150', 'LGA1155', 'LGA1156'],
    },
  ],
  [
    'cooler',
    'axp120-x67',
    'Thermalright',
    'AXP120-X67',
    'https://www.thermalright.com/product/axp120-x67/',
    // 52 mm fin stack plus the stock 15 mm TL-C12015.
    {
      size: [123.5, 120, 67],
      sockets: ['AM5', 'AM4', 'LGA1700', 'LGA1851', 'LGA1200', 'LGA1151', 'LGA1150', 'LGA1155', 'LGA1156'],
    },
  ],
  [
    'cooler',
    'l9i',
    'Noctua',
    'NH-L9i-17xx',
    'https://www.noctua.at/en/products/nh-l9i-17xx/specifications',
    { size: [95, 95, 37], sockets: ['LGA1700', 'LGA1851'] },
  ],
  [
    'cooler',
    'd9lb',
    'Noctua',
    'NH-D9L chromax.black',
    'https://www.noctua.at/en/products/nh-d9l-chromax-black/specifications',
    { size: [95, 95, 110], sockets: ['LGA1700', 'LGA1851', 'AM5'] },
  ],
  [
    'gpu',
    'zephyr-rtx-4070-itx',
    'ZEPHYR',
    'GeForce RTX 4070 ITX Sakura Blizzard',
    'https://www.zephyrsz.com/productinfo/2804695.html?templateId=1133605',
    { size: [172, 123, 42], slots: 2, tgp: 200, gen: 4, gpu8: 1 },
  ],
  [
    'gpu',
    'galax-rtx-5080-shengren',
    'GALAX',
    'GeForce RTX 5080 圣刃',
    'https://detail.zol.com.cn/2120/2119811/param.shtml',
    // Bare card, excluding the retention tab. The two I/O openings in the
    // mounted example (BV1kaFKeLE63) are independent of the 50 mm shroud.
    {
      size: [305, 125, 50],
      slots: 2.5,
      bracketSlots: 2,
      tgp: 360,
      gen: 5,
      minimum: 850,
      gpu16: 1,
    },
  ],
  [
    'gpu',
    '5070fe',
    'NVIDIA',
    'GeForce RTX 5070 FE',
    'https://www.nvidia.com/en-us/geforce/graphics-cards/50-series/rtx-5070-family/',
    { size: [242, 112, 40.5], slots: 2, slotEnvelope: true, tgp: 250, gen: 5, minimum: 650, gpu16: 1 },
  ],
  [
    'fan',
    'a6x25',
    'Noctua',
    'NF-A6x25 PWM',
    'https://www.noctua.at/en/products/nf-a6x25-pwm/specifications',
    { diameter: 60, thickness: 25, pitch: 50 },
  ],
  [
    'chassis',
    'northxl',
    'Fractal Design',
    'North XL Mesh',
    'https://www.fractal-design.com/products/cases/north-series/north-xl/north-xl-charcoal-black-mesh/',
    {
      size: [503, 509, 240],
      storage: baySet(2, 2),
      formats: ['E-ATX', 'ATX', 'Micro-ATX', 'Mini-ITX'],
      maxAir: 185,
      maxGpu: 413,
      maxPsu: 290,
      power: ['ATX'],
      topRad: 360,
      fanSizes: [120, 140],
      fanPos: '背部',
      desc: '侧支架拆下，前置原装风扇，顶部可装 360 冷排。',
    },
  ],
  [
    'chassis',
    'nr200',
    'Cooler Master',
    'MasterBox NR200',
    'https://www.coolermaster.com/en-global/products/masterbox-nr200.html',
    {
      size: [360, 274, 185],
      storage: baySet(1, 2),
      formats: ['Mini-ITX', 'Mini-DTX'],
      maxW: 244,
      maxH: 226,
      maxAir: 155,
      maxGpu: 330,
      gpuH: 156,
      gpuD: 60,
      maxPsu: 130,
      power: ['SFX', 'SFX-L'],
      topRad: 0,
      fanSizes: [120],
      fanPos: '顶部',
      desc: '一代网孔侧板，显卡水平安装。限宽 60 mm，长度与高度含电源插头。',
    },
  ],
  [
    'cpu',
    '285k',
    'Intel',
    'Core Ultra 9 285K',
    'https://www.intel.com/content/www/us/en/products/sku/241060/intel-core-ultra-9-processor-285k-36m-cache-up-to-5-70-ghz/specifications.html',
    { socket: 'LGA1851', power: 250, powerType: '最大睿频功耗', graphics: true },
  ],
  [
    'cpu',
    '7302p',
    'AMD',
    'EPYC 7302P',
    'https://www.amd.com/en/support/downloads/drivers.html/processors/epyc/epyc-7002-series/amd-epyc-7302p.html',
    { socket: 'SP3', power: 155 },
  ],
  [
    'cpu',
    '698x',
    'Intel',
    'Xeon 698X',
    'https://www.intel.com/content/www/us/en/products/sku/243857/intel-xeon-698x-processor-336m-cache-2-00-ghz/specifications.html',
    { socket: 'LGA4710-2', power: 350 },
  ],
  [
    'memory',
    'rd4',
    'Kingston',
    'KSM32RD4/32HDR',
    'https://www.kingston.com/dataSheets/KSM32RD4_32HDR.pdf',
    { type: 'DDR4', kind: 'ECC RDIMM', gb: 32, rate: 3200, buffered: true, height: 31.25 },
  ],
  [
    'memory',
    'rd5',
    'Kingston',
    'KSM56R46BD8-32MH',
    'https://www.kingston.com/datasheets/KSM56R46BD8-32MH.pdf',
    { type: 'DDR5', kind: 'ECC RDIMM', gb: 32, rate: 5600, buffered: true, height: 31.25 },
  ],
  [
    'cooler',
    'd15',
    'Noctua',
    'NH-D15 G2',
    'https://www.noctua.at/en/products/nh-d15-g2/specifications',
    {
      modelId: 'noctua-nh-d15-g2',
      size: [152, 150, 168],
      sockets: ['AM5', 'LGA1851'],
      dual: true,
      rule: 'https://www.noctua.at/cn/support/faqs/how-can-i-ensure-both-case-and-ram-compatibility-with-my-nh-d15',
    },
  ],
  [
    'cooler',
    'u9s',
    'Noctua',
    'NH-U9S',
    'https://www.noctua.at/en/products/nh-u9s/specifications',
    { size: [93.5, 95, 125], sockets: ['AM5', 'LGA1851'] },
  ],
  [
    'cooler',
    'u9sp3',
    'Noctua',
    'NH-U9 TR4-SP3',
    'https://www.noctua.at/en/products/nh-u9-tr4-sp3/specifications',
    { size: [120, 95, 125], sockets: ['SP3'] },
  ],
  [
    'cooler',
    'dx4677',
    'Noctua',
    'NH-U12S DX-4677',
    'https://www.noctua.at/en/products/nh-u12s-dx-4677/specifications',
    { size: [97, 125, 158], sockets: ['LGA4710-2'] },
  ],
  [
    'psu',
    'loki',
    'ASUS',
    'ROG Loki SFX-L 1000W',
    'https://rog.asus.com/us/power-supply-units/rog-loki/rog-loki-1000p-sfx-l-gaming-model/spec/',
    { size: [125, 63.5, 125], factor: 'SFX-L', watts: 1000, eps: 2, gpu16: 1 },
  ],
  [
    'psu',
    'sf750',
    'Corsair',
    'SF750 Platinum (2024)',
    'https://www.corsair.com/jp/bp/explorer/diy-builder/power-supply-units/sf750sf850sf1000-platinum-atx-31-everything-you-need-to-know/',
    { size: [100, 63.5, 125], factor: 'SFX', watts: 750, eps: 2, gpu16: 1 },
  ],
]
function properties(p: HardwareProduct) {
  if (p.type === 7) return structuredClone(p.chassis)
  const info: RigFields = structuredClone(p.rig?.info || {})
  if (p.type === 0 && !info.expansionSlots?.length && !info.rules?.frame?.turns && p.profile?.targets?.peg) {
    const components = p.data?.components || []
    const target = p.profile.targets.peg
    const board = components.find((x) => x.id.toLowerCase() === 'pcb'),
      socket = components.find((x) => x.id === target)
    const y =
      info.h != null && socket?.center && board?.center
        ? info.h / 2 + socket.center[1] - board.center[1]
        : NaN
    const n = Math.round((y - 162.26) / 20.32)
    if (n >= 0 && n < 16 && Math.abs(y - 162.26 - n * 20.32) < 2.2) info.primaryPosition = n + 1
  }
  cardInterface(p, info)
  portMeasurements(p, info)
  if (p.type === 8 && info.fanSites) bindRotorTrials(p, info)
  if (
    p.type === 2 &&
    !info.radiator &&
    info.rad &&
    p.recipe?.engine === 'partscope/recipe@1' &&
    liquidDrawing(p.id)
  )
    info.radiator = recipeLoop()
  if (info.radiator) info.radiator = radiatorFit(info.radiator)
  // Import a single, explicit connector count from older schema packages.
  // A GPU's wattage or generation alone tells us nothing about its sockets.
  if (p.type === 2 && info.gpu16 == null && Array.isArray(p.specs)) {
    const fields = p.specs
      .flatMap((section) => (Array.isArray(section?.[1]) ? section[1] : []))
      .filter((row) => Array.isArray(row) && ['供电插头', '供电接口'].includes(row[0]))
    const count =
      fields.length === 1 && /^([1-9]\d?)\s*[×x]\s*16\s*(?:针|-?pin)$/i.exec(String(fields[0]![1]).trim())
    if (count) info.gpu16 = Number(count[1])
  }
  return storageSpecs(p, info)
}
function describe(row: InventoryRow) {
  const { role, info: v } = row
  switch (role) {
    case 'board':
      return [v.socket, v.shape, v.w && v.w + ' × ' + v.h + ' mm'].filter(Boolean).join(' · ')
    case 'cpu':
      return v.socket + (v.power ? ' · ' + v.power + ' W ' + (v.powerType || 'TDP') : '')
    case 'memory':
      return [v.type + (v.rate ? '-' + v.rate : ''), v.kind, v.gb + ' GB / 条'].join(' · ')
    case 'gpu':
      return (
        (v.slotEnvelope
          ? v.size.slice(0, 2).join(' × ') + ' mm · ' + v.slots + ' 槽'
          : v.size?.join(' × ') + ' mm') + (v.rad ? ' / ' + v.rad + ' 冷排' : '')
      )
    case 'drive':
      return [
        DriveForm.is(v.form, DriveForm.M2)
          ? 'M.2 ' + v.format
          : DriveForm.is(v.form, DriveForm.SATA)
            ? (v.bay || '2.5') + '″ · ' + (v.height || '—') + ' mm'
            : v.form,
        v.bus,
        v.heatsink ? '带散热片' : v.dual ? '双面' : '',
      ]
        .filter(Boolean)
        .join(' · ')
    case 'psu':
      return v.factor + ' · ' + v.watts + ' W · 长 ' + v.size[0] + ' mm'
    case 'chassis':
      if (v.mounts?.gpu?.slots === 0) return v.formats.join(' / ') + ' · 核显机箱'
      return (
        v.formats.join(' / ') +
        ' · ' +
        (v.mounts ? v.mounts.gpu.slots + ' 槽 · ' : '') +
        '显卡 ≤ ' +
        v.maxGpu +
        ' mm'
      )
    case 'cooler':
      return v.radiator
        ? v.radiator.span + ' mm 水冷 · 含扇 ' + v.radiator.stackDepth + ' mm'
        : v.sockets.join(' / ') + ' · 高 ' + v.size[2] + ' mm'
    case 'bay':
      return [
        v.span + ' × 5.25″',
        v.trays?.length && v.trays.length + ' 盘位',
        v.output,
        v.depth && '深 ' + v.depth + ' mm',
      ]
        .filter(Boolean)
        .join(' · ')
    case 'support':
      return v.minHeight + ' – ' + v.maxHeight + ' mm · ' + v.size.join(' × ') + ' mm'
    case 'aic':
      return cardSummary(v)
    case 'fan':
      return v.diameter + ' × ' + fanFitDepth(v) + ' mm' + (v.guard ? ' · 含护网' : '')
  }
}
// The same fan can have two package IDs in saved lists.
// Resolve the identity here, before fitting. A SKU shared by different revisions
// (e.g. the two P12 Max bearings) is deliberately excluded.
const legacyFans: [string, string, string, number, boolean][] = [
  ['sl-inf-r120b', 'Lian Li', 'UF-RSLIN120-1B', 120, true],
  ['nf-a12-pwm', 'Noctua', 'NF-A12x25 PWM', 120, false],
  ['sw4-pro-bl099', 'be quiet!', 'BL099', 140, false],
]

function registerFanIdentities(
  products: HardwareProduct[],
  rows: InventoryRow[],
  lookup: Inventory['lookup'],
) {
  for (const [id, brand, part, diameter, reverse] of legacyFans) {
    if (lookup.has(id) || products.some((p) => p.id === id)) continue
    const matches = rows.filter((r) => r.role === 'fan' && r.brand === brand && r.product?.fan?.sku === part)
    if (matches.length !== 1) continue
    const row = matches[0]!
    if (row.role === 'fan' && row.info.diameter === diameter && !!row.info.reverse === reverse)
      lookup.set(id, row)
  }
}

export function inventory(products: HardwareProduct[]): Inventory {
  const rows: InventoryRow[] = products
    .filter(
      (p) =>
        !p.draft &&
        (p.rig || p.chassis) &&
        !p.rig?.info?.unavailable &&
        category[p.type] &&
        (p.type !== 7 || registeredCase(p.chassis)),
    )
    .map(
      (p) =>
        ({
          role: category[p.type],
          id: p.id,
          name: p.rig?.name || p.name,
          brand: p.brand,
          info: properties(p),
          url: p.url,
          product: p,
        }) as InventoryRow,
    )
  const lookup = new Map<string, InventoryRow>(rows.map((row) => [row.id, row]))
  registerFanIdentities(products, rows, lookup)
  const sku = (s?: string) => String(s).replace(/[™®]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
  for (const [role, id, brand, name, url, info] of ranges) {
    if (lookup.has(id)) continue
    const replacement = role === 'cooler' && info.modelId ? lookup.get(info.modelId) : undefined
    if (replacement?.product && replacement.role === role) {
      lookup.set(id, replacement)
      continue
    }
    // An envelope is interchangeable only for a single unambiguous SKU.
    // A similar marketing name or even the same socket isn't sufficient.
    const matches =
      role === 'cpu' || role === 'gpu'
        ? rows.filter(
            (row) =>
              row.product &&
              row.role === role &&
              sku(row.brand) === sku(brand) &&
              sku(row.name) === sku(name) &&
              (role === 'cpu'
                ? row.role === 'cpu' && CpuSocket.same(row.info.socket, info.socket)
                : row.role === 'gpu' &&
                  row.info.slots === info.slots &&
                  row.info.gen === info.gen &&
                  row.info.tgp === info.tgp &&
                  row.info.size?.[0] === info.size[0] &&
                  row.info.size[1] === info.size[1] &&
                  row.info.size[2]! <= info.size[2]!),
          )
        : []
    if (matches.length === 1) {
      lookup.set(id, matches[0]!)
    } else {
      const row = { role, id, name, brand, url, info } as InventoryRow
      rows.push(row)
      lookup.set(id, row)
    }
  }
  for (const row of rows) row.sub = describe(row)
  const groups = Object.fromEntries(
    [...roles, 'aic', 'bay'].map((k) => [
      k,
      rows.filter((row) => row.role === (k === 'second' ? 'drive' : k)),
    ]),
  )
  return { lookup, groups: groups as Inventory['groups'], demos: installedDemos(products) }
}
