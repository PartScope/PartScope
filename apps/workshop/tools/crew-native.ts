// Invoke only the host's registered manufacturing recipes. No free-form
// imports, licensing choices or extraction of private data are exposed.
import { Library } from '../engine/library.ts'
import { Orders } from '../engine/crew/store.ts'
import { runStockAgent } from '../engine/stock/agent.ts'
import { safeId, need, requireValue, text, now, uid } from '../engine/util.ts'
import { stored } from '../engine/stock/registry.ts'
const [receiver, source, part, scope] = process.argv.slice(2)
const lib = new Library(process.env.PARTSCOPE_LIBRARY || '../../storage/workshop'),
  store = new Orders(lib)
try {
  const key = requireValue(store.forProject(safeId(receiver)), 'Missing receiver order'),
    o = store.load(key)
  need(
    !['signed', 'cancelled', 'paused'].includes(o.state) && o.id !== source,
    '请选择当前正在制作的目标工单',
  )
  const { doc, rev } = lib.read(safeId(source)),
    owner = text(part, '分件', 90, true)
  const piece = requireValue(
    doc.bom.parts.find((v) => v.id === owner && v.physical),
    '没有对应实体',
  )
  need(doc.model?.hash && !doc.sandbox, '请选择工坊实物工程')
  const goal = text(scope, '范围', 450, true)
  const session = uid('recipe')
  const log = (kind: string, note: string) => {
    store.log(o, 'stock', kind, note, { goal, session })
    console.log(now(), kind, note)
  }
  log('research', '复查工坊自建配方 · ' + piece.name + ' · ' + doc.identity.name)
  const task = {
    project: source,
    owner,
    write: true,
    online: false,
    extract: false,
    add: true,
    bind: false,
    prompt:
      '为同一工坊另一产品取得本工坊已有工程里自有参数化配方的独立可复用件。仅使用受限的 model_native 生成宿主内建无印字配方，不能用 model_create 或修改任何已入库内容、许可和工单。先 model_search 和 model_match，查明外形与版本。如无同一 native 配方可用版本，实际执行 model_native、model_preview 四视图和斜视图、model_add，再 model_info 和 model_preview 核对。对照已入库本地提取件的几何、尺寸、材质和贴图数量，核实原始批次和丝印未带出。不要把旧件的使用范围转成公开。没有精确的配方时只留反馈。需求 ' +
      goal +
      '。原工坊分件 ' +
      JSON.stringify({
        id: owner,
        name: piece.name,
        detail: piece.detail,
        level: piece.level,
        rev,
        size: [piece.w, piece.h, piece.d],
      }),
  }
  const r = await runStockAgent(lib, task, {
    native: true,
    session,
    subscriptionOnly: true,
    maxCalls: 28,
    timeout: 420000,
    onCall: (e) => console.log(now(), e.name, e.success, e.key || ''),
  })
  for (const k of r.created) {
    const x = stored(lib, requireValue(k, 'Missing created part key'), true)
    need(
      x.license === 'author' && x.images === 0 && x.origin !== 'extract' && x.key.startsWith('local.native-'),
      '仅认可工坊内建无印字配方',
    )
    console.log(
      JSON.stringify({
        key: x.key,
        model: x.model,
        size: x.size,
        materials: x.materials,
        triangles: x.triangles,
        license: x.license,
        images: x.images,
      }),
    )
  }
  log('finding', r.message)
} finally {
  lib.close()
}
