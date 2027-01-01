import type { StockRecord } from './registry.ts'
import { placements } from './bindings.ts'
import type { StatementSync } from 'node:sqlite'
import type { ToolRequest, ToolItem, ToolDescriptor } from '../crew/types.ts'
// One tool catalogue drives Codex App Server, local JSON-RPC/MCP, the CLI and the UI.
// Chat-provided strings cannot become executable code, URLs, or filesystem paths.
import type { Library } from '../library.ts'
import { z } from 'zod'
import { hash, now, need, requireValue, explain, uid } from '../util.ts'
import {
  find,
  storedModel,
  draft,
  drafts,
  preview,
  download,
  register,
  groups,
  mounts,
  createShape,
  suggestModels,
  catalog,
  extractShape,
} from './registry.ts'
import { guardStandard, standardTools } from '../production/standards.ts'
import { assemblyTools } from '../production/tools.ts'
import { lightingProfiles } from '../installed.ts'
import { finishes } from '../../lib/finishes.ts'
import { forms } from './house.ts'
import { updateIndex } from './source.ts'

export interface StockScope {
  session?: string
  project?: string
  allowBinding?: boolean
  allowRemote?: boolean
  allowWrite?: boolean
  allowAdd?: boolean
  allowedOwners?: string[]
  allowExtract?: boolean
  allowFactory?: boolean
  allowNative?: boolean
  allowRecipe?: boolean
  allowReference?: boolean
  allowCheckin?: boolean
  recipeRev?: number
  workflow?: number
  signal?: AbortSignal
  request?: import('./source.ts').DownloadOptions['request']
  onCall?: (item: StockTrace) => void
}
export type AddTool = <S extends z.ZodType>(
  name: string,
  description: string,
  params: S,
  run: (args: z.output<S>) => object | Promise<object>,
) => void
export const stockTrace = z.object({
  job: z.string(),
  at: z.string(),
  name: z.string(),
  success: z.boolean(),
  query: z.string().optional(),
  key: z.string().optional(),
  model: z.string().optional(),
  view: z.string().optional(),
  found: z.number().optional(),
  code: z.string().optional(),
  preview: z.string().optional(),
  route: z.string().optional(),
  error: z.string().optional(),
  footprint: z.string().optional(),
  size: z.array(z.number()).optional(),
})
export type StockTrace = z.infer<typeof stockTrace>
export type StockReply<T extends object = object> =
  { ok: true; data: T; png?: Buffer } | { ok: false; data: { code: string; error: string }; png?: undefined }
interface Entry {
  declaration: ToolDescriptor
  run: (input: unknown) => object | Promise<object>
}
const argumentsOf = (input: unknown) =>
  input && typeof input === 'object' && !Array.isArray(input)
    ? z.record(z.string(), z.unknown()).parse(input)
    : {}
const field = (o: Record<string, unknown>, key: string) => (typeof o[key] === 'string' ? o[key] : undefined)

