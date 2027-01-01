import type { StationProduct } from './ps/station.ts'
import { dirname, join, resolve } from 'node:path'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { args, readJSON, run, output } from './ps/common.ts'
import { checklist, visualGate } from './ps/visual-review.ts'
await run(async () => {
  const [[file], opt] = args('', 'init')
  if (!file || opt.help) return console.log('ps-visual.ts path/product.json [--init]')
  const dir = dirname(resolve(file)),
    p = readJSON<StationProduct>(file),
    bytes = readFileSync(resolve(dir, p.model))
  if (opt.init) {
    const dest = join(dir, 'proof', 'visual.json')
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, JSON.stringify(checklist(p, bytes), null, 2) + '\n', { flag: 'wx' })
    return console.log(dest)
  }
  const issues = visualGate(dir, p, bytes, true)
  output({ id: p.id, ok: !issues.length, issues })
  if (issues.length) process.exitCode = 1
})
