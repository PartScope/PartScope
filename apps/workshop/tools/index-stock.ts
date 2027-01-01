import { refreshIndex } from '../engine/stock/source.ts'
import { readJSON } from './ps/common.ts'
import { writeFileSync } from 'node:fs'
const revision = process.argv[2] || readJSON<{ rev: string }>('parts/kicad.lock.json').rev
const q = await refreshIndex({
  revision,
  progress: (i: number, n) => {
    if (i % 15 === 0) console.log(i + '/' + n)
  },
})
writeFileSync('parts/kicad.index.json', JSON.stringify(q))
console.log('indexed', q.items.length, 'models at', q.revision)
