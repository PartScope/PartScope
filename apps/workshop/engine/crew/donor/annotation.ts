import type { LayoutBasis } from './annotation-frame.ts'
import type { LayoutData } from './annotation-ops.ts'
import type { GrantRef, DonorContext } from './types.ts'
import type { Specimen } from './annotation-survey.ts'
import type { Library } from '../../library.ts'
import { z } from 'zod'
import { hash, now, need } from '../../util.ts'
import { pixelBox } from '../evidence/reference.ts'
import { donorResult } from './index.ts'
import { current, describe, loadState } from './state.ts'
import { annotationBasis } from './annotation-frame.ts'
import { annotationRecord, blank, editSchema, patch, recompute } from './annotation-ops.ts'
import { survey } from './annotation-survey.ts'
import { annotatedImage, regionsOf } from './annotation-image.ts'

export const donorAnnotationInstructions =
  '你是本次唯一获准读取银色实拍布局的标注工位。只在本工位标注 tt-09 裸板可见面。先 donor_annotation_image 全幅原片，然后分区放大，可选 grid。原图左上为像素原点，轴向件量包住本体的 sourceBox，斜装件量顺时针 quad，工具自动转成金色正视左 69，切勿自行镜像。八个大封装、电源区域方封装、灰色模压件、上方可疑 SPD 小封装、上下透镜与两侧小件逐件量，判不清身份用 ic 或 passive。严禁读取文字补型号、转用电性参数或在未见背面生成阵列。白色焊盘不等于 LED，辨认透镜。donor_annotation_regions 给出候选光斑，配合 donor_annotation_image overlay=open 和 labels，用 picks 批量选中经你读图的小件，双端同件可用 R001+R002。勿按规则填充。大件、斜装透镜及小芯片手工提交 parts。donor_annotation_set 支持增改和撤销，最新 stamp 作 expected。逐批查看 failed 和 issues，修正超界、重叠和遗漏。未辨认光斑可用 exclusions 逐一说明，未知将保留。完成后重看 overlay=measure 全图和必要局部；donor_annotation_finish 复测并封存。结果仅为银色参考布局，无签核、无目标身份和高度。'
const schema = 'PartScope/donor-annotation/1'
const key = (g: GrantRef) => 'crew/donor/annotations/1/' + g.proof
const seal = <T extends object>(v: T) => ({ ...v, proof: hash(v) })
const stamp = (s: { proof: string }) => s.proof.slice(0, 16)
const limits = [
  '器件未能确证型号，电源区和存储区均为形态推断。',
  '只采用银色样板原片可见一面，未知另一面、极性、引脚和电路。',
  'Z 为贴装面，非封装中心。封装高度、焊脚和通孔金属化未实测。',
  '单视图存在顶面高度投影偏移，XY 误差仅反映参考照片平面配准、像素及外推。',
]
type AnnotationState = LayoutData &
  Pick<
    z.output<typeof annotationRecord>,
    'schema' | 'grant' | 'basis' | 'registration' | 'proof' | 'verified'
  >
