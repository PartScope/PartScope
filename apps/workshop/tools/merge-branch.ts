import { Library } from '../engine/library.ts'
import { need } from '../engine/util.ts'
import { mergeBranch } from '../engine/production/branch.ts'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
const args = process.argv.slice(2),
  [from, to, ...ids] = args.filter((s) => !s.startsWith('--'))
need(
  from &&
    to &&
    (ids.length || args.includes('--standards')) &&
    [from, to].every((q) => existsSync(join(q, 'workshop.sqlite'))),
  'node tools/merge-branch.ts <from> <to> project... [--standards] [--no-preview]',
)
const a = new Library(from),
  b = new Library(to)
try {
  console.log(
    JSON.stringify(
      mergeBranch(a, b, ids, {
        preview: !args.includes('--no-preview'),
        includeStandards: args.includes('--standards'),
      }),
    ),
  )
} finally {
  a.close()
  b.close()
}
