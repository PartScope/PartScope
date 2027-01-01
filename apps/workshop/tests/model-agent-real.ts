// Live opt-in. Sends only the instruction for a public component, no project files.
import { Library } from '../engine/library.ts'
import { runStockAgent } from '../engine/stock/agent.ts'
import { find } from '../engine/stock/registry.ts'
import { writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
if (!process.argv.includes('--public')) throw Error('Supply --public for the public component task')
const dir = resolve('../qa/agent-live')
mkdirSync(dir, { recursive: true })
const lib = new Library(dir)
const fp = 'PinHeader_1x09_P2.54mm_Vertical'
const existing = find(lib, { q: fp, origin: 'library' }).results.find((q) => q.footprint === fp)
try {
  const report = await runStockAgent(
    lib,
    {
      prompt:
        '查找 KiCad 官方库的 ' +
        fp +
        '。需要 1 排 9 针直插，2.54 mm 间距，竖直不弯折。若本地没有请自行下载，再渲染四视图核对针脚数量、姿态、包络和授权。如果匹配请直接加入公共模型库供下次复用。无需绑定工程或发布。',
    },
    { onCall: (e) => console.log(e.name, e.success, e.key || '', e.error || '') },
  )
  console.log(report.message.slice(0, 380))
  const item = find(lib, { q: fp, origin: 'library' }).results.find((q) => q.footprint === fp)
  assert(item?.key)
  assert.equal(item.pins, 9)
  assert.equal(item.pitch, 2.54)
  const ops = report.log.filter((t) => t.success).map((t) => t.name)
  for (const k of existing
    ? ['model_search', 'model_preview']
    : ['model_search', 'model_download', 'model_preview', 'model_add'])
    assert(ops.includes(k), k)
  if (existing) assert(!ops.includes('model_download'))
  writeFileSync(
    resolve(dir, existing ? 'reuse.json' : 'public.json'),
    JSON.stringify({ job: report.job, model: report.model, ops, item }, null, 2),
  )
} finally {
  lib.close()
}