function load(lib: Library, g: GrantRef, basis: LayoutBasis): AnnotationState {
  const seed = { schema, grant: g.proof, basis: basis.proof, registration: basis.registration }
  const cached = lib.cache(key(g))
  if (!cached) return seal({ ...seed, ...blank(), verified: null })
  const old = annotationRecord.safeParse(cached).data
  need(old, 'Invalid layout record', 409, 'STALE')
  const { proof, ...payload } = old
  need(
    (Object.keys(seed) as (keyof typeof seed)[]).every((k) => payload[k] === seed[k]) &&
      hash(payload) === proof,
    '布局记录的授权、配准或外框版本不同，需复核旧记录',
    409,
    'STALE',
  )
  return old
}
const stateOf = (lib: Library, id: string, g: GrantRef) => {
  const src = describe(loadState(lib, id, g)),
    basis = annotationBasis(lib, id, src)
  return { basis, state: load(lib, g, basis) }
}
function resultData(basis: LayoutBasis, state: AnnotationState) {
  const { proof, registration, parts, unresolved, inventory, verified } = state
  const progress = verified
    ? 1
    : !parts.length
      ? 0
      : Math.min(
          0.97,
          0.06 +
            0.62 * Math.min(1, parts.length / 145) +
            0.29 * (1 - Math.min(1, (inventory.required || 0) / 190)),
        )
  return {
    schema,
    proof,
    registration,
    stamp: stamp(state),
    phase: verified ? 'ready' : state.issues.length ? 'annotate' : 'verify',
    progress,
    issues: verified ? [] : state.issues.length ? state.issues : ['待复看实测叠图和封存'],
    parts,
    unresolved,
    inventory,
    verification: verified,
    frame: basis.frame,
    zones: basis.zones,
    source: basis.source,
    level: 'inferred',
    limits: [...basis.limits, ...limits],
  }
}
export type LayoutMetrics = ReturnType<typeof resultData>
function blocked(e: unknown) {
  return {
    schema,
    phase: 'blocked',
    progress: 0,
    issues: [e instanceof Error ? e.message : String(e)],
    parts: [],
    zones: [],
    unresolved: [],
    inventory: {},
    limits,
  }
}
export function donorAnnotationState(lib: Library, id: string, grant: GrantRef) {
  try {
    const { basis, state } = stateOf(lib, id, grant)
    return resultData(basis, state)
  } catch (e) {
    return blocked(e)
  }
}
const receipt = (basis: LayoutBasis, r: LayoutData) =>
  hash({
    basis: basis.proof,
    registration: basis.registration,
    parts: r.parts,
    unresolved: r.unresolved,
    inventory: r.inventory,
    survey: r.survey,
  })
