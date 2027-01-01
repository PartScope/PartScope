// PartScope surface library. RGB inputs are sRGB, masks and slopes are
// linear data. All lengths are millimetres; all numbers are art-direction
// targets checked against photographs, never measurements of a specific lot.
interface FinishDetails {
  angle?: number
  coat?: number
  coatRoughness?: number
  cut?: number
  grainScale?: number
  ior?: number
  radial?: boolean
  direction?: number
  weave?: boolean
  through?: number
  distance?: number
  attenuation?: string
}
const surface = (
  title: string,
  color: string,
  metalness: number,
  roughness: number,
  grain: number,
  variation: number,
  extras: FinishDetails = {},
) =>
  Object.freeze({
    title,
    color,
    metalness,
    roughness,
    grain,
    variation,
    ...extras,
  })
export const finishes = Object.freeze({
  aluminium: surface('精铣铝', '#dee0df', 1, 0.29, 0.034, 0.049, { direction: 0.42, cut: 0.13 }),
  cnc: surface('CNC 亮切铝边', '#edeeeb', 1, 0.181, 0.018, 0.031, { direction: 0.44, cut: 0.083 }),
  satinAl: surface('细砂金属饰面', '#999996', 0.86, 0.392, 0.043, 0.031, {
    direction: 0.14,
    grainScale: 5.2,
  }),
  rotorPA: surface('微纹深色扇叶', '#29292b', 0, 0.493, 0.041, 0.036, { ior: 1.51, grainScale: 5.8 }),
  brushed: surface('定向拉丝铝', '#c4c5c5', 1, 0.298, 0.068, 0.079, { direction: 0.64 }),
  anodized: surface('细砂阳极氧化铝', '#535457', 0.77, 0.355, 0.035, 0.045, {
    coat: 0.34,
    coatRoughness: 0.295,
  }),
  blackAnodized: surface('黑色阳极氧化铝', '#303032', 0.62, 0.354, 0.029, 0.034, {
    coat: 0.32,
    coatRoughness: 0.278,
  }),
  pressedAl: surface('冲压铝片', '#cccecf', 0.99, 0.365, 0.029, 0.04, { direction: 0.21 }),
  steel: surface('冲压钢板', '#c0c1c3', 1, 0.331, 0.029, 0.041, { direction: 0.27 }),
  polished: surface('抛光钢边', '#d8dadd', 1, 0.159, 0.009, 0.023, { direction: 0.11 }),
  nickel: surface('镀镍件', '#d3d1c9', 1, 0.263, 0.02, 0.035),
  nickelBrass: surface('暖色连接器外壳', '#e8c481', 0.97, 0.31, 0.026, 0.042, { direction: 0.2 }),
  pin: surface('镀锡引脚', '#d3d3d2', 1, 0.271, 0.012, 0.027),
  solder: surface('回流焊锡', '#c0c1c2', 0.96, 0.36, 0.038, 0.07, { grainScale: 3.5 }),
  copper: surface('裸铜', '#f6c9af', 1, 0.293, 0.021, 0.049, { direction: 0.16 }),
  copperRing: surface('铜色孔环', '#efb894', 0.99, 0.336, 0.018, 0.047),
  hardGold: surface('硬金接触区', '#ffdb93', 1, 0.212, 0.012, 0.023, {
    direction: 0.25,
    angle: 90,
    grainScale: 5,
  }),
  groundGold: surface('接地镀金区', '#ffd880', 1, 0.283, 0.014, 0.032),
  goldPin: surface('镀金弹片', '#ffdb89', 1, 0.204, 0.009, 0.022),
  radialHub: surface('轮毂同心拉丝面', '#c9cbcc', 0.95, 0.292, 0.039, 0.047, {
    direction: 0.52,
    cut: 0.091,
    radial: true,
  }),
  battery: surface('纽扣电池钢壳', '#d3d4d2', 1, 0.259, 0.021, 0.038, {
    direction: 0.36,
    radial: true,
    cut: 0.118,
  }),
  capacitor: surface('铝电解电容壳', '#d1d0cc', 1, 0.33, 0.032, 0.047, { direction: 0.33 }),
  mask: surface('PCB 阻焊油墨', '#151619', 0, 0.374, 0.021, 0.053, {
    ior: 1.54,
    coat: 0.38,
    coatRoughness: 0.285,
    grainScale: 6,
  }),
  carrier203: surface('细点封装基板', '#0e5e6b', 0.014, 0.425, 0.015, 0.037, {
    ior: 1.51,
    coat: 0.12,
    coatRoughness: 0.33,
  }),
  carrier202: surface('蓝色封装基板', '#135670', 0.014, 0.415, 0.015, 0.037, {
    ior: 1.51,
    coat: 0.18,
    coatRoughness: 0.33,
  }),
  carrierEdge: surface('封装基板边缘', '#196a72', 0.015, 0.431, 0.024, 0.047),
  dieFillet: surface('裸片周边过渡面', '#8b9296', 0.69, 0.298, 0.008, 0.014),
  ceramicChip: surface('贴片介质主体', '#bda783', 0.025, 0.501, 0.033, 0.038),
  packageBase: surface('封装基板', '#10585c', 0, 0.392, 0.015, 0.037, {
    ior: 1.53,
    coat: 0.21,
    coatRoughness: 0.29,
  }),
  fr4: surface('裸露玻纤层压板', '#917040', 0, 0.483, 0.028, 0.051, { grainScale: 4 }),
  fr4Cut: surface('铣削玻纤断面', '#ac8655', 0, 0.625, 0.069, 0.073, { grainScale: 5 }),
  ferrite: surface('铁氧体', '#494a4a', 0.036, 0.61, 0.066, 0.086, { grainScale: 4.5 }),
  ceramic: surface('陶瓷介质', '#a0805e', 0.01, 0.499, 0.019, 0.039),
  lid: surface('细砂金属均热盖', '#b6b5b1', 0.88, 0.435, 0.054, 0.073, { grainScale: 3.9 }),
  mould: surface('环氧塑封', '#292929', 0.01, 0.588, 0.038, 0.06, { grainScale: 4.5 }),
  silicon: surface('裸片钝化表面', '#141820', 0.51, 0.133, 0.002, 0.008, {
    ior: 1.54,
    coat: 0.62,
    coatRoughness: 0.077,
  }),
  polymer: surface('细纹注塑', '#242426', 0, 0.486, 0.034, 0.043, { grainScale: 7.5 }),
  connector: surface('连接器绝缘体', '#19191a', 0, 0.419, 0.02, 0.029, { ior: 1.55 }),
  blade: surface('风扇叶面', '#191a1b', 0, 0.375, 0.015, 0.024, { ior: 1.53 }),
  rubber: surface('弹性体减振垫', '#171718', 0, 0.731, 0.045, 0.066),
  paint: surface('粉末涂层', '#202123', 0.04, 0.443, 0.04, 0.057),
  braid: surface('交织护套', '#222224', 0, 0.548, 0.094, 0.074, { weave: true }),
  brushedFoil: surface('铜色散热箔与绝缘油墨', '#efbfaa', 1, 1, 0.031, 0.043, {
    grainScale: 7,
    direction: 0.39,
    coat: 0.15,
    coatRoughness: 0.33,
  }),
  foil: surface('覆膜标签', '#262728', 0.02, 0.461, 0.015, 0.035, { coat: 0.13, coatRoughness: 0.355 }),
  ink: surface('表面印刷', '#dddcd9', 0, 0.56, 0.007, 0.012),
  pmma: surface('透明亚克力', '#ffffff', 0, 0.091, 0.001, 0.004, {
    ior: 1.49,
    through: 0.987,
    attenuation: '#e8f4f8',
    distance: 24,
  }),
  glass: surface('透明盖板玻璃', '#ffffff', 0, 0.048, 0.0006, 0.002, {
    ior: 1.52,
    through: 0.997,
    attenuation: '#e2f4ee',
    distance: 34,
  }),
  darkWindow: surface('烟色透光视窗', '#f9f9ff', 0, 0.052, 0.0015, 0.003, {
    ior: 1.505,
    through: 0.996,
    attenuation: '#576075',
    distance: 1.075,
  }),
  smoke: surface('深色透光盖板', '#f7f9ff', 0, 0.074, 0.0015, 0.005, {
    ior: 1.5,
    through: 0.972,
    attenuation: '#626b79',
    distance: 1.22,
  }),
  frosted: surface('雾面导光件', '#ecf0f3', 0, 0.324, 0.019, 0.02, {
    ior: 1.49,
    through: 0.73,
    attenuation: '#d8e3eb',
    distance: 5,
  }),
})
export const finishVersion = 'appearance/1'
