import type { Vector, BomPart, Project } from '../../project-types.ts'
import type { AssemblyChoice, AssemblyRecipe } from '../geometry/types.ts'
import type { GeometryGroup } from '../geometry/contract.ts'
import type { PrintEntry } from './geometry-ink.ts'
import type { Texture } from '@gltf-transform/core'
import type { ReadOnlyJob } from '../types.ts'
// Partial exterior manufacture. The durable project and its signed checks
// are never edited here. An allowed photograph must be registered and must
// still have the same content and transform at each write and frame.
import type { Library } from '../../library.ts'
import { z } from 'zod'
import { need, requireValue, hash, sha } from '../../util.ts'
import { partSchema } from '../../assembly.ts'
import { inputs } from '../geometry/contract.ts'
import { sourceOf, projection, photo, scan } from '../geometry/evidence.ts'
import { checkGroup, build, localKey, writeAssembly } from '../geometry/build.ts'
import { inspectAssembly } from '../geometry/metrology.ts'
import { probeSurface } from '../geometry/surface.ts'
import { renderSheet } from '../../stock/preview.ts'
import { readGLB } from '../../stock/shape.ts'
import { KHRMaterialsTransmission, KHRMaterialsIOR } from '@gltf-transform/extensions'
import { edgeInputs, edge, stock, installedEdge } from './geometry-edge.ts'
import { rimInput, rim, rimId, measureRims } from './geometry-rim.ts'
import { imprintInput, imprint, replayPrints } from './geometry-ink.ts'
import { toolingUDIMMTable } from '../../production/dram/mechanical.ts'

type MountedEdge = Awaited<ReturnType<typeof installedEdge>>
interface PrefabPreview {
  key: string
  count: number
  ids: string[]
  asset: string
  edge: MountedEdge | null
  missing: string[]
  pending: string[]
  unprinted: string[]
  proofs: string[]
  rims: Awaited<ReturnType<typeof measureRims>>
  triangles: number
  rays: number
  printed: number
}
export interface PrefabDraft extends AssemblyRecipe {
  version: number
  id: string
  proof: string
  basis: string
  allowed: string[]
  limits: string[]
  size: Vector
  parts: BomPart[]
  edge?: ReturnType<typeof edge>['info']
  edgeShape?: GeometryGroup
  rims?: Awaited<ReturnType<typeof rim>>['data'][]
  imprints?: PrintEntry[]
  checkPrint?: { owner: string; note: string }[]
  frame?: PrefabPreview
}
export type PrefabAssembly = ReturnType<typeof virtual>
const key = (id: string) => 'crew/prefab/geometry/1/' + id
export const prefabDraft = (lib: Library, id: string) => lib.cache(key(id)) as PrefabDraft | undefined
const roles = ['annotate', 'stock', 'model']
const controlled = (id: string) => ['EDGE', 'EDGE_PCB', 'EDGE_LEFT', 'EDGE_RIGHT'].includes(id)
const basis = (doc: Project) =>
  hash({
    id: doc.id,
    identity: doc.identity,
    align: doc.align,
    facts: doc.facts.filter((f) => f.status === 'accepted'),
    sources: doc.sources.map((s) => [s.id, s.hash, s.quarantine, s.width, s.height, s.batch]),
  })
const fingerprint = (v: PrefabDraft) => hash({ ...v, frame: undefined })
const signature = (v: PrefabDraft) => hash(v)
const blank = (doc: Project, scope: NonNullable<ReadOnlyJob['prefab']>): PrefabDraft => ({
  version: 1,
  id: doc.id,
  proof: scope.proof,
  basis: basis(doc),
  allowed: [...scope.allowed].sort(),
  limits: scope.limits,
  size: [doc.identity.width, doc.identity.height, doc.identity.depth],
  parts: [],
  choices: [],
  groups: [],
})
const label = z.string().trim().min(5).max(200)
const expected = inputs.geometry_commit.shape.expected
const external = z.enum([
  'gold',
  'nickel',
  'aluminium',
  'plastic',
  'glass',
  'rubber',
  'paper',
  'resin',
  'copper',
])
const field = inputs.geometry_annotate.shape.parts.unwrap().element
const visible = field
  .pick({
    id: true,
    name: true,
    source: true,
    box: true,
    detail: true,
    marking: true,
    z: true,
    d: true,
    angle: true,
    w: true,
    h: true,
  })
  .extend({
    kind: z.enum(['guard', 'spreader', 'label', 'fastener']),
    material: external,
    typography: z
      .enum(['wordmark', 'ttf'])
      .optional()
      .describe('原件上的特殊品牌字标须指定 wordmark，普通且已核准字体的印字可指定 ttf。'),
  })