export async function donorAnnotationResult(lib: Library, id: string, grant: GrantRef) {
  try {
    const src = await donorResult(lib, id, grant)
    need(src.ok, src.issues[0] || '供料配准未核实')
    const basis = annotationBasis(lib, id, src.metrics)
    const state = load(lib, grant, basis)
    if (!state.verified) {
      const metrics = resultData(basis, state)
      return { ok: false as const, issues: metrics.issues, metrics }
    }
    const specimen = await survey(basis, lib.get(basis.source.hash))
    const replay = recompute(specimen, state)
    need(
      !replay.issues.length && receipt(basis, replay) === state.verified.digest,
      '布局复测未通过，不能继承旧凭据',
    )
    need(stateOf(lib, id, grant).state.proof === state.proof, '复测期间版本变化', 409, 'STALE')
    return { ok: true as const, issues: [], metrics: resultData(basis, state) }
  } catch (e) {
    const metrics = blocked(e)
    return { ok: false as const, issues: metrics.issues, metrics }
  }
}
const cursor = {
  start: z.number().int().min(0).max(1000).optional(),
  limit: z.number().int().min(1).max(180).optional(),
}
function brief(s: AnnotationState) {
  return {
    stamp: stamp(s),
    inventory: s.inventory,
    verified: !!s.verified,
    issues: s.issues.slice(0, 42),
    totalIssues: s.issues.length,
  }
}
export function donorAnnotationTools(ctx: DonorContext) {
  const { lib, id, order, tool } = ctx
  need(order.donor, 'No donor grant')
  const g = order.donor.grant
  need(ctx.role === 'donorAnnotate', '仅授权布局标注工位可写')
  const basis = annotationBasis(lib, id, describe(current(ctx)))
  let measured: Specimen | null = null,
    seen = false,
    reviewed: string | null = null
  const { source } = basis
  function active() {
    const fresh = annotationBasis(lib, id, describe(current(ctx)))
    need(fresh.proof === basis.proof, '配准或外框变化', 409, 'STALE')
    return load(lib, g, fresh)
  }
  async function prep() {
    if (!measured) {
      const verified = await donorResult(lib, id, g)
      need(verified.ok && verified.metrics.proof === basis.registration, '公件或原片重放失败')
      measured = await survey(basis, lib.get(source.hash))
    }
    active()
    return measured
  }
  async function save(s: AnnotationState, v: LayoutData | Pick<AnnotationState, 'verified'>) {
    return ctx.serialize(async () => {
      const tx = () => {
        const before = active()
        need(before.proof === s.proof && !before.verified, '记录已变化或封存', 409, 'STALE')
        const { proof: _proof, ...a } = before
        const next = seal({ ...a, ...v, session: ctx.session, at: now() })
        lib.cache(key(g), next)
        return next
      }
      return lib.db.isTransaction ? tx() : lib.tx(tx)
    })
  }
  tool(
    'donor_annotation_status',
    '读取进度、当前 stamp、已量坐标、未知清单及禁放范围。',
    z.strictObject({ ...cursor }),
    ({ start = 0, limit = 40 }) => {
      const s = active()
      return {
        ...brief(s),
        parts: s.parts.slice(start, start + limit),
        unknown: s.unresolved.slice(start, start + limit),
        frame: basis.frame,
        zones: basis.zones,
        limits,
      }
    },
  )
  tool(
    'donor_annotation_image',
    '当前授权原片，可裁切放大，单位为原图像素。overlay=measure 复看投影，open 或 pending 核查遗漏，加 labels 显示编号。',
    z.strictObject({
      crop: pixelBox.optional(),
      grid: z.boolean().optional(),
      maxEdge: z.number().int().min(320).max(2600).optional(),
      overlay: z.enum(['none', 'measure', 'all', 'pending', 'open']).optional(),
      labels: z.boolean().optional(),
    }),
    async (p) => {
      const specimen = await prep(),
        s = active()
      const result = await annotatedImage(specimen, lib.get(source.hash), s, p)
      need(s.proof === active().proof, '阅图时版本变化', 409, 'STALE')
      if (!p.crop && (!p.overlay || p.overlay === 'none')) seen = true
      if (!p.crop && p.overlay === 'measure' && seen) reviewed = s.proof
      return { ...brief(s), ...result, seen, source: source.id, limits }
    },
  )
  tool(
    'donor_annotation_regions',
    '按光学反差列出待核原图光斑。只作查漏，非器件表。area 为像素数。open 含小光斑，pending 为必须处理。',
    z.strictObject({
      ...cursor,
      selection: z.enum(['pending', 'open', 'all']).optional(),
      crop: pixelBox.optional(),
    }),
    async ({ start = 0, limit = 100, selection = 'pending', crop }) => {
      const specimen = await prep(),
        s = active()
      const list = regionsOf(specimen, s, selection, crop)
      return { ...brief(s), total: list.length, regions: list.slice(start, start + limit) }
    },
  )
  tool(
    'donor_annotation_set',
    '按原片像素批量量取或更正器件，保留证据。单个几何无效列入 failed，其他件照常录入；重叠按 issues 修正。',
    editSchema,
    async (p) => {
      const specimen = await prep(),
        s = active()
      need(seen, '本次会话请先查阅无叠加的整幅原片')
      need(!s.verified && stamp(s) === p.expected, '请读取最新 stamp 或检查封存状态', 409, 'STALE')
      const { next, saved, failed } = patch(specimen, s, p)
      if (!saved.length && !p.exclusions?.length && !p.remove?.length && !p.restore?.length)
        return { ...brief(s), saved, failed }
      const q = await save(s, next)
      return { ...brief(q), saved, failed }
    },
  )
  tool(
    'donor_annotation_finish',
    '最后一次复看 overlay=measure 全图后执行，从原图原件与公件复测后封存布局。无签核权限。',
    z.strictObject({ expected: z.string().min(16).max(16) }),
    async (p) => {
      const specimen = await prep(),
        s = active()
      if (s.verified) return brief(s)
      need(
        p.expected === stamp(s) && seen && reviewed === s.proof,
        '请先阅原图并复看最新 overlay=measure 整幅实测叠图',
      )
      if (s.issues.length) return brief(s)
      const check = await donorResult(lib, id, g)
      need(check.ok && check.metrics.proof === s.registration, '配准或授权已变')
      const replay = recompute(await survey(basis, lib.get(source.hash)), s)
      need(!replay.issues.length && specimen.digest === s.survey, '证据重放有误，不能封存')
      const q = await save(s, {
        verified: { digest: receipt(basis, replay), read: source.hash, overlay: s.proof },
      })
      return { ...brief(q), proof: q.proof }
    },
  )
}
