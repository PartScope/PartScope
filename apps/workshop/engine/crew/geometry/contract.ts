// All dynamic tools accept plain JSON only. Keep every object strict,
// including nested repeat, coating and section records. No expression
// strings, user-selected paths, script hooks or unbounded recursive trees.
import { z } from 'zod'
import { policy } from '../../../rules/contract.ts'
const object = <S extends z.ZodRawShape>(x: S) => z.object(x).strict()
const word = z.string().trim()
const label = word.min(1).max(160)
const name = word
  .min(1)
  .max(88)
  .regex(/^[\p{L}\p{N}_@+.-]+$/u)
const source = word.min(1).max(80)
const note = word.min(4).max(300)
const n = z.number().finite().min(-5000).max(5000)
const len = z.number().finite().min(0.001).max(5000)
const positive = z.number().positive().max(60000)
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/)
const p2 = z.tuple([n, n]),
  p3 = z.tuple([n, n, n])
const pixel = z.number().min(0).max(60000)
const box = z.tuple([pixel, pixel, pixel, pixel]).describe('原始图片坐标 [left,top,width,height] px')
const angle = z.number().min(-360).max(360)
const material = z.enum(Object.keys(policy.surfaces))
const proof = { source, box }
const expected = z
  .string()
  .regex(/^[0-9a-f]{64}$/)
  .describe('最近 geometry_state 或写入结果返回的 stamp，防止覆盖并行变更')