const forbidden =
  /(?:^|[^a-z])(?:leds?|rgbic|ic|smd|pmic|nand|dram|spd|mcu|die|bga|vram|soc|diode|pcb|ball|contacts?|semiconductor|chip|backplate)(?:$|[^a-z])|芯片|内芯|灯珠|灯点|贴片|颗粒|电路|隐藏|导热垫|裸晶|控制器|硅片|背壳|焊点|焊盘|金手指|针脚|接触片|触点/i
const schemas = {
  prefab_state: z.strictObject({ recipe: z.boolean().default(false) }),
  prefab_photo: inputs.geometry_photo,
  prefab_scan: inputs.geometry_scan,
  prefab_project: inputs.geometry_project,
  prefab_annotate: z.strictObject({
    expected,
    parts: z.array(visible).max(48).default([]),
    remove: z.array(partSchema.shape.id).max(48).default([]),
  }),
  prefab_edge: edgeInputs,
  prefab_rim: rimInput,
  prefab_lock: z.strictObject({
    expected,
    items: z
      .array(
        z.strictObject({
          owner: partSchema.shape.id,
          note: label,
          mode: z.enum(['custom', 'library']),
          key: z.string().max(190).optional(),
        }),
      )
      .min(1)
      .max(80),
  }),
  prefab_surface: inputs.geometry_surface,
  prefab_imprint: imprintInput,
  prefab_wordmark: z.strictObject({ expected, owner: partSchema.shape.id, note: label }),
  prefab_define: inputs.geometry_define,
  prefab_push: inputs.geometry_push,
}
type PrefabName = keyof typeof schemas
type PrefabInput<K extends PrefabName> = z.output<(typeof schemas)[K]>
type PrefabJob = { [K in PrefabName]: [name: K, input: PrefabInput<K>] }[PrefabName]
const labels = {
  prefab_state: '读取限定的预制范围、原片、工序缺口和 stamp。recipe=true 返回实体组与装配参数。',
  prefab_project: '以已配准原图框 [左,上,宽,高] 像素量测可见轮廓。',
  prefab_scan: '提取已配准原片的明暗连通域候选。',
  prefab_photo: '放大核查已配准的原始照片或局部。',
  prefab_rim:
    '依照同一配准正面记录外露板耳。outline 是原始像素路径，notches 仅切未经开槽的外直边，holes 内圆可加有独立实测框的正面 ring。先 measure 核对，再 record。',
  prefab_edge:
    '仅内存。按已采纳机械图和实物露边框、实际键槽中心选正反方向。自动生成带键槽的可见板边截面，触点必须另锁公共件。',
  prefab_annotate:
    '仅登记已配准原片上直接可见的装甲、玻璃导光罩、铭牌和螺帽。明确依据与厚度估值，不能补内部或其余侧面。',
  prefab_lock:
    '锁定逐件装配。EDGE 必须为指定授权公共件，EDGE_PCB 仅按有出处的板边截面，外观自制件写明实拍依据。',
  prefab_wordmark: '指定已有标牌是需复核的特殊品牌字标。缺少原字样复核会标为待校，仍可发布在制分件。',
  prefab_imprint:
    '按已核原字标的分行原片框提取颜色轮廓，重建 TrueType 合字并定位。先 preview 查验图形后同参 apply 加 proof。只更新本预制件印字。',
  prefab_surface: '只读局部表面深度与可贴字的 Z。',
  prefab_define: '实拍外观分件的毫米配方。仅白名单实体、工艺、原片文字。禁止藏件、芯片、灯珠和任意脚本。',
  prefab_push: '按当前已完成实体生成并复测局部分件，向工作间发布单独草稿帧。不会修改正式模型、物料或签核。',
}
const common =
  '仅生产登记照片可见的分件，禁止建内部、遮挡背面、芯片、灯珠、线路。默认标外观预制，厚度或截面估值在 detail 中注明，原片可读品牌字标登记 marking 并指定 typography=wordmark，普通已知字体用 ttf。先调 prefab_state 读 stamp 和 limits，每次写后更新 stamp。'
