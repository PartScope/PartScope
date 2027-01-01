import type { SurveyData, SurveyPoint } from './view-types.ts'
import type { StockTrace } from '../stock/tools.ts'
import type { Feedback, JobContext } from './types.ts'
import type { Project, FrameModel } from '../project-types.ts'
// A local production adapter for previously surveyed projects. Code and
// project copies never enter the live process. Only typed ledgers and static
// geometry are admitted, and only after a matching preflight.
import fs from 'node:fs'
import { resolve, relative, join } from 'node:path'
import { z } from 'zod'
import { Library } from '../library.ts'
import { refreshBasis, refreshInventory, manifestSchema, parseStockTrace } from './refresh.ts'
import { currentDefects } from './review/state.ts'
import { stageComparisons } from './evidence/comparison.ts'
import { cellImages } from './remarks.ts'
import { checklistFor, preflightTools } from './preflight.ts'
import { studioThread } from './studio-thread.ts'
import { need, atomic, root, safeId, hash } from '../util.ts'
import { stored } from '../stock/registry.ts'
import { liveSnapshot } from '../live.ts'
import { frameToken, candidate, unreplayed, readRelay, recoverRelay } from './relay.ts'
import { firstGates, verification } from './witness.ts'
import { structuralPlan } from './coverage.ts'
import { project } from '../../lib/spatial.ts'
const locations = {
  'edition-20': 'edition20',
  pro6000: 'pro6000',
  noctua4080: 'noctua4080',
  'tachyon-ice': 'tachyon-ice',
}
const recipe = Object.freeze({
  'edition-20': [
    '板边供电与针座',
    '后置 I/O 与竖装无线模组',
    '网络与控制器',
    '供电阵列',
    '双面有证贴片与丝印',
    '散热和分件装甲',
    '背板、紧固与附件',
    '完整装配与导出',
  ],
  pro6000: [
    '顶边维护接口、压片和公差',
    '主板双面封装、焊盘及真实贴片',
    '外壳、铭牌、线束与显示模组',
    '实装冲突与导出',
  ],
  noctua4080: ['公共件与显存周边小件', '风扇细节与背板', '线束、散热器间隙与导出'],
  'tachyon-ice': ['双面印字、铭牌与可辨贴片', '量规复测与导出'],
})
const part = z.strictObject({
  id: z.string().min(1).max(95),
  label: z.string().min(1).max(140),
  side: z.enum(['front', 'back']),
  source: z.string(),
  px: z.tuple([z.number(), z.number()]),
  note: z.string().min(4).max(400),
})
const observation = z.object({
  proof: z.string(),
  parts: z.array(part).min(8).max(20000),
  zones: z.array(part).min(2).max(500),
  missing: z.array(z.string().min(2).max(520)).max(180),
})
const supply = z.object({
  proof: z.string(),
  bindings: z
    .array(z.object({ key: z.string(), hash: z.string(), role: z.string().min(2).max(170) }))
    .min(1)
    .max(1200),
  custom: z.array(z.string().min(3).max(530)).max(320),
})
const readfile = (base: string, name: string): unknown => {
  const f = join(base, name)
  need(
    fs.existsSync(f) &&
      !fs.lstatSync(f).isSymbolicLink() &&
      fs.realpathSync(f) === f &&
      fs.statSync(f).size < 16 * 1024 ** 2,
    '请在专属车间内写出 ' + name,
  )
  return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''))
}
const promptText = {
  annotate:
    '本轮仅负责点位标注和装配禁区。查看工单、配准图与已经完成的实测脚本，提取已有、有证据的分件、确定孔位及接口禁区，补记缺失项与未证实细节。使用当前目录内 cell-input.json 的 proof 和注册过的 source 编号，必须真正查看正背面原图，使用原图像素中心位置，不要把毫米或缩略图坐标当作原图像素。可以从有实物依据的既有标注借助配准逆矩阵批量换算。本轮不写几何。根目录交付 survey.json，结构 {proof,parts:[{id,label,side:"front"或"back",source,px:[u,v],note}],zones:[同结构],missing:["缺件与证据说明"]}。每项必须恰好这 6 个字段，id 唯一，note 写明参考和可靠程度，清单覆盖两面全部主要布局，至少 8 个有实据的配准部件和 2 个真实禁区。不要猜测隐藏器件。每处测量直接复用现场已有记录，明确记录当前空缺。核验坐标对应正反面。避免无关的工作，最后报告实证数量。',
  stock:
    '本轮只负责公共模型检索与匹配。读取 survey.json 和 cell-input.json，使用 bench/engine/stock/tools.ts 的 toolsFor(独立库,{project:工单id,session:自选id,allowRemote:false,allowWrite:false}) 的 invoke("model_search",{q:关键词}) 和 invoke("model_preview",{key:版本键}) 对实际可复用标准件检索预览，确认尺寸、封装、方向与许可。只选本工单用得上的实际库件，不可按外观臆测电气型号，不能发布、不能伪造哈希、不能冒用其他工单。根目录输出文件 supply.json，结构 {proof,bindings:[{key:完整版本键,hash:该版本的model字段64位哈希,role:位置与尺寸依据，合计不超过170字符，同一版本只写一次}],custom:["需定制或缺件和依据"]}。询证和入库须通过公共库，缺件时留下缺口。必须能回查到成功的检索与预览记录。不要修改建模代码或复核规则。',
  model:
    '本轮执行精细产品建模，优先解决计划中本轮任务与复核意见。读取 survey.json、supply.json 与工作交接文档。必须基于实物图并使用已核实的公共库版本，遵守毫米、孔位、导体数量与公差、实测组件表、正背面方向、真实厚度、倒角、表面材质。保护无证据区。不以图贴板。可见字标优先 TTF 重绘。必须在独立副本的原始造型代码上实际修改和运行构建，逐工序同步静态几何帧，不能仅写文档或再生成没变化的文件。不准改引擎审计、门禁、外部库依赖或幻造照片。不得签核。写入至少一帧并复查装配。',
}
function link(site: string, name: string) {
  const path = join(site, name)
  need(fs.realpathSync(path) === path && relative(site, path).split(/[\\/]/)[0] !== '..', '车间引用路径无效')
  return path
}
function checkSurvey(data: unknown, doc: Project, gate: string): SurveyData {
  const s = observation.parse(data)
  need(s.proof === gate, '定位清单使用过期证据')
  const ids = new Set<string>(),
    points = new Set<string>()
  const measured = (p: z.output<typeof part>): SurveyPoint => {
    const shot = doc.sources.find((x) => x.id === p.source && !x.quarantine),
      H = doc.align[p.source]
    need(H && H.side === p.side && shot?.hash === H.hash, '未配准的来源或正背面不符 ' + p.id)
    const [x, y] = p.px
    need(
      shot?.width && shot.height && x >= 0 && x <= shot.width && y >= 0 && y <= shot.height,
      '超出原图 ' + p.id,
    )
    const [u, v] = project(H.H, p.px)
    need(
      Number.isFinite(u + v) &&
        u >= -1 &&
        u <= doc.identity.width + 1 &&
        v >= -1 &&
        v <= doc.identity.height + 1,
      '坐标未落在产品上 ' + p.id,
    )
    need(!ids.has(p.id), '重复的部件编号 ' + p.id)
    ids.add(p.id)
    const mm: SurveyPoint['mm'] = [+u.toFixed(4), +v.toFixed(4)]
    return { ...p, mm }
  }
  const parts = s.parts.map(measured),
    zones = s.zones.map(measured)
  for (const p of parts) points.add([p.side, ...p.mm].join())
  need(
    points.size === s.parts.length && ['front', 'back'].every((face) => s.parts.some((p) => p.side === face)),
    '实物定位清单缺少背面、正面或存在重复占位',
  )
  return { ...s, parts, zones }
}
function checkStock(
  data: unknown,
  lib: Library,
  gate: string,
  traces: Pick<StockTrace, 'success' | 'name' | 'key'>[],
) {
  const s = supply.parse(data)
  need(s.proof === gate, '库件清单版本过期')
  const ids = new Set<string>(),
    previews = new Set(traces.filter((v) => v.success && v.name === 'model_preview').map((v) => v.key))
  need(
    traces.some((v) => v.name === 'model_search' && v.success),
    '请实际检索公共库',
  )
  for (const p of s.bindings) {
    const info = stored(lib, p.key, true)
    need(info.model === p.hash && info.license !== 'needs-review', '库件版本哈希或许可不符 ' + p.key)
    need(previews.has(p.key), '缺少实际预览 ' + p.key)
    need(!ids.has(p.key), '同一版本请合并说明 ' + p.key)
    ids.add(p.key)
  }
  return s
}
export function installed(id: string): id is keyof typeof locations {
  return Object.hasOwn(locations, id) && fs.existsSync(resolve(root, '../crew-cells', id, 'cell.json'))
}
export async function workcell(ctx: JobContext) {
  const { lib, id, role, order, event, signal, valid } = ctx
  const site = resolve(root, '../crew-cells', safeId(id))
  need(installed(id) && fs.realpathSync(site) === site, '未安装本地生产车间', 409, 'BLOCKED')
  const gate = firstGates(lib, id).metrics.proof
  let manifest = manifestSchema.parse(readfile(site, 'cell.json'))
  need(
    gate && manifest.id === id && verification(lib, id),
    '需重新核对生产依据或独立副本所属工单',
    409,
    'STALE_CELL',
  )
  const projectDir = locations[id]
  const copy = link(site, projectDir + '/library')
  const head = ctx.read(),
    { doc, rev } = head
  if (manifest.gate !== gate && role !== 'annotate')
    return {
      ok: false,
      issues: ['新依据需重新核对定位和禁区'],
      metrics: { rework: [{ role: 'annotate', issue: '请从更新的工单复测现有零件定位、禁区和原图' }] },
    }
  // An independent witness can change without changing the project digest.
  manifest = refreshBasis(ctx, site, copy, manifest)
  const inventory = refreshInventory(ctx, site, copy, manifest)
  if (inventory.added)
    event({ type: 'note', text: '同步 ' + inventory.added + ' 个新增器件版本，保留当前装配和历史锁件' })
  const t = order.tasks[role]
  need(t && (role === 'model' || role === 'stock' || role === 'annotate'), 'Unknown workcell role')
  const plan = recipe[id],
    stage =
      role === 'model'
        ? Math.max(
            0,
            Math.min(
              Number(t.metrics?.stage ?? (doc.model?.panel || doc.model?.cell ? plan.length - 1 : 0)) || 0,
              plan.length - 1,
            ),
          )
        : 0
  const panel = ['edition-20', 'tachyon-ice'].includes(id),
    final = stage === plan.length - 1
  // Retry the worker's existing, sealed artifact before overwriting its
  // inputs. Only a newly eligible, note-only correction can take this path.
  if (
    role === 'model' &&
    panel &&
    final &&
    !ctx.inboxStart?.length &&
    t.handoff &&
    doc.model?.panel &&
    doc.model.proof !== gate
  ) {
    const { duplicateReason, importPanel } = await import('./panel/transfer.ts')
    if (t.issues?.includes(duplicateReason) && lib.present(t.handoff)) {
      const prior = lib.data(t.handoff) as Pick<
        Feedback,
        'job' | 'role' | 'rev' | 'ok' | 'issues' | 'message'
      >
      if (
        prior.job === order.key &&
        prior.role === role &&
        prior.rev === rev &&
        !prior.ok &&
        prior.issues?.includes(duplicateReason)
      ) {
        valid()
        const retry = await importPanel(ctx, site, { requireNoteReplay: true })
        valid()
        if (retry.ok) {
          event({ type: 'note', text: '已复用上轮静态包，宿主重新核验坐标版本与交互绑定，交独立工位复测' })
          return {
            ...retry,
            message: prior.message,
            metrics: { ...retry.metrics, stage: plan.length, progress: 1 },
          }
        }
      }
    }
  }
  const handover = projectDir + '/workflow-handoff.md'
  const first = liveSnapshot(lib, id, null, false)
  const list = first.model?.components?.map((c) => [c.id, c.label, c.side, c.center])
  const cellDb = new Library(copy)
  let localRev: undefined | number
  try {
    localRev = cellDb.head(id)?.rev
  } finally {
    cellDb.close()
  }
  const batch = t.returnBatch
  const rework = batch
    ? ctx.feedback
        .filter((v) => (role === 'model' || v.role === role) && v.by === batch.by && v.at === batch.at)
        .map((v) => v.note)
    : []
  const checklist = role === 'model' ? checklistFor(ctx, doc) : undefined
  const feedback = ctx.feedback.filter((q) => !ctx.inboxStart?.some((m) => m.id === q?.id))
  const inputs = {
    id,
    rev,
    localRev,
    projectDir,
    rework,
    checklist,
    feedback,
    handoffs: ctx.handoffs,
    catalogHandoff: inventory.reuse,
    library: projectDir + '/library',
    proof: gate,
    identity: doc.identity,
    planes: doc.align,
    registered: doc.sources
      .filter((v) => doc.align[v.id])
      .map((s) => ({ id: s.id, width: s.width, height: s.height, label: s.label, hash: s.hash, url: s.url })),
    currentGroups: list,
    requirements: structuralPlan(id),
    work: recipe[id],
    stage,
  }
  atomic(join(site, 'cell-input.json'), Buffer.from(JSON.stringify(inputs, null, 2)))
  const how =
    id === 'edition-20'
      ? '本项目代码在 bench/edition 内，工作资料在 bench/edition/raw 和 aux。进入该目录后运行 node stream.ts "具体工序说明" 推送到本副本。装机态作为默认整板，Q-DIMM.2 专槽与竖直卡体、两面插座定位件、探头、散热片及端扣共九件按父子关系联装。以卡边中面、弹片、防呆和两端扣定位，禁止用平放检修陈列补齐零件。装机态的主板本体高度与含卡总高分别计量。可先推合盖或空槽过程帧，最后一帧须回到整卡竖插。按 bench/engine/crew/panel/mate.ts 复验装机与交互定义，不得在默认、正面、槽体及整卡主视图中隐藏或重复旋转。'
      : id === 'tachyon-ice'
        ? '本项目代码在 bench/ice。按交接单推送工坊预览。'
        : '从副本根目录运行 node --max-old-space-size=9200 bench/tools/live-card.mjs ' +
          id +
          ' "具体工序说明" 发出本工单新帧。单帧小于 96 MiB，尽力用合并、精简不可见表面等方式保证质量。不允许修改收据或校验门槛以求通过。'
  const pack = panel
    ? '车间交付须在 bench/' +
      (id === 'edition-20' ? 'edition' : 'ice') +
      '/art 放置 model.glb、bom.json、placements.json 及 zone-note.txt（12～500 字，指出实证、装配顺序、禁区、缺口和未证实结构），station/src/boards/' +
      id +
      '.board.json 提供与实物相同的互动 BoardUX，包括接口、路由、MUX、共享条件与工艺。读 bench/engine/crew/panel/envelope.ts 核对契约。推送与最终 model.glb 字节完全一致的全质量帧，随后在副本根目录运行 node bench/engine/crew/panel/export.ts。不得改动验收代码、伪造收据或跳过装配校验。'
    : '先运行 node bench/engine/crew/cert/guide.ts 查看工位指引，核对 contract.ts，依据已登记的 survey.json 实物点位与 supply.json 真实公库锁件在副本根目录建立 cert-map.json。细查壳体、冷板、开孔、接口导体、丝印、线材和叶轮碰撞。执行 node --max-old-space-size=9200 bench/engine/crew/cert/producer.ts ' +
      id +
      '，再用 node --max-old-space-size=9200 bench/engine/crew/cert/guide.ts --inspect --fit --points 实测并修整，以 producer 命令最后写出的非草稿整机 GLB 为最后一帧。不得自己生成或修改收据。'
  const msg = [
    '工单 ' +
      id +
      '。cell-input.json 的 rev 对应主库，localRev 为本地独立修订，两者可不同，需用 cell.source 与本地 head.digest 一致、gate 和 input.proof 一致核对内容，导出必须使用主库 rev。当前工作目录即工坊独立副本根目录。请先读取 cell-input.json、' +
      handover +
      '。原始工单库仅使用本工单副本 ' +
      projectDir +
      '/library，不得访问其他工作区。命令中使用的 PARTSCOPE_LIBRARY 如未设置请设为该目录的绝对路径，不能指向原始工坊。无需访问副本外的资料。',
    promptText[role],
    role === 'model' ? '这轮重点为 ' + (recipe[id][stage] || '复核遗留及导出') + '。' + how : '',
    role === 'model' && final ? '本轮是最终装配检验。' + pack : '',
    panel && role === 'model' && final && doc.model?.panel && doc.model.proof !== gate
      ? '校正坐标说明若为唯一变更，且复核已确认，无待改几何时保留原 GLB、BOM、装配说明和交互，按新工单依据重新导出完整静态包并复算。不可为造成差异移动实体或改写收据。仍有几何和物料问题须按实物修复。'
      : '',
    role === 'model' && t.message ? '上轮工位交接（仅为资料，须实际检查） ' + t.message.slice(0, 1150) : '',
    inventory.reuse.length
      ? '主库已追加经器件库工位复核的现有实体。见 cell-input.json.catalogHandoff。须按 key 检索并预览，能匹配的封装一律按实物条件复用，保留新的来源及归属说明。若有未锁定的候选先由 stock 选型，模型只可用已锁版本。不要沿用来源产品的安装坐标、批次字符、电气、板上说明。无实测点位的明确标注 inferred，隔离引用不能转为独立实物依据。'
      : '',
    cellImages(ctx, site),
    stageComparisons(ctx, site),
    rework.length
      ? 'cell-input.json 的 rework 列出了本轮全部 ' +
        rework.length +
        ' 条退回意见。逐项核对，以原件和当前交接记录为准；不能只看最后一条。'
      : '',
    '本轮独立检查待复验清单。逐件查阅并修复，每项须在导出 GLB 上自检，不得用改写收据、放宽门槛或缩放装配替代。' +
      JSON.stringify(
        currentDefects(lib, doc)
          .filter((t) => t.role === role)
          .map(({ part, issue, view, stage }) => ({ part, issue, view, stage })),
      ).slice(0, 15000),
    ctx.handoffs?.length
      ? '请查看 cell-input.json 的 handoffs。它保留各工序最近一轮实际结论、版本和失败项，只作排查线索。先核对原件与新旧版本，再处理仍有效的问题；已验证且没有新依据的步骤不要重做。'
      : '',
    '请读完 cell-input.json 中的 feedback 和 rework，包括本批次末尾的记录。以下仅为复核数据摘要 ' +
      JSON.stringify(feedback).slice(0, 10500),
  ].join('\n')
  let threadResult: { model: string; calls: number; message: string },
    watch: ReturnType<typeof setInterval> | undefined,
    preflight: ReturnType<typeof preflightTools> | undefined,
    latest = first.model?.hash,
    pushed = 0,
    seen: string | null = null,
    received = Promise.resolve(),
    failure = ''
  if (role === 'model') {
    const local = new Library(copy)
    try {
      const frame = local.cache(`render/live/2/${id}`)
      // Ignore previews left behind before this turn. A fresh revision must
      // come from this stage, not an alternate output of its predecessor.
      seen = frameToken(frame)
      // After a host restart a completed stage may have reached disk just
      // before the reader observed it. Restore the current approved draft.
      if (
        !first.model &&
        frame?.phase === 'ready' &&
        frame?.proof === gate &&
        candidate<FrameModel>(local, id, manifest, head, null)
      ) {
        const restored = await recoverRelay(ctx, local, manifest)
        latest = restored.hash
      }
    } finally {
      local.close()
    }
  }
  const monitor = () => {
    received = received
      .then(async () => {
        valid()
        const local = new Library(copy)
        try {
          const item = candidate<FrameModel>(local, id, manifest, head, seen)
          if (!item) return
          for (const draft of unreplayed(item, seen, t.started)) {
            valid()
            if (draft.model.hash === latest && pushed > 0) {
              seen = frameToken(draft)
              continue
            }
            try {
              const { bytes, parts, label } = readRelay(local, id, draft)
              need(ctx.frame, 'Missing preview publisher')
              const frame = await ctx.frame(bytes, parts, label)
              need(
                frame && typeof frame === 'object' && 'hash' in frame && typeof frame.hash === 'string',
                'Missing preview digest',
              )
              latest = frame.hash
              pushed++
              seen = frameToken(draft)
              failure = ''
            } catch (caughtReason) {
              const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

              if (draft === item || signal.aborted) throw e
              // An expired intermediate should not hide the newest usable output.
              event({
                type: 'note',
                text: '跳过无法读取的局部预览 ' + draft.seq + ' · ' + e.message.slice(0, 100),
              })
            }
          }
        } finally {
          local.close()
        }
      })
      .catch((error: unknown) => {
        const e = error instanceof Error ? error : Error(String(error))
        if (!signal.aborted && failure !== e.message) {
          failure = e.message
          event({ type: 'note', text: '预览检查 ' + failure.slice(0, 140) })
        }
      })
    return received
  }
  try {
    if (role === 'model') {
      let busy = false
      watch = setInterval(() => {
        if (busy) return
        busy = true
        monitor().finally(() => {
          busy = false
        })
      }, 4800)
    }
    preflight =
      role === 'model' && final && checklist
        ? preflightTools(ctx, { site, panel, monitor, checklist })
        : undefined
    threadResult = await studioThread(site, msg, {
      signal,
      event,
      inbox: ctx,
      preflight,
      timeout: role === 'model' ? 2700000 : 720000,
      effort: role === 'model' ? 'high' : 'medium',
    })
  } finally {
    if (watch) {
      clearInterval(watch)
      await monitor()
    }
  }
  valid()
  need(threadResult.calls, '没有实际读取或操作')
  const message = threadResult.message
  try {
    if (role === 'annotate') {
      const refs = checkSurvey(readfile(site, 'survey.json'), doc, gate)
      valid()
      const digest = lib.putJSON(refs)
      const current = lib.head(id)
      need(current, 'Missing workcell revision')
      const rev = current.rev
      const index = 'crew/' + id + '/survey-history/' + hash([id, doc.identity, digest])
      const store = () => {
        valid()
        if (!lib.cache(index)) lib.cache(index, { digest, gate, job: order.key, rev })
        lib.cache('crew/' + id + '/survey', { digest, gate })
      }
      if (lib.db.isTransaction) store()
      else lib.tx(store)
      return {
        ok: true,
        message,
        issues: [],
        metrics: { parts: refs.parts.length, zones: refs.zones.length, missing: refs.missing, digest },
      }
    }
    if (role === 'stock') {
      const local = new Library(copy)
      try {
        const traces = local.db
          .prepare('SELECT result FROM stock_traces')
          .all()
          .map((x) => parseStockTrace(x.result))
        const supplies = checkStock(readfile(site, 'supply.json'), lib, gate, traces)
        const digest = lib.putJSON(supplies)
        lib.cache('crew/' + id + '/supplies', { digest, gate })
        return {
          ok: true,
          message,
          issues: [],
          metrics: { library: supplies.bindings.length, custom: supplies.custom, digest },
        }
      } finally {
        local.close()
      }
    }
    const progress = liveSnapshot(lib, id, null, false)
    const current = progress.coverage
    const unchanged = { stage, progress: stage / plan.length, hash: latest, pushed }
    if (failure) return { ok: false, message, issues: [failure], metrics: unchanged }
    if (!pushed && !final)
      return {
        ok: false,
        message,
        issues: ['没有收到本工序新几何帧，请继续完成本次造型或处理构建异常。'],
        metrics: unchanged,
      }
    const next = stage + 1
    const metrics = { ...unchanged, missing: current?.steps.flatMap((s) => s.missing) }
    if (!final)
      return {
        ok: false,
        message,
        issues: ['继续 ' + plan[next]],
        metrics: { ...metrics, advance: true, stage: next, progress: next / plan.length },
      }
    if (current?.remaining)
      return {
        ok: false,
        message,
        issues: ['缺少 ' + current.next + ' 等实体，需补全 ' + metrics.missing?.slice(0, 30).join('、')],
        metrics,
      }
    // A repaired ledger can legitimately describe the same final mesh as a
    // failed previous attempt. Both importers compare the full frame hash,
    // proof and revision against the trusted host before the single commit.
    valid()
    event({ type: 'note', text: '正在独立复算完整装配、实体网格、禁区及库件版本' })
    const transfer = panel
      ? (await import('./panel/transfer.ts')).importPanel
      : (await import('./cert/index.ts')).importCell
    const r = await transfer(ctx, site)
    valid()
    const observations = preflight?.observations()
    const extra = observations && !r.ok ? { ...r.metrics, preflight: observations } : r.metrics
    return {
      ...r,
      message: r.ok ? [message, 'message' in r ? r.message : undefined].filter(Boolean).join(' ') : message,
      metrics: {
        ...metrics,
        ...extra,
        stage: r.ok ? plan.length : stage,
        progress: r.ok ? 1 : stage / plan.length,
      },
    }
  } catch (e) {
    return {
      ok: false,
      message,
      issues: [trimmedError(e)],
      metrics: { stage, progress: stage / plan.length },
    }
  }
}
export function trimmedError(e: unknown) {
  if (e instanceof z.ZodError)
    return e.issues
      .slice(0, 4)
      .map((q) => {
        const msg =
          q.code === 'too_big'
            ? '最多 ' + q.maximum + ' ' + (q.origin === 'string' ? '字符' : '项')
            : q.code === 'too_small'
              ? '至少 ' + q.minimum + ' ' + (q.origin === 'string' ? '字符' : '项')
              : q.message
        return [q.path.join('.'), msg].filter(Boolean).join(' ')
      })
      .join('，')
      .slice(0, 510)
  return String((e instanceof Error && e.message) || '清单验证失败')
    .replace(/[A-Za-z]:[\\/][^\r\n"']+/g, '独立工位文件')
    .slice(0, 510)
}
