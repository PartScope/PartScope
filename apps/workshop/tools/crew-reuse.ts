// Scope an inventory agent to one checked-in component and a receiver.
import { Library } from '../engine/library.ts'
import { Orders } from '../engine/crew/store.ts'
import { runStockAgent } from '../engine/stock/agent.ts'
import { safeId, need, requireValue, text, now, uid } from '../engine/util.ts'
import { stored } from '../engine/stock/registry.ts'
const [receiver, source, component, review] = process.argv.slice(2)
const lib = new Library(process.env.PARTSCOPE_LIBRARY || '../../storage/workshop'),
  store = new Orders(lib)
try {
  const key = requireValue(store.forProject(safeId(receiver)), 'Missing receiver order'),
    o = store.load(key)
  need(!['signed', 'cancelled'].includes(o.state) && o.id !== source, '要求有效的目标工单')
  const { doc, rev } = lib.read(safeId(source)),
    owner = text(component, '分件', 90, true)
  const piece = requireValue(
    doc.bom.parts.find((v) => v.id === owner && v.physical),
    '缺少独立分件',
  )
  need(doc.model?.hash && !doc.sandbox, '需要已检入的实物分件')
  const goal = text(review, '范围', 480, true)
  const session = uid('inventory')
  const log = (kind: string, note: string) => {
    store.log(o, 'stock', kind, note, { goal, session })
    console.log(now(), kind, note)
  }
  log('research', '从本机工程核查可复用件 · ' + piece.name + ' · ' + doc.identity.name)
  const task = {
    project: source,
    owner,
    write: true,
    online: false,
    extract: true,
    add: true,
    bind: false,
    prompt:
      '同一工坊另一工单需要复用这个既有独立实体。此次由你执行查库和缺件加库，只提取已检入的分件几何。若未收录，使用 model_match 检查本分件、model_extract 取得候选，model_preview 确认外形、尺寸、轴向、许可与适用范围，再 model_add 到本机私有公共器件库，最后 model_search 和 model_info、model_preview 复核精确 key。不能修改任何产品工程。禁止生成代用品、填入无据引脚或把板上位置、印字和批次推给另一工单。提取内容错位、杂入其它件、材料丢失严重或尺寸不符时停止并说明。限制及需求 ' +
      goal +
      '。来源分件信息 ' +
      JSON.stringify({
        id: piece.id,
        name: piece.name,
        detail: piece.detail,
        level: piece.level,
        sourceRev: rev,
        box: [piece.w, piece.h, piece.d],
      }),
  }
  const r = await runStockAgent(lib, task, {
    session,
    subscriptionOnly: true,
    maxCalls: 28,
    timeout: 480000,
    onCall: (e) => console.log(now(), e?.name, e?.success, e?.key || ''),
  })
  const model = doc.model
  const created = r.created
    .map((k) => stored(lib, requireValue(k, 'Missing created part key'), true))
    .filter((x) => x.revision === model.hash && x.origin === 'extract' && x.license === 'private')
  for (const item of created) {
    const part = {
      key: item.key,
      hash: item.model,
      revision: doc.model.hash,
      project: source,
      owner,
      rev,
      level: piece.level,
      size: item.size,
      detail: piece.detail,
      license: item.license,
      session,
      job: key,
      at: now(),
    }
    lib.cache('crew/reuse/1/' + receiver + '/' + item.key, part)
  }
  log('finding', r.message)
  console.log(created.map((x) => x.key))
} finally {
  lib.close()
}
