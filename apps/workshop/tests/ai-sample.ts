// Optional integration check. Only sends this short synthetic input, in a disposable project.
import { strict as assert } from 'node:assert'
import { Library } from '../engine/library.ts'
import { edit, newProject } from '../engine/project.ts'
import { extractWithAI, requested } from '../engine/astra.ts'
import { temporary } from './support.ts'
if (!process.argv.includes('--sample-only')) {
  console.log(
    '仅用于联网测试。加 --sample-only 会发送脚本中的虚构规格样本到 ' + requested + '，可能消耗模型额度。',
  )
  process.exit(0)
}
const box = temporary('text-demo')
const id = 'ps-fan'
const lib = new Library(box.dir)
try {
  newProject(lib, { id, category: 'fan', identity: { name: 'PSF 示例' } })
  const data = Buffer.from(
    '数值演练，虚构风扇样机。外形尺寸为 92 × 92 × 15 mm，孔距为 82.5 mm。该样机配有双滚珠轴承，使用 4-pin PWM 连接器。',
  )
  const s = await edit(
    lib,
    id,
    'source',
    {
      meta: { filename: 'test.txt', role: 'spec', origin: 'PartScope 校验示例', owner: 'community' },
      rev: 1,
    },
    data,
  )
  assert.equal(s.doc.facts.length, 0, 'The sample should be free text outside the local key-value parser')
  const r = await extractWithAI(lib, id, { source: s.target, page: 1, rev: s.rev, consent: true })
  const f = r.doc.facts.filter((x) => x.method === 'ai')
  assert.ok(f.length > 0)
  for (const item of f) {
    assert.equal(item.status, 'candidate')
    assert.ok(data.toString().includes(item.quote))
  }
  const again = await extractWithAI(
    lib,
    id,
    { source: s.target, page: 1, rev: r.rev, consent: false },
    { bin: 'intentionally-invalid' },
  )
  assert.equal(again.count, 0)
  console.log(
    JSON.stringify({
      model: requested,
      fields: f.map((i) => i.field),
      onlyCandidates: true,
      cached: again.message,
    }),
  )
} finally {
  lib.close()
  box.dispose()
}