const lookup = {
  ids: z.array(name).max(160).optional(),
  offset: z.number().int().min(0).max(20000).default(0),
  limit: z.number().int().min(1).max(120).default(36),
}
const face = z.enum(['front', 'back', 'both'])
const kind = z.enum(Object.keys(policy.parts))
const refs = z.array(word.min(1).max(100)).min(1).max(400)
const position = {
  id: name,
  name: label,
  ...proof,
  z: n.describe('Z 中心 mm，产品包络中心为 0'),
  d: len.describe('实体厚度或禁区全深 mm'),
  detail: note.describe('照片特征与实装判断依据，尺寸修正时写明依据'),
  w: len.optional(),
  h: len.optional(),
  angle: angle.optional().describe('装配方向，沿产品正面顺时针。斜置 45° 时需同时提供实测 w、h。'),
}
const site = object({
  ...position,
  kind,
  material,
  side: face.optional().describe('指安装面。跨正反面的自制基板可用 both，公共件按装配正面或背面锁定。'),
  level: z.enum(['observed', 'verified', 'inferred', 'unknown']).default('observed'),
  parent: name.optional(),
  ref: word.min(1).max(100).optional(),
  marking: word.max(190).optional(),
  description: word.max(420).optional(),
  role: word.max(64).optional(),
  hotspot: z.boolean().optional(),
  physical: z.boolean().default(true),
  explode: p3.optional(),
})
const zone = object({
  ...position,
  kind: z.enum(['bore', 'sweep', 'plug', 'keepout']),
  r: len.optional(),
  allowed: z.array(name).max(50).optional(),
})
const ray = object({
  at: p3.describe('产品绝对毫米坐标，从触点外侧向内'),
  to: p3,
  expect: z.enum(['free', 'surface', 'conductor']),
  number: z.number().int().min(1).max(10000).optional(),
})
const item = object({
  owner: name,
  mode: z.enum(['library', 'custom']),
  key: word.min(1).max(190).optional(),
  note,
  turn: z.number().int().min(0).max(270).optional(),
  flip: z.boolean().optional(),
  footprint: word.max(152).optional(),
  pins: z.number().int().min(1).max(10000).optional(),
  pitch: len.optional(),
  probes: z
    .array(ray)
    .max(10000)
    .optional()
    .describe(
      '未内置专用量规时需提供导电面逐针射线与插入净空 free，单位 mm。已绑定点位可从实测焊盘自动检测。',
    ),
})
const points = z.array(p2).min(3).max(384)
const hole = object({
  kind: z.enum(['round', 'slot', 'polygon', 'zone']),
  xy: p2.optional(),
  r: len.optional(),
  width: len.optional(),
  height: len.optional(),
  outline: points.optional(),
  zone: name.optional(),
  clearance: z.number().min(0).max(5).optional(),
})
const coat = object({
  color: color.optional(),
  metalness: z.number().min(0).max(1).optional(),
  roughness: z.number().min(0.04).max(1).optional(),
  texture: z.enum(['matte', 'milled', 'brushed', 'radial', 'polymer']).optional(),
  grain: z.number().min(0.02).max(1).optional(),
  repeat: len.optional(),
})
const repeat = object({
  count: z.number().int().min(2).max(4096),
  step: p3.optional(),
  turn: angle.optional(),
  pivot: p2.optional(),
})
const print = object({
  label: word.min(1).max(90),
  ...proof,
  ink: color.optional(),
  family: z.enum(['engraved', 'condensed', 'sans', 'bold-italic']).optional(),
  weight: z.enum(['400', '500', '600', '700']).optional(),
})
const segment = object({
  type: z.enum(['box', 'plate', 'cylinder', 'sphere', 'lathe', 'sweep', 'loft', 'text']),
  at: p3.optional(),
  size: z.tuple([len, len, len]).optional().describe('局部 XYZ 全尺寸 mm。省略时使用所属实体包络'),
  rotate: p3.optional().describe('局部 XYZ 欧拉角，度'),
  material: material.optional(),
  finish: coat.optional(),
  bevel: z.number().min(0).max(100).optional(),
  corner: z.number().min(0).max(2000).optional(),
  outline: points.optional().describe('plate 局部 [x,y] 多边形或 lathe [r,z] 闭合截面，单位 mm'),
  holes: z.array(hole).max(240).optional(),
  radius: len.optional(),
  path: z.array(p3).min(2).max(256).optional(),
  sections: z
    .array(z.array(p3).min(3).max(128))
    .min(2)
    .max(128)
    .optional()
    .describe('loft 闭合截面序列，各截面按同序给出相同数量 XYZ 点'),
  repeat: repeat.optional(),
  text: print.optional(),
})
const group = object({
  owner: name,
  note,
  segments: z.array(segment).min(1).max(256),
  also: z.array(name).max(1000).optional(),
})
export const inputs = {
  geometry_state: object({ ...lookup, recipe: z.boolean().default(false) }),
  geometry_photo: object({
    source,
    box: box.optional(),
    pixels: z.number().int().min(160).max(2048).default(1280),
  }),
  geometry_scan: object({
    source,
    box: box.optional(),
    threshold: z.number().int().min(1).max(254),
    polarity: z.enum(['dark', 'light']),
    minArea: positive.default(9),
    maxArea: z.number().int().positive().max(10000000).default(35000),
    limit: z.number().int().min(1).max(140).default(48),
  }),
  geometry_project: object({ source, boxes: z.array(box).min(1).max(512) }),
  geometry_sites: object({
    source,
    refs: refs.optional(),
    pending: z.boolean().default(true),
    offset: z.number().int().min(0).max(150000).default(0),
    limit: z.number().int().min(1).max(180).default(70),
    margin: z.number().min(0.2).max(8).default(1.2),
  }),
  geometry_reconcile: object({
    expected,
    refs,
    kind: z.enum(['empty', 'pad', 'hole', 'clear']),
    source: source.optional(),
    box: box.optional(),
    note: note.optional(),
  }),
  geometry_annotate: object({
    expected,
    parts: z.array(site).max(600).default([]),
    zones: z.array(zone).max(150).default([]),
    remove: z.array(name).max(250).default([]),
    omissions: z
      .array(object({ kind, source, reason: word.min(10).max(480) }))
      .max(16)
      .optional(),
    zoneNote: word.min(5).max(500).optional(),
  }),
  geometry_candidates: object({
    ...lookup,
    footprint: word.max(152).optional(),
    pins: z.number().int().min(1).max(10000).optional(),
  }),
  geometry_lock: object({ expected, items: z.array(item).min(1).max(1500) }),
  geometry_surface: object({
    owner: name,
    points: z.array(p2).min(1).max(64),
    face: z.enum(['upper', 'lower']).default('upper'),
  }),
  geometry_define: object({
    expected,
    groups: z.array(group).max(120),
    remove: z.array(name).max(400).default([]),
  }),
  geometry_push: object({
    expected,
    ids: z.array(name).min(1).max(20000).optional(),
    label: word.min(2).max(110),
  }),
  geometry_commit: object({ expected }),
  geometry_profile: object({
    expected,
    action: z.enum(['template', 'stage', 'check', 'commit']),
    cursor: expected.optional().describe('交互草稿修订，由 template 或 stage 返回'),
    validated: expected.optional().describe('commit 需附最近一次 check 返回的 checked.blob'),
    reset: z.boolean().default(false),
    fields: z.array(name).min(1).max(60).optional(),
    path: z
      .array(word.min(1).max(150))
      .min(1)
      .max(20)
      .optional()
      .describe(
        'template 可传嵌套字段路径，例如 ["wires","peg","0","paths"]。stage 时只可就地替换数组区间。',
      ),
    offset: z.number().int().min(0).max(500000).default(0),
    limit: z.number().int().min(1).max(240).default(80),
    remove: z
      .number()
      .int()
      .min(0)
      .max(500000)
      .default(0)
      .describe('stage 配合 path 传数组 patch，从 offset 删除 remove 项再插入，支持分批构造大表。'),
    patch: word
      .max(9_500_000)
      .optional()
      .describe('BoardUX 顶层字段纯 JSON 补丁。字典按键合并，数组整体替换。只可使用已归档公开链接。'),
  }),
}
export const geometryInstructions = Object.freeze({
  annotate:
    '先调 geometry_state 读原片、工单版本 stamp、角色缺口和已有组。用 geometry_photo 检查配准照片，geometry_scan 只返回亮暗连通域候选，geometry_project 把原图框换成毫米。有同版点位时用 geometry_sites 将待核位号投到原片，按 crop 检视。确认空焊、仅焊盘或已对应的机械孔再用 geometry_reconcile。geometry_annotate 按实体 id 增量提交。omissions 仅限有明确依据的本版不适用项。box 是相机原始 [左,上,宽,高] 像素，Z 中心以外包络中心为零，d 为全高。对齐证据、孔位、插入和运动净空。hotspot 需要 description，能移开的部件用 explode 记录真实分解方向。不得通过省略或例外回避缺件。实装不明用 physical=false 与 level=unknown，不能凭空补件。更新后用新 stamp，覆盖或撤回前核对同一工单。',
  stock:
    '先 geometry_state、geometry_candidates。按功能、封装、尺寸、针数、节距和授权核对。再用 model_* 工具检索、预览和补库。逐件 geometry_lock，library 要提供 key 和方向 turn=0/90/180/270，不能缩放。只有核实缺少合适公件的非标准件才可列为 custom 并提供依据。不要用外形相似件代替未核元件。无内置机械量规或点位时，引脚件需按实测插合方向给 probes，每个 conductor 均附独立 number，free 检查净空，整机绝对坐标单位 mm。多批次沿用最新 stamp。',
  model:
    '先 geometry_state 读工单和缺件，recipe=true 可读已存分件。geometry_define 按 owner 持久保存白名单截面，also 仅同包络同材质同类。局部原点为物体包络中心，X 右 Y 下 Z 向正面，背面装配由宿主绕 X 翻转。box/plate/cylinder/sphere 用 size，plate 接 outline、holes 和 bevel。zone 孔按已记录安装孔自动换算局部中心。lathe 使用 r,z 截面，sweep 使用 path、radius，loft 依次指定同长空间截面。text 仅接受实拍框已核文字，必须附于实体。repeat 用 count 和 step，或者 turn、pivot。工艺纹理用 finish.texture。公共件由锁清单直接装配。只可独立附加 text 透明字层，按锁定前库件的局部坐标定位，不能修改底件；文字必须与 BOM marking 一致。geometry_surface 读取底件局部 XY 的实际表面和字层放置高度，检查中心与四角后再落字。remove 精确撤回对应组，绝不删除库件。调 geometry_push 才能发布草稿，分批检查后用 geometry_commit 走正式模型检测或按失败原因改件。主板检入后还需 geometry_profile。先 template 读取可编辑字段、已归档链接和固有实体锚点，fields 限定返回。大表用 path、offset、limit 分段读取，stage 时 path 指向数组，offset 和 remove 定位插入区间。按原厂手册追溯平台、CPU 根、独立芯片组、在板端点、内存插槽与通道、MUX、USB4、M.2 可安装区域、模式和速率。缺项须有依据，未知走线路径须标推定。逐组 stage 纯 JSON patch，沿用最新 cursor 和 stamp。shots 为每个可交互部件设置 main 特写，带 trace 的另设 route。views 有七个标准视角。memory.parts 为每槽的真实实体编号。控制与 variants 覆盖每个分配，wires 路径按实际 Lane 数绘制。最后 check，传 checked.blob 至 validated 再 commit。不得签核。',
})

export type GeometryInputs = { [K in keyof typeof inputs]: z.output<(typeof inputs)[K]> }
export type GeometryItem = z.output<typeof item>
export type GeometrySite = z.output<typeof site>
export type GeometrySegment = z.output<typeof segment>
export type GeometryGroup = z.output<typeof group>
export type GeometryHole = z.output<typeof hole>
export type GeometryRay = z.output<typeof ray>
export type GeometryCoat = z.output<typeof coat>