export const prefabInstructions = {
  annotate:
    common +
    '用 prefab_photo、prefab_scan、prefab_project 核实原片框；prefab_annotate 分批提交可见外观，X 向右 Y 向下 Z 朝前，Z=0 是成品中面。内存必须 prefab_edge 输入露出整条板边的原片框与键槽中心 keyPixel，并给出已采纳的接口图纸字段或来源 ID。若两端还有板耳，用 prefab_rim 的同一正面原片像素框逐侧补可见轮廓、槽与固定孔，沿 EDGE_PCB 顶边对接，勿以背面假想补板。上沿像素约为 edge.box 的第 2 项。可见孔环有独立测量证据才加。按实拍与图纸选择版次，DDR5 已有原件与 9.35 毫米导入段基准可选 1.1.0，已有锁保持原版，金手指与键槽配对。资料不足留空。',
  stock:
    common +
    '先按 prefab_state.edge.stock、version 和 mechanics 查证已登记版本。DDR5 288 针用 model_udimm_table 和 model_udimm_check 复核图纸摘要、面向和针数。执行 model_search、model_standard_generate、model_preview、model_add、model_standard_check 按需加库或复用，不得缩放。prefab_lock 绑定 EDGE 为 library，EDGE_PCB、EDGE_LEFT、EDGE_RIGHT 和非标外观件为 custom。新增板耳只锁新件，不要重锁既有已建模外观。未能核对标准图纸和方向请留缺。',
  model:
    common +
    'prefab_state recipe=true，EDGE、EDGE_PCB 和可选板耳 EDGE_LEFT、EDGE_RIGHT 已按实物定位，无需自行造指或板耳；若存在板耳应连同板边及当前完整外观推送，检查是否露出及通孔净空。prefab_define 仅给其余外观实体写配方，局部中心为原点，单位 mm。支持 plate 多边形、box、cylinder、sphere、lathe、loft、sweep 和 text。玻璃自动透光，镀金用 gold，特殊 logo 必须先在 prefab_state 核对 typography，已有标牌未标明可用 prefab_wordmark 指定。再用 prefab_imprint 单行或分行提取原轮廓。先 preview 核对字形和原片一致，再相同参数 apply 加 proof。可在 prefab_define 中只造实体，排印工具在中心自动测高，斜体和行间错位保留原样。禁止以普通字体替代特殊品牌字标。prefab_surface 可量测基面落字高度。调 prefab_push 后复核图像与量规，若需改动再推送。禁止声称整件完成。',
}
function current(doc: Project, v: PrefabDraft | undefined, proof: string): v is PrefabDraft {
  return !!(v?.version === 1 && v.id === doc.id && v.basis === basis(doc) && (!proof || v.proof === proof))
}
function state(ctx: ReadOnlyJob) {
  const { lib, id, prefab } = ctx,
    { doc } = ctx.read()
  need(doc.id === id && !doc.approval && prefab?.proof && prefab.allowed?.length, '需有效的外观预制范围')
  const seed = blank(doc, prefab),
    cached = prefabDraft(lib, id)
  const v =
    current(doc, cached, prefab.proof) &&
    hash(cached.allowed) === hash(seed.allowed) &&
    hash(cached.limits) === hash(seed.limits)
      ? cached
      : seed
  // Before the independently measured lower datum was added, a rounded
  // image endpoint could be e.g. 0.01 mm below the envelope. Reprocess the
  // same evidence, never translate an existing asset or alter a stock key.
  if (v.edge && !v.edge.datum) {
    const { source, box, keyPixel, profile, version, drawings, detail, z, mask } = v.edge
    const q = edgeInputs.parse({
      source,
      box,
      keyPixel,
      profile,
      version,
      drawings,
      detail,
      z,
      mask,
      expected: signature(v),
    })
    const re = edge(doc, q, allow(doc, v, q.source), lib)
    need(
      v.edge.stock === re.info.stock &&
        v.edge.flip === re.info.flip &&
        Math.abs(v.edge.key - re.info.key) < 0.06 &&
        Math.abs(v.edge.bottom - re.info.bottom) < 0.06,
      '早期板边定位与装配基准不一致，请重新核对',
    )
    v.edge = re.info
    v.edgeShape = re.shape
    for (const p of re.parts) {
      const index = v.parts.findIndex((z) => z.id === p.id)
      need(index >= 0, '缺少原始配对的板边实体')
      v.parts[index] = p
      const choice = v.choices.find((q) => q.item.owner === p.id)
      if (choice) {
        choice.pose = hash(p)
        if (p.id === 'EDGE_PCB') {
          const g = re.shape
          v.groups = v.groups
            .filter((r) => r.owner !== p.id)
            .concat({ ...g, pose: localKey(doc, p, choice, g.segments) })
        }
      }
    }
    delete v.frame
  }
  return { v, doc }
}
function wordmarks(v: PrefabDraft) {
  const required: string[] = [],
    confirmed: string[] = [],
    pending: string[] = [],
    unprinted: string[] = []
  for (const p of v.parts) {
    if (!p.marking) continue
    const g = v.groups.find((q) => q.owner === p.id)
    const display = g?.segments.filter((s) => s.text !== undefined) || []
    const stored = v.imprints?.find((r) => r.owner === p.id)
    const explicit =
      v.checkPrint?.some((q) => q.owner === p.id) ||
      p.role === 'wordmark' ||
      /字标|商标|徽标|logo|wordmark/i.test(p.name + ' ' + p.id)
    const styled = p.role !== 'ttf' && display.some((s) => s.text?.family === 'bold-italic')
    if (stored || explicit || styled) {
      required.push(p.id)
      if (
        stored &&
        display.length === 1 &&
        hash(display[0]) === stored.placement &&
        hash(stored.meta) === stored.proof
      )
        confirmed.push(p.id)
      else pending.push(p.id)
    } else {
      const exact = new Set(display.filter((s) => s.text?.family).map((s) => s.text?.label))
      if (p.marking.split(/\r?\n|[|]/).some((x) => x.trim() && !exact.has(x.trim()))) unprinted.push(p.id)
    }
  }
  return { required, confirmed, pending, unprinted }
}
function requireMark(v: PrefabDraft, owner: string, note: string) {
  const p = requireValue(
    v.parts.find((p) => p.id === owner && p.marking),
    '只能核对已经登记并可读的表面文字',
  )
  if (!v.checkPrint?.some((m) => m.owner === p.id)) {
    v.checkPrint = [...(v.checkPrint || []), { owner: p.id, note }]
    delete v.frame
  }
}
function inspect(v: PrefabDraft, role: string) {
  const locks = new Set(v.choices.map((q) => q.item.owner))
  const present = new Set([
    ...v.groups.map((g) => g.owner),
    ...v.choices.filter((q) => q.item.mode === 'library').map((q) => q.item.owner),
  ])
  const missing = v.parts
    .filter((p) => (role === 'model' ? !present.has(p.id) : role === 'stock' ? !locks.has(p.id) : false))
    .map((p) => p.id)
  const issues: string[] = [],
    typography = wordmarks(v)
  if (role === 'model' && typography.unprinted.length)
    issues.push('已登记的印字还缺原行或准确的 TTF 字体 ' + typography.unprinted.join('、'))
  if (role === 'model' && typography.pending.length)
    issues.push('特殊字标待校，按原图逐行预览后应用 ' + typography.pending.join('、'))
  if (v.edge && v.parts.length === 2) issues.push('仅登记了标准接口，还缺少原片可核对的外观分件')
  if (!v.parts.length) issues.push('尚未登记实拍可见分件')
  if (missing.length) issues.push('待补外观分件 ' + missing.join('、'))
  const frame = v.frame?.key === fingerprint(v) ? v.frame : null
  if (
    role === 'model' &&
    (!frame ||
      frame.count !== v.parts.length ||
      (v.edge?.profile === 'd5-udimm' &&
        !(frame.edge && 'physical' in frame.edge && frame.edge.physical?.key.measured)))
  )
    issues.push('还需推送并核对当前分件预览')
  const total =
    v.parts.length + (role === 'model' ? 1 + typography.required.length + typography.unprinted.length : 0)
  const done =
    v.parts.length -
    missing.length +
    (role === 'model' ? typography.confirmed.length + Number(frame?.count === v.parts.length) : 0)
  return {
    ok: !issues.length,
    issues,
    metrics: {
      role,
      proof: v.proof,
      partial: true,
      limits: v.limits,
      parts: v.parts.length,
      locked: locks.size,
      defined: present.size,
      missing,
      total,
      done,
      typography,
      progress: total ? done / total : 0,
      preview: frame,
      contacts: frame?.edge?.contacts || 0,
      rays: frame?.rays || 0,
    },
  }
}
export function prefabResult(lib: Library, id: string, role: string, proof: string) {
  try {
    const { doc } = lib.read(id),
      v = prefabDraft(lib, id)
    need(roles.includes(role) && current(doc, v, proof), '预制记录尚未建立或依据已变化')
    return inspect(v, role)
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    return { ok: false, issues: [e.message], metrics: { role, partial: true, progress: 0 } }
  }
}
function allow(doc: Project, v: PrefabDraft, id: string) {
  need(v.allowed.includes(id), '该照片不在本轮预制范围')
  return sourceOf(doc, id)
}
function reset(v: PrefabDraft, ids: Set<string>) {
  v.choices = v.choices.filter((q) => !ids.has(q.item.owner))
  v.groups = v.groups.filter((g) => !ids.has(g.owner))
  if (v.imprints) v.imprints = v.imprints.filter((g) => !ids.has(g.owner))
  delete v.frame
}
function annotate(v: PrefabDraft, doc: Project, q: PrefabInput<'prefab_annotate'>) {
  const seen = new Set(q.remove),
    parts = new Map(v.parts.map((p) => [p.id, p]))
  for (const id of seen) need(!controlled(id) && parts.delete(id), '未知或不可拆分的接口实体')
  for (const p of q.parts) {
    need(
      !seen.has(p.id) && !controlled(p.id) && !forbidden.test([p.name, p.id].join(' ')),
      '只能预制明确可见的外观实体',
    )
    const { box, source, typography, ...record } = p
    if (typography) need(p.marking, '请先登记原片可读的字样')
    const raw = allow(doc, v, source),
      fit = projection(doc, raw, box)
    const side = requireValue(doc.align[source], 'Missing alignment').side
    need(
      fit.x - fit.w / 2 >= -0.5 &&
        fit.x + fit.w / 2 <= doc.identity.width + 0.5 &&
        fit.y - fit.h / 2 >= -0.5 &&
        fit.y + fit.h / 2 <= doc.identity.height + 0.5,
      '所框外观轮廓超出配准实体',
    )
    need(
      Math.abs(p.z) + p.d / 2 <= doc.identity.depth / 2 + 0.08 && p.z * (side === 'back' ? -1 : 1) >= 0,
      '可见外观须位于拍摄侧且不越过外包络',
    )
    const a = (p.angle ?? fit.angle) - fit.angle,
      c = Math.abs(Math.cos((a * Math.PI) / 180)),
      s = Math.abs(Math.sin((a * Math.PI) / 180))
    const w = p.w ?? fit.w,
      h = p.h ?? fit.h
    need(
      Math.abs(c * w + s * h - fit.w) < Math.max(0.35, 0.04 * fit.w) &&
        Math.abs(c * h + s * w - fit.h) < Math.max(0.35, 0.04 * fit.h),
      '外观尺寸与实物投影不一致',
    )
    parts.set(
      p.id,
      partSchema.parse({
        ...record,
        x: fit.x,
        y: fit.y,
        w,
        h,
        angle: p.angle ?? fit.angle,
        side,
        physical: true,
        level: 'inferred',
        role: typography || '',
        proof: source,
        sourceBox: box,
        description: p.detail,
      }),
    )
    seen.add(p.id)
  }
  need(seen.size && parts.size <= 80, '需更新 1 至 80 个外观件')
  reset(v, seen)
  v.parts = [...parts.values()]
}
function virtual(ctx: Pick<ReadOnlyJob, 'lib'>, v: PrefabDraft, doc: Project) {
  const el = v.choices.find((q) => q.item.mode === 'library')
  const p = v.parts.find((p) => p.id === 'EDGE')
  const overlay: Project = {
    ...doc,
    model: null,
    board: { ...doc.board, mode: 'absent' },
    bom: { parts: v.parts, zones: [], exemptions: [] },
  }
  delete overlay.stock
  const rows: Omit<import('../../project-types.ts').StockPlacement, 'note'>[] = []
  if (el) {
    need(p && el.item.key, 'Missing edge placement')
    const raw = stock(ctx.lib, el.item.key)
    need(raw.model === el.model && hash(raw) === el.stock, '公件版本变化，请重新锁定')
    rows.push({
      owner: 'EDGE',
      instance: 'edge',
      key: el.item.key,
      x: p.x,
      y: p.y,
      z: p.z,
      angle: p.angle,
      side: p.side,
    })
    overlay.stock = {
      placements: 'temporary',
      locks: [raw],
      format: 'PartScope/stock-lock/1',
      owners: [{ id: p.id, pose: el.pose }],
      count: 1,
      digest: el.stock,
    }
  }
  const lib: Library = Object.create(ctx.lib)
  lib.data = (h: string) => (h === 'temporary' ? rows : ctx.lib.data(h))
  return {
    lib,
    doc: overlay,
    recipe: v,
    partById: new Map(v.parts.map((p) => [p.id, p])),
    decisions: new Map(v.choices.map((c) => [c.item.owner, c])),
    groups: new Map(v.groups.map((g) => [g.owner, g])),
    stamp: signature(v),
  }
}
function lock(ctx: ReadOnlyJob, v: PrefabDraft, q: PrefabInput<'prefab_lock'>) {
  const chosen = new Map(v.choices.map((c) => [c.item.owner, c]))
  const changed = new Set<string>()
  for (const item of q.items) {
    const p = requireValue(
      v.parts.find((p) => p.id === item.owner),
      '未知预制件 ' + item.owner,
    )
    need(!changed.has(p.id), '重复锁定')
    changed.add(p.id)
    const choice: AssemblyChoice = { item, pose: hash(p) }
    if (p.id === 'EDGE') {
      need(v.edge && item.mode === 'library' && item.key === v.edge.stock, '必须使用已核准的机械接口公共件')
      const el = stock(ctx.lib, item.key)
      need(
        el.footprint === v.edge.footprint && el.pins === v.edge.pins && el.pitch === v.edge.pitch,
        '触点分布、针数或节距不匹配',
      )
      Object.assign(choice, { model: el.model, contacts: el.pins, pitch: el.pitch, stock: hash(el) })
    } else need(item.mode === 'custom' && !item.key, '非标外观与露边按实物截面定义')
    chosen.set(p.id, choice)
  }
  reset(v, changed)
  v.choices = [...chosen.values()]
  for (const g of [v.edgeShape, ...(v.rims || []).map((r) => r.shape)]) {
    if (!g || !changed.has(g.owner)) continue
    v.groups.push({
      ...g,
      pose: localKey(
        { bom: { zones: [] } },
        requireValue(
          v.parts.find((p) => p.id === g.owner),
          'Missing owner',
        ),
        requireValue(chosen.get(g.owner), 'Missing lock'),
        g.segments,
      ),
    })
  }
}

