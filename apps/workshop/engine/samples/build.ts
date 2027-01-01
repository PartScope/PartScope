import type { RecipeProduct } from './source.ts'
import type { Sample } from './write.ts'
import type { Project } from '../project-types.ts'
import type { Library } from '../library.ts'
import { design } from '../project.ts'
import { beginStream, endStream, liveFrame, liveSnapshot } from '../live.ts'
import { assessModel, inspectModel } from '../glb.ts'
import { need, sha, hash } from '../util.ts'
import { checkFit } from './clearance.ts'
import { prepare, binary } from './write.ts'
import { lookup, revision, sampleInfo } from './source.ts'
import { identity, physicalPlan, referenceLinks } from './plan.ts'

const recipeKey = 'PartScope/physical-recipes/1'
const signature = (doc: Project) =>
  hash({
    identity: doc.identity,
    model: doc.model?.hash || '',
    bom: doc.bom,
    zoneNote: doc.zoneNote,
    exceptions: doc.exceptions,
  })
const lock = (id: string) => `sample/build/${id}` as const
function compatible(d: Project, p: RecipeProduct) {
  const info = sampleInfo(p)
  need(!d.sandbox && d.category === info.category, '此工程与配方品类不一致')
  need(
    !d.identity.sku || !info.sku || d.identity.sku.toLowerCase() === info.sku.toLowerCase(),
    '料号不一致。请核对批次和硬件版本',
  )
  need(
    !d.identity.name ||
      d.identity.name === p.name ||
      d.recipe?.key === recipeKey ||
      (info.sku && d.identity.sku === info.sku),
    '型号不一致',
  )
}
function mergeLinks(doc: Project, p: RecipeProduct) {
  const seen = new Set(doc.links.map((x) => x.url))
  for (const item of referenceLinks(p))
    if (!seen.has(item.url)) {
      doc.links.push(item)
      seen.add(item.url)
    }
  return doc
}
export function initialize(lib: Library, id: string) {
  const p = lookup(id),
    info = sampleInfo(p)
  if (lib.head(id)) {
    const old = lib.read(id)
    compatible(old.doc, p)
    return old
  }
  const doc = design({
    id,
    category: info.category,
    identity: {
      name: p.name,
      sku: info.sku || p.name,
      manufacturer: p.brand,
      variant: p.variant || p.sample || p.tags.join(' · '),
      batch: (p.sample || '图鉴样品').slice(0, 92),
      scopeNote: (p.note || '').slice(0, 580),
    },
  })
  doc.cover = '/assets/' + p.id + '-preview.webp'
  mergeLinks(doc, p)
  return lib.commit(doc, 0, '从硬件图鉴建立建模工程')
}
const archive = '历史参考，只供回看。新模型请在装配工作流中导入实物资料，并锁定公共库版本。'
export function checkSample(lib: Library, id: string) {
  const p = lookup(id),
    head = lib.head(id)
  if (!head) return { id, rev: 0, installed: false, writable: false, legacy: true, reason: archive }
  const { doc, rev } = lib.read(id),
    r = doc.recipe
  let why = ''
  try {
    compatible(doc, p)
  } catch (caughtReason) {
    const err = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    why = err.message
  }
  if (doc.approval || doc.stock || Object.keys(doc.comparisons || {}).length)
    why = '工程含独立锁定、对照或签核。保留原件，仅可单独构建草稿。'
  if (r?.key === recipeKey) {
    if (r.form !== signature(doc)) why = '模型、几何、尺寸或清单已由其他工作更新，仅可生成预览。'
  } else if (
    doc.model ||
    doc.bom.parts.length ||
    doc.bom.zones.length ||
    doc.identity.width ||
    doc.identity.height ||
    doc.identity.depth ||
    Object.keys(doc.align || {}).length
  ) {
    why = '此工程已包含独立几何或标定信息，仅可生成预览。'
  }
  return {
    id,
    rev,
    installed: !!doc.model,
    writable: false,
    legacy: true,
    reason: why || archive,
    current: !!r && r.revision === revision && r.form === signature(doc),
    hash: doc.model?.hash || '',
    parts: doc.bom.parts.length,
  }
}
const captions = {
  ssd: ['载板与安装结构', '主控、缓存与存储封装', '板载供电与周边器件', '标签、散热件与壳体'],
  ram: ['DIMM 板型与防呆口', '内存颗粒排布', '管理芯片、供电与灯珠', '导光件与散热片'],
  cpu: ['封装基板与触点', '裸片与缓存结构', '片上器件', '顶盖与装配间隙'],
  fan: ['框体与孔位', '电机与轴承', '线缆与控制', '叶轮、支撑与减振垫'],
  gpu: ['PCB 与元件基准', '图形核心、显存与接口', '电源、控制与连接', '散热系统与外壳'],
}
export function stepsFor(model: Sample) {
  const p = model.product,
    names = captions[p.kind || 'cpu']
  const steps: { nodes: Sample['places']; label: string }[] = []
  for (const [i, caption] of names.entries()) {
    const visible = model.places.filter((x) => x.step != null && x.step <= i)
    if (!visible.length || steps.at(-1)?.nodes.length === visible.length) continue
    const label = i === 1 && p.drive?.inferred ? '连接器与板边结构' : caption
    steps.push({ nodes: visible, label })
  }
  return steps
}
export async function inspectAssembly(model: Sample) {
  const { data, triangles, nodes, images, materials } = binary(model)
  const p = model.product,
    bom = physicalPlan(model),
    ident = identity(p, model)
  const fit = checkFit(model, bom)
  const detail = await inspectModel(data)
  const tests = assessModel({ identity: ident, bom }, detail)
  need(
    !tests.errors.length,
    tests.errors
      .slice(0, 3)
      .map((v) => v.message)
      .join(' / '),
  )
  need(
    triangles === detail.triangles && nodes === detail.meshNodes.length && nodes === bom.parts.length,
    '模型导出时丢失了几何或标识',
  )
  const { meshNodes: _meshNodes, ...summary } = detail
  return {
    data,
    detail,
    bom,
    ident,
    fit,
    summary: { ...summary, nodes },
    counts: { triangles, nodes, images, materials, bytes: data.length },
  }
}
function reserve(lib: Library, id: string) {
  return lib.tx(() => {
    const old = lib.cache(lock(id))
    need(!old || Date.now() - old.time > 240000, '该型号正在生成', 409, 'BUSY')
    if (lib.head(id))
      need(liveSnapshot(lib, id).phase !== 'writing', '此工程有正在更新的预览，未替换', 409, 'BUSY')
    const value = { time: Date.now(), key: crypto.randomUUID() }
    lib.cache(lock(id), value)
    return value.key
  })
}
export interface Progress {
  id: string
  label: string
  job?: string
  seq?: number
  nodes?: number
}
export async function buildSample(
  lib: Library,
  id: string,
  {
    commit = false,
    rev,
    notify = () => {},
  }: { commit?: boolean; rev?: number; notify?: (state: Progress) => void } = {},
) {
  const p = lookup(id)
  if (rev != null) lib.compare(id, rev)
  need(!commit, archive, 409, 'ARCHIVE')
  need(!lib.head(id) || !lib.read(id).doc.factory, '请从装配工作流预览新清单', 409, 'ARCHIVE')
  const token = reserve(lib, id)
  let job: string | undefined
  try {
    const current = initialize(lib, id)
    let state = beginStream(lib, id, '准备毫米坐标和封装')
    job = state.job
    notify({ id, label: state.label, job })
    const model = await prepare(p),
      plan = physicalPlan(model)
    for (const { label, nodes } of stepsFor(model)) {
      const frame = binary(model, nodes, { draft: true })
      state = await liveFrame(lib, id, job, frame.data, {
        label,
        parts: plan.parts,
        internal: true,
        summary: { triangles: frame.triangles, size: model.size },
      })
      notify({ id, label, seq: state.seq, nodes: frame.nodes })
    }
    const output = await inspectAssembly(model)
    need(!output.fit.passages.some((z) => z.failed.length), '孔位净空未通过，原检入版保留')
    need(!output.fit.intersections.length, '发现疑似零件相交，原检入版保留')
    const final = '实体与材质校验完成'
    state = await liveFrame(lib, id, job, output.data, {
      label: final,
      parts: output.bom.parts,
      internal: true,
      summary: output.summary,
    })
    notify({ id, label: final, seq: state.seq, nodes: output.counts.nodes })
    lib.compare(id, current.rev)
    const caption = '历史参考草稿。未经新版取证，不可检入'
    endStream(lib, id, job, false, caption)
    return {
      id,
      job,
      rev: current.rev,
      checkedIn: false,
      legacy: true,
      frames: state.seq,
      hash: sha(output.data),
      ...output.counts,
      size: output.summary.size,
      fit: {
        instances: output.fit.instances,
        candidates: output.fit.candidates,
        unresolved: output.fit.intersections.length,
        holes: output.fit.passages.length,
        inserts: output.fit.passages.filter((q) => q.shaft).length,
        blocked: 0,
      },
      review: 'pending',
      preview: '#live/' + id,
      workshop: '#workshop/' + id + '/model',
    }
  } catch (e) {
    if (job)
      try {
        endStream(lib, id, job, true, '构建中断，保留最近的有效画面')
      } catch {}
    throw e
  } finally {
    lib.tx(() => {
      if (lib.cache(lock(id))?.key === token) lib.cache(lock(id), null)
    })
  }
}