const text = z.string().trim().min(1).max(180)
const version = z.string().regex(/^\d+\.\d+\.\d+$/)
const digest = z.string().regex(/^[a-f0-9]{64}$/)
// Reserve only a single registered version. Other names that happen to
// begin with "native-" and custom versions remain ordinary models.
const nativeKey = 'local.native-intel-z890-pch@1.0.0'
function checkName({ id, version = '1.0.0' }: { id?: string; version?: string }) {
  need(
    !id || 'local.' + id.replace(/^local\./, '') + '@' + version !== nativeKey,
    '此编号和版本仅用于已登记的内建配方',
    409,
    'NATIVE_KEY',
  )
}
const dict = <S extends z.ZodRawShape>(obj: S) => z.object(obj).strict()
const schema = (zod: z.ZodType) => {
  const { $schema: _$schema, ...doc } = z.toJSONSchema(zod, { io: 'input' })
  return doc
}
function condensed<T extends StockRecord>(record: T) {
  const { file: _file, original: _original, preview, view: _view, params, oid: _oid, ...r } = record
  return { ...r, sha256: r.model, viewed: !!preview, params }
}
const compact = (q: StockRecord & { ticket: string }) => ({
  key: q.key,
  ticket: q.ticket,
  sha256: q.model,
  footprint: q.footprint,
  size: q.size,
  pins: q.pins,
  pitch: q.pitch,
  license: q.license,
  seen: !!q.preview,
})
interface StockResponses {
  model_native: ReturnType<typeof condensed<Awaited<ReturnType<typeof import('./native.ts').stageNative>>>>
  model_generate: ReturnType<typeof condensed<Awaited<ReturnType<typeof createShape>>>>
  model_add: ReturnType<typeof condensed<ReturnType<typeof register>>>
  model_info: ReturnType<typeof condensed<StockRecord>>
  model_search: ReturnType<typeof find>
  model_preview: Awaited<ReturnType<typeof preview>>['info']
}
export function toolsFor(lib: Library, scope: StockScope = {}) {
  const { project = '', allowBinding = false, allowRemote = true, allowWrite = true, signal, onCall } = scope
  const job = scope.session || uid('agent')
  const entries = new Map<string, Entry>()
  const add: AddTool = (name, description, params, run) => {
    entries.set(name, {
      declaration: { type: 'function', name, description, inputSchema: schema(params) },
      run: (input) => run(params.parse(input)),
    })
  }
  standardTools(lib, { ...scope, allowWrite }, add, job)
  if (scope.workflow !== 4) assemblyTools(lib, { ...scope, allowWrite }, add, job)
  add(
    'model_lighting_catalog',
    '按产品或控制软件检索灯珠数量、发光窗、位置分组和资料。模拟索引不能当作硬件地址。',
    dict({ query: text.optional() }),
    (p) => {
      const q = (p.query || '').toLowerCase()
      return {
        mode: 'simulation',
        items: Object.entries(lightingProfiles())
          .filter(([id, t]) => [id, t.location, t.sdk, t.sku, t.summary].join(' ').toLowerCase().includes(q))
          .map(([id, t]) => ({ id, ...t })),
      }
    },
  )
  add(
    'model_finish_catalog',
    '查询可用材料工序与金属度、粗糙度、折射及微表面参数。参数按外观校准，并非每个批次的实测值。',
    dict({}),
    () => ({ items: Object.entries(finishes).map(([id, f]) => ({ id, ...f })) }),
  )
  const samples = () => import('../samples/api.ts')
  add(
    'model_samples',
    '按厂牌、产品编号、主控、颗粒丝印、缓存、形态或关键词查询历史参考样本，仅作对照。不同批次分别核对。',
    dict({
      q: z.string().max(160).optional(),
      category: z.enum(['ssd', 'ram', 'gpu', 'fan', 'cpu']).optional(),
      page: z.number().int().positive().optional(),
      limit: z.number().int().min(1).max(30).optional(),
    }),
    async (p) => (await samples()).listSamples({ limit: 6, ...p }),
  )
  add(
    'model_material_pairs',
    '按已知配方查关联样本。id 是基准，other 可指定对照样本，省略时列出全部相邻组合。match 区分同 SKU、系列、主控、颗粒标记、介质代际、内存裸片规格、PMIC 和缓存。按返回的匹配字段作答。',
    dict({
      id: text,
      other: text.optional(),
      match: z
        .enum(['sku', 'series', 'controller', 'package', 'technology', 'dram', 'pmic', 'cache'])
        .optional(),
    }),
    async (p) => (await samples()).materials(p),
  )
  add(
    'model_recipe',
    '由 model_samples 的 id 读取样本的型号、丝印、证据链接、交互分件和推断边界。',
    dict({ id: text }),
    async (p) => (await samples()).sampleRecipe(p.id),
  )
  add(
    'model_sample_preview',
    '离线生成并检查同一配方的装配 GLB，返回图片、计数与碰撞信息。inside-top / inside-bottom 可拆掉外壳及遮挡件，核对颗粒、主控和 PCB。',
    dict({
      id: text,
      view: z
        .enum([
          'sheet',
          'hero',
          'top',
          'front',
          'side',
          'bottom',
          'rear',
          'inside',
          'inside-top',
          'inside-bottom',
          'inside-sheet',
        ])
        .optional(),
    }),
    async (p) => (await samples()).renderRecipe(p.id, p.view),
  )
  if (project && allowWrite && !scope.allowedOwners && scope.allowRecipe && !scope.allowFactory) {
    add(
      'model_run_recipe',
      '回看所选工程的历史配方。只生成未核验的对照草稿，禁止将其当作装配依据。rev 必须为任务授权的修订编号。',
      dict({ id: text, rev: z.number().int().positive() }),
      async (p) => {
        need(
          project === p.id && scope.recipeRev === p.rev,
          '此任务仅有指定工程和指定版本的预览权限',
          403,
          'SCOPE',
        )
        return (await import('../samples/build.ts')).buildSample(lib, project, { rev: p.rev })
      },
    )
  }
  const resolve = (k: string) => (k.startsWith('draft-') ? draft(lib, job, k) : storedModel(lib, k))
  add(
    'model_search',
    '检索公共库及公开 KiCad 封装索引。优先完整 footprint 名，也支持中文分类、尺寸代号、MPN、针数和节距。key 表示本地已入库，candidate 表示待下载。文件名推断的引脚和节距仅作筛选。不要据此认定板上料号。',
    dict({
      q: z.string().max(160),
      origin: z.enum(['all', 'library', 'kicad', 'local']).optional(),
      group: z.enum(groups).optional(),
      mount: z.enum(mounts).optional(),
      pins: z.number().int().positive().optional(),
      pitch: z.number().positive().optional(),
      page: z.number().int().positive().optional(),
      limit: z.number().int().min(1).max(30).optional(),
    }),
    (p) => find(lib, { limit: 8, ...p }),
  )
  add(
    'model_info',
    '按精确模型版本 key 或本会话 ticket 读取包络、安装原点、PBR 信息、来源、许可、指纹及生成参数。单位 mm。',
    dict({ key: text }),
    (p) => condensed(resolve(p.key)),
  )
  add(
    'model_preview',
    '真正渲染候选或入库 GLB，返回预览图片与几何数据。key 可用暂存 ticket。默认 sheet 给出斜视、俯视、前视和背面。检查缺针位置、轴向与结构。',
    dict({ key: text, view: z.enum(['sheet', 'hero', 'top', 'front', 'side', 'bottom', 'rear']).optional() }),
    async (p) => {
      const { info, png } = await preview(lib, job, p.key, p.view || 'sheet')
      return { info, png }
    },
  )
  add('model_staged', '列出本次任务已经下载或生成的暂存候选，不返回其他会话的内容。', dict({}), () => ({
    items: drafts(lib, job).map(compact),
  }))
  if (allowRemote && allowWrite) {
    add(
      'model_download',
      '将检索结果里的一个 KiCad candidate 下载至暂存区。校验 Git 版本与文件，读取 STEP，生成物理尺寸 GLB。返回 ticket 或已有 key。请先预览再入库。',
      dict({ candidate: text }),
      async (p) => condensed(await download(lib, job, p.candidate, { signal, request: scope.request })),
    )
    add(
      'model_refresh_index',
      '仅在任务需要更新上游目录时，读取 KiCad 官方 master 的最新提交并原子更新本机文件名索引。不会更新已锁定的模型。',
      dict({}),
      () => updateIndex(lib, { signal, request: scope.request }),
    )
  }
  if (allowWrite) {
    const native =
      scope.allowNative === true &&
      project === 'z890-xtreme' &&
      Array.isArray(scope.allowedOwners) &&
      scope.allowedOwners.includes('Z890')
    if (native) {
      add(
        'model_native',
        '仅重放工坊自有 Z890 封装几何并与原有实体逐面核对。排除照片和样品文字，生成独立候选；需另行预览和入库。',
        dict({
          owner: z.literal('Z890'),
        }),
        async (p) => {
          const { stageNative } = await import('./native.ts')
          return condensed(await stageNative(lib, job, { project, owner: p.owner }, signal))
        },
      )
    }
    add(
      'model_generate',
      '公共库无匹配项时，用参数化模板做一个新候选。单位 mm。lga 指独立针床，format=LGA4710-2 为 78.6×58×约3.45，长轴 X，Pin1 在右下，含4710个触点与双窗口，压框与盖另建。fan 是带键位风扇座，header 按列编针，omit 为从 1 开始的缺针位。length 为板下引脚长度。qfn 用四边等针数，pad 为底面散热焊盘边长。禁止猜测缺失参数。',
      dict({
        params: forms,
        title: text.optional(),
        id: z
          .string()
          .regex(/^[a-z0-9][a-z0-9._-]{1,72}$/)
          .optional(),
        version: version.optional(),
      }),
      async (p) => {
        checkName(p)
        return condensed(await createShape(lib, job, p, signal))
      },
    )
    add(
      'model_add',
      '将已预览并核实的候选加入跨项目公共库。review 说明外形、针位及不确定性。重复版本不可覆盖。新增版本不会替换旧项目引用。',
      dict({
        ticket: text,
        ...(scope.workflow === 4 ? {} : { expected: digest }),
        review: z.string().min(4).max(500),
        version: version.optional(),
      }),
      async (p) => {
        await guardStandard(lib, job, p)
        const rec = draft(lib, job, p.ticket)
        if (rec.key === nativeKey || rec.id + '@' + (p.version || rec.version) === nativeKey) {
          need(
            native && rec.key === nativeKey && (!p.version || p.version === rec.version),
            '此内建配方需要专用工位和原始版次',
            409,
            'NATIVE_KEY',
          )
          const { guardNative } = await import('./native.ts')
          await guardNative(lib, { project, owner: 'Z890' }, rec, signal)
          need(hash(draft(lib, job, p.ticket)) === hash(rec), '配方候选在复核期间已变化', 409, 'STALE')
        }
        return condensed(register(lib, job, p))
      },
    )
  }
  if (project && !scope.allowRecipe && !scope.allowFactory) {
    const get = (owner: string) => {
      need(!scope.allowedOwners || scope.allowedOwners.includes(owner), '该任务仅可查看指定零件')
      const { doc, rev } = lib.read(project)
      const part = requireValue(
        doc.bom.parts.find((v) => v.physical && v.id === owner),
        '未找到指定实体',
      )
      const ref =
        doc.board.mode === 'bound' && part.ref
          ? lib
              .board(doc.sources.find((s) => s.id === doc.board.source))
              .parts.find((x) => x.ref === part.ref)
          : null
      return { part, ref, doc, rev }
    }
    add(
      'model_match',
      '从本任务指定项目的零件编号查封装候选。仅返回该件名称、尺寸、封装和候选，不返回网表、原图和工程路径。尺寸吻合不代表电气型号已核实。',
      dict({ owner: text }),
      (p) => {
        const { doc, rev, part, ref } = get(p.owner)
        const controls = suggestModels(part, catalog(lib), ref?.footprint, ref?.pins?.length)
        const already = doc.stock
          ? placements(lib, doc)
              .filter((r) => r.owner === part.id)
              .map((r) => ({ instance: r.instance, key: r.key }))
          : []
        return {
          owner: part.id,
          rev,
          instances: already.length,
          versions: [...new Set(already.map((v) => v.key))].slice(0, 12),
          size: [part.w, part.h, part.d],
          label: part.name,
          footprint: ref?.footprint,
          pins: ref?.pins?.length,
          candidates: controls,
          lock: doc.stock?.digest,
        }
      },
    )
    if (scope.allowExtract && allowWrite)
      add(
        'model_extract',
        '将任务指定的已检入分件提取为本机私有候选，只在给定零件范围内操作。需检查位置、封装和预览，不能将私有参考标记为可公开分发。',
        dict({
          owner: text,
          id: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,72}$/),
          title: text,
          footprint: text,
          group: z.enum(groups),
          mount: z.enum(mounts),
          pins: z.number().int().positive().optional(),
          pitch: z.number().positive().optional(),
        }),
        async (p) => {
          checkName(p)
          get(p.owner)
          const { owner, ...meta } = p
          return condensed(
            await extractShape(lib, job, project, owner, {
              ...meta,
              license: 'private',
              credit: '本机项目提取 · 仅供内部建模参考',
            }),
          )
        },
      )
    if (allowBinding && allowWrite)
      add(
        'model_bind',
        '按修订号和已核实的 3D 版本绑定指定单件。不会改坐标、缩放、覆盖已有绑定或发布。turn 为本地组装轴旋转。',
        dict({
          owner: text,
          key: text,
          rev: z.number().int().positive(),
          turn: z.enum(['0', '90', '180', '270']).optional(),
          note: z.string().min(4).max(300),
        }),
        async (p) => {
          const { edit } = await import('../project.ts')
          need(!scope.allowedOwners || scope.allowedOwners.includes(p.owner), '该任务无权绑定其他零件')
          const result = await edit(lib, project, 'stockBind', {
            owner: p.owner,
            key: p.key,
            rev: p.rev,
            turn: Number(p.turn || 0),
            note: p.note,
          })
          return { owner: p.owner, key: p.key, rev: result.rev }
        },
      )
  }
  if (scope.allowAdd === false) entries.delete('model_add')
  const results = new Map<string, { key: string; response: Promise<StockReply>; cost?: number }>()
  // Keep tombstones in SQLite temporary storage, never in the JS heap.
  // The table lives only for this open library, independent of reply TTL.
  const expired = () =>
    Promise.resolve<StockReply>({
      ok: false,
      data: { code: 'EXPIRED', error: '该次输出已释放，重复标识不会再次执行操作' },
    })
  const changed = () =>
    Promise.resolve<StockReply>({ ok: false, data: { error: '重复请求的参数已变更', code: 'STALE' } })
  let seen: StatementSync, remember: StatementSync
  function reserve(token: string, key: string) {
    if (!seen) {
      lib.db.exec(
        'CREATE TEMP TABLE IF NOT EXISTS tool_receipts(token TEXT PRIMARY KEY, args TEXT NOT NULL) WITHOUT ROWID',
      )
      seen = lib.db.prepare('SELECT args FROM temp.tool_receipts WHERE token=?')
      remember = lib.db.prepare('INSERT INTO temp.tool_receipts VALUES (?,?)')
    }
    const previous = seen.get(token)
    if (previous) return previous.args === key ? expired() : changed()
    remember.run(token, key)
  }
  // A resumed session can have two short-lived clients. Allocate and append
  // its next sequence in one SQLite statement, including across connections.
  const appendTrace = lib.db.prepare(`INSERT INTO stock_traces(job,seq,project,at,action,result)
  SELECT ?,COALESCE(MAX(seq),0)+1,?,?,?,? FROM stock_traces WHERE job=?`)
  const record = (name: string, input: unknown, output: object, success: boolean) => {
    const p = argumentsOf(input),
      data = argumentsOf(output),
      preview = field(data, 'preview')
    const item: StockTrace = {
      job,
      at: now(),
      name,
      success,
      query: field(p, 'q')?.slice(0, 160),
      key:
        field(data, 'ticket') ||
        field(data, 'key') ||
        field(p, 'ticket') ||
        field(p, 'key') ||
        field(p, 'candidate') ||
        field(p, 'id'),
      model: field(data, 'sha256'),
      view: field(data, 'mode'),
      found: typeof data.total === 'number' ? data.total : undefined,
      code: field(data, 'code'),
      error: success ? undefined : field(data, 'error'),
      footprint: field(data, 'footprint'),
      size: z.array(z.number()).safeParse(data.size).data,
      ...(preview?.startsWith('#live/') ? { route: preview } : { preview }),
    }
    // No generated chat transcript, private file names or raw tool responses in this log.
    appendTrace.run(job, project, item.at, name, JSON.stringify(item), job)
    onCall?.(item)
  }
  async function dispatch(name: string, input: unknown): Promise<StockReply> {
    let data: object, png: Buffer | undefined
    let p = input
    try {
      signal?.throwIfAborted()
      const t = requireValue(entries.get(name), '工具不在本任务的授权范围', 403, 'TOOL')
      // Accept the temporary handle under either documented name in tool replies.
      const fields = argumentsOf(p)
      if (['model_info', 'model_preview'].includes(name) && fields.ticket && !fields.key) {
        const { ticket, ...rest } = fields
        p = { ...rest, key: ticket }
      }
      if (
        name === 'model_search' &&
        typeof fields.limit === 'number' &&
        Number.isInteger(fields.limit) &&
        fields.limit > 30
      )
        p = { ...fields, limit: 30 }
      const result = await t.run(p)
      if (
        'png' in result &&
        Buffer.isBuffer(result.png) &&
        'info' in result &&
        result.info &&
        typeof result.info === 'object'
      ) {
        data = result.info
        png = result.png
      } else data = result
      record(name, p, data, true)
      return { ok: true, data, png }
    } catch (e) {
      const err = explain(e)
      const data = { error: err.message, code: err.code }
      record(name, p, data, false)
      return { ok: false, data }
    }
  }
  // Calls are serialized. A retried call ID returns its original answer without re-applying side effects.
  let chain = Promise.resolve(),
    used = 0
  function invoke<K extends keyof StockResponses>(
    name: K,
    p: unknown,
    callId?: string,
  ): Promise<StockReply<StockResponses[K]>>
  function invoke(name: string, p: unknown, callId?: string): Promise<StockReply>
  function invoke(name: string, p: unknown, callId?: string): Promise<StockReply> {
    const key = callId ? hash([name, p]) : ''
    if (callId) {
      callId = hash([job, project, callId])
      const item = results.get(callId)
      if (item) return key === item.key ? item.response : changed()
      const old = reserve(callId, key)
      if (old) return old
    }
    const response = chain.then(() => dispatch(name, p))
    chain = response.then(
      () => {},
      () => {},
    )
    if (callId) {
      // Keep idempotency without pinning every full-resolution preview in
      // a long-running MCP process. An expired call ID is never re-executed.
      results.set(callId, { key, response })
      response.then(
        (r) => {
          const item = results.get(callId)
          if (!item) return
          const cost = (r.png?.length || 0) + Buffer.byteLength(JSON.stringify(r.data ?? {}))
          item.cost = cost
          used += cost
          for (const [id, v] of results) {
            if (used <= 12 * 1024 * 1024 && results.size <= 96) break
            if (v.cost != null) {
              used -= v.cost
              results.delete(id)
            }
          }
        },
        () => results.delete(callId),
      )
    }
    return response
  }
  return {
    job,
    declarations: [...entries.values()].map((v) => v.declaration),
    invoke,
    async reply(p: ToolRequest) {
      const r = await invoke(p.tool, p.arguments, p.callId)
      const contentItems: ToolItem[] = [{ type: 'inputText', text: JSON.stringify(r.data) }]
      if (r.png)
        contentItems.push({
          type: 'inputImage',
          imageUrl: 'data:image/png;base64,' + r.png.toString('base64'),
        })
      return { success: r.ok, contentItems }
    },
    drain: () => chain,
  }
}
export function history(lib: Library, job: string) {
  return lib.db
    .prepare('SELECT result FROM stock_traces WHERE job=? ORDER BY seq')
    .all(job)
    .map((x) => stockTrace.parse(JSON.parse(z.string().parse(x.result))))
}