function define(a: PrefabAssembly, v: PrefabDraft, q: PrefabInput<'prefab_define'>) {
  const groups = new Map(a.groups)
  for (const owner of wordmarks(v).required) requireMark(v, owner, '保留已指定的字标核对要求')
  for (const id of q.remove) need(!controlled(id) && groups.delete(id), '不可拆除标准板边或未知组')
  for (const g of q.groups) {
    need(
      !g.also?.length && !forbidden.test(g.owner) && !controlled(g.owner),
      '必须逐件登记外观轮廓，不可改造标准件',
    )
    const p = requireValue(a.partById.get(g.owner), '未知实体 ' + g.owner)
    const choice = requireValue(a.decisions.get(g.owner), '需先完成对应公共件核对')
    for (const s of g.segments) {
      if (s.material) external.parse(s.material)
      if (s.text) allow(a.doc, v, s.text.source)
      need(!s.repeat || s.repeat.count <= 64, '仅可阵列实拍可数的表面细节')
    }
    const row = {
      owner: p.id,
      note: g.note,
      segments: g.segments,
      pose: localKey(a.doc, p, choice, g.segments),
    }
    checkGroup(a.doc, p, row)
    groups.set(p.id, row)
  }
  v.groups = [...groups.values()]
  if (v.imprints)
    v.imprints = v.imprints.filter(
      (g) => !q.remove.includes(g.owner) && !q.groups.some((q) => q.owner === g.owner),
    )
  delete v.frame
}
async function optics(bytes: Buffer, prints: Awaited<ReturnType<typeof replayPrints>>) {
  const { doc, scene } = await readGLB(bytes)
  const glass = doc
    .getRoot()
    .listMaterials()
    .filter((m) => m.getName().split('-')[0] === 'glass')
  if (!glass.length && !prints.size) return bytes
  if (glass.length) {
    const tx = doc.createExtension(KHRMaterialsTransmission),
      ior = doc.createExtension(KHRMaterialsIOR)
    for (const m of glass)
      m.setMetallicFactor(0)
        .setExtension('KHR_materials_transmission', tx.createTransmission().setTransmissionFactor(0.64))
        .setExtension('KHR_materials_ior', ior.createIOR().setIOR(1.49))
  }
  const used = new Set<Texture>()
  for (const node of scene.listChildren()) {
    const proof = prints.get(node.getName())
    if (!proof) continue
    const meshes = requireValue(node.getMesh(), 'Missing mesh')
      .listPrimitives()
      .filter((p) => p.getMaterial()?.getName() === 'verified-print')
    need(meshes.length === 1, '需有唯一原片文字面 ' + node.getName())
    const tex = meshes[0]?.getMaterial()?.getBaseColorTexture()
    need(
      tex &&
        !used.has(tex) &&
        scene.listChildren().every(
          (n) =>
            n === node ||
            n
              .getMesh()
              ?.listPrimitives()
              .every((p) => p.getMaterial()?.getBaseColorTexture() !== tex),
        ),
      '独立字标不能覆盖共享字层',
    )
    tex.setName('wordmark-' + proof.proof.slice(0, 18)).setImage(new Uint8Array(proof.png))
    used.add(tex)
  }
  need(used.size === prints.size, '有原片字标未被装配')
  return writeAssembly(doc)
}
async function handle(ctx: ReadOnlyJob, ...[name, q]: PrefabJob) {
  const { lib, id, role } = ctx
  const { v, doc } = state(ctx),
    stamp = signature(v)
  const stable = () => {
    ctx.signal?.throwIfAborted()
    need(signature(state(ctx).v) === stamp, '外观预制资料或配方发生变化，先重读 prefab_state', 409, 'STALE')
  }
  if (name === 'prefab_state')
    return {
      ...inspect(v, role),
      stamp,
      identity: doc.identity,
      parts: v.parts,
      edge: v.edge,
      locks: v.choices.map((c) => c.item),
      photos: v.allowed.map((id) => {
        const s = allow(doc, v, id)
        return { id, width: s.width, height: s.height, side: doc.align[id]?.side, label: s.label }
      }),
      imprints: v.imprints?.map((r) => r.meta),
      rims: v.rims?.map((r) => ({ owner: r.owner, inputs: r.inputs, digest: r.digest })),
      ...(q.recipe ? { groups: v.groups } : {}),
    }
  if ('source' in q && q.source) allow(doc, v, q.source)
  if (name === 'prefab_photo') return photo(lib, doc, q)
  if (name === 'prefab_scan') return scan(lib, doc, q, ctx.signal)
  if (name === 'prefab_project')
    return { source: q.source, boxes: q.boxes.map((b) => projection(doc, allow(doc, v, q.source), b)) }
  if (name === 'prefab_surface') return probeSurface(virtual(ctx, v, doc), q, ctx.signal)
  need(stamp === q.expected, '请使用本轮最新的预制版本', 409, 'STALE')
  let extra = {}
  if (name === 'prefab_annotate') annotate(v, doc, q)
  else if (name === 'prefab_edge') {
    const { info, parts, shape } = edge(doc, q, allow(doc, v, q.source), lib)
    const ids = new Set(['EDGE', 'EDGE_PCB', 'EDGE_LEFT', 'EDGE_RIGHT'])
    delete v.rims
    reset(v, ids)
    v.parts = v.parts.filter((p) => !ids.has(p.id)).concat(parts)
    v.edge = info
    v.edgeShape = shape
    extra = { edge: info, parts }
  } else if (name === 'prefab_rim') {
    const id = rimId(q.side),
      prev = v.rims?.find((r) => r.owner === id)
    const next = q.action === 'remove' ? null : await rim(doc, v, q, allow(doc, v, q.source), lib)
    need(next || prev, '本侧此前没有板耳记录')
    const shape = next?.data.geometry
    extra = {
      part: next?.part,
      measured: shape && {
        join: shape.join,
        seam: shape.seam,
        bores: shape.bores,
        slots: shape.slots,
        outer: shape.outer,
        points: shape.points,
      },
      readings: next?.data.readings,
      digest: next?.data.digest,
    }
    if (q.action === 'measure') return { stamp, ...extra }
    if (!next || next.data.digest !== prev?.digest) {
      reset(v, new Set([id]))
      v.rims = (v.rims || []).filter((r) => r.owner !== id)
      v.parts = v.parts.filter((p) => p.id !== id)
      if (next) {
        v.rims.push(next.data)
        v.parts.push(next.part)
      }
      need(v.parts.length <= 80, '预制件数量超限')
    }
  } else if (name === 'prefab_lock') lock(ctx, v, q)
  else if (name === 'prefab_define') define(virtual(ctx, v, doc), v, q)
  else if (name === 'prefab_wordmark') requireMark(v, q.owner, q.note)
  else if (name === 'prefab_imprint') {
    extra = await imprint(virtual(ctx, v, doc), q, ctx.signal)
    if (q.action === 'preview') {
      stable()
      return { stamp, ...extra }
    }
  } else if (name === 'prefab_push') {
    const a = virtual(ctx, v, doc)
    const parts = v.parts.filter(
      (p) =>
        (!q.ids || q.ids.includes(p.id)) &&
        (a.groups.has(p.id) || a.decisions.get(p.id)?.item.mode === 'library'),
    )
    need(parts.length && (!q.ids || q.ids.length === parts.length), '缺少实体定义或包含不可用实体')
    const contacts = parts.find((p) => p.id === 'EDGE')
    need(!!contacts === parts.some((p) => p.id === 'EDGE_PCB'), '标准触点与板边必须成对出图')
    for (const p of parts) {
      const source = allow(doc, v, p.proof)
      need(sha(lib.get(source.hash)) === source.hash, '原片已变化')
    }
    const prints = await replayPrints(a, parts)
    const bytes = await optics(await build(a.lib, a.doc, v, parts, ctx.signal), prints)
    const checked = await inspectAssembly(a.lib, a.doc, v, bytes, parts, false)
    const mechanics = contacts && v.edge?.profile === 'd5-udimm' ? toolingUDIMMTable(lib, doc) : null
    if (mechanics) need(mechanics.digest === v.edge?.mechanics, '机械图或双人读数变化，需重新测量键位')
    const mounted = contacts ? await installedEdge(bytes, v, contacts, mechanics) : null
    const rims = await measureRims(bytes, v, parts)
    const image = await renderSheet(bytes, 'sheet', { assembly: true })
    stable()
    const marks = wordmarks(v),
      pending = marks.pending,
      unprinted = marks.unprinted,
      missing = v.parts.filter((p) => !parts.some((item) => item.id === p.id)).map((p) => p.id)
    const provisional = [
      ...(missing.length ? ['缺件 ' + missing.length] : []),
      ...(pending.length ? ['待校字标 ' + pending.length] : []),
      ...(unprinted.length ? ['缺印字 ' + unprinted.length] : []),
    ]
    const frame = await requireValue(ctx.frame, 'Missing preview publisher')(
      bytes,
      parts,
      [provisional.length ? '在制分件' : '外观预制', ...provisional, q.label].join(' · '),
    )
    stable()
    const report = {
      key: fingerprint(v),
      count: parts.length,
      ids: parts.map((p) => p.id),
      asset: sha(bytes),
      edge: mounted,
      missing,
      pending,
      unprinted,
      rims,
      proofs: [...prints.values()].map((v) => v.proof),
      triangles: checked.metrics.verifiedTriangles,
      rays: checked.metrics.rays + (mounted?.rays || 0) + rims.reduce((n, q) => n + q.rays, 0),
      printed: checked.metrics.printed,
    }
    v.frame = report
    extra = { frame, report, image }
  } else need(false, '未知预制工具')
  stable()
  need(JSON.stringify(v).length < 6e6, '分件预制记录过大，请压缩可重复的真实表面特征')
  lib.cache(key(id), v)
  return { ...inspect(v, role), stamp: signature(v), ...extra }
}
export function prefabTools(ctx: ReadOnlyJob) {
  const palette: Record<string, string[]> = {
    annotate: ['project', 'scan', 'edge', 'rim', 'annotate'],
    stock: ['lock'],
    model: ['surface', 'define', 'imprint', 'wordmark', 'push'],
  }
  need(roles.includes(ctx.role), '未知预制工序')
  for (const s of ['state', 'photo', ...requireValue(palette[ctx.role], 'Missing prefab palette')]) {
    const name = ('prefab_' + s) as PrefabName,
      schema = schemas[name]
    ctx.tool(name, labels[name], schema, (q) => handle(ctx, ...([name, schema.parse(q)] as PrefabJob)))
  }
}

// A handoff is a set of candidates for re-annotation. It has no import or
// approval operation, and deliberately contains no full model, image bytes,
// signed receipt or authority to replace a subsequent project's evidence.
export function prefabBlueprint(lib: Library, id: string, proof: string) {
  const { doc } = lib.read(id),
    saved = prefabDraft(lib, id)
  need(saved?.version === 1 && saved.id === id && saved.proof === proof, '预制项目或证据范围不匹配')
  const sourceIds = new Set(saved.parts.map((p) => p.proof))
  for (const g of saved.groups) for (const s of g.segments) if (s.text) sourceIds.add(s.text.source)
  const sources = [...sourceIds].map((id) => {
    const s = allow(doc, saved, id)
    need(sha(lib.get(s.hash)) === s.hash, '预制依据原片失效 ' + id)
    return { id, digest: s.hash, registration: hash(doc.align[id]) }
  })
  const bindings = saved.choices.map((c) => {
    if (c.item.mode === 'library') {
      const el = stock(lib, requireValue(c.item.key, 'Missing stock key'))
      need(el.model === c.model && hash(el) === c.stock, '预制选用的公共件已变化')
    }
    return { ...c.item, asset: c.model }
  })
  if (saved.edge?.profile === 'd5-udimm')
    need(toolingUDIMMTable(lib, doc).digest === saved.edge.mechanics, '预制机械表依据变化')
  const data = {
    schema: 'PartScope/prefab-blueprint/1',
    id,
    proof,
    partial: true,
    reinspect: true,
    original: saved.basis,
    changed: !current(doc, saved, proof),
    size: saved.size,
    limits: saved.limits,
    sources,
    edge: saved.edge,
    parts: saved.parts,
    bindings,
    rims: saved.rims,
    imprints: saved.imprints,
    typography: wordmarks(saved),
    groups: saved.groups.map(({ owner, note, segments }) => ({ owner, note, segments })),
  }
  return { ...data, digest: hash(data) }
}

// Reproduce an existing complete *partial* frame for an isolated workshop.
// There is deliberately no parameter for changing the bill or the recipe.
// This remains possible after the rolling preview cache evicts a frame.
export async function replayPrefab(lib: Library, id: string, proof: string, signal?: AbortSignal) {
  const bp = prefabBlueprint(lib, id, proof),
    state = prefabResult(lib, id, 'model', proof)
  need(!bp.changed && state.ok, '需先完成当前证据范围的外观复核。' + state.issues.join('。'))
  const v = requireValue(prefabDraft(lib, id), 'Missing prefab draft'),
    { doc } = lib.read(id),
    a = virtual({ lib }, v, doc)
  const formerly = signature(v)
  const prints = await replayPrints(a, v.parts)
  const bytes = await optics(await build(a.lib, a.doc, v, v.parts, signal), prints)
  need(sha(bytes) === v.frame?.asset, '重建外观与原有预制帧不一致，请重跑原预制工序')
  signal?.throwIfAborted()
  const assembly = await inspectAssembly(a.lib, a.doc, v, bytes, v.parts, false)
  const mechanics = v.edge?.profile === 'd5-udimm' ? toolingUDIMMTable(lib, doc) : null
  const contacts = v.parts.find((p) => p.id === 'EDGE')
  const edge = contacts ? await installedEdge(bytes, v, contacts, mechanics) : null
  const rims = await measureRims(bytes, v, v.parts)
  need(
    formerly === signature(requireValue(prefabDraft(lib, id), 'Missing prefab draft')) &&
      prefabResult(lib, id, 'model', proof).ok,
    '重建期间预制资料已变化，请重新读取',
    409,
    'STALE',
  )
  return { bp, bytes, mechanics, edge, rims, rays: assembly.metrics.rays }
}
